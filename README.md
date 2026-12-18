# Stillroom — ask questions about your photos, videos and audio

> Upload a picture, a video or a voice recording. Then ask things like *"what does the sign say?"* or *"when does the guy in the recording say the market opens?"* and get an answer **with proof** — a little `[1]` you can click that shows exactly which file, which moment and which text the answer came from.

This README is the full guidebook for the project. It starts super simple (like explaining to a 5 year old) and then goes deeper and deeper till we're talking about text indexes, cache keys and state machines. Read it top to bottom once and you should be able to understand, run, debug and extend every single part of the codebase.

---

## Table of contents

1. [The 5 year old version](#1-the-5-year-old-version)
2. [What the app actually does (feature list)](#2-what-the-app-actually-does)
3. [The big picture (architecture)](#3-the-big-picture-architecture)
4. [Tech stack and *why* each piece was picked](#4-tech-stack-and-why)
5. [Folder structure — every file explained](#5-folder-structure--every-file-explained)
6. [Core ideas you need to know first](#6-core-ideas-you-need-to-know-first)
7. [Journey 1: uploading a file](#7-journey-1-uploading-a-file)
8. [Journey 2: processing — turning media into text](#8-journey-2-processing--turning-media-into-text)
9. [Journey 3: asking a question](#9-journey-3-asking-a-question)
10. [The agent (LangGraph) in depth](#10-the-agent-langgraph-in-depth)
11. [Search / retrieval in depth](#11-search--retrieval-in-depth)
12. [Caching with Redis in depth](#12-caching-with-redis-in-depth)
13. [The database: every collection and field](#13-the-database-every-collection-and-field)
14. [API reference (every endpoint)](#14-api-reference)
15. [The frontend in depth](#15-the-frontend-in-depth)
16. [The MCP server](#16-the-mcp-server)
17. [Configuration (.env)](#17-configuration-env)
18. [Running it locally](#18-running-it-locally)
19. [Tests, smoke test and evaluation](#19-tests-smoke-test-and-evaluation)
20. [Error handling and what happens when things break](#20-error-handling-and-failure-modes)
21. [Privacy, consent and security](#21-privacy-consent-and-security)
22. [Design decisions and trade-offs](#22-design-decisions-and-trade-offs)
23. [Known limits](#23-known-limits)
24. [How to extend it (recipes)](#24-how-to-extend-it)
25. [Troubleshooting](#25-troubleshooting)
26. [Glossary](#26-glossary)

---

## 1. The 5 year old version

Imagine you have a big box of photos, videos and tape recordings. You want to ask a friend *"hey, what time does the market open?"* but your friend can't look at pictures or listen to tapes. Your friend can only **read**.

So we do 3 things:

1. **We write notes about everything in the box.**
   - For each photo, a robot that can "see" writes down what's in it: *"a sign that says OPEN AT 2 PM, a box of red apples"*.
   - For each recording, a robot that can "hear" writes down every sentence **and when it was said**: *"0.0s–5.3s: The farmers market opens at two PM"*.
   - For each video, we take a snapshot every 10 seconds and describe it, and we also write down what people say in it.
2. **We put all the notes in a filing cabinet** (that's MongoDB). The cabinet is smart: you can say "find notes about *market* and *open*" and it gives you the best ones.
3. **When you ask a question**, a helper (the "agent"):
   - thinks about what you mean,
   - grabs the best notes from the cabinet,
   - gives them to a robot that can write (the language model) and says *"answer ONLY using these notes, and say which note you used"*,
   - then double checks that the notes it pointed at are real. If the robot pointed at a note that doesn't exist, we throw the answer away and say "I don't know" instead of lying.

That's it. Everything else in this repo is just making those three things fast, safe, and nice to use.

One more thing: once the notes are written, **we throw away the original photo / video / tape**. We only keep the notes. That way we don't hold on to your private stuff longer then needed.

---

## 2. What the app actually does

| Feature | What it means |
|---|---|
| Upload images, videos, audio | Drag in `.png`, `.jpg`, `.mp4`, `.wav`, `.mp3`, anything with an `image/`, `video/` or `audio/` type. Up to 500 MB per file (configurable). |
| Consent gate | Nothing is uploaded unless you tick *"I agree to send selected media to Vercel AI Gateway"*. The server also refuses uploads without it (HTTP 400). |
| Background processing | The upload returns right away. Processing happens in the background; the UI polls every 3 seconds and shows `processing → ready` (or `error`). |
| Image understanding | A vision model describes the picture objectively (no guessing who people are). |
| Audio transcription | Speech to text, with **real** start/end times per sentence segment from the provider. |
| Video understanding | A frame every 10 s is described + the audio track is transcribed. |
| Multiple chats | Each chat has its own list of files it is allowed to look at. Chat A can't see files only added to chat B. |
| Grounded answers with citations | Every answer has `[1]`, `[2]` markers. Click one to see the exact stored evidence + timestamp. |
| Abstains when unsure | No valid evidence → *"I couldn't find enough relevant evidence…"*. It won't make stuff up. |
| Asks for clarification | *"Tell me about it"* after talking about 2 different files → *"Which file or detail do you mean?"* |
| Chat history persists | Conversations are saved in MongoDB, so refreshing the page or restarting the server keeps them. |
| Answer cache | Same question over the same files → served from Redis for 5 minutes (faster + cheaper). |
| Originals deleted | After successful processing the original file is deleted. Evidence stays. |
| MCP server | Other AI tools (any MCP client) can list your media, search evidence, and ask questions through the [Model Context Protocol](https://modelcontextprotocol.io). |

---

## 3. The big picture (architecture)

```
                           ┌──────────────────────────────────────────┐
   you, in the browser     │  FRONTEND  (Next.js 16 + React 19)        │  :3000
  ───────────────────────▶ │  page.tsx → useAssistant() hook           │
                           │  sidebar | chat | evidence panel          │
                           └───────────────┬──────────────────────────┘
                                           │  fetch() JSON / multipart
                                           ▼
                           ┌──────────────────────────────────────────┐
                           │  BACKEND API  (FastAPI, Python)           │  :8000
                           │                                          │
                           │  routes/media.py   routes/chat.py         │
                           │        │                 │                │
                           │        ▼                 ▼                │
                           │  services/media.py  services/chat.py ─────┼──▶ Redis  :6380
                           │  (background job)        │   (answer cache)│     (cache)
                           │        │                 ▼                │
                           │        ▼           agents/graph.py        │
                           │  media_processing/  (LangGraph agent)     │
                           │   pipeline.py            │                │
                           │        │                 ▼                │
                           │        │           services/retrieval.py ─┼──▶ MongoDB :27018
                           │        │                                  │   media / evidence /
                           │        └───── writes evidence ────────────┼──▶ conversations
                           └────────┬─────────────────┬───────────────┘
                                    │                 │
                     ffmpeg (bundled)│                 │ OpenAI-compatible HTTP
                    node transcribe.mjs                ▼
                                    │       ┌──────────────────────┐
                                    └──────▶│  Vercel AI Gateway    │ → gpt-4o-mini (vision + chat)
                                            │                       │ → whisper-1 (speech)
                                            └──────────────────────┘

                           ┌──────────────────────────────────────────┐
   other AI apps  ───────▶ │  MCP SERVER (FastMCP)  app/mcp_server.py  │  :8001/mcp
                           │  reuses the same agent + retrieval + db   │
                           └──────────────────────────────────────────┘
```

**Five running pieces:**

| Piece | Port | What it is |
|---|---|---|
| Frontend | 3000 | Next.js dev server, the UI |
| API | 8000 | FastAPI app (`uvicorn app.main:app`) |
| MCP server | 8001 | Same python code, exposed as MCP tools |
| MongoDB | 27018 (host) → 27017 (container) | stores files metadata, evidence, chats |
| Redis | 6380 (host) → 6379 (container) | short-lived answer cache |

The odd host ports (27018, 6380) are on purpose, so they don't clash with a Mongo or Redis you might already have installed on the default ports.

---

## 4. Tech stack and why

### Backend (Python)

| Library | Used for | Why this one |
|---|---|---|
| **FastAPI** | HTTP API | Tiny amount of code per endpoint, automatic docs at `/docs`, built-in `BackgroundTasks` so we can start processing *after* responding. |
| **uvicorn** | ASGI server that runs FastAPI | Standard choice. |
| **python-multipart** | Lets FastAPI read file uploads (`multipart/form-data`) | Required by FastAPI for `UploadFile`. |
| **pymongo** | MongoDB driver | Mongo stores JSON-ish docs, which fits "a bunch of evidence rows with optional timestamps" really well, and has a built-in full text search index. |
| **redis** | cache client | Redis is the simplest key/value store with automatic expiry (TTL). |
| **openai** | Calls the chat + vision models | The Vercel AI Gateway speaks the OpenAI API format, so the official OpenAI SDK works just by changing `base_url`. |
| **langgraph** | The agent as a state machine | Makes the "plan → retrieve → answer → validate" flow explicit, testable node by node, and easy to add steps to. |
| **fastmcp** | MCP server | Turn python functions into MCP tools with one decorator. |
| **imageio-ffmpeg** | Ships an ffmpeg binary | Nobody has to install ffmpeg by hand. We use it to cut frames and pull audio out of videos. |
| **Pillow** | Image resize / rotation fix | Shrinks big photos before sending (cheaper, faster) and fixes phone EXIF rotation. |
| **python-dotenv** | Loads `.env` | One shared config file for everything. |
| **pytest, httpx** | Tests | `TestClient` from FastAPI uses httpx under the hood. |

### Frontend (TypeScript)

| Library | Used for | Why |
|---|---|---|
| **Next.js 16** (App Router, Turbopack) | The web app | Fast dev server, file based routing, easy build. |
| **React 19** | UI | — |
| **Tailwind CSS 4** | Styling | Utility classes right in the JSX, no separate CSS files to hunt through. |
| **shadcn/ui on Base UI** (`components/ui/*`) | Buttons, checkbox, avatar… | Copy-pasted components you own and can edit, not a black box library. |
| **lucide-react** | Icons | — |
| **`ai` (Vercel AI SDK)** | **Only** used by `scripts/transcribe.mjs` | Its `experimental_transcribe` gives us clean segment timestamps from the gateway. That's why the Python backend shells out to Node for transcription. |
| **cn** | `cn()` class merge helper | drop-in replacement for clsx + tailwind-merge. |

### Infra

- **Docker Compose** runs MongoDB 7 and Redis 7 with health checks and named volumes (`mongo_data`, `redis_data`) so data survives container restarts.
- **PowerShell scripts** (`scripts/dev.ps1`, `scripts/stop.ps1`) start/stop everything on Windows.

---

## 5. Folder structure — every file explained

```
craonai/
├── .env.example              template for your .env (copy it, add the API key)
├── .gitignore
├── docker-compose.yml        MongoDB + Redis containers
├── README.md                 you are here
├── workflow-validation.md    log of the manual + automated validation runs (what was tested, what broke, what got fixed)
│
├── backend/
│   ├── requirements.txt
│   ├── app/
│   │   ├── config.py                 reads .env, all settings as constants
│   │   ├── main.py                   creates FastAPI app, CORS, routers, "mongo is down" handler
│   │   ├── mcp_server.py             MCP tools (list_media, search_media_evidence, ask_about_media)
│   │   │
│   │   ├── api/routes/
│   │   │   ├── media.py              POST/GET /api/files, GET /api/files/{id}/content
│   │   │   ├── chat.py               /api/conversations CRUD + POST /api/ask
│   │   │   └── health.py             GET /health
│   │   │
│   │   ├── services/                 "business logic", no HTTP stuff in here
│   │   │   ├── media.py              background job: process → save evidence → delete original
│   │   │   ├── chat.py               cache → agent → save messages
│   │   │   └── retrieval.py          search evidence (Mongo text search + fallback)
│   │   │
│   │   ├── media_processing/
│   │   │   └── pipeline.py           image / audio / video → evidence rows
│   │   │
│   │   ├── agents/
│   │   │   └── graph.py              the LangGraph agent (plan/retrieve/answer/validate/finish)
│   │   │
│   │   └── database/
│   │       └── connection.py         Mongo client, collections, indexes
│   │
│   ├── tests/                        fast unit tests, no real DB or AI needed
│   │   ├── test_agent.py             agent nodes + API routes
│   │   ├── test_processing.py        pipeline with fake AI clients
│   │   └── test_retrieval.py         search filters + fallback
│   │
│   └── evaluation/
│       ├── smoke_integration.py      real Mongo + Redis, fake AI. full upload→ask path
│       ├── run_eval.py               real everything. measures accuracy, citations, latency
│       └── cases.json                the questions + expected answers for run_eval
│
├── frontend/
│   ├── app/
│   │   ├── layout.tsx                <html>, font, page title
│   │   ├── page.tsx                  the one page: sidebar + chat + evidence
│   │   └── globals.css               tailwind + theme variables
│   ├── components/
│   │   ├── media-sidebar.tsx         left: chats list, upload, consent, file checkboxes
│   │   ├── chat-panel.tsx            middle: messages, citation chips, input box
│   │   ├── evidence-panel.tsx        right: the selected citation (text, time, player)
│   │   └── ui/                       shadcn primitives (button, badge, checkbox, …)
│   ├── hooks/
│   │   └── use-assistant.ts          ALL client state + actions live here
│   ├── lib/
│   │   ├── api.ts                    one function per backend endpoint
│   │   ├── types.ts                  MediaFile, Citation, ChatMessage, Conversation
│   │   ├── format.ts                 timestamp formatting, error message, plural helpers
│   │   └── utils.ts                  cn() re-export (shadcn expects it here)
│   ├── scripts/
│   │   └── transcribe.mjs            node helper the backend calls for speech-to-text
│   ├── next.config.ts                dev uses .next-dev/, build uses .next/
│   └── package.json
│
├── samples/                  test media used by tests and eval
│   ├── market_scene.png      a market sign "OPEN AT 2 PM" + "Fresh red apples"
│   ├── market_audio.wav      a voice saying when/where the market opens
│   └── market_clip.mp4       a short video of the same scene with the voice
│
└── scripts/
    ├── dev.ps1               start docker, install deps, launch api/web/mcp
    └── stop.ps1              stop api/web/mcp (leaves docker running)
```

**The layering rule** (this is the main thing that keeps the backend readable):

```
routes  →  services  →  agents / media_processing  →  database
(HTTP)     (logic)      (AI work)                     (storage)
```

Routes deal with HTTP stuff (parse input, status codes). Services do the actual work and don't know about HTTP. Nothing lower down imports from something higher up.

---

## 6. Core ideas you need to know first

These 6 words show up everywhere. Learn them and the code reads like a story.

### 6.1 Workspace
A random UUID created by the browser the first time you open the app and kept in `localStorage` (`media-workspace`). **Every** database row has a `workspace` field and **every** query filters by it. It's basically "your account", without a login.

> ⚠️ It is *not* a password. Anyone who knows your workspace id can read your stuff. Fine for a local app, not fine for the public internet. See [§21](#21-privacy-consent-and-security).

### 6.2 Media
One uploaded file. Has a `kind` (`image` / `video` / `audio`) and a `status` (`processing` → `ready` or `error`).

### 6.3 Evidence
A piece of text we extracted from a media file. One image → 1 evidence row. A 1 minute audio → maybe 10 rows (one per spoken segment). A video → one row per sampled frame + rows for its speech.

```json
{
  "workspace": "c1f…",
  "mediaId": "8a2…",
  "filename": "market_audio.wav",
  "kind": "transcript",           // or "image_description" or "video_frame"
  "text": "The farmers market opens at two PM.",
  "start": 0.0,                    // seconds, or null
  "end": 5.28                      // seconds, or null
}
```

**Evidence is the only thing the AI is allowed to use for answers.** That's what "grounded" means.

### 6.4 Conversation (chat)
Has `messages` and — importantly — `mediaIds`: the list of files this chat is *allowed* to search. You add files with the checkboxes in the sidebar.

### 6.5 Citation
When the AI answers, it says *"I used evidence #1 and #3"*. We turn those numbers into citation objects (file, kind, time, text) and send them with the answer. The UI shows them as clickable chips.

### 6.6 Grounding / abstaining
"Grounded" = every claim is backed by evidence we can show. If the model can't (or cites something that doesn't exist), we **abstain**: reply that we don't know. A wrong confident answer is way worse than "I don't know" for this kind of app.

---

## 7. Journey 1: uploading a file

Lets follow `market_scene.png` from your desktop into the database.

```
Browser                         API (routes/media.py)                 Disk / Mongo
───────                         ─────────────────────                 ────────────
tick consent ☑
click "Add media files"
pick market_scene.png
   │
   │ useAssistant.upload()
   │  - refuses if consent not ticked
   │ api.uploadMedia()
   │  FormData: workspace, ai_consent=true, files=[…]
   ├────────── POST /api/files ──────────▶
   │                                  ai_consent false? → 400
   │                                  for each file:
   │                                    name = Path(filename).name   (strips "../../")
   │                                    kind from MIME type          (skip if not image/video/audio)
   │                                    id = uuid4()
   │                                    stream to disk in 1 MB chunks ─────▶ data/uploads/<id>.png
   │                                      too big? delete + 413
   │                                    insert media row ──────────────────▶ media {status:"processing"}
   │                                    schedule background job
   │◀──────── 200 {files:[{id, status:"processing"}]} ──
   │
   │ adds id to pendingUploadIds   → sidebar shows "1 new file ready to assign"
   │                                   [Add to this chat] [Start new chat]
   │
   │ every 3s: GET /api/files ───────▶  (meanwhile the background job runs, see §8)
   │◀──────── status: "ready" ────────
```

Things worth noticing:

- **Streaming in chunks** (`_save_upload`): a 500 MB video is never fully loaded in RAM. We read 1 MB, write 1 MB, repeat, and count bytes as we go so we can stop the moment it's too large.
- **`Path(name).name`** removes any folder parts from the filename, so a malicious `../../etc/passwd` filename can't write outside the uploads folder. On disk the file is named by its UUID anyway, the original name is only stored in Mongo for display.
- **Unsupported files are silently skipped**, but if *nothing* was supported you get a 400.
- **Uploads are not auto-added to a chat.** That's on purpose: if you're in the middle of a chat about museum photos, a new upload shouldn't suddenly leak into it. You choose.
- **BackgroundTasks**: FastAPI runs `process_media_job` *after* sending the response, in a thread pool. That's why the response is instant even for a big video.

---

## 8. Journey 2: processing — turning media into text

File: `backend/app/services/media.py` (the job) and `backend/app/media_processing/pipeline.py` (the real work).

### 8.1 The job (services/media.py)

```
process_media_job(media_id, workspace, path, kind, filename)
  │
  ├─ rows = process_media(path, kind)          ← pipeline, may take a while
  ├─ drop rows with empty text
  ├─ no rows at all? → treat as error
  ├─ evidence.insert_many(rows)                ← save FIRST
  ├─ delete the original file                  ← only AFTER evidence is safe
  └─ media.status = "ready", originalAvailable = false
  
  on ANY exception:
  ├─ delete the original file (no retry flow, so dont keep junk)
  └─ media.status = "error", error = first 400 chars of the message
```

The order "save evidence → then delete original" matters. If we deleted first and the insert failed, you'd lose the file *and* have no evidence.

### 8.2 Images

```
open with Pillow
 → exif_transpose     (phone photos are often stored sideways + a "rotate me" flag; this applies it)
 → convert("RGB")     (drops transparency, JPEG can't do alpha)
 → thumbnail(2048)    (max 2048px on the longest side, keeps aspect ratio)
 → save as JPEG q=86
 → base64 → data:image/jpeg;base64,…
 → vision model: "Describe the visible, relevant details objectively. Do not guess identities…"
 → 1 evidence row: kind="image_description", start=None, end=None
```

Why shrink? Vision models downscale big images internally anyway; sending a 12 MP photo just costs more tokens and upload time for zero benefit.

### 8.3 Audio

```
file ≤ 24 MB ?
 ├─ yes → transcribe the whole file
 └─ no  → ffmpeg: mono, 16 kHz, 48 kbps mp3, cut into 480 s (8 min) chunks
          transcribe each chunk, add  chunk_index × 480  to its times
```

Why? The transcription API has a ~25 MB per-file limit. 16 kHz mono is what speech models use internally, so we lose nothing important, and 8 min of 48 kbps mp3 is ~2.9 MB, well under the limit.

**Transcription itself** happens in Node, not Python:

```
python  ──subprocess──▶  node frontend/scripts/transcribe.mjs <file>
                           uses the Vercel `ai` SDK:
                           transcribe({ model: gateway.transcriptionModel("openai/whisper-1"),
                                        timestampGranularities: ["segment"] })
                         ◀── stdout: {"text": "...", "segments":[{text,start,end},…]}
```

Each segment with text + start + end becomes an evidence row (`kind="transcript"`). If the provider returns **no** timed segments, we still keep the full text as one row but with `start=None, end=None`.

> **Important rule: we never invent timestamps.** An earlier version spread the text across the file duration to "guess" times. That got removed because a fake timestamp that looks real is worse then no timestamp. See `workflow-validation.md`.

### 8.4 Video

```
ffmpeg: fps=1/10, scale=768 wide, max 60 frames   → frame-0001.jpg, frame-0002.jpg …
for each frame i:
    vision model: "Briefly describe visible events, objects, and readable text…"
    evidence: kind="video_frame", start = i*10, end = None

ffmpeg: extract audio track → audio.mp3
    fails (no audio stream)? → fine, skip it
    worked? → process_audio(audio.mp3)  (same as §8.3)
             if transcription fails here → the WHOLE video fails (on purpose)
```

- A frame is a **single instant**, so it gets `start` but `end=None`. We don't pretend frame at 10s describes 10s–20s.
- 60 frames × 10 s = the first 10 minutes of video get visual coverage. Audio covers the whole thing.
- *"No audio track"* is normal and ok. *"Has audio but transcription broke"* is a real failure — silently dropping it would give you a video that looks "ready" but is missing half its content.

---

## 9. Journey 3: asking a question

```
Browser (useAssistant.ask)
  │ shows your message immediately (optimistic)
  ├──── POST /api/ask {workspace, conversationId, question, mediaIds} ───▶
  │
  │  routes/chat.py  ask()
  │   - workspace + question + conversationId required          → else 400
  │   - mediaIds must be list of strings                        → else 400
  │   - every mediaId must already be attached to this chat     → else 400
  │
  │  services/chat.py  answer_question()
  │   1. load conversation, take last 8 messages as history
  │   2. build cache key  (see §12)
  │   3. Redis hit?  → use it
  │      miss?       → ask_media()  = run the agent (§10)
  │   4. push user msg + assistant msg into conversation (keep last 80)
  │      first question also becomes the chat title (first 72 chars)
  │   5. store result in Redis for 300 s
  │
  ◀──── 200 {answer: "The sign says OPEN AT 2 PM [1].", citations:[{index:1, …}]} ──
  │
  │ adds assistant message, evidence panel auto-selects its first citation
```

If the request fails, the optimistic user message is removed again and the error is shown in red above the input.

---

## 10. The agent (LangGraph) in depth

File: `backend/app/agents/graph.py`

### 10.1 What is LangGraph, in one paragraph
LangGraph lets you write an AI workflow as a **graph**: boxes ("nodes") are plain Python functions, arrows ("edges") decide what runs next. All nodes share one dict called the **state**. A node reads the state and returns a *partial* dict; LangGraph merges it into the state. Conditional edges are functions that look at the state and return the name of the next node. You `compile()` it once and `invoke()` it with the starting state.

### 10.2 The graph

```
          ┌─────────┐
 START ──▶│  plan   │
          └────┬────┘
     action == "search"?
        yes │        │ no (clarify / unknown)
            ▼        │
      ┌──────────┐   │
      │ retrieve │   │
      └────┬─────┘   │
    found sources?   │
     yes │     │ no  │
         ▼     └─────┤
    ┌────────┐       ▼
    │ answer │   ┌────────┐
    └───┬────┘   │ finish │──▶ END
        ▼        └────────┘
   ┌──────────┐
   │ validate │──▶ END
   └──────────┘
```

### 10.3 The state

```python
class AgentState(TypedDict, total=False):
    workspace, media_ids, question, history     # inputs
    action, search_query, clarification         # set by plan
    sources                                     # set by retrieve
    answer, citation_refs                       # set by answer
    citations                                   # set by validate / finish
```

### 10.4 Node by node

**plan** — *"what should we do?"*
1. First a cheap rule **without** AI: is the question short (≤ 8 words), does it contain `it / that / the other one / which one`, and did recent answers cite **more than one** file? → return `clarify` with *"Which file or detail do you mean?…"*. We do this by hand because models love to just pick the most recent thing, which is a confident guess, not an answer.
2. Otherwise call the chat model in **JSON mode** with the planner prompt. It returns `{action, search_query, clarification}`.
   - `search_query` lets the model rewrite *"what about the second stall?"* into something searchable using history.
3. Safety nets:
   - bad JSON → `search` with the raw question
   - unknown action value → `search`
   - model said `unknown` (off-topic) **but the user selected files** → `search` anyway. The user clearly wants us to look in those files; if they really don't contain the answer, validate will abstain.

**retrieve** — `search_evidence(workspace, search_query, limit=10, media_ids)` (see §11).

**answer** — the important prompt. We number the sources `ref: 1..n` and send:

```
system:  Conversation history is for resolving references only; it is never evidence.
         Answer using only the supplied evidence … If the evidence does not support
         an answer, say that you don't know. Return JSON {answer, citations:[ints]} …
         Do not invent timestamps.
user:    Recent conversation: [...]
         Current question: ...
         Evidence: [{ref:1, filename, kind, text, start, end}, ...]
```

Then cleanup:
- keep only citation numbers that are integers between 1 and n
- if a cited number is missing from the answer text (model listed `[2]` in the array but forgot to write it), append ` [2]` at the end so the UI chips match the text.

**validate** — the anti-hallucination step.
- turn each ref into a full citation object using the **actual retrieved row** (so filename, times and text come from the DB, never from the model)
- refs outside the range are dropped
- **no valid citations OR empty answer → replace the whole answer with "I couldn't find enough relevant evidence…"**. An uncited answer is never shown.

**finish** — canned replies:
| action | reply |
|---|---|
| `clarify` | the clarification question |
| `unknown` | "I can answer questions about the images, videos, and audio in your library…" |
| search but nothing found | "I couldn't find evidence for that in the processed media…" |

### 10.5 Why temperature 0 and JSON mode?
- `temperature=0` → as deterministic as possible. Same evidence, same answer. Makes caching meaningful and tests stable.
- `response_format={"type": "json_object"}` → the model must reply with valid JSON, so we can read `answer` and `citations` reliably instead of regex-parsing free text.

### 10.6 History is not evidence
History (last 8 messages, with their citations) is passed so the model can understand *"what happens next?"*. But the prompt explicitly says history is **never** evidence. Otherwise an earlier (maybe wrong) answer could get repeated as fact without a source.

---

## 11. Search / retrieval in depth

File: `backend/app/services/retrieval.py`

### 11.1 Step 1 — turn the question into search terms
```
"What time does the market open?"
 → words:   what, time, does, the, market, open
 → drop ≤2 letters and stop words (what, does, the, …)
 → terms:   ["market", "open", "time"]
```
No terms left (e.g. *"what is that?"*) → return nothing.

### 11.2 Step 2 — scope it
```python
filter = {"workspace": workspace}
if media_ids is not None:
    filter["mediaId"] = {"$in": media_ids}
```
- `media_ids=None` → whole workspace (used by MCP when you don't pass ids)
- `media_ids=[]` → user selected nothing → return `[]` without even querying Mongo

This filter is what keeps chats isolated. It's applied in **both** search paths below (there's a test for exactly that).

### 11.3 Step 3a — Mongo full text search (normal path)
```python
evidence.find({**filter, "$text": {"$search": "market open time"}},
              {"score": {"$meta": "textScore"}})
        .sort(textScore).limit(10)
```
How a Mongo **text index** works, simply:
- When a row is inserted, Mongo splits `text` into words, lowercases them, removes English stop words and **stems** them (`opens`, `opening` → `open`). It stores word → list of rows, like the index at the back of a book.
- A `$text` search looks up each term in that index (super fast, doesn't scan every row) and ORs them together.
- `textScore` ranks rows: more matching terms, and matches in shorter texts, score higher. It's similar in spirit to TF-IDF.
- The index is compound `(workspace, text)` so the workspace filter is applied inside the index itself.

### 11.4 Step 3b — fallback keyword scan
If the text index doesn't exist yet (Mongo was down when the API started so `ensure_indexes()` was skipped) Mongo throws `OperationFailure`. Instead of breaking, we scan the scoped rows and score each by *how many times the terms appear*. Slower and dumber (no stemming), but it works.

### 11.5 Why not vector embeddings?
Keyword search was enough for this project's scale and it's: free, instant, explainable (you can see why a row matched), and needs no extra service. The LLM's `search_query` rewrite in the planner covers some of the "different words, same meaning" gap. See [§24](#24-how-to-extend-it) for how you'd add embeddings.

---

## 12. Caching with Redis in depth

File: `backend/app/services/chat.py`

### 12.1 Why cache at all
Every answer = 2 LLM calls (plan + answer), a few seconds and some money. Same question on the same files gives the same answer (temperature 0), so remember it for 5 minutes.

### 12.2 The cache key — the clever bit
```python
fingerprint = json.dumps([workspace, question, history_part, media_ids, media_versions])
key = "answer:" + sha256(fingerprint)
```

| Part | Why it's in the key |
|---|---|
| `workspace` | never share answers between users |
| `question` | obviously |
| `media_ids` | same question about different files = different answer |
| `media_versions` | each selected file's `updatedAt`. If a file is re-processed, the key changes, so you never get an answer based on old evidence |
| `history_part` | **only** if the question has follow-up words (`it, that, this, they, next, before, same, other one…`). Then history matters (*"what about it?"* means different things in different chats). Otherwise it's `[]`, so *"what does the sign say?"* can be a cache hit even from a brand new chat. |

SHA-256 just turns that long JSON into a short fixed-size key.

### 12.3 Redis is optional
Both read and write are wrapped in `try/except redis.RedisError`. Redis down = no cache, everything still works (validated: Redis stopped → still HTTP 200 with a grounded answer).

### 12.4 Note
The conversation is saved even on a cache hit, so your chat history is always complete.

---

## 13. The database: every collection and field

Database name: `media_assistant` (from `MONGO_DB`).

### `media`
| field | type | meaning |
|---|---|---|
| `_id` | string (uuid) | media id |
| `workspace` | string | owner |
| `filename` | string | original name, for display |
| `kind` | `image` \| `video` \| `audio` | from the MIME type |
| `status` | `processing` \| `ready` \| `error` | |
| `originalAvailable` | bool | true until the original is deleted |
| `evidenceCount` | int | set when ready |
| `error` | string | set when error (max 400 chars) |
| `createdAt` / `updatedAt` | datetime (UTC) | |

Index: `(workspace, createdAt desc)` → fast "list my files newest first".

### `evidence`
| field | type | meaning |
|---|---|---|
| `_id` | ObjectId | |
| `workspace`, `mediaId`, `filename` | string | where it came from |
| `kind` | `image_description` \| `video_frame` \| `transcript` | |
| `text` | string | the extracted text |
| `start`, `end` | float seconds \| null | |

Indexes: text index `(workspace, text)` named `workspace_evidence_text`, and `(mediaId)`.

### `conversations`
| field | type | meaning |
|---|---|---|
| `_id` | string (uuid) | |
| `workspace` | string | |
| `title` | string | "New chat" until the first question, max 72 chars |
| `mediaIds` | string[] | files this chat may search |
| `messages` | array | `{role, content, citations?, createdAt}`, capped to the last 80 with `$slice` |
| `createdAt` / `updatedAt` | datetime | |

Index: `(workspace, updatedAt desc)` → sidebar shows most recent chats first.

Indexes are created at API startup by `ensure_indexes()` (creating an index that already exists is a no-op in Mongo).

---

## 14. API reference

Base URL: `http://localhost:8000`. Interactive docs: **http://localhost:8000/docs**. All errors look like `{"detail": "message"}`.

### Health
| | |
|---|---|
| `GET /health` | `{"ok": true}` |

### Files
| Method & path | Body / query | Returns | Errors |
|---|---|---|---|
| `POST /api/files` | multipart: `workspace`, `ai_consent=true`, `files` (1+) | `{files: MediaFile[]}` all `processing` | 400 no consent / no supported file, 413 too big, 503 mongo down |
| `GET /api/files?workspace=` | | `{files: MediaFile[]}` newest first | 503 |
| `GET /api/files/{id}/content?workspace=` | | the original file (inline) | 404 unknown/missing, **410 original already deleted**, 503 |

`MediaFile = {id, filename, kind, status, error, originalAvailable}`

### Conversations
| Method & path | Body / query | Returns | Errors |
|---|---|---|---|
| `GET /api/conversations?workspace=` | | `{conversations: [...]}` (no messages) | 503 |
| `POST /api/conversations` | `{workspace, mediaIds?, title?}` | conversation with `messages: []` | 400 missing workspace / bad ids / ids from another workspace |
| `GET /api/conversations/{id}?workspace=` | | conversation with messages (empty one if id unknown) | 503 |
| `PATCH /api/conversations/{id}` | `{workspace, mediaIds?, title?}` | updated conversation | 400, 404 |

### Ask
`POST /api/ask`
```json
{ "workspace": "…", "conversationId": "…", "question": "What does the sign say?", "mediaIds": ["…"] }
```
`mediaIds` optional: omit = use all files attached to the chat. Sent ids must be a subset of the chat's `mediaIds`.

Response:
```json
{
  "answer": "The sign says OPEN AT 2 PM [1].",
  "citations": [
    { "index": 1, "mediaId": "…", "filename": "market_scene.png", "kind": "image_description",
      "start": null, "end": null, "text": "A wooden sign reading OPEN AT 2 PM …" }
  ]
}
```
Errors: 400 (validation / media not in chat), 503 (mongo down, or `AI_GATEWAY_API_KEY` missing).

Try it from PowerShell:
```powershell
Invoke-RestMethod http://localhost:8000/health
```

---

## 15. The frontend in depth

### 15.1 Shape of the UI
```
┌──────────────┬──────────────────────────────────┬──────────────┐
│ MediaSidebar │ ChatPanel                         │ EvidencePanel│
│              │                                   │ (xl screens) │
│ • New chat   │ title + context chips             │ file + [n]   │
│ • chats list │                                   │ player/image │
│ • Add media  │ messages + citation chips         │ timestamp    │
│ • consent ☐  │                                   │ evidence text│
│ • pending    │                                   │              │
│ • files ☑    │ [ ask anything…           ] (↑)   │              │
└──────────────┴──────────────────────────────────┴──────────────┘
```

### 15.2 State lives in ONE place: `hooks/use-assistant.ts`
Components don't fetch anything. They get data + callbacks as props. If you want to know "where does X change", the answer is always this file.

| state | meaning |
|---|---|
| `workspace` | uuid from localStorage |
| `conversations` | sidebar list |
| `conversationId`, `conversationTitle`, `conversationMediaIds`, `messages` | the open chat |
| `files` | the whole library (refreshed every 3 s) |
| `pendingUploadIds` | just uploaded, not yet put in any chat |
| `busy` | a request is running → disables buttons |
| `notice` | error text shown in red |
| `aiConsent` | the checkbox |

Key patterns used:
- **`runAction(fn, failMessage)`** — sets busy, clears the notice, runs `fn`, shows the error if it throws, unsets busy. Every user action uses it so they all behave the same.
- **Optimistic updates** — ticking a file checkbox updates the UI instantly, then PATCHes the server; if the server says no, it rolls back. Same for your question bubble in `ask`.
- **Polling** — files are processed on the server in the background, so the hook polls `GET /api/files` every 3 s. Simple and good enough (websockets would be overkill here).
- **Startup** — read/create workspace → load files + chats in parallel → reopen the last chat (id saved in localStorage) or the newest, or create one if there are none.
- **`cancelled` flag in the effect** — if the component unmounts mid-request, we don't set state on it.

### 15.3 `lib/api.ts`
One small function per endpoint. `request()` throws `new Error(body.detail)` on non-2xx so the UI can show the server's message as-is. `mediaContentUrl()` builds the URL the evidence panel uses for `<img>/<video>/<audio>`.

### 15.4 Evidence panel
- Picks the media file matching `citation.mediaId` to know its kind.
- If the original still exists, shows an image / video / audio player and **seeks to `citation.start`** automatically.
- Since originals are deleted after processing, normally it shows *"Original removed after processing"* plus the stored text + timestamp. That's expected, not a bug.
- Timestamps are shown as `HH:MM:SS.mmm` (from `lib/format.ts`).

### 15.5 Small but real gotcha
`useEffect` must not return a promise. An early version wrote the scroll effect as `useEffect(() => ref.current?.scrollIntoView(...))` which in some form returned a value and crashed React. It now uses a block body `{ ... }`. There's a comment about it in `chat-panel.tsx`.

### 15.6 `next.config.ts`
Dev server writes to `.next-dev/`, `next build` writes to `.next/`. So you can run a production build while the dev server is running without them stomping on each other.

---

## 16. The MCP server

File: `backend/app/mcp_server.py`. Runs at `http://127.0.0.1:8001/mcp` (HTTP transport).

**What's MCP?** The Model Context Protocol is a standard way for AI apps to call "tools" on a server. Here it means any MCP client can use your media library directly.

| Tool | Args | Does |
|---|---|---|
| `list_media` | `workspace` | list files + status |
| `search_media_evidence` | `workspace, query, limit=8, media_ids?` | raw evidence search (same function as the agent uses) |
| `ask_about_media` | `workspace, question, media_ids?` | full agent answer with citations (no chat history, no cache) |

You need your workspace id: open the browser devtools → Application → Local Storage → `media-workspace`.

It imports the exact same modules as the API, so there's no second copy of logic to keep in sync. It loads the root `.env` through `config.py`, so it works even when started on its own.

---

## 17. Configuration (.env)

Copy `.env.example` to `.env` in the **repo root** (`dev.ps1` does this for you). The backend, MCP server and transcribe script all read this same file.

| Variable | Default | What |
|---|---|---|
| `AI_GATEWAY_API_KEY` | *(empty)* | **Required** for processing and answering. Your Vercel AI Gateway key. (`VERCEL_OIDC_TOKEN` also works.) |
| `AI_GATEWAY_BASE_URL` | `https://ai-gateway.vercel.sh/v1` | OpenAI-compatible endpoint |
| `AI_GATEWAY_CHAT_MODEL` | `openai/gpt-4o-mini` | planner + answer |
| `AI_GATEWAY_VISION_MODEL` | `openai/gpt-4o-mini` | image + frame descriptions |
| `AI_GATEWAY_TRANSCRIPTION_MODEL` | `openai/whisper-1` | speech to text (read by `transcribe.mjs`) |
| `MONGO_URL` | `mongodb://localhost:27018` | |
| `MONGO_DB` | `media_assistant` | |
| `REDIS_URL` | `redis://localhost:6380/0` | |
| `UPLOAD_DIR` | `./data/uploads` (relative to where the API runs, i.e. `backend/`) | temp storage for originals. `.env.example` sets `../data/uploads` = repo root `data/uploads` |
| `MAX_UPLOAD_MB` | `500` | per file |
| `NEXT_PUBLIC_API_URL` | `http://localhost:8000` | frontend → API (set in the frontend env if you change the API port) |

Never commit `.env` (it's in `.gitignore`).

---

## 18. Running it locally

### What you need
- Windows + PowerShell (scripts are PowerShell; the code itself runs anywhere)
- Docker Desktop
- Python 3.12+
- Node.js 20+
- a Vercel AI Gateway API key

### The easy way
```powershell
.\scripts\dev.ps1
```
What it does, step by step:
1. finds `docker` (also checks the default Docker Desktop install path), starts Docker Desktop if needed and waits up to ~2 min for it
2. creates `.env` from `.env.example` if missing
3. creates `backend\.venv` if missing and `pip install -r backend\requirements.txt`
4. `npm install` in `frontend` if `node_modules\next` is missing
5. `docker compose up -d --wait mongo redis` (waits for health checks)
6. fails early if ports 3000 / 8000 / 8001 are taken
7. starts API, web and MCP hidden in the background, logs to `.logs\*.log`
8. waits for each port, saves the PID in `.run\<name>.pid`
9. prints the URLs and warns if `AI_GATEWAY_API_KEY` is empty

Then open **http://localhost:3000**.

Stop:
```powershell
.\scripts\stop.ps1
```
It only kills a PID if that process' command line still looks like ours (so a reused PID never kills some other program). Mongo and Redis keep running; stop them with:
```powershell
docker compose down
```

### The manual way (any OS)
```bash
docker compose up -d --wait mongo redis

cd backend
python -m venv .venv
.venv/Scripts/activate          # mac/linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --port 8000 --env-file ../.env
# optional, another terminal:  python -m app.mcp_server

cd ../frontend
npm install
npm run dev
```

### First run checklist
1. tick the consent box
2. add `samples/market_scene.png`
3. wait for **ready**, click *Add to this chat*
4. ask *"What does the sign say?"*
5. click the `[1]` chip → evidence panel shows the description

### A 2 minute demo
Upload all three files in `samples/` with consent, add them to one chat, ask something visual (*"what does the sign say?"*) and something spoken (*"according to the recording, where is the market?"*), click the citations to show text + timestamps, then ask something thats NOT in the media (*"what are the names of the people?"*) to show it abstains. The sample files in the repo are never touched (only the uploaded copies get deleted), so you can repeat this forever.

> Side note: `npx vercel@latest ai-gateway setup` configures gateway access for local coding agents, but the app itself only needs `AI_GATEWAY_API_KEY` in `.env`.

---

## 19. Tests, smoke test and evaluation

Three levels, from fast & fake to slow & real:

### 19.1 Unit tests (`backend/tests`) — no Docker, no API key
```powershell
cd backend; .\.venv\Scripts\python -m pytest -q
```
21 tests. They swap the real AI clients and Mongo collections for fakes using `monkeypatch`. What they lock down:
- validator drops made-up citation numbers and abstains
- planner asks for clarification on ambiguous follow-ups, and searches selected media instead of saying "unknown"
- upload is refused without consent
- `/api/ask` rejects media not attached to the chat
- Mongo down → 503 (not a crash)
- image is normalized, audio keeps real segment times, **no invented timestamps** when segments are missing
- video frames have `end=None`, video transcription failures are not swallowed
- failed jobs delete their temp file
- retrieval applies the media filter in both the text search and the fallback, and doesn't query at all for an empty selection

### 19.2 Integration smoke (`evaluation/smoke_integration.py`) — real Mongo + Redis, fake AI
```powershell
cd backend; .\.venv\Scripts\python -m evaluation.smoke_integration
```
Uploads all 3 samples through the real API, checks they become ready, creates a chat, asks a question, checks the citation **exactly matches a row in Mongo**, checks history has 2 messages, then cleans up everything it created.

### 19.3 Live evaluation (`evaluation/run_eval.py`) — real everything
Needs the API running and a real key.
```powershell
cd backend; .\.venv\Scripts\python -m evaluation.run_eval
```
For each case in `cases.json` it measures:
- **accuracy**: all `expected_terms` appear in the answer
- **citation success**: there are citations, one of them is `expected_file`, and if `requires_timestamp` at least one has a `start`
- **latency** in ms

Prints a JSON summary, exits 1 if any case failed. Add your own cases to `cases.json`.

### 19.4 Frontend
```powershell
cd frontend; npm run build
```
Compiles + type checks everything.

---

## 20. Error handling and failure modes

| What breaks | What you see | Where it's handled |
|---|---|---|
| MongoDB stopped | HTTP 503 *"MongoDB is not available…"* on any route that needs it. API still starts. | one global exception handler in `main.py` (`ServerSelectionTimeoutError` → 503). Mongo client timeout is 2.5 s so it fails fast. |
| Mongo down at startup | indexes not created; search uses the fallback scan | `lifespan()` in `main.py`, `OperationFailure` fallback in retrieval |
| Redis stopped | nothing visible, just no cache | try/except in `services/chat.py` |
| No API key | upload → file goes to `error`; ask → 503 with "Set AI_GATEWAY_API_KEY…" | `_client()` / `_llm()` raise `RuntimeError` |
| Corrupt / fake image | file status `error`, temp file deleted | `process_media_job` except branch |
| Video with no audio | fine, frames only | `process_video` ignores the failed extraction |
| Video audio fails to transcribe | file status `error` | intentional, not swallowed |
| Model returns broken JSON | planner → search; answer → abstain | `_ask_for_json` returns `{}` |
| Model cites `[7]` when there are 3 sources | dropped; if nothing valid remains → abstain | `answer_node` + `validate_node` |
| File too large | 413, partial file deleted | `_save_upload` |
| Insert to Mongo fails after saving file | file deleted, error re-raised | `upload_files` |
| Port already in use | `dev.ps1` stops with a clear message | `dev.ps1` |

---

## 21. Privacy, consent and security

**What's good:**
- Media is only sent to the AI gateway after explicit consent, checked on **both** frontend and backend.
- Originals are deleted right after successful processing (and on failure too). Only extracted text is kept. The content endpoint returns 410 Gone after that.
- Filenames are sanitized; files are stored under random UUID names.
- Uploads are streamed with a hard size cap.
- Every query is scoped by workspace, and asks are scoped to the chat's files.
- Docker ports are bound to `127.0.0.1` only, so Mongo/Redis aren't reachable from your network.
- CORS only allows `localhost:3000` / `127.0.0.1:3000`.

**What's NOT done (read before deploying anywhere):**
- **No authentication.** The workspace id is a bearer secret in localStorage. Anyone with it has full access. This build is for local / single user use. To go multi-user you'd add real auth and derive the workspace from the logged-in user on the server, never trust it from the client.
- No rate limiting.
- Mongo / Redis have no passwords (fine on localhost only).
- Extracted text is stored unencrypted.

---

## 22. Design decisions and trade-offs

- **Text evidence instead of re-sending media every question.** Process once, ask many times. Answers are fast and cheap, and every answer can point to a specific stored row. Trade-off: if the description missed a detail, the agent can't "look again".
- **A deterministic clarify rule before the LLM.** Models are biased to answer. A tiny rule catches the most common ambiguous case reliably.
- **Validate after answering.** We never trust the model's citation list blindly; citation data is rebuilt from the DB rows.
- **Abstain over guess.** Uncited answers are replaced, period.
- **No fake timestamps.** `None` is honest; a guessed time looks authoritative.
- **Node helper for transcription.** The Vercel `ai` SDK gives segment timestamps cleanly through the gateway; worth one subprocess.
- **Keyword search not vectors.** Simpler, explainable, no extra infra. Good at this scale.
- **Polling not websockets.** 3 s polling is ~0 effort and plenty for a status badge.
- **FastAPI BackgroundTasks not a queue (Celery/RQ).** Fine for local use. Downside: if the API restarts mid-processing that file stays `processing` forever. A real queue would fix that.
- **Answer cache keyed on file versions.** Can never serve an answer built from evidence that has since changed.
- **Single global "mongo is down" handler** instead of try/except in every route. Less code, consistent message.

---

## 23. Known limits

- Video visuals cover the first 60 sampled frames (first ~10 minutes). Audio covers everything.
- A frame every 10 s can miss short events.
- If the API restarts during processing, the file is stuck at `processing` (no retry / resume).
- Timed speech evidence depends on the provider actually returning segments.
- `openai/whisper-1` is announced for deprecation on **2027-02-26** — pick and verify a replacement transcription model before then (just change `AI_GATEWAY_TRANSCRIPTION_MODEL`).
- Original preview in the evidence panel is basically never available, because originals are deleted after processing. That's by design.
- No auth (see §21).
- More details and the full validation history: [`workflow-validation.md`](workflow-validation.md).

---

## 24. How to extend it

**Add a new media type (say PDFs)**
1. `routes/media.py` → `_media_kind()`: map `application/pdf` to `"document"`.
2. `pipeline.py` → write `process_document(path)` returning evidence rows (`kind="document_page"`, maybe `start=page number`).
3. `process_media()` → add the branch.
4. frontend `lib/types.ts` → add `"document"` to `MediaFile["kind"]`, add an icon in the sidebar/evidence panel, update the `accept` attribute of the file input.
5. add a test in `tests/test_processing.py`.

**Swap in vector search**
Store an embedding with each evidence row, create a Mongo Atlas vector index (or use pgvector / Qdrant), and change only `search_evidence()`. Nothing else needs to know, that's the point of keeping retrieval in one function. A hybrid (keyword + vector, merged) usually works best.

**Add a node to the agent** (e.g. a "rerank" step)
Write `def rerank_node(state) -> dict: return {"sources": ...}`, `graph.add_node("rerank", rerank_node)`, and change the edge `retrieve → answer` to `retrieve → rerank → answer`.

**Change models**
Just edit the `AI_GATEWAY_*_MODEL` values in `.env`. Anything the gateway supports with the OpenAI chat format works.

**Process more frames**
Change `FRAME_EVERY_SECONDS` / `MAX_FRAMES` at the top of `pipeline.py`. More frames = better coverage, more cost.

**Make the cache last longer**
`CACHE_TTL_SECONDS` in `services/chat.py`.

---

## 25. Troubleshooting

| Problem | Fix |
|---|---|
| `dev.ps1`: "Docker CLI is missing" | install Docker Desktop |
| "Docker Desktop did not become ready" | open Docker Desktop yourself, wait till it says running, rerun |
| "Port 3000 is already in use" | run `.\scripts\stop.ps1`, or find the process with `Get-NetTCPConnection -LocalPort 3000` |
| UI says "MongoDB is not available" | `docker compose up -d mongo redis` |
| Files go straight to `error` | hover / check `error` in `GET /api/files`. Usually missing `AI_GATEWAY_API_KEY`, or `node` not on PATH (needed for transcription) |
| Audio/video error mentioning `transcribe.mjs` | run `npm install` in `frontend` (the script needs the `ai` package from there) |
| Answers always "couldn't find enough relevant evidence" | make sure the files are **ticked for this chat** and are `ready`. Try more specific words that would appear in a description |
| Evidence panel: "Original removed after processing" | expected, see §15.4 |
| Logs | `.logs\api.err.log`, `.logs\web.err.log`, `.logs\mcp.err.log` |
| Reset everything | `docker compose down -v` (deletes ALL mongo/redis data!), clear localStorage in the browser |

---

## 26. Glossary

| Word | Meaning |
|---|---|
| **Agent** | code that uses an LLM to decide steps, not just answer once |
| **ASGI** | the Python standard async web servers (uvicorn) use to talk to apps (FastAPI) |
| **Abstain** | refuse to answer when there's no evidence |
| **BackgroundTasks** | FastAPI feature: run a function after the response is sent |
| **Base64 / data URL** | encoding binary (an image) as text so it fits in JSON: `data:image/jpeg;base64,...` |
| **Citation** | pointer from an answer to the evidence row it used |
| **CORS** | browser rule; the API must say which websites may call it |
| **EXIF** | metadata inside photos, including "rotate me 90°" |
| **Evidence** | text extracted from media + where/when it came from |
| **ffmpeg** | the swiss army knife for audio/video |
| **Grounded** | every claim backed by shown evidence |
| **Hallucination** | the model confidently making something up |
| **JSON mode** | asking the model to only output valid JSON |
| **LangGraph** | library to build LLM workflows as graphs of nodes |
| **LLM** | large language model (gpt-4o-mini here) |
| **MCP** | Model Context Protocol, a standard for AI tools |
| **MIME type** | `image/png`, `audio/wav`… tells what kind a file is |
| **Optimistic update** | change the UI before the server confirms, undo if it fails |
| **Polling** | asking the server again and again on a timer |
| **Segment** | a chunk of a transcript with start/end time |
| **SHA-256** | hash function; turns any text into a fixed 64-char fingerprint |
| **Stemming** | reducing words to their root (`opening` → `open`) |
| **Stop words** | super common words ignored by search (`the`, `what`) |
| **Temperature** | randomness of the model; 0 = most deterministic |
| **Text index** | Mongo's word → documents lookup table for fast search |
| **TTL** | time to live; Redis deletes the key after it |
| **Workspace** | the random id that groups all your data |

---

Happy hacking. If something in here doesn't match the code, the code wins — and pls fix the README too 🙂
