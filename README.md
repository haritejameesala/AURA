# AURA — AI 3D Companion

AURA is a browser-based 3D companion built around a calibrated VRM avatar, natural motion, conversational intelligence and expressive voice.

## Current development

- **Avatar runtime:** React, Three.js, React Three Fiber and VRM.
- **Motion:** hand-authored Motion Engine clips, breathing and idle dynamics, conversation-aware gaze, listening nods and semantic gestures.
- **Facial behaviour:** emotion-driven VRM expressions blend smoothly over time instead of switching abruptly; blink animation remains independently layered.
- **Local AI brain:** FastAPI backend connected to Ollama; local dialogue model `llama3:latest` with `nomic-embed-text` semantic memory embeddings.
- **Conversation:** text chat, browser microphone input (Chrome SpeechRecognition where available), semantic emotion/expression/gesture plans and local chat-history persistence in browser storage.
- **Neural voice:** optional local Kokoro streaming TTS, browser speech fallback, audio-envelope-driven mouth movement and speaking-body motion.
- **Motion commands:** wave, nod, head shake, explain, point, celebrate, dance, jump and stop.
- **Known limitations:** phoneme-to-viseme timing is approximate; vocal reactions use short browser-spoken phrases rather than generated non-verbal audio; non-English neural TTS depends on available system voices; memory is local to the backend session database.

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
