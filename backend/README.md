# AURA local AI backend

FastAPI agent runtime for AURA with a swappable LLM provider interface. Llama 3 (`llama3:latest`) remains the default dialogue model; Ollama embeddings power semantic memory.

## Requirements
- Python 3.10+
- Ollama installed and running
- `llama3:latest` and `nomic-embed-text` pulled locally

## Windows PowerShell setup
```powershell
cd D:\other_than_downloads\AURA
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r backend\requirements.txt
if (!(Test-Path backend\.env)) { Copy-Item backend\.env.example backend\.env }
docker compose up -d aura-db
ollama pull llama3:latest
ollama pull nomic-embed-text
```

Ollama normally runs as a background service on Windows. If it is not running, start it separately with `ollama serve`.

Start the API in another PowerShell terminal:
```powershell
cd D:\other_than_downloads\AURA
.\.venv\Scripts\Activate.ps1
uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000 --reload
```

Health: http://127.0.0.1:8000/health
API docs: http://127.0.0.1:8000/docs

The chat endpoint returns a validated semantic speech plan and a resolved response language. The chat UI supports Auto, English, Telugu, Hindi, Tamil, Kannada and Malayalam preferences, persisted in browser localStorage. Explicit requests such as 'talk in Telugu' switch the language for subsequent turns. Auto mode detects common Indic writing systems; romanized language detection remains model-led.

Kokoro is currently configured with its English pipeline. AURA routes non-English replies to the browser's system speech synthesis using the corresponding locale. Actual speech quality and availability depend on the voices installed in Windows/browser; this does not provide a dedicated Telugu neural voice. Local Whisper transcription is requested in Auto mode for multilingual input.

The optional Kokoro route synthesizes local WAV speech; the browser analyses playback amplitude for mouth-open and speaking-body motion. Browser speech synthesis remains the fallback.
## Backend tests

From the repository root, with the virtual environment activated:

```powershell
$env:PYTHONPATH = "backend"
python -m unittest discover -s backend/tests -v
```

The tests cover avatar action intent and explicit/automatic language selection, including Telugu and Hindi script detection.

## Optional local neural voice (Kokoro)

The chat API works without the neural voice package. To enable local neural speech, install the optional dependencies in the same virtual environment:

```powershell
python -m pip install -r backend\requirements-voice.txt
```

Kokoro's phonemizer requires the eSpeak NG runtime on Windows. Install eSpeak NG from its official Windows release and ensure its executable is available on PATH, then restart the backend. The browser automatically uses its speech-synthesis fallback if the neural endpoint is unavailable.

The default voice is Kokoro's `af_heart` English voice. Speech is returned as WAV audio; the browser analyses the actual playback envelope to drive AURA's mouth-open expression and speaking body motion. This is amplitude-driven lip movement, not yet phoneme-perfect viseme alignment.

Chat history is retained locally in this browser (last 40 messages) using localStorage. It is not uploaded as a permanent account memory.

## Low-latency streaming speech

AURA's browser client uses POST /api/speech/stream for Kokoro output. The endpoint emits newline-delimited JSON frames containing 24 kHz float32 PCM chunks. The client schedules each chunk through the Web Audio API as soon as it arrives, analyses the playback waveform for speaking animation, and can cancel queued audio when the user interrupts.

The original POST /api/speech WAV endpoint remains available for diagnostics and external clients. If streaming TTS fails before the first audio frame, the browser falls back to speech synthesis. If a stream fails after playback has started, AURA reports the stream error rather than speaking the same reply twice.


## Local offline speech recognition (optional)

Install the local transcription stack in the active environment:

```powershell
python -m pip install -r backend\requirements-stt.txt
```

The first transcription downloads the Whisper model. The default is the base model on CPU with int8 quantization to keep VRAM available for the avatar and Ollama. Configure in backend/.env:

```env
AURA_STT_MODEL=base
AURA_STT_DEVICE=cpu
AURA_STT_COMPUTE=int8
```

The microphone button records locally in the browser and posts the recording to /api/transcribe. Audio is transcribed on this machine; no cloud speech API is used. The browser speech recognition remains a fallback if local STT is not installed.

## Long-term agent memory (PostgreSQL + pgvector)

