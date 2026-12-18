# Multimedia workflow validation log

The first table is a historical snapshot from the initial validation pass. The dated follow-up below supersedes observations that changed later, particularly transcript timestamps, ambiguous routing, cache behavior, and current UI verification. Validation used isolated workspaces and bundled/generated samples; API keys were checked for presence only and never printed.

| # | Check | Result |
|---:|---|---|
| 1 | Gateway configuration: API key, base URL and image/chat/transcription model IDs | Pass; values configured in root `.env`; secret value not emitted |
| 2 | Direct image analysis request through configured Vercel AI Gateway | Pass; model read the farmers market sign (“OPEN AT 2 PM”) and the “Fresh red apples” label |
| 3 | Initial automated integration smoke (Mongo/Redis + deterministic model stubs) | Pass; image, video, audio upload, Mongo evidence, citation and conversation assertions passed |
| 4 | Initial UI image/chat run | Failed once: React reported a Promise returned from the chat scroll effect and crashed the page. Changed the effect to a block body; retest passed |
| 5 | Human approval / AI consent | Pass; unchecked frontend upload displayed the consent notice; direct POST without consent returned HTTP 400. Checked UI consent allowed media processing |
| 6 | Actual frontend image flow | Pass; uploaded image, asked about sign text, received answer and visible `[1] market_scene.png` citation |
| 7 | Mongo citation provenance | Pass; each tested citation’s `mediaId`, filename, kind, text and timestamps matched a Mongo evidence document exactly |
| 8 | Multi-image question | Pass; asked about the market opening time and museum room number; answer cited both `market_scene.png` and `museum-exhibit.png` |
| 9 | Video / FFmpeg | Pass; actual upload processed; Mongo has a video frame at 0–10s and a transcript from extracted audio at 0–8s |
| 10 | Audio / transcription (initial run) | Pass for transcription content; the earlier implementation filled missing provider segment times using media duration. That inferred-time behavior was removed in the follow-up. See the current timestamp verification below. |
| 11 | Cross-modal question | Pass; actual frontend answer used market video, audio and museum image citations together |
| 12 | Insufficient evidence | Pass; unsupported named-people question returned the grounded abstention with no citations |
| 13 | Clarification | Pass; ambiguous standalone question (“Which one should I focus on?”) returned a clarification request with no citations |
| 14 | Redis cache | Pass; observed `answer:*` entries with positive TTL (6 entries, sample TTL 291s before restart; 1 entry, TTL 183s after later live requests) |
| 15 | Conversation persistence across API restart | Pass; API history endpoint returned 14 saved messages after restart, and the frontend restored them after load |
| 16 | MCP server tools | Pass; discovered and called `list_media`, `search_media_evidence`, and real-model `ask_about_media`; ask returned a valid Mongo citation. Fixed standalone MCP env loading from root `.env` after its first ask failed for missing key |
| 17 | Original cleanup | Pass; after code fix, fresh image/audio/video uploads reached ready, had `originalAvailable=false`, and their source paths were absent. The content endpoint returned HTTP 410 while evidence remained. Earlier test originals created before the fix were removed from the isolated workspace; Mongo evidence was retained |
| 18 | Automated tests | Initial run: 7 passed, 2 failed (stale conversation test patch target; video test expected transcript without stubbing transcription). Corrected the test fixtures; final `pytest -q`: 10 passed |
| 19 | Services | Pass; frontend HTTP 200, API health `{"ok":true}`, Mongo and Redis Docker containers running |

## Fixes made during validation

- Remove a successfully processed original only after evidence insertion succeeds; preserve it when processing fails.
- Store and expose `originalAvailable`; return HTTP 410 for removed content while keeping supporting evidence.
- Update frontend consent and evidence preview copy for deleted originals.
- Fix the chat scroll effect that crashed the UI.
- Load the shared root `.env` for standalone MCP processes.
- An interim duration-based transcript timestamp fallback was later removed. Current code keeps transcript text and stores null times when the provider supplies no timed segments.
- Update two stale tests and add a regression test for transcript duration fallback.

## Earlier limits observed (superseded where noted below)

- The embedded transcription model did not return word/segment-level boundaries for the short sample; the app records the transcript’s full-file interval instead.
- A vague follow-up in an existing conversation was answered from conversation context rather than clarified. The standalone ambiguous request does ask for clarification as intended.
- Original media preview is intentionally unavailable after successful processing; the evidence text and timestamps remain available.

## Follow-up validation (2026-12-18)

The earlier timestamp fallback and conversation behavior were rechecked against the current code. Tests below ran against local services with isolated `validation-*` workspaces and bundled sample files; uploaded copies were deleted by the normal processing pipeline. No API key values were printed.

