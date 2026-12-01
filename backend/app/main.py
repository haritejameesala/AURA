import json
import logging
from typing import Any
import re
import importlib.util
import time
from threading import Thread
import httpx
from fastapi import FastAPI, HTTPException, UploadFile, File, Form
from fastapi.responses import StreamingResponse
from fastapi.middleware.cors import CORSMiddleware
from .config import settings
from .prompts import SYSTEM_PROMPT
from .schemas import ChatRequest, ChatResponse, SpeechPlan, SpeechRequest, MemoryCreateRequest, MemoryCreateRequest
from .memory import list_memories, add_memory, delete_memory, clear_memories

logging.basicConfig(level=logging.INFO)
log = logging.getLogger("aura")

app = FastAPI(title="AURA Companion API", version="0.1.0")


def _warm_neural_voice() -> None:
    if importlib.util.find_spec("kokoro") is None or importlib.util.find_spec("soundfile") is None:
        return
    try:
        from .voice import warm_voice
        warm_voice()
        log.info("Kokoro voice warmed and ready.")
    except Exception:
        log.exception("Kokoro warm-up failed; voice will initialize on first request.")


@app.on_event("startup")
async def start_voice_warmup():
    Thread(target=_warm_neural_voice, name="aura-voice-warmup", daemon=True).start()
app.add_middleware(
    CORSMiddleware,
    allow_origins=list(settings.allowed_origins),
    allow_credentials=True,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)

def classify_avatar_action(text: str) -> str | None:
    value = text.lower().strip()
    if re.search(r"(?<![a-z])(stop|freeze|cancel)(?![a-z]).*(dance|move|animation|gesture)", value) or re.search(r"(?<![a-z])(stop dancing|stop moving|stop animation)(?![a-z])", value):
        return "stop"
    if re.search(r"(?<![a-z])(jump|jumping|hop)(?![a-z])", value):
        return "jump"
    if re.search(r"(?<![a-z])(dance|dancing|groove|boogie)(?![a-z])", value):
        return "dance"
    if re.search(r"(?<![a-z])(wave|say hi|greet me)(?![a-z])", value):
        return "wave"
    if re.search(r"(?<![a-z])(celebrate|congratulate|yay)(?![a-z])", value):
        return "celebrate"
    if re.search(r"(?<![a-z])(nod|agree with me)(?![a-z])", value):
        return "nod"
    if re.search(r"(?<![a-z])(shake your head|shake head)(?![a-z])", value):
        return "shakeHead"
    if re.search(r"(?<![a-z])(point at|point to)(?![a-z])", value):
        return "point"
    return None

LANGUAGE_ALIASES = {
    "english": "English", "en": "English", "telugu": "Telugu", "తెలుగు": "Telugu", "te": "Telugu",
    "hindi": "Hindi", "हिंदी": "Hindi", "hi": "Hindi", "tamil": "Tamil", "தமிழ்": "Tamil", "ta": "Tamil",
    "kannada": "Kannada", "ಕನ್ನಡ": "Kannada", "kn": "Kannada", "malayalam": "Malayalam", "മലയാളം": "Malayalam", "ml": "Malayalam",
}


def resolve_language(requested: str, latest_user: str) -> str:
    """Resolve an explicit language switch before asking the LLM to answer."""
    value = (latest_user or "").strip().lower()
    patterns = [
        (r"(?:speak|talk|reply|answer|continue|switch)\s+(?:to|in)\s+(telugu|hindi|tamil|kannada|malayalam|english)", None),
        (r"(?:తెలుగులో|తెలుగు లో)", "Telugu"),
        (r"(?:हिंदी में|हिन्दी में)", "Hindi"),
        (r"(?:தமிழில்)", "Tamil"),
        (r"(?:ಕನ್ನಡದಲ್ಲಿ)", "Kannada"),
        (r"(?:മലയാളത്തിൽ)", "Malayalam"),
    ]
    for pattern, fixed in patterns:
        match = re.search(pattern, value, re.IGNORECASE)
        if match:
            candidate = fixed or match.group(1)
            return LANGUAGE_ALIASES.get(candidate.lower(), candidate.title())
    requested_value = (requested or "auto").strip()
    if requested_value.lower() == "auto":
        # Script-based detection provides a reliable speech-language hint for
        # common Indic scripts without an extra model call.
        script_ranges = (
            (0x0C00, 0x0C7F, "Telugu"),
            (0x0900, 0x097F, "Hindi"),
            (0x0B80, 0x0BFF, "Tamil"),
            (0x0C80, 0x0CFF, "Kannada"),
            (0x0D00, 0x0D7F, "Malayalam"),
        )
        for lower, upper, language in script_ranges:
            if any(lower <= ord(character) <= upper for character in latest_user):
                return language
        return "Auto"
    return LANGUAGE_ALIASES.get(requested_value.lower(), requested_value[:40].title())


