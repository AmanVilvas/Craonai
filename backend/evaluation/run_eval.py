"""Small repeatable end-to-end accuracy, citation, and latency check."""

import json
import time
import uuid
from pathlib import Path

import httpx

API = "http://127.0.0.1:8000"
SAMPLES = Path(__file__).resolve().parents[2] / "samples"
CASES = Path(__file__).with_name("cases.json")


def main() -> int:
    workspace = f"eval-{uuid.uuid4()}"
    conversation_id = str(uuid.uuid4())
    cases = json.loads(CASES.read_text(encoding="utf-8"))
    sample_names = ["market_scene.png", "market_audio.wav", "market_clip.mp4"]
    with httpx.Client(timeout=300) as client:
        files = [("files", (name, (SAMPLES / name).open("rb"))) for name in sample_names]
        try:
            upload = client.post(f"{API}/api/files", data={"workspace": workspace, "ai_consent": "true"}, files=files)
        finally:
            for _, (_, stream) in files:
                stream.close()
        upload.raise_for_status()
        deadline = time.monotonic() + 240
        while time.monotonic() < deadline:
            response = client.get(f"{API}/api/files", params={"workspace": workspace})
            response.raise_for_status()
            media = response.json()["files"]
            if len(media) == len(sample_names) and all(item["status"] in {"ready", "error"} for item in media):
                break
            time.sleep(2)
        else:
            raise TimeoutError("Timed out while the sample files were processing")
        if any(item["status"] != "ready" for item in media):
            raise RuntimeError(f"At least one sample failed processing: {media}")

        media_ids = [item["id"] for item in media]
        conversation = client.post(f"{API}/api/conversations", json={
            "workspace": workspace,
            "mediaIds": media_ids,
        })
        conversation.raise_for_status()
        conversation_id = conversation.json()["id"]

        results = []
        for case in cases:
            started = time.perf_counter()
            response = client.post(f"{API}/api/ask", json={
                "workspace": workspace,
                "conversationId": conversation_id,
                "mediaIds": media_ids,
                "question": case["question"],
            })
            response.raise_for_status()
            elapsed_ms = round((time.perf_counter() - started) * 1000)
            data = response.json()
            answer = " ".join(data["answer"].lower().split())
            citations = data.get("citations", [])
            accurate = all(term.lower() in answer for term in case["expected_terms"])
            cited_expected_file = any(case["expected_file"] == citation["filename"] for citation in citations)
            timestamp_ok = not case["requires_timestamp"] or any(
                citation.get("start") is not None for citation in citations
            )
            results.append({
                "question": case["question"],
                "answer": data["answer"],
                "accuracy": accurate,
                "citation": bool(citations) and cited_expected_file and timestamp_ok,
                "latency_ms": elapsed_ms,
                "sources": [citation["filename"] for citation in citations],
            })

    summary = {
        "cases": len(results),
        "answer_accuracy": round(sum(row["accuracy"] for row in results) / len(results), 3),
        "citation_success": round(sum(row["citation"] for row in results) / len(results), 3),
        "average_latency_ms": round(sum(row["latency_ms"] for row in results) / len(results)),
        "results": results,
    }
    print(json.dumps(summary, indent=2))
    return 0 if all(row["accuracy"] and row["citation"] for row in results) else 1


if __name__ == "__main__":
    raise SystemExit(main())
