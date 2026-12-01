# AURA — AI 3D Companion

AURA is a browser-based 3D companion built around a calibrated VRM avatar, natural motion, conversational intelligence and expressive voice.

## Current development

- **Avatar runtime:** React, Three.js, React Three Fiber and VRM.
- **Motion:** hand-authored Motion Engine clips, idle dynamics, attention behaviour and semantic conversation gestures.
- **Local AI brain:** FastAPI backend connected to Ollama; lightweight default model `qwen2.5:1.5b`.
- **Conversation:** text chat, browser microphone input (Chrome SpeechRecognition where available), semantic emotion/expression/gesture plans and local chat-history persistence in browser storage.
- **Neural voice:** optional local Kokoro TTS endpoint, WAV playback, audio-envelope-driven mouth opening and speaking body motion; browser speech synthesis remains the automatic fallback.
- **Motion commands:** wave, nod, head shake, explain, point, celebrate, dance, jump and stop.
- **Still in development:** phoneme-accurate visemes, fully local streaming STT, generated natural-sounding laughter/gasps/sighs, true streaming TTS and cross-device long-term memory.

## Run locally (Windows PowerShell)

### 1. Ollama

Ollama normally runs as a Windows background service. Confirm the model is available:
```powershell
ollama list
ollama pull qwen2.5:1.5b
```

Do not launch a second `ollama serve` if the service is already listening on port 11434.

### 2. Start the AURA API

From the repository root:
```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r backend\requirements.txt
if (!(Test-Path backend\.env)) { Copy-Item backend\.env.example backend\.env }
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

Edit `backend/.env` to select a different local Ollama model or API port. The browser client currently targets `http://127.0.0.1:8000`; set `VITE_API_BASE_URL` in `frontend/.env.local` if you run the API elsewhere.

## Project structure

- `frontend/` — avatar studio, motion engine and browser chat/voice interaction.
- `backend/` — FastAPI service, Ollama adapter, companion prompt and typed speech-plan schema.

See [backend setup notes](backend/README.md) for more detail.
