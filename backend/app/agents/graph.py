"""The question answering agent, built as a small LangGraph state machine.

    START -> plan --search--> retrieve --found--> answer -> validate -> END
               |                  |
               +--clarify/unknown-+--nothing found--> finish -> END

plan      decide what to do (search, ask a clarifying question, or decline)
retrieve  pull matching evidence rows from mongo
answer    let the LLM write an answer using ONLY that evidence, with [n] refs
validate  throw away any citation that doesnt point at a real retrieved row
finish    canned replies for the clarify / unknown / no-evidence cases
"""

import json
import re
from typing import Literal, TypedDict

from langgraph.graph import END, START, StateGraph
from openai import OpenAI

from ..config import AI_GATEWAY_API_KEY, AI_GATEWAY_BASE_URL, CHAT_MODEL
from ..services.retrieval import search_evidence

HISTORY_TURNS = 8
SEARCH_LIMIT = 10

PLANNER_PROMPT = (
    "You route questions for a private multimedia library. Decide whether to search, "
    "ask one concise clarification, or say the request is outside the media library. "
    "For broad questions like 'what is in my files?', search broadly. Use conversation "
    "history to resolve short follow-ups when there is one clear referent; for example, "
    "'what happens next?' should search when the recent context clearly describes one "
    "video or event. If a phrase such as 'it', 'that', or 'the other one' has multiple "
    "plausible referents in recent turns, ask which one the user means instead of "
    "choosing based only on recency or answering broadly. Use clarify only when a missing "
    "detail prevents a useful search. Return JSON with keys action (search|clarify|unknown), "
    "search_query, clarification. Never answer the question here."
)

ANSWER_PROMPT = (
    "Conversation history is for resolving references only; it is never evidence. Answer "
    "using only the supplied evidence for this request. If the evidence does not support an answer, "
    "say that you don't know. Return JSON with keys answer (string) and citations "
    "(array of integer ref values). Cite each factual claim in the answer inline as [1], "
    "[2], etc. Only cite refs that directly support the claim. Do not invent timestamps."
)

DEFAULT_CLARIFICATION = "Which file or detail should I focus on?"
MULTIPLE_REFERENTS = "Which file or detail do you mean? I found multiple possible references in our recent conversation."
NOT_ENOUGH_EVIDENCE = "I couldn't find enough relevant evidence in your processed media to answer that confidently."
OUT_OF_SCOPE = "I can answer questions about the images, videos, and audio in your library. What would you like to know about them?"
NOTHING_FOUND = "I couldn't find evidence for that in the processed media. Try a more specific question or wait for processing to finish."

VAGUE_REFERENCE = re.compile(r"\b(it|that|the other one|which one)\b")


class AgentState(TypedDict, total=False):
    # inputs
    workspace: str
    media_ids: list[str] | None
    question: str
    history: list[dict]
    # filled in by plan
    action: Literal["search", "clarify", "unknown"]
    search_query: str
    clarification: str
    # filled in by retrieve / answer / validate
    sources: list[dict]
    answer: str
    citation_refs: list[int]
    citations: list[dict]


def _llm() -> OpenAI:
    if not AI_GATEWAY_API_KEY:
        raise RuntimeError("Set AI_GATEWAY_API_KEY in .env to ask questions about media.")
    return OpenAI(api_key=AI_GATEWAY_API_KEY, base_url=AI_GATEWAY_BASE_URL)


def _ask_for_json(system_prompt: str, user_content: str) -> dict:
    """Call the chat model in JSON mode. Returns {} if it sends back junk."""
    response = _llm().chat.completions.create(
        model=CHAT_MODEL,
        temperature=0,
        response_format={"type": "json_object"},
        messages=[
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_content},
        ],
    )
    try:
        return json.loads(response.choices[0].message.content or "{}")
    except json.JSONDecodeError:
        return {}


def _is_ambiguous_follow_up(question: str, history: list[dict]) -> bool:
    """Short question + a pronoun like "it" + more than one file cited recently.

    We catch this without the LLM because the model tends to just guess the
    most recent file, which is often wrong.
    """
    cited_files = {
        citation.get("mediaId") or citation.get("filename")
        for message in history
        for citation in message.get("citations", [])
        if citation.get("mediaId") or citation.get("filename")
    }
    text = question.strip().lower()
    is_short = len(re.findall(r"[\w'-]+", text)) <= 8
    return is_short and bool(VAGUE_REFERENCE.search(text)) and len(cited_files) > 1


# nodes

