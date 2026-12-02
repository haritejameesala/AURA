# AURA — AI 3D Companion

AURA is a browser-based 3D companion built around a calibrated VRM avatar, natural motion, conversational intelligence and expressive voice.

## Current development

- **Avatar runtime:** React, Three.js, React Three Fiber and VRM.
- **Motion:** hand-authored Motion Engine clips, breathing and idle dynamics, conversation-aware gaze, listening nods and semantic gestures.
- **Facial behaviour:** emotion-driven VRM expressions blend smoothly over time instead of switching abruptly; blink animation remains independently layered.
- **Agent core:** Llama 3 planner, persistent profile-scoped task records, ordered execution plans, observed step outcomes and restart recovery; safe local memory retrieval is the first executable tool.
- **Conversation:** text chat, browser microphone input (Chrome SpeechRecognition where available), semantic emotion/expression/gesture plans and local chat-history persistence in browser storage.
- **Neural voice:** optional local Kokoro streaming TTS, browser speech fallback, audio-envelope-driven mouth movement and speaking-body motion.
- **Motion commands:** wave, nod, head shake, explain, point, celebrate, dance, jump and stop.
- **Known limitations:** the agent currently executes a small allowlist of local operations; web research, code execution, file edits and external services remain unavailable until their permission-scoped tools are connected. Phoneme-to-viseme timing is approximate; non-English neural TTS depends on system voices.

## Run locally (Windows PowerShell)

### 1. Ollama

Ollama normally runs as a Windows background service. Confirm the model is available:
```powershell
ollama list
ollama pull llama3:latest
ollama pull nomic-embed-text
```

Do not launch a second `ollama serve` if the service is already listening on port 11434.

### 2. Start the AURA API

From the repository root:
```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r backend\requirements.txt
if (!(Test-Path backend\.env)) { Copy-Item backend\.env.example backend\.env }
docker compose up -d aura-db
uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000 --reload
```

API health: http://127.0.0.1:8000/health

### 3. Start the frontend

```powershell
cd frontend
npm install
npm run dev
```

Open the Vite URL, normally http://localhost:5173.

## Configuration

Edit `backend/.env` to select a different local Ollama model, embedding model, PostgreSQL connection or API port. PostgreSQL data persists in the Docker volume `aura_postgres_data`. The browser client currently targets `http://127.0.0.1:8000`; set `VITE_API_BASE_URL` in `frontend/.env.local` if you run the API elsewhere.

## Project structure

- `frontend/` — avatar studio, motion engine and browser chat/voice interaction.
- `backend/` — FastAPI service, Ollama adapter, companion prompt and typed speech-plan schema.

See [backend setup notes](backend/README.md) for more detail.


## Agent tasks

In chat, start a persistent task with commands such as `AURA, work on my project roadmap` or `take care of researching these options`. AURA creates a task record, plans bounded steps, executes only supported local tools, stores observations and reports steps that need approval or additional integrations. Tasks are scoped to the browser profile and recover after backend restarts. See [agent task API and current limits](backend/README.md#persistent-agent-task-core).
