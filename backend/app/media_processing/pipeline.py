"""Turns an uploaded file into searchable text ("evidence").

Every process_* function returns a list of rows that look like:

    {"text": "...", "start": 1.2 | None, "end": 3.4 | None, "kind": "transcript"}

- images  -> one vision model description
- audio   -> transcript segments with real start/end times
- video   -> one description every 10 seconds + transcript of its audio track
"""

import base64
import io
import json
import subprocess
import tempfile
from pathlib import Path

import imageio_ffmpeg
from openai import OpenAI
from PIL import Image, ImageOps

from ..config import AI_GATEWAY_API_KEY, AI_GATEWAY_BASE_URL, PROJECT_ROOT, VISION_MODEL

IMAGE_MAX_SIDE = 2048
IMAGE_PROMPT = "Describe the visible, relevant details objectively. Do not guess identities or facts not visible."
FRAME_PROMPT = "Briefly describe visible events, objects, and readable text in this video frame."

# the transcription endpoint rejects files bigger than ~25MB, so big
# recordings are re-encoded and cut into 8 minute chunks first
MAX_TRANSCRIBE_BYTES = 24 * 1024 * 1024
AUDIO_CHUNK_SECONDS = 480

FRAME_EVERY_SECONDS = 10
MAX_FRAMES = 60

TRANSCRIBE_SCRIPT = PROJECT_ROOT / "frontend" / "scripts" / "transcribe.mjs"


def _client() -> OpenAI:
    if not AI_GATEWAY_API_KEY:
        raise RuntimeError("Add AI_GATEWAY_API_KEY to .env to process media.")
    return OpenAI(api_key=AI_GATEWAY_API_KEY, base_url=AI_GATEWAY_BASE_URL)


def _ffmpeg(*args: str, timeout: int = 300, check: bool = True) -> subprocess.CompletedProcess:
    # imageio-ffmpeg ships its own ffmpeg binary, so nobody has to install it
    command = [imageio_ffmpeg.get_ffmpeg_exe(), "-hide_banner", "-loglevel", "error", *args]
    return subprocess.run(command, check=check, timeout=timeout, capture_output=not check)


def _describe_jpeg(client: OpenAI, jpeg_bytes: bytes, prompt: str) -> str:
    encoded = base64.b64encode(jpeg_bytes).decode()
    response = client.chat.completions.create(
        model=VISION_MODEL,
        messages=[{"role": "user", "content": [
            {"type": "text", "text": prompt},
            {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{encoded}"}},
        ]}],
    )
    return response.choices[0].message.content or ""


# images

def _image_as_jpeg(path: Path) -> bytes:
    # fix phone rotation, drop alpha, shrink huge photos -> smaller + cheaper request
    with Image.open(path) as original:
        image = ImageOps.exif_transpose(original).convert("RGB")
        image.thumbnail((IMAGE_MAX_SIDE, IMAGE_MAX_SIDE), Image.Resampling.LANCZOS)
        buffer = io.BytesIO()
        image.save(buffer, format="JPEG", quality=86, optimize=True)
    return buffer.getvalue()


def process_image(path: Path) -> list[dict]:
    description = _describe_jpeg(_client(), _image_as_jpeg(path), IMAGE_PROMPT)
    return [{"text": description, "start": None, "end": None, "kind": "image_description"}]


# audio

def _gateway_transcribe(path: Path) -> dict:
    """Run the node helper and return {"text": ..., "segments": [...]}."""
    result = subprocess.run(
        ["node", str(TRANSCRIBE_SCRIPT), str(path)],
        cwd=TRANSCRIBE_SCRIPT.parents[1],  # frontend/, so node finds the "ai" package
        capture_output=True,
        text=True,
        check=True,
        timeout=600,
    )
    return json.loads(result.stdout)


def _transcribe_audio(path: Path, offset: float = 0.0) -> list[dict]:
    result = _gateway_transcribe(path)
    rows = []
    for segment in result.get("segments") or []:
        text = str(segment.get("text", "")).strip()
        start, end = segment.get("start"), segment.get("end")
        if not text or start is None or end is None:
            continue
        rows.append({"text": text, "start": offset + float(start), "end": offset + float(end), "kind": "transcript"})

    # no timed segments? keep the text anyway but dont make up timestamps
    full_text = result.get("text", "")
    if not rows and full_text:
        rows.append({"text": full_text, "start": None, "end": None, "kind": "transcript"})
    return rows


def process_audio(path: Path) -> list[dict]:
    if path.stat().st_size <= MAX_TRANSCRIBE_BYTES:
        return _transcribe_audio(path)

    rows = []
    with tempfile.TemporaryDirectory() as temp_dir:
        pattern = str(Path(temp_dir) / "audio-%03d.mp3")
        _ffmpeg(
            "-i", str(path), "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k",
            "-f", "segment", "-segment_time", str(AUDIO_CHUNK_SECONDS), "-reset_timestamps", "1", pattern,
            timeout=600,
        )
        for index, chunk in enumerate(sorted(Path(temp_dir).glob("audio-*.mp3"))):
            # each chunk starts at 0, so shift its times by where the chunk sits in the file
            rows.extend(_transcribe_audio(chunk, offset=index * AUDIO_CHUNK_SECONDS))
    return rows


# video

def process_video(path: Path) -> list[dict]:
    client = _client()
    rows = []
    with tempfile.TemporaryDirectory() as temp_dir:
        folder = Path(temp_dir)

        _ffmpeg(
            "-i", str(path), "-vf", f"fps=1/{FRAME_EVERY_SECONDS},scale=768:-1",
            "-frames:v", str(MAX_FRAMES), str(folder / "frame-%04d.jpg"),
        )
        for index, frame in enumerate(sorted(folder.glob("frame-*.jpg"))):
            description = _describe_jpeg(client, frame.read_bytes(), FRAME_PROMPT)
            # a frame is a single moment, so it gets a start but no end
            rows.append({"text": description, "start": float(index * FRAME_EVERY_SECONDS), "end": None, "kind": "video_frame"})

        # some videos have no sound at all, then ffmpeg fails and we just skip it
        audio_path = folder / "audio.mp3"
        extracted = _ffmpeg("-i", str(path), "-vn", "-ac", "1", "-ar", "16000", str(audio_path), check=False)
        if extracted.returncode == 0 and audio_path.exists() and audio_path.stat().st_size:
            # but if there IS audio and transcription breaks, let it fail loudly
            rows.extend(process_audio(audio_path))
    return rows


def process_media(path: Path, kind: str) -> list[dict]:
    if kind == "image":
        return process_image(path)
    if kind == "video":
        return process_video(path)
    return process_audio(path)
