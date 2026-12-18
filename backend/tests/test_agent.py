from app.agents.graph import finish_node, validate_node
from fastapi.testclient import TestClient
from pymongo.errors import ServerSelectionTimeoutError


def test_validator_rejects_unknown_citation_refs():
    result = validate_node({
        "answer": "The sign says EXIT [7].",
        "citation_refs": [7],
        "sources": [{"mediaId": "m1", "filename": "hall.jpg", "kind": "image_description", "text": "A sign says EXIT."}],
    })
    assert result["citations"] == []
    assert "couldn't find enough relevant evidence" in result["answer"]


def test_validator_returns_only_cited_sources():
    result = validate_node({
        "answer": "A red car appears [1].",
        "citation_refs": [1, 3],
        "sources": [{"mediaId": "m1", "filename": "street.mp4", "kind": "video_frame", "text": "A red car."}],
    })
    assert len(result["citations"]) == 1
    assert result["citations"][0]["filename"] == "street.mp4"


def test_agent_can_request_clarification_without_evidence():
    result = finish_node({"action": "clarify", "clarification": "Which recording do you mean?"})
    assert result == {"answer": "Which recording do you mean?", "citations": []}


def test_planner_clarifies_ambiguous_follow_up_across_multiple_cited_files():
    from app.agents.graph import plan_node

    result = plan_node({
        "question": "Can you tell me about it?",
        "history": [{"role": "assistant", "content": "Here are the findings.", "citations": [
            {"mediaId": "image-1", "filename": "market.png"},
            {"mediaId": "image-2", "filename": "museum.png"},
        ]}],
    })
    assert result["action"] == "clarify"
    assert "Which file" in result["clarification"]


def test_planner_searches_selected_media_instead_of_marking_question_unknown(monkeypatch):
    from types import SimpleNamespace
    from app.agents import graph

    response = SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content='{"action":"unknown"}'))])
    monkeypatch.setattr(graph, "_llm", lambda: SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=lambda **_: response))))
    result = graph.plan_node({"question": "What time does it open?", "history": [], "media_ids": ["selected-image"]})
    assert result["action"] == "search"


def test_detailed_question_with_pronoun_is_not_forced_to_clarify(monkeypatch):
    from types import SimpleNamespace
    from app.agents import graph

    response = SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content='{"action":"search","search_query":"video stall voice opens"}'))])
    monkeypatch.setattr(graph, "_llm", lambda: SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=lambda **_: response))))
    result = graph.plan_node({
        "question": "In the video, what is on the stall and what time does the voice say it opens?",
        "history": [{"role": "assistant", "citations": [{"filename": "one.mp4"}, {"filename": "two.png"}] }],
        "media_ids": ["video-id", "image-id"],
    })
    assert result["action"] == "search"


def test_upload_requires_explicit_ai_consent(monkeypatch):
    from app import main

    monkeypatch.setattr(main, "ensure_indexes", lambda: None)
    with TestClient(main.app) as client:
        response = client.post(
            "/api/files",
            data={"workspace": "test"},
            files={"files": ("sample.png", b"not-an-image", "image/png")},
        )
    assert response.status_code == 400
    assert "Confirm" in response.json()["detail"]


def test_conversation_endpoint_returns_saved_messages(monkeypatch):
    from app import main
    from app.api.routes import chat

    saved = [{"role": "assistant", "content": "A red car [1].", "citations": []}]
    monkeypatch.setattr(main, "ensure_indexes", lambda: None)
    monkeypatch.setattr(chat.conversations, "find_one", lambda query: {"_id": "chat-1", "title": "Car", "mediaIds": ["media-1"], "messages": saved})
    with TestClient(main.app) as client:
        response = client.get("/api/conversations/chat-1", params={"workspace": "demo"})
    assert response.status_code == 200
    assert response.json()["messages"] == saved
    assert response.json()["mediaIds"] == ["media-1"]


def test_ask_rejects_media_not_associated_with_conversation(monkeypatch):
    from app import main
    from app.api.routes import chat

    called = []
    monkeypatch.setattr(main, "ensure_indexes", lambda: None)
    monkeypatch.setattr(chat.conversations, "find_one", lambda query: {"mediaIds": ["media-a", "media-b"]})
    monkeypatch.setattr(chat, "answer_question", lambda *args: called.append(args) or {"answer": "ok", "citations": []})
    with TestClient(main.app) as client:
        allowed = client.post("/api/ask", json={
            "workspace": "demo", "conversationId": "chat-1", "question": "What is shown?", "mediaIds": ["media-b"],
        })
        denied = client.post("/api/ask", json={
            "workspace": "demo", "conversationId": "chat-1", "question": "What is shown?", "mediaIds": ["other-media"],
        })
    assert allowed.status_code == 200
    assert called[0][-1] == ["media-b"]
    assert denied.status_code == 400
    assert len(called) == 1


def test_conversation_media_validation_returns_503_when_mongo_is_unavailable(monkeypatch):
    from app import main
    from app.api.routes import chat

    def mongo_down(*_args, **_kwargs):
        raise ServerSelectionTimeoutError("database unavailable")

    monkeypatch.setattr(main, "ensure_indexes", lambda: None)
    monkeypatch.setattr(chat.media, "count_documents", mongo_down)
    with TestClient(main.app) as client:
        response = client.post("/api/conversations", json={"workspace": "demo", "mediaIds": ["media-1"]})
    assert response.status_code == 503


def test_media_content_returns_503_when_mongo_is_unavailable(monkeypatch):
    from app import main
    from app.api.routes import media as media_routes

    def mongo_down(*_args, **_kwargs):
        raise ServerSelectionTimeoutError("database unavailable")

    monkeypatch.setattr(main, "ensure_indexes", lambda: None)
    monkeypatch.setattr(media_routes.media, "find_one", mongo_down)
    with TestClient(main.app) as client:
        response = client.get("/api/files/media-1/content", params={"workspace": "demo"})
    assert response.status_code == 503
