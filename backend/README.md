# AURA local AI backend

FastAPI bridge between the AURA browser client and a local Ollama model.

## Requirements
- Python 3.10+
- Ollama installed and running
- `qwen2.5:1.5b` pulled locally (lightweight default)

## Windows PowerShell setup
```powershell
cd D:\other_than_downloads\AURA
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r backend\requirements.txt
if (!(Test-Path backend\.env)) { Copy-Item backend\.env.example backend\.env }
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

## Persistent companion memory

AURA stores only explicit remember requests in backend/aura_memory.sqlite3. Memories are scoped to the browser session ID and added to the local model's system context when relevant. Say remember that ... to save a fact and forget everything to clear this session's saved memories. The API also exposes GET/POST/DELETE /api/memory for memory management. This SQLite file is local application data; back it up separately if you want to preserve it across reinstalls.


## Emotional delivery and vocal reactions

The chat model returns a constrained speech plan with emotion, facial expression, gesture, delivery style, pause timing and at most one contextual vocal reaction. The browser schedules short laugh/chuckle/gasp/sigh reactions before, during or after the main response. These reactions currently use the browser's installed speech voice, while English dialogue uses Kokoro. This is a first-stage expressive delivery system, not a dedicated non-verbal laughter or breath-synthesis model.

The behaviour orchestrator also layers low-amplitude breathing, idle sway, transition settling, listening nods and emotion-dependent posture offsets on top of the existing motion engine. All offsets remain intentionally subtle and do not directly write to VRM bones.

## Companion memory

AURA stores explicit user-approved memories in the local SQLite database at `backend/aura_memory.sqlite3`. The browser creates a stable profile/session identifier in localStorage, so saved memories remain associated with that browser profile across reloads and backend restarts. Different browser profiles remain isolated.

Supported chat commands:
- `remember that I prefer concise answers` — save a user-approved detail.
- `what do you remember?` — list the saved details for this profile.
- `forget concise answers` — delete a matching saved detail.
- `forget everything` — clear saved memories for this profile.

The memory API validates input, limits content to 500 characters, and bounds list responses. Memories are injected into the local model's system context as user-approved facts and should be used only when relevant. They are not automatically inferred from every conversation. The database is local to this installation; it is not cloud-synced or encrypted by this feature. Clearing browser localStorage changes the profile identifier and can make its previous memories inaccessible from that browser, but does not erase the SQLite rows. To fully remove stored data, clear it through AURA's chat command or delete the local database while the backend is stopped.

Run backend tests from the repository root:
```powershell
.\.venv\Scripts\Activate.ps1
$env:PYTHONPATH = "backend"
python -m unittest discover -s backend\tests -v
```
