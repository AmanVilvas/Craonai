from pathlib import Path
from types import SimpleNamespace
import pytest

from app.media_processing import pipeline as processing


class FakeMediaClient:
    def __init__(self):
        self.chat = SimpleNamespace(completions=SimpleNamespace(create=self.describe))
        self.audio = SimpleNamespace(transcriptions=SimpleNamespace(create=self.transcribe))

    @staticmethod
    def describe(**_kwargs):
        return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content="A market stall with red apples."))])

    @staticmethod
    def transcribe(**_kwargs):
        segment = SimpleNamespace(text="The market opens at two PM.", start=0.4, end=1.8)
        return SimpleNamespace(segments=[segment], text=segment.text)


def test_image_processing_normalizes_for_vision(monkeypatch):
    monkeypatch.setattr(processing, "_client", FakeMediaClient)
    sample = Path(__file__).resolve().parents[2] / "samples" / "market_scene.png"
    rows = processing.process_image(sample)
    assert rows[0]["kind"] == "image_description"
    assert "red apples" in rows[0]["text"]
    assert rows[0]["start"] is None


def test_audio_transcript_keeps_segment_times(monkeypatch):
    monkeypatch.setattr(processing, "_gateway_transcribe", lambda _path: {
        "text": "The market opens at two PM.",
        "segments": [{"text": "The market opens at two PM.", "start": 0.4, "end": 1.8}],
    })
    sample = Path(__file__).resolve().parents[2] / "samples" / "market_audio.wav"
    rows = processing.process_audio(sample)
    assert rows[0]["text"] == "The market opens at two PM."
    assert rows[0]["start"] == 0.4
    assert rows[0]["end"] == 1.8


def test_audio_transcript_without_segments_has_no_inferred_timestamps(monkeypatch):
    monkeypatch.setattr(processing, "_gateway_transcribe", lambda _path: {
        "text": "The market opens at two PM.", "segments": [],
    })
    sample = Path(__file__).resolve().parents[2] / "samples" / "market_audio.wav"
    rows = processing.process_audio(sample)
    assert rows[0]["start"] is None
    assert rows[0]["end"] is None


def test_video_processing_extracts_frames_and_audio_timestamps(monkeypatch):
    monkeypatch.setattr(processing, "_client", FakeMediaClient)
    monkeypatch.setattr(processing, "_gateway_transcribe", lambda _path: {
        "text": "The market opens at two PM.",
        "segments": [{"text": "The market opens at two PM.", "start": 0.4, "end": 1.8}],
    })
    sample = Path(__file__).resolve().parents[2] / "samples" / "market_clip.mp4"
    rows = processing.process_video(sample)
    frame = next(row for row in rows if row["kind"] == "video_frame")
    assert frame["start"] == 0
    assert frame["end"] is None
    transcript = next(row for row in rows if row["kind"] == "transcript")
    assert transcript["start"] == 0.4
    assert transcript["end"] == 1.8


def test_video_transcription_provider_failure_is_not_silenced(monkeypatch):
    monkeypatch.setattr(processing, "_client", FakeMediaClient)
    monkeypatch.setattr(processing, "_gateway_transcribe", lambda _path: (_ for _ in ()).throw(RuntimeError("audio provider unavailable")))
    sample = Path(__file__).resolve().parents[2] / "samples" / "market_clip.mp4"
    with pytest.raises(RuntimeError, match="audio provider unavailable"):
        processing.process_video(sample)


def test_failed_media_job_removes_temporary_source(monkeypatch, tmp_path):
    from app.services import media as media_service

    source = tmp_path / "broken.png"
    source.write_bytes(b"invalid image")
    updates = []
    class FakeCollection:
        @staticmethod
        def update_one(query, update):
            updates.append(update["$set"])

    monkeypatch.setattr(media_service, "media", FakeCollection())
    monkeypatch.setattr(media_service, "process_media", lambda *_args: (_ for _ in ()).throw(ValueError("invalid image")))
    media_service.process_media_job("media-1", "workspace-1", source, "image", "broken.png")
    assert not source.exists()
    assert updates[0]["status"] == "error"
