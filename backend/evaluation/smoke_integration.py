"""Exercise the local upload -> processing -> Mongo evidence -> LangGraph -> history path.

Uses real MongoDB/Redis and bundled sample media, with fake model responses so it
can run without an AI Gateway key. For model accuracy and latency, use run_eval.py.
"""

import json
import uuid
from pathlib import Path
from types import SimpleNamespace

from fastapi.testclient import TestClient

from app import main
from app.agents import graph as agent
from app.media_processing import pipeline as processing
from app.database.connection import conversations, evidence, media
from app.services.media import upload_path

SAMPLES = Path(__file__).resolve().parents[2] / "samples"


class FakeProcessingClient:
    chat = SimpleNamespace(completions=SimpleNamespace(create=lambda **_: SimpleNamespace(
        choices=[SimpleNamespace(message=SimpleNamespace(content="A farmers market sign reads OPEN AT 2 PM."))]
    )))
    audio = SimpleNamespace(transcriptions=SimpleNamespace(create=lambda **_: SimpleNamespace(
        text="The farmers market opens at two PM beside the old railway station.",
        segments=[SimpleNamespace(text="The farmers market opens at two PM beside the old railway station.", start=0.5, end=2.0)],
    )))


class FakeAgentClient:
    class _Completions:
        def create(self, **kwargs):
            system = kwargs["messages"][0]["content"]
            content = (
                {"action": "search", "search_query": "farmers market open two pm"}
                if "You route questions" in system
                else self._answer(kwargs["messages"][1]["content"])
            )
            return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps(content)))])

        @staticmethod
        def _answer(prompt):
            context = json.loads(prompt.split("Evidence: ", 1)[1])
            transcript = next((item for item in context if item["kind"] == "transcript"), context[0])
            ref = transcript["ref"]
            return {"answer": f"The farmers market opens at 2 PM [{ref}].", "citations": [ref]}

    def __init__(self):
        self.chat = SimpleNamespace(completions=self._Completions())


def main_smoke() -> None:
    workspace = f"integration-{uuid.uuid4()}"
    conversation_id = str(uuid.uuid4())
    monkeypatch_transcribe = processing._gateway_transcribe
    monkeypatch_processing_client = processing._client
    monkeypatch_agent = agent._llm
    processing._client = FakeProcessingClient
    processing._gateway_transcribe = lambda _path: {
        "text": "The farmers market opens at two PM beside the old railway station.",
        "segments": [{"text": "The farmers market opens at two PM beside the old railway station.", "start": 0.5, "end": 2.0}],
    }
    agent._llm = FakeAgentClient
    names = ["market_scene.png", "market_audio.wav", "market_clip.mp4"]
    with TestClient(main.app) as client:
        try:
            uploads = [("files", (name, (SAMPLES / name).open("rb"), {
                "market_scene.png": "image/png", "market_audio.wav": "audio/wav", "market_clip.mp4": "video/mp4",
            }[name])) for name in names]
            try:
                response = client.post("/api/files", data={"workspace": workspace, "ai_consent": "true"}, files=uploads)
            finally:
                for _, (_, stream, _) in uploads:
                    stream.close()
            response.raise_for_status()
            files = response.json()["files"]
            assert len(files) == 3 and all(row["status"] == "processing" for row in files)
            stored = client.get("/api/files", params={"workspace": workspace})
            stored.raise_for_status()
            ready_files = stored.json()["files"]
            assert all(row["status"] == "ready" for row in ready_files)
            assert evidence.count_documents({"workspace": workspace}) >= 3

            conversation = client.post("/api/conversations", json={
                "workspace": workspace,
                "mediaIds": [row["id"] for row in ready_files],
            })
            conversation.raise_for_status()
            conversation_id = conversation.json()["id"]

            answer = client.post("/api/ask", json={
                "workspace": workspace,
                "conversationId": conversation_id,
                "mediaIds": [row["id"] for row in ready_files],
                "question": "What time does the market open?",
            })
            answer.raise_for_status()
            result = answer.json()
            assert "2 PM" in result["answer"] and result["citations"]
            assert result["citations"][0]["start"] is not None
            citation = result["citations"][0]
            assert evidence.find_one({
                "workspace": workspace,
                "mediaId": citation["mediaId"],
                "filename": citation["filename"],
                "kind": citation["kind"],
                "text": citation["text"],
                "start": citation["start"],
                "end": citation["end"],
            }) is not None
            history = client.get(f"/api/conversations/{conversation_id}", params={"workspace": workspace})
            history.raise_for_status()
            assert len(history.json()["messages"]) == 2
            print("Integration smoke passed: 3 uploads processed, timestamped evidence cited, conversation persisted.")
        finally:
            docs = list(media.find({"workspace": workspace}, {"_id": 1, "filename": 1}))
            for row in docs:
                upload_path(row["_id"], row["filename"]).unlink(missing_ok=True)
            evidence.delete_many({"workspace": workspace})
            conversations.delete_many({"workspace": workspace})
            media.delete_many({"workspace": workspace})
            processing._gateway_transcribe = monkeypatch_transcribe
            processing._client = monkeypatch_processing_client
            agent._llm = monkeypatch_agent


if __name__ == "__main__":
    main_smoke()
