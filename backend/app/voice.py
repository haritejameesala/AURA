"""Lazy-loaded local Kokoro neural TTS.

The base AURA API remains usable without these optional packages. Install
backend/requirements-voice.txt and the eSpeak NG runtime to enable this route.
"""
from __future__ import annotations

from functools import lru_cache
from io import BytesIO
from threading import Lock
import logging


log = logging.getLogger("aura.voice")

_pipeline_lock = Lock()
_inference_lock = Lock()


@lru_cache(maxsize=1)
def _load_pipeline():
    try:
        from kokoro import KPipeline
    except ImportError as exc:
        raise RuntimeError(
            "Neural voice is not installed. Install backend/requirements-voice.txt."
        ) from exc
    with _pipeline_lock:
        return KPipeline(lang_code="a")


def warm_voice() -> None:
    """Load Kokoro and run a short inference before the first user reply."""
    pipeline = _load_pipeline()
    with _inference_lock:
        for _, _, audio in pipeline("Hello.", voice="af_heart", speed=1.0):
            if audio is not None:
                break


@lru_cache(maxsize=64)
def synthesize_wav(text: str, voice: str = "af_heart", speed: float = 1.0) -> bytes:
    """Synthesize English speech into a WAV byte buffer at Kokoro's 24 kHz rate."""
    try:
        import numpy as np
        import soundfile as sf
    except ImportError as exc:
        raise RuntimeError("Install backend/requirements-voice.txt to enable neural speech.") from exc
    pipeline = _load_pipeline()
    chunks: list[np.ndarray] = []
    with _inference_lock:
        for _, _, audio in pipeline(text, voice=voice, speed=speed):
            if audio is not None:
                chunk = audio.detach().cpu().numpy() if hasattr(audio, "detach") else np.asarray(audio)
                chunks.append(np.asarray(chunk, dtype=np.float32).reshape(-1))
    if not chunks:
        raise RuntimeError("The voice engine produced no audio.")
    samples = np.concatenate(chunks)
    output = BytesIO()
    sf.write(output, samples, 24000, format="WAV", subtype="PCM_16")
    return output.getvalue()