AURA uses PostgreSQL 16 with pgvector for durable, profile-scoped memory. Docker Compose stores data in the named \`aura_postgres_data\` volume. Start it with \`docker compose up -d aura-db\`; the default local connection is configured in \`backend/.env.example\` on port 5433. Do not remove the Docker volume if you want to retain memories.

The memory layer stores typed facts (identity, preference, profile, project and goal), importance scores, timestamps and 768-dimensional Ollama embeddings. The local \`nomic-embed-text\` model creates embeddings. Retrieval ranks relevant memories by cosine distance through pgvector/HNSW rather than injecting the entire memory history into every prompt. If PostgreSQL is not configured, the module retains a SQLite fallback for isolated development/tests; that fallback does not provide indexed vector search.

AURA automatically extracts high-confidence explicit statements such as a name, likes/dislikes, study area, projects and goals. It does not infer sensitive personal facts. Use \`remember that ...\`, \`what do you remember?\`, \`forget ...\` and \`forget everything\` for explicit memory management. Updated identity facts replace older identity entries. Memories remain local to this installation and are not cloud-synced or encrypted by this feature. Back up the Docker volume to preserve them.

## PostgreSQL operations

\`\`\`powershell
docker compose up -d aura-db
docker compose ps
docker compose logs aura-db
\`\`\`

If you change \`backend/.env\`, restart FastAPI. The API health response reports memory database status separately from Ollama.


## Agent runtime and model providers

The chat API uses an `LLMProvider` interface (`backend/app/llm_provider.py`). The current `OllamaProvider` is configured from `OLLAMA_BASE_URL`, `OLLAMA_MODEL` and `OLLAMA_EMBEDDING_MODEL`. The default dialogue model is `llama3:latest`; changing providers later does not require changing memory, chat schemas, voice or avatar code.

The agent runtime (`backend/app/agent_runtime.py`) routes clear avatar commands, memory commands, normal conversation and multi-step task requests. It exposes the local tool catalog at `GET /api/agent/tools`. Current local capabilities are memory search/save/forget and supported avatar actions. Requests that could send messages, make purchases, publish content, install software, or change external data are marked `confirmation_required`; no external action is executed by this runtime.

Multi-step requests are directed to structured planning responses. The chat response includes `agent_intent`, `agent_mode` and `requires_confirmation`; the frontend surfaces planning and confirmation states. This is a guarded local agent foundation, not yet a general-purpose autonomous computer-use agent.


## Persistent agent task core

AURA now exposes a durable task API backed by the same PostgreSQL database configured through `DATABASE_URL` (SQLite is used only when PostgreSQL is not configured). Tasks are scoped to the browser profile, retain the goal, ordered plan, per-step status, observations and final report, and are recovered to the queued state after an interrupted backend run.

Endpoints:
- `POST /api/agent/tasks` — create a task with `{"session_id":"...","goal":"..." }`.
- `GET /api/agent/tasks?session_id=...` — list recent tasks.
- `GET /api/agent/tasks/{task_id}?session_id=...` — inspect task state.
- `POST /api/agent/tasks/{task_id}/run?session_id=...` — plan and execute currently allowlisted local operations.

The first execution loop supports safe local memory retrieval. Steps that require tools not yet connected (web research, file editing, code execution, external messaging, purchases, etc.) remain in `waiting_approval`; AURA must not claim they were completed. This is a persistent agent foundation, not yet unrestricted autonomous computer use. Add new capabilities through explicit, permission-scoped tools rather than allowing model-generated arbitrary commands.


## Gesture sequence reliability and Ollama compatibility

Avatar gesture lists are parsed deterministically before the dialogue model is called. A request such as `shakeHead, point, nod, wave for 5 times in this sequence` is converted to a 20-action ordered sequence (the repetition count is capped at five). Follow-ups such as `do for 5 times` reuse the preceding sequence in the conversation. The browser queues each authored motion clip sequentially; it does not ask the LLM to infer animation names.

The embedding adapter first tries the current Ollama `POST /api/embed` route and falls back to the legacy `POST /api/embeddings` route on HTTP 404. Keep `OLLAMA_EMBEDDING_MODEL=nomic-embed-text` installed locally (`ollama pull nomic-embed-text`).

Malformed task-planner JSON no longer crashes the task endpoint. AURA preserves the task and marks the plan for review instead of pretending the steps ran. Live news is not yet connected; AURA now explicitly says so rather than inventing a "no news today" answer.
