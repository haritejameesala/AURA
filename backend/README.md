# AURA local AI backend

FastAPI bridge between the AURA browser client and a local Ollama model.

## Requirements
- Python 3.10+
- Ollama installed and running
- `qwen2.5:1.5b` pulled locally (lightweight default)

## Windows PowerShell setup
```powershell
cd D:\other_than_downloads\AURA
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r backend\requirements.txt
Copy-Item backend\.env.example backend\.env
ollama pull qwen2.5:1.5b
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

The chat endpoint returns a validated semantic speech plan (emotion, facial expression, gesture, delivery and optional non-verbal vocalization cues). Actual expressive neural TTS, streaming audio, interruption/barge-in, phoneme-level visemes and persistent memory are separate next integrations; the current browser client uses the browser's speech engine as a development fallback.
## Backend tests

From the repository root, with the virtual environment activated:

```powershell
$env:PYTHONPATH = "backend"
python -m unittest discover -s backend/tests -v
```

The action-intent tests cover dance, stop, wave, celebration and unrelated chat messages.

## Optional local neural voice (Kokoro)

The chat API works without the neural voice package. To enable local neural speech, install the optional dependencies in the same virtual environment:

```powershell
pip install -r backend\requirements-voice.txt
```

Kokoro's phonemizer requires the eSpeak NG runtime on Windows. Install eSpeak NG from its official Windows release and ensure its executable is available on PATH, then restart the backend. The browser automatically uses its speech-synthesis fallback if the neural endpoint is unavailable.

The default voice is Kokoro's `af_heart` English voice. Speech is returned as WAV audio; the browser analyses the actual playback envelope to drive AURA's mouth-open expression and speaking body motion. This is amplitude-driven lip movement, not yet phoneme-perfect viseme alignment.

Chat history is retained locally in this browser (last 40 messages) using localStorage. It is not uploaded as a permanent account memory.
