"""Optional local faster-whisper transcription; model loads only on first use."""
from __future__ import annotations
from functools import lru_cache
import os

@lru_cache(maxsize=1)
def _model():
    try:
        from faster_whisper import WhisperModel
    except ImportError as exc:
        raise RuntimeError("Local speech recognition is not installed. Install backend/requirements-stt.txt.") from exc
    name = os.getenv("AURA_STT_MODEL", "base")
    device = os.getenv("AURA_STT_DEVICE", "cpu")
    compute = os.getenv("AURA_STT_COMPUTE", "int8")
    return WhisperModel(name, device=device, compute_type=compute)

def transcribe(path: str, language: str | None = None) -> dict:
    model = _model()
    segments, info = model.transcribe(path, language=language, vad_filter=True, beam_size=1, best_of=1)
    text = " ".join(segment.text.strip() for segment in segments).strip()
    return {"text": text, "language": info.language, "language_probability": round(float(info.language_probability), 3)}
