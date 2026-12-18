"""Background job that runs after an upload: process the file, save evidence."""

from datetime import datetime, timezone
from pathlib import Path

from ..config import UPLOAD_DIR
from ..database.connection import evidence, media
from ..media_processing.pipeline import process_media


def upload_path(media_id: str, filename: str) -> Path:
    """Where the original file sits on disk while it waits to be processed."""
    return UPLOAD_DIR / f"{media_id}{Path(filename).suffix.lower()}"


def process_media_job(media_id: str, workspace: str, path: Path, kind: str, filename: str) -> None:
    try:
        chunks = process_media(path, kind)
        rows = [
            {"workspace": workspace, "mediaId": media_id, "filename": filename, **chunk}
            for chunk in chunks
            if chunk.get("text")
        ]
        if not rows:
            raise ValueError("No evidence was extracted from this file.")

        evidence.insert_many(rows)
        # evidence is saved, so the original isnt needed anymore. we dont keep user media around
        path.unlink(missing_ok=True)
        media.update_one({"_id": media_id}, {"$set": {
            "status": "ready",
            "evidenceCount": len(rows),
            "originalAvailable": False,
            "updatedAt": datetime.now(timezone.utc),
        }})
    except Exception as exc:
        # there is no retry button yet, so a broken file is just deleted
        path.unlink(missing_ok=True)
        media.update_one({"_id": media_id}, {"$set": {"status": "error", "error": str(exc)[:400]}})