| Check | Result |
|---|---|
| Backend regression suite after conversation scoping, timestamp changes, and planner fixes | Pass: `pytest -q`, 16 passed |
| Frontend build and TypeScript | Pass: `npm run build` compiled and type checked |
| Current frontend HTTP response | Pass: `http://127.0.0.1:3000` returned HTTP 200. Browser UI automation was unavailable in this chat, so the changed conversation UI was not re-driven interactively in this follow-up. |
| Current API health and local services | Pass: API returned `{"ok":true}`; frontend, API, MCP, MongoDB, and Redis were listening after restart |
| Conversation-specific image Q&A | Pass: uploaded `market_scene.png`, asked about sign text, got a grounded answer and citation; both conversation messages persisted |
| Multi-image question | Pass: asked for market opening time and museum exhibit room; answer included both facts and both citations matched exact Mongo evidence rows |
| Conversation scope enforcement | Pass: asking with an unassociated media ID returned HTTP 400 |
| Citation source | Pass: citation `mediaId`, filename, kind, text, and interval were looked up as an exact Mongo evidence record; Redis held live `answer:*` keys with positive TTL |
| Redis cache hit | Pass after cache-key fix: identical standalone question over the same media IDs in two separate conversations produced one new `answer:*` key; second answer matched without creating a second key |
| Current audio timestamps | Pass: `market_audio.wav` yielded provider segments at 0.0–5.2800002s and 5.2800002–8.9600000s, saved in Mongo as `transcript` evidence. No duration-based timestamps are substituted if segments are absent. |
| Current video/FFmpeg | Pass: `market_clip.mp4` produced a sampled frame point at 0s (no fabricated end time) and two timed transcript records at 0–4.96s and 4.96–8.52s; uploaded original was removed |
| Cross-modal scoped question | Pass after planner fix: a question about the image roof color and recorded location returned image/video evidence citations, each matching Mongo. All three media types were selected in the conversation. The fixture's spoken content is duplicated in the video's audio, so this check does not prove a unique citation to the standalone audio file in a single response. |
| Insufficient evidence | Pass: empty media scope returned an abstention and zero citations |
| Ambiguous follow-up | Initial live test failed (planner chose search). Added deterministic clarification when a short pronoun reference follows citations from multiple files; current API returned a clarification with zero citations. |
| Selected-media routing | Initial live cross-modal test failed (planner chose `unknown` despite selected media). Updated routing to search selected scope; repeat returned a supported answer with Mongo-backed citations. |
| Upload consent | Pass: request without consent returned HTTP 400 before processing |
| Restart persistence | Pass: after stopping and restarting local API/web/MCP processes, conversation GET returned stored history; MongoDB and Redis stayed running |
| MCP server | Pass over HTTP MCP client: discovered `list_media`, `search_media_evidence`, `ask_about_media`; each was called and returned fixture media/evidence or a grounded Mongo citation |
| Startup/stop scripts | Pass: `dev.ps1` relaunched local services with Docker Mongo/Redis healthy. Fixed `stop.ps1` string matching to stop API, web, and MCP process IDs reliably. |
| Browser multimodal upload and chat | Pass: through the actual UI, consented upload of image, video, and audio reached ready; all three were explicitly added to one chat; question returned answer citations to stored video and audio evidence and opened the evidence viewer |
| Browser multiple-image context | Pass: added `museum-exhibit.png`, selected only it and `market_scene.png`, asked for market time and museum room; answer cited both selected images, not video/audio |
| Browser separate-chat isolation | Pass: created a second conversation with only `museum-exhibit.png`, asked for the market opening time, and received an abstention with no citation; first chat remained separately selectable |
| Browser conversation reload after backend restart | Pass: after restarting services and reloading the page, five conversations/media associations and saved messages were restored from MongoDB |
| Browser consent denial | Pass: with consent unchecked, choosing a file showed the consent notice and did not create another library item |
| Invalid/unsupported upload | Pass after cleanup fix: text file returned HTTP 400; malformed PNG upload moved to `error` and its temporary source file was absent |
| Redis outage | Pass: with Redis stopped, an actual image question returned HTTP 200 with a grounded answer and citation; Redis was then restarted healthy |
| MongoDB outage | Pass: with MongoDB stopped, `GET /api/files` returned HTTP 503 with the local database unavailable message; MongoDB was restarted healthy |
| Mongo outage route coverage | Pass: new unit tests verify conversation media validation and original-content lookup return HTTP 503 when MongoDB is unavailable |
| Deterministic integration smoke | Initial run failed because the smoke test did not create a conversation/media association. Fixed the test to create scoped context and assert the citation matches an exact evidence document; rerun passed |
| Live Gateway evaluation | Initial run exposed a broken relative URL in the evaluator and an over-eager ambiguity rule. Fixed both; repeat passed 4/4 expected answers and citations, mean question latency 4,193 ms |
| Final tests/build | Pass: `pytest -q` 21 passed; integration smoke passed; TypeScript and `npm run build` passed |

### Remaining work and limits

- A combined browser question with three selected modalities returned video and standalone audio citations; the image fact was answered from the visually analyzed video frame because the fixture repeats market details. A second two-image browser question cited both images. A fixture with unique facts in all three modalities would make a stronger one-answer, three-source test.
- Video frame citations now represent sampled instants (`start` set, `end` null). Transcript intervals come from provider segment timestamps; no missing segment times are inferred from media duration.
- User uploads are sent to Vercel AI Gateway after consent. Workspace IDs are not authenticated, so this local assignment build is not suitable for exposure as a multi-user service.
- Timed speech evidence depends on provider timestamps. The current default `openai/whisper-1` is announced for deprecation on 2027-02-26; select and verify a replacement before that date.