def extract_json(raw: str) -> dict[str, Any]:
    text = raw.strip()
    if text.startswith("```"):
        text = text.split("\n", 1)[-1].rsplit("```", 1)[0].strip()
    start, end = text.find("{"), text.rfind("}")
    if start < 0 or end <= start:
        raise ValueError("The model did not return a JSON object")
    return json.loads(text[start:end + 1])

@app.get("/health")
async def health():
    try:
        async with httpx.AsyncClient(timeout=2.5) as client:
            response = await client.get(f"{settings.ollama_base_url}/api/tags")
            response.raise_for_status()
            models = [item.get("name", "") for item in response.json().get("models", [])]
        return {
            "status": "ok",
            "ollama": "connected",
            "model": settings.ollama_model,
            "model_available": any(
                name == settings.ollama_model or name.startswith(settings.ollama_model + ":")
                for name in models
            ),
            "neural_voice_available": importlib.util.find_spec("kokoro") is not None and importlib.util.find_spec("soundfile") is not None,
        }
    except (httpx.HTTPError, ValueError) as exc:
        return {"status": "degraded", "ollama": "unavailable", "detail": str(exc)}

@app.post("/api/chat", response_model=ChatResponse)
async def chat(payload: ChatRequest):
    recent = payload.messages[-24:]
    conversation = [{"role": item.role, "content": item.content} for item in recent]
    memories = list_memories(payload.session_id)
    latest_user = next((item.content for item in reversed(recent) if item.role == "user"), "")
    response_language = resolve_language(payload.language, latest_user)
    memory_context = "\nUser-approved memories (use only when relevant):\n" + "\n".join("- " + item["content"] for item in memories) if memories else ""
    language_instruction = (
        f"Respond in {response_language}." if response_language != "Auto"
        else f"Language mode is Auto. Reply in the language of the user's latest message; the default is {settings.language}."
    )
    system = (
        SYSTEM_PROMPT
        + f"\nPersonality direction: {payload.personality}.\n"
        + f"Response language: {language_instruction}\n"
        + memory_context
    )
    body = {
        "model": settings.ollama_model,
        "messages": [{"role": "system", "content": system}, *conversation],
        "stream": False,
        "format": "json",
        "options": {"temperature": 0.72, "top_p": 0.88, "num_ctx": 4096, "num_predict": 192},
        "keep_alive": "-1h",
    }
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(180.0, connect=5.0)) as client:
            response = await client.post(f"{settings.ollama_base_url}/api/chat", json=body)
            response.raise_for_status()
            raw = response.json().get("message", {}).get("content", "")
        parsed = extract_json(raw)
        reply = str(parsed.get("reply", "")).strip()
        if not reply:
            raise ValueError("Model returned an empty reply")
        try:
            plan = SpeechPlan.model_validate(parsed.get("plan", {}))
        except Exception:
            plan = SpeechPlan()

        # Resolve explicit avatar commands deterministically: compact local
        # models can miss an action even when their conversational reply is valid.
        action = classify_avatar_action(latest_user)
        if action:
            plan.gesture = action
        if action in {"jump", "dance", "celebrate"}:
            plan.emotion = "excited"
            plan.expression = "happy"
            if plan.delivery == "conversational":
                plan.delivery = "playful"
        elif action == "stop":
            plan.emotion = "neutral"
            plan.expression = "relaxed"
        log.info("Chat completed (%d chars; language=%s).", len(reply), response_language)
        return ChatResponse(reply=reply, plan=plan, model=settings.ollama_model, language=response_language)
    except httpx.ConnectError as exc:
        raise HTTPException(
            status_code=503,
            detail="Cannot reach Ollama. Start it with 'ollama serve' and verify the model is installed."
        ) from exc
    except httpx.HTTPStatusError as exc:
        # Preserve Ollama's diagnostic message in server logs; the client gets
        # a safe, concise error while local debugging retains the root cause.
        log.error(
            "Ollama returned HTTP %s: %s",
            exc.response.status_code,
            exc.response.text[:1000],
        )
        raise HTTPException(
            status_code=502,
            detail=f"Ollama returned HTTP {exc.response.status_code}. Check the backend log for details.",
        ) from exc
    except (httpx.TimeoutException, TimeoutError) as exc:
        raise HTTPException(status_code=504, detail="AURA's local model took too long to respond.") from exc
    except (ValueError, json.JSONDecodeError) as exc:
        log.exception("Could not parse Ollama response")
        raise HTTPException(status_code=502, detail="The local model returned an invalid response. Try again.") from exc

