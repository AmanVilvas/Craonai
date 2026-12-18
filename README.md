# Stillroom

Stillroom is a local multimedia assistant for asking questions across selected image, video, and audio files. It analyzes uploads through Vercel AI Gateway, keeps extracted evidence in MongoDB, uses Redis for answer caching, and returns citations that are mapped to stored evidence records. Conversations and their selected media are saved in MongoDB.

## Run locally

Requirements: Windows PowerShell, Node.js, Python 3.12+, Docker Desktop, and a Vercel AI Gateway API key.

1. Copy `.env.example` to `.env` if it does not exist and set `AI_GATEWAY_API_KEY`. Keep `.env` private; it is ignored by Git.
2. From the repository root, run:

   ```powershell
   .\scripts\dev.ps1
   ```

The script starts only MongoDB and Redis in Docker Compose. Next.js, FastAPI, and the MCP server run as local processes. Open `http://localhost:3000`; API docs are at `http://localhost:8000/docs`, and MCP is at `http://localhost:8001/mcp`. Stop the launched app processes with `.\scripts\stop.ps1` from the project root. MongoDB and Redis stay running.

## How a question is answered

1. Select local media and explicitly consent to sending its content to Vercel AI Gateway for analysis.
2. FastAPI temporarily stores each upload locally and runs image analysis, FFmpeg frame/audio extraction, or audio transcription.
3. Evidence text and provider timestamps are stored in MongoDB. Successful processing removes the uploaded original; evidence and timestamps remain available.
4. Add ready files to a conversation. Retrieval is scoped to that conversation's selected media IDs. LangGraph can clarify, search, or abstain when evidence is missing.
5. The agent proposes citation references, then the backend maps accepted references to MongoDB evidence records. The model cannot create the returned citation objects or timestamps.

## Project structure

```text
backend/app/
  api/routes/          FastAPI health, media, and conversation/chat endpoints
  agents/              LangGraph planning, retrieval, grounding, and citation validation
  database/            MongoDB client, collections, and indexes
  media_processing/    Image, video-frame, and timestamped transcription pipelines
  services/            Upload processing, evidence retrieval, and conversation/cache logic
  mcp_server.py        External MCP tools for listing, searching, and asking
frontend/
  app/                 Next.js app shell and global styles
  components/          Media sidebar, reusable chat and evidence UI, shadcn/ui primitives
  hooks/               Assistant workspace and conversation state
  lib/                 API client and shared types
scripts/               Local app start/stop scripts
```

## AI Gateway

The app uses the OpenAI-compatible Vercel AI Gateway endpoint for chat and vision calls. Audio transcription uses the Vercel AI SDK Gateway provider so timestamp granularities can be requested. Defaults are in `.env.example`; override the model IDs and gateway URL in `.env` as needed. `npx vercel@latest ai-gateway setup` configures Gateway access for supported local coding agents; the app runtime separately needs `AI_GATEWAY_API_KEY`.

## Checks and demo

```powershell
Set-Location backend
.\.venv\Scripts\python.exe -m pytest -q
.\.venv\Scripts\python.exe -m evaluation.smoke_integration
.\.venv\Scripts\python.exe -m evaluation.run_eval
```

For a short demo: upload bundled `samples/market_scene.png`, `samples/market_clip.mp4`, and `samples/market_audio.wav` with consent; add the ready files to one chat; ask a question about visible details and a spoken detail; open the citations to show the evidence and timestamps; then try a question absent from the media to show abstention. Successful uploads are deleted after processing, so the sample files in the repository can be reused.

## Local security and current limits

- Uploads are sent to the configured Gateway only after explicit upload consent. Do not use sensitive media unless its transmission to that provider is permitted.
- This assignment build is a local demo, not a multi-user deployment: it has no account authentication, and workspace IDs are client supplied. Do not expose the API or database ports to an untrusted network.
- Originals are deliberately deleted after evidence is stored, so the evidence viewer can show cited text and times but cannot reopen the original media.
- Timed transcript citations depend on provider segment timestamps. If the provider returns text without segments, the app keeps the transcript but leaves its times unavailable rather than inventing boundaries.
- The configured transcription default is `openai/whisper-1`; verify provider availability and migrate the model before its announced deprecation.
- Redis is an answer cache, not the durable conversation store. Conversations and evidence are in MongoDB.

See [workflow-validation.md](workflow-validation.md) for the dated test record and remaining gaps.
