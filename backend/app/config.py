"""All the settings live here, read once from the root .env file.

The API, the MCP server and the eval scripts all import from this module so
they always agree on where mongo is, which models to use etc.
"""

import os
from pathlib import Path

from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parents[2]

# load the shared .env from the repo root, no matter which folder we started in
load_dotenv(PROJECT_ROOT / ".env")

# uploads
UPLOAD_DIR = Path(os.getenv("UPLOAD_DIR", "./data/uploads"))
MAX_UPLOAD_MB = int(os.getenv("MAX_UPLOAD_MB", "500"))

# databases
MONGO_URL = os.getenv("MONGO_URL", "mongodb://localhost:27018")
MONGO_DB = os.getenv("MONGO_DB", "media_assistant")
REDIS_URL = os.getenv("REDIS_URL", "redis://localhost:6380/0")

# websites allowed to call the api (comma separated). add your deployed frontend url here
CORS_ORIGINS = [
    origin.strip()
    for origin in os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",")
    if origin.strip()
]

# AI gateway (OpenAI compatible api)
AI_GATEWAY_API_KEY = os.getenv("AI_GATEWAY_API_KEY") or os.getenv("VERCEL_OIDC_TOKEN", "")
AI_GATEWAY_BASE_URL = os.getenv("AI_GATEWAY_BASE_URL", "https://ai-gateway.vercel.sh/v1")
CHAT_MODEL = os.getenv("AI_GATEWAY_CHAT_MODEL", "openai/gpt-4o-mini")
VISION_MODEL = os.getenv("AI_GATEWAY_VISION_MODEL", "openai/gpt-4o-mini")
# transcription runs in a node helper (frontend/scripts/transcribe.mjs) which
# reads AI_GATEWAY_TRANSCRIPTION_MODEL itself, so its not needed in python