@app.get("/api/memory")
async def get_memory(session_id: str = "aura-browser-session", limit: int = 30):
    safe_limit = max(1, min(limit, 100))
    return {"memories": list_memories(session_id, safe_limit)}

@app.post("/api/memory")
async def create_memory(payload: MemoryCreateRequest):
    session_id = payload.session_id
    content = payload.content.strip()
    try:
        return {"memory": add_memory(session_id, content)}
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

@app.delete("/api/memory/{memory_id}")
async def remove_memory(memory_id: int, session_id: str = "aura-browser-session"):
    if not delete_memory(session_id, memory_id):
        raise HTTPException(status_code=404, detail="Memory not found.")
    return {"deleted": True}

@app.delete("/api/memory")
async def remove_all_memories(session_id: str = "aura-browser-session"):
    return {"deleted": clear_memories(session_id)}

@app.post("/api/transcribe")
async def transcribe_audio(audio: UploadFile = File(...), language: str = Form("en")):
    import tempfile
    from pathlib import Path
    suffix = Path(audio.filename or "recording.webm").suffix or ".webm"
    if suffix.lower() not in {".webm", ".wav", ".mp3", ".m4a", ".ogg", ".mp4"}:
        raise HTTPException(status_code=415, detail="Unsupported audio format.")
    content = await audio.read()
    if not content or len(content) > 20 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Audio must be between 1 byte and 20 MB.")
    temp_path = None
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as temp:
            temp.write(content)
            temp_path = temp.name
        from .speech_recognition import transcribe
        result = await __import__("starlette.concurrency", fromlist=["run_in_threadpool"]).run_in_threadpool(
            transcribe, temp_path, None if language == "auto" else language
        )
        return result
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        log.exception("Local transcription failed")
        raise HTTPException(status_code=502, detail="Local transcription failed. Check the audio and faster-whisper installation.") from exc
    finally:
        if temp_path:
            Path(temp_path).unlink(missing_ok=True)


@app.post("/api/speech")
async def speech(payload: SpeechRequest):
    """Generate a local neural voice WAV; the browser handles playback and lip-sync."""
    from fastapi import Response
    from starlette.concurrency import run_in_threadpool
    speed = {
        "gentle": 0.91,
        "empathetic": 0.92,
        "excited": 1.08,
        "playful": 1.04,
        "serious": 0.96,
        "conversational": 1.0,
    }[payload.delivery]
    try:
        from .voice import synthesize_wav
        audio = await run_in_threadpool(synthesize_wav, payload.text, payload.voice, speed)
        return Response(content=audio, media_type="audio/wav", headers={"Cache-Control": "no-store"})
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        log.exception("Neural speech synthesis failed")
        raise HTTPException(status_code=502, detail="Neural voice synthesis failed. Check the Kokoro installation and eSpeak NG.") from exc


@app.post("/api/speech/stream")
async def speech_stream(payload: SpeechRequest):
    """Stream Kokoro PCM chunks as NDJSON so playback can start early."""
    from .voice import iter_speech_frames
    speed = {
        "gentle": 0.94,
        "empathetic": 0.95,
        "excited": 1.08,
        "playful": 1.04,
        "serious": 0.98,
        "conversational": 1.0,
    }[payload.delivery]

    def frames():
        try:
            yield from iter_speech_frames(payload.text, payload.voice, speed)
        except Exception:
            log.exception("Streaming neural speech failed")
            yield (json.dumps({"type": "error", "message": "Kokoro streaming synthesis failed."}) + "\n").encode("utf-8")

    return StreamingResponse(
        frames(),
        media_type="application/x-ndjson",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("app.main:app", host=settings.host, port=settings.port, reload=True)


