# AURA — AI 3D Companion

AURA is a browser-based 3D companion built around a calibrated VRM avatar, natural motion, conversational intelligence and expressive voice.

## Current development

- **Avatar runtime:** React, Three.js, React Three Fiber and VRM.
- **Motion:** hand-authored Motion Engine clips, idle dynamics, attention behaviour and semantic conversation gestures.
- **Local AI brain:** FastAPI backend connected to Ollama; default model `llama3.1:8b`.
- **Conversation:** text chat, browser microphone input (where supported), semantic emotion/expression/gesture plans and browser speech output fallback.
- **Not yet integrated:** neural expressive TTS, generated laughter/gasps/sighs, streaming audio, interruption/barge-in, phoneme-level lip sync and persistent memory. These are the next voice-engine milestones. Browser speech output is a temporary development fallback, not the final AURA voice.

## Run locally (Windows PowerShell)

### 1. Start Ollama

Install Ollama, then:
```powershell
ollama pull llama3.1:8b
ollama serve
```

### 2. Start the AURA API (second terminal)

From the repository root:
```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r backend\requirements.txt
Copy-Item backend\.env.example backend\.env
uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000 --reload
```

API health: http://127.0.0.1:8000/health

### 3. Start the frontend (third terminal)

```powershell
cd frontend
npm install
npm run dev
```

Open the Vite URL, normally http://localhost:5173.

## Configuration

Edit `backend/.env` to select a different local Ollama model or API port. The browser client currently targets `http://127.0.0.1:8000`; set `VITE_API_BASE_URL` in `frontend/.env.local` if you run the API elsewhere.

## Project structure

- `frontend/` — avatar studio, motion engine and browser chat/voice interaction.
- `backend/` — FastAPI service, Ollama adapter, companion prompt and typed speech-plan schema.

See [backend setup notes](backend/README.md) for more detail.
