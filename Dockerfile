# Backend image (API + MCP server code). Build it from the repo ROOT:
#   docker build -t media-assistant-api .
#
# Why the root and not backend/? Transcription runs frontend/scripts/transcribe.mjs
# through node, so the image needs a bit of the frontend folder too.

# stage 1: get the one node package the transcribe script needs
FROM node:22-slim AS node-deps
WORKDIR /app/frontend
RUN npm install --no-save --no-package-lock --ignore-scripts ai@^7.1.11


# stage 2: the real image (python + a node binary)
FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

# node binary + the "ai" package, ffmpeg comes with the imageio-ffmpeg pip package
COPY --from=node-deps /usr/local/bin/node /usr/local/bin/node
COPY --from=node-deps /app/frontend/node_modules ./frontend/node_modules
COPY frontend/scripts ./frontend/scripts

COPY backend/requirements.txt ./backend/requirements.txt
RUN pip install -r backend/requirements.txt

COPY backend/app ./backend/app

# uploads are temporary (deleted after processing) so a plain folder is enough
RUN useradd --create-home appuser \
    && mkdir -p /app/backend/data/uploads \
    && chown -R appuser /app/backend/data
USER appuser

WORKDIR /app/backend
ENV UPLOAD_DIR=./data/uploads

# hosts like Railway / Render give us the port in $PORT
EXPOSE 8000
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