def plan_node(state: AgentState) -> dict:
    question = state["question"]
    history = state.get("history", [])[-HISTORY_TURNS:]

    if _is_ambiguous_follow_up(question, history):
        return {"action": "clarify", "search_query": question.strip().lower(), "clarification": MULTIPLE_REFERENTS}

    plan = _ask_for_json(
        PLANNER_PROMPT,
        json.dumps({"recent_messages": history, "current_question": question}, ensure_ascii=False),
    ) or {"action": "search", "search_query": question}

    action = plan.get("action")
    if action not in {"search", "clarify", "unknown"}:
        action = "search"
    # if the user picked files on purpose, always look in them. retrieval will
    # abstain on its own if they dont answer the question
    if action == "unknown" and state.get("media_ids"):
        action = "search"

    return {
        "action": action,
        "search_query": str(plan.get("search_query") or question),
        "clarification": str(plan.get("clarification") or DEFAULT_CLARIFICATION),
    }


def retrieve_node(state: AgentState) -> dict:
    sources = search_evidence(state["workspace"], state["search_query"], limit=SEARCH_LIMIT, media_ids=state.get("media_ids"))
    return {"sources": sources}


def answer_node(state: AgentState) -> dict:
    sources = state["sources"]
    # number the evidence 1..n so the model can cite it as [1], [2]...
    numbered_evidence = [
        {
            "ref": number,
            "filename": source["filename"],
            "kind": source["kind"],
            "text": source["text"],
            "start": source.get("start"),
            "end": source.get("end"),
        }
        for number, source in enumerate(sources, start=1)
    ]
    history = json.dumps(state.get("history", [])[-HISTORY_TURNS:], ensure_ascii=False)
    # keep "Evidence: " as the last part, the smoke test parses it
    prompt = (
        f"Recent conversation: {history}\n"
        f"Current question: {state['question']}\n"
        f"Evidence: {json.dumps(numbered_evidence, ensure_ascii=False)}"
    )
    result = _ask_for_json(ANSWER_PROMPT, prompt)

    refs = {int(ref) for ref in result.get("citations", []) if str(ref).isdigit() and 1 <= int(ref) <= len(sources)}
    answer = str(result.get("answer") or "")

    # the model sometimes lists a citation but forgets the [n] in the text, add it at the end
    markers_in_text = {int(ref) for ref in re.findall(r"\[(\d+)\]", answer)}
    missing = sorted(refs - markers_in_text)
    if missing:
        answer = answer.rstrip() + " " + " ".join(f"[{ref}]" for ref in missing)

    return {"answer": answer, "citation_refs": sorted(refs)}


def validate_node(state: AgentState) -> dict:
    sources = state.get("sources", [])
    citations = []
    for ref in sorted(set(state.get("citation_refs", []))):
        if not 1 <= ref <= len(sources):
            continue
        source = sources[ref - 1]
        citations.append({
            "index": ref,
            "mediaId": source["mediaId"],
            "filename": source["filename"],
            "kind": source["kind"],
            "start": source.get("start"),
            "end": source.get("end"),
            "text": source["text"],
        })

    answer = state.get("answer", "").strip()
    # no valid citation means we cant prove the answer, so we dont show it
    if not citations or not answer:
        return {"answer": NOT_ENOUGH_EVIDENCE, "citations": []}
    return {"answer": answer, "citations": citations}


def finish_node(state: AgentState) -> dict:
    action = state.get("action")
    if action == "clarify":
        return {"answer": state.get("clarification", DEFAULT_CLARIFICATION), "citations": []}
    if action == "unknown":
        return {"answer": OUT_OF_SCOPE, "citations": []}
    return {"answer": NOTHING_FOUND, "citations": []}


# wiring

def _after_plan(state: AgentState) -> str:
    return "retrieve" if state.get("action") == "search" else "finish"


def _after_retrieve(state: AgentState) -> str:
    return "answer" if state.get("sources") else "finish"


def build_graph():
    graph = StateGraph(AgentState)
    graph.add_node("plan", plan_node)
    graph.add_node("retrieve", retrieve_node)
    graph.add_node("answer", answer_node)
    graph.add_node("validate", validate_node)
    graph.add_node("finish", finish_node)

    graph.add_edge(START, "plan")
    graph.add_conditional_edges("plan", _after_plan, {"retrieve": "retrieve", "finish": "finish"})
    graph.add_conditional_edges("retrieve", _after_retrieve, {"answer": "answer", "finish": "finish"})
    graph.add_edge("answer", "validate")
    graph.add_edge("validate", END)
    graph.add_edge("finish", END)
    return graph.compile()


agent = build_graph()


def ask_media(workspace: str, question: str, history: list[dict] | None = None, media_ids: list[str] | None = None) -> dict:
    result = agent.invoke({"workspace": workspace, "question": question, "history": history or [], "media_ids": media_ids})
    return {"answer": result.get("answer", ""), "citations": result.get("citations", [])}
