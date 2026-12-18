"""Upload, list and (while it still exists) download media files."""

import mimetypes
import uuid
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse

from ...config import MAX_UPLOAD_MB, UPLOAD_DIR
from ...database.connection import media
from ...services.media import process_media_job, upload_path

router = APIRouter(prefix="/api/files", tags=["media"])

MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024
READ_CHUNK_BYTES = 1024 * 1024


def _public_media(doc: dict) -> dict:
    return {
        "id": doc["_id"],
        "filename": doc["filename"],
        "kind": doc["kind"],
        "status": doc["status"],
        "error": doc.get("error"),
        "originalAvailable": doc.get("originalAvailable", True),
    }


def _media_kind(upload: UploadFile, filename: str) -> str | None:
    mime = upload.content_type or mimetypes.guess_type(filename)[0] or ""
    for kind in ("image", "video", "audio"):
        if mime.startswith(f"{kind}/"):
            return kind
    return None


async def _save_upload(upload: UploadFile, path: Path, filename: str) -> None:
    # stream to disk in 1MB pieces so a big video never sits in memory
    size = 0
    with path.open("wb") as output:
        while chunk := await upload.read(READ_CHUNK_BYTES):
            size += len(chunk)
            if size > MAX_UPLOAD_BYTES:
                break
            output.write(chunk)
    if size > MAX_UPLOAD_BYTES:
        path.unlink(missing_ok=True)
        raise HTTPException(413, f"{filename} exceeds the {MAX_UPLOAD_MB} MB limit")


@router.post("")
async def upload_files(
    background: BackgroundTasks,
    workspace: str = Form(...),
    ai_consent: bool = Form(False),
    files: list[UploadFile] = File(...),
):
    if not ai_consent:
        raise HTTPException(400, "Confirm that media content may be sent to Vercel AI Gateway for analysis.")

    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    accepted = []
    for upload in files:
        filename = Path(upload.filename or "upload").name  # strips any "../" tricks
        kind = _media_kind(upload, filename)
        if kind is None:
            continue  # not image/video/audio, quietly skip it

        media_id = str(uuid.uuid4())
        path = upload_path(media_id, filename)
        await _save_upload(upload, path, filename)

        record = {
            "_id": media_id,
            "workspace": workspace,
            "filename": filename,
            "kind": kind,
            "status": "processing",
            "originalAvailable": True,
            "createdAt": datetime.now(timezone.utc),
        }
        try:
            media.insert_one(record)
        except Exception:
            path.unlink(missing_ok=True)  # dont leave a file nobody knows about
            raise

        # runs after the response is sent, the ui polls /api/files for the status
        background.add_task(process_media_job, media_id, workspace, path, kind, filename)
        accepted.append(_public_media(record))

    if not accepted:
        raise HTTPException(400, "Choose at least one supported image, video, or audio file.")
    return {"files": accepted}


@router.get("")
def list_files(workspace: str):
    rows = media.find({"workspace": workspace}).sort("createdAt", -1)
    return {"files": [_public_media(row) for row in rows]}


@router.get("/{media_id}/content")
def get_media_content(media_id: str, workspace: str):
    row = media.find_one({"_id": media_id, "workspace": workspace})
    if not row:
        raise HTTPException(404, "Media file not found")
    if not row.get("originalAvailable", True):
        raise HTTPException(410, "Original media was removed after successful processing. Evidence remains available.")

    path = upload_path(media_id, row["filename"])
    if not path.is_file():
        raise HTTPException(404, "Original media file is missing")
    media_type = mimetypes.guess_type(row["filename"])[0] or "application/octet-stream"
    return FileResponse(path, media_type=media_type, filename=row["filename"], content_disposition_type="inline")
