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
from .schemas import ChatRequest, ChatResponse, SpeechPlan, SpeechRequest, MemoryCreateRequest, AgentTaskRequest
from .memory import list_memories, add_memory, delete_memory, clear_memories, search_memories, database_status
from .agent_intents import classify_avatar_action, extract_memory_candidates, asks_user_name, asks_to_laugh, asks_serious_expression
from .llm_provider import provider
from .agent_runtime import agent_runtime
from .task_store import create_task, get_task, list_tasks, update_task, recover_interrupted_tasks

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
    try:
        recovered = recover_interrupted_tasks()
        if recovered:
            log.info("Recovered %d interrupted agent tasks.", recovered)
    except Exception:
        log.exception("Agent task recovery unavailable")
    Thread(target=_warm_neural_voice, name="aura-voice-warmup", daemon=True).start()
app.add_middleware(
    CORSMiddleware,
    allow_origins=list(settings.allowed_origins),
    allow_credentials=True,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)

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
    """Extract one JSON object from common local-model response wrappers."""
    text = re.sub(r"<think>.*?</think>", "", str(raw or ""), flags=re.IGNORECASE | re.DOTALL).strip()
    text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text, flags=re.IGNORECASE).strip()
    start = text.find("{")
    if start < 0:
        raise ValueError("The model did not return a JSON object")

    # Find the matching closing brace without being confused by braces in strings.
    depth = 0
    in_string = False
    escaped = False
    for index in range(start, len(text)):
        character = text[index]
        if in_string:
            if escaped:
                escaped = False
            elif character == "\\":
                escaped = True
            elif character == '"':
                in_string = False
            continue
        if character == '"':
            in_string = True
        elif character == "{":
            depth += 1
        elif character == "}":
            depth -= 1
            if depth == 0:
                parsed = json.loads(text[start:index + 1])
                if not isinstance(parsed, dict):
                    raise ValueError("The model JSON response must be an object")
                return parsed
    raise ValueError("The model returned incomplete JSON")


def clean_model_reply(raw: str) -> str:
    """Produce a readable fallback if a model ignores JSON mode."""
    text = re.sub(r"<think>.*?</think>", "", str(raw or ""), flags=re.IGNORECASE | re.DOTALL)
    text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text.strip(), flags=re.IGNORECASE)
    text = re.sub(r"^\s*\{.*?\}\s*$", "", text, flags=re.DOTALL).strip()
    return text[:6000]



async def create_embedding(text: str) -> list[float] | None:
    """Create a local embedding through the configured provider."""
    try:
        return await provider.embed(text)
    except Exception as exc:
        log.warning("Local memory embedding unavailable: %s", str(exc)[:240])
        return None

@app.get("/health")
async def health():
    try:
        async with httpx.AsyncClient(timeout=2.5) as client:
            response = await client.get(f"{settings.ollama_base_url}/api/tags")
            response.raise_for_status()
            models = [item.get("name", "") for item in response.json().get("models", [])]
        try:
            memory_db = database_status()
        except Exception as db_exc:
            memory_db = {"connected": False, "detail": str(db_exc)[:180]}
        return {
            "status": "ok",
            "memory_database": memory_db,
            "ollama": "connected",
            "model": settings.ollama_model,
            "provider": provider.name,
            "available_tools": agent_runtime.public_tools(),
            "model_available": any(
                name == settings.ollama_model or name.startswith(settings.ollama_model + ":")
                for name in models
            ),
            "neural_voice_available": importlib.util.find_spec("kokoro") is not None and importlib.util.find_spec("soundfile") is not None,
        }
    except (httpx.HTTPError, ValueError) as exc:
        return {"status": "degraded", "ollama": "unavailable", "detail": str(exc)}

@app.get("/api/agent/tools")
async def agent_tools():
    return {"provider": provider.name, "model": settings.ollama_model, "tools": agent_runtime.public_tools()}

@app.post("/api/agent/tasks")
async def submit_agent_task(payload: AgentTaskRequest):
    return {"task": create_task(payload.session_id, payload.goal.strip())}

@app.get("/api/agent/tasks")
async def get_agent_tasks(session_id: str, limit: int = 30):
    return {"tasks": list_tasks(session_id, limit)}

@app.get("/api/agent/tasks/{task_id}")
async def get_agent_task(task_id: str, session_id: str):
    task = get_task(session_id, task_id)
    if not task:
        raise HTTPException(status_code=404, detail="Agent task not found.")
    return {"task": task}

@app.post("/api/agent/tasks/{task_id}/run")
async def run_agent_task(task_id: str, session_id: str):
    task = get_task(session_id, task_id)
    if not task:
        raise HTTPException(status_code=404, detail="Agent task not found.")
    if task["status"] == "completed":
        return {"task": task, "message": "This task is already completed."}
    update_task(session_id, task_id, status="planning")
    planning_prompt = """You are AURA autonomous task planner. Return ONLY JSON:
{"steps":[{"title":"...","description":"...","tool":"none|memory.search","requires_approval":true}],"completion_criteria":["..."]}.
Create 2-8 ordered steps. Use memory.search only if personal context materially helps.
For steps needing unavailable external capabilities, set requires_approval=true.
Never claim web research, file edits, code execution, messages or purchases occurred."""
    try:
        planned = await provider.chat([{"role": "system", "content": planning_prompt}, {"role": "user", "content": task["goal"]}], format="json", temperature=0.2, top_p=0.85, num_ctx=8192, num_predict=700)
        try:
            parsed = extract_json(planned.content)
        except (ValueError, json.JSONDecodeError) as parse_error:
            log.warning("Planner returned malformed JSON; preserving the task for review: %s", str(parse_error)[:180])
            parsed = {
                "steps": [{
                    "title": "Review and break down the requested task",
                    "description": "The local model returned an invalid plan. No task actions were executed.",
                    "tool": "none",
                    "requires_approval": True,
                }],
                "completion_criteria": [],
            }
        raw_steps = parsed.get("steps", [])
        if not isinstance(raw_steps, list) or not raw_steps:
            raise ValueError("Planner returned no steps")
        steps = []
        for index, item in enumerate(raw_steps[:8]):
            if not isinstance(item, dict):
                continue
            tool = item.get("tool", "none")
            if tool not in {"none", "memory.search"}:
                tool = "none"
            approval = bool(item.get("requires_approval", False)) or tool == "none"
            steps.append({"id": index + 1, "title": str(item.get("title", f"Step {index + 1}"))[:160], "description": str(item.get("description", ""))[:600], "tool": tool, "requires_approval": approval, "status": "pending", "observation": ""})
        if not steps:
            raise ValueError("Planner returned no valid steps")
        update_task(session_id, task_id, status="running", plan=steps)
        observations = []
        for step in steps:
            if step["tool"] == "memory.search":
                try:
                    memories = list_memories(session_id, 20)
                    step["status"] = "completed"
                    step["observation"] = f"Retrieved {len(memories)} saved memories."
                    observations.append({"step": step["title"], "memories": memories[:8]})
                except Exception as exc:
                    step["status"] = "failed"
                    step["observation"] = "Memory search failed: " + str(exc)[:180]
            elif step["requires_approval"]:
                step["status"] = "waiting_approval"
                step["observation"] = "Requires a connected tool or approval; no external action was taken."
        blocked = any(step["status"] == "waiting_approval" for step in steps)
        failed = any(step["status"] == "failed" for step in steps)
        final_status = "waiting_approval" if blocked else ("failed" if failed else "completed")
        summary = await provider.chat([{"role": "system", "content": "Summarize truthfully. Separate completed steps from blocked steps. Return JSON with a reply string. Never claim unperformed actions."}, {"role": "user", "content": json.dumps({"goal": task["goal"], "steps": steps, "observations": observations, "criteria": parsed.get("completion_criteria", [])}, ensure_ascii=False)}], format="json", temperature=0.2, top_p=0.85, num_ctx=8192, num_predict=300)
        try:
            result = str(extract_json(summary.content).get("reply", "")).strip()
        except (ValueError, json.JSONDecodeError):
            result = (
                "I prepared the task status. "
                + "; ".join(step["title"] + ": " + step["status"] for step in steps)
            )
        result = result or "Plan prepared. Review the step statuses."
        task = update_task(session_id, task_id, status=final_status, plan=steps, result=result)
        return {"task": task, "message": result, "model": planned.model}
    except httpx.ConnectError as exc:
        update_task(session_id, task_id, status="failed", result="Ollama unavailable; saved task can be retried.")
        raise HTTPException(status_code=503, detail="Ollama unavailable; saved task can be retried.") from exc
    except Exception as exc:
        log.exception("Agent task execution failed")
        update_task(session_id, task_id, status="failed", result="Task planning failed: " + str(exc)[:240])
        raise HTTPException(status_code=502, detail="Agent task planning failed. Check backend logs.") from exc

@app.post("/api/chat", response_model=ChatResponse)
async def chat(payload: ChatRequest):
    recent = payload.messages[-24:]
    conversation = [{"role": item.role, "content": item.content} for item in recent]
    latest_user = next((item.content for item in reversed(recent) if item.role == "user"), "")
    agent_route = agent_runtime.route(latest_user, conversation[:-1])

    # Retain only explicit, high-confidence profile statements.
    candidates = extract_memory_candidates(latest_user)
    for content, category, importance in candidates:
        vector = await create_embedding(content)
        try:
            add_memory(payload.session_id, content, category, importance, vector)
        except Exception:
            log.exception("Automatic memory extraction could not be persisted")

    # A database outage must not disable ordinary conversation.
    try:
        has_memories = bool(candidates) or bool(list_memories(payload.session_id, 1))
        query_embedding = await create_embedding(latest_user) if has_memories else None
        memories = search_memories(payload.session_id, query_embedding, limit=8) if has_memories else []
    except Exception:
        log.exception("Memory retrieval unavailable; continuing without long-term context")
        memories = []

    response_language = resolve_language(payload.language, latest_user)

    # Deterministic identity recall avoids relying on a small model to resolve "my name".
    if asks_user_name(latest_user):
        try:
            name_memory = next(
                (item["content"] for item in list_memories(payload.session_id, 100)
                 if item["content"].lower().startswith("user's name is ")),
                None,
            )
        except Exception:
            log.exception("Identity memory lookup failed")
            name_memory = None
        if name_memory:
            saved_name = name_memory[len("User's name is "):]
            localized = {
                "Telugu": f"నీ పేరు {saved_name}. నువ్వే ముందు నాకు చెప్పావు!",
                "Hindi": f"तुम्हारा नाम {saved_name} है। तुमने ही मुझे पहले बताया था!",
            }
            reply = localized.get(response_language, f"Your name is {saved_name}. You told me earlier.")
            return ChatResponse(
                reply=reply,
                plan=SpeechPlan(emotion="happy", expression="happy"),
                model=settings.ollama_model,
                language=response_language,
                agent_intent="memory",
                agent_mode="execute",
            )

    # Do not fabricate current events when a live news/search provider is not connected.
    if re.search(r"\b(?:news|latest headlines|latest updates|today'?s updates|what happened today)\b", latest_user, re.IGNORECASE):
        return ChatResponse(
            reply="I can't fetch live news yet because AURA's web-search tool is not connected. I won't invent headlines or claim there are no updates.",
            plan=SpeechPlan(emotion="neutral", expression="neutral", delivery="serious"),
            model=settings.ollama_model,
            language=response_language,
            agent_intent="news_unavailable",
            agent_mode="respond",
        )

    # Execute ordered avatar actions as a single finite sequence.
    if agent_route.intent == "avatar_action_sequence" and agent_route.tool_calls:
        actions = agent_route.tool_calls[0]["arguments"]["actions"]
        return ChatResponse(
            reply="I'll perform each action one at a time: " + ", ".join(actions) + ".",
            plan=SpeechPlan(
                emotion="excited",
                expression="happy",
                gesture_sequence=actions,
                delivery="playful",
            ),
            model=settings.ollama_model,
            language=response_language,
            agent_intent="avatar_action_sequence",
            agent_mode="execute",
        )

    # Execute only the local, allowlisted memory tools selected by the runtime.
    if agent_route.intent == "memory" and agent_route.tool_calls:
        tool = agent_route.tool_calls[0]
        tool_name = tool["name"]
        arguments = tool["arguments"]
        try:
            if tool_name == "memory.remember":
                saved_content = arguments["content"]
                vector = await create_embedding(saved_content)
                saved = add_memory(payload.session_id, saved_content, "fact", 0.82, vector)
                tool_reply = "I'll remember that: " + saved["content"]
            elif tool_name == "memory.forget":
                query = arguments["query"].strip().lower()
                if query in {"everything", "all", "what you remember", "my memories"}:
                    deleted_count = clear_memories(payload.session_id)
                    tool_reply = f"I cleared {deleted_count} saved memories."
                else:
                    available = list_memories(payload.session_id, 100)
                    match = next((item for item in available if query in item["content"].lower()), None)
                    if match:
                        delete_memory(payload.session_id, match["id"])
                        tool_reply = "I've forgotten that saved detail."
                    else:
                        tool_reply = "I couldn't find a saved memory matching that."
            else:
                available = list_memories(payload.session_id, 20)
                tool_reply = (
                    "Here are the details I have saved: "
                    + "; ".join(item["content"] for item in available[:8])
                ) if available else "I don't have any saved memories for this profile yet."
            return ChatResponse(
                reply=tool_reply,
                plan=SpeechPlan(emotion="happy" if tool_name == "memory.remember" else "neutral"),
                model=settings.ollama_model,
                language=response_language,
                agent_intent="memory",
                agent_mode="execute",
            )
        except Exception:
            log.exception("Local memory tool execution failed; continuing with the dialogue model")

    memory_context = (
        "\nRelevant semantically retrieved memories (use only when relevant):\n"
        + "\n".join("- [" + item.get("category", "fact") + "] " + item["content"] for item in memories)
        if memories else ""
    )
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
    if agent_route.intent == "multi_step_task":
        system += (
            "\nThe user requested a multi-step task. Give an ordered, practical plan with "
            "clear deliverables, dependencies and next actions. Distinguish proposed steps "
            "from work actually completed. Never claim that a tool or external action ran "
            "unless it really ran."
        )
    elif agent_route.requires_confirmation:
        system += (
            "\nThis request could affect an external service or user data. Do not claim to "
            "have sent, purchased, booked, published, installed, deleted or changed anything. "
            "Explain that an authorized integration and explicit confirmation are required."
        )

    try:
        chat_messages = [{"role": "system", "content": system}, *conversation]
        model_reply = await provider.chat(
            chat_messages,
            format="json",
            temperature=0.55,
            top_p=0.9,
            num_ctx=8192,
            num_predict=384,
        )
        try:
            parsed = extract_json(model_reply.content)
        except (ValueError, json.JSONDecodeError) as parse_error:
            log.warning("Chat model returned malformed JSON; retrying once in strict JSON mode: %s", str(parse_error)[:180])
            retry_messages = [
                {"role": "system", "content": system + "\\nReturn exactly one valid JSON object matching the required reply and plan schema. Do not include markdown, commentary, or reasoning."},
                *conversation,
            ]
            model_reply = await provider.chat(
                retry_messages,
                format="json",
                temperature=0.1,
                top_p=0.8,
                num_ctx=8192,
                num_predict=384,
            )
            try:
                parsed = extract_json(model_reply.content)
            except (ValueError, json.JSONDecodeError) as retry_error:
                log.error("Chat model remained non-JSON after retry; using readable text fallback: %s", str(retry_error)[:180])
                fallback_text = clean_model_reply(model_reply.content) or clean_model_reply(
                    next((item["content"] for item in reversed(conversation) if item["role"] == "user"), "")
                )
                parsed = {"reply": fallback_text or "I couldn't form a response just now. Please try asking me again.", "plan": {}}

        reply = str(parsed.get("reply", "")).strip()
        if not reply:
            reply = clean_model_reply(model_reply.content) or "I couldn't form a response just now. Please try asking me again."
        try:
            plan = SpeechPlan.model_validate(parsed.get("plan", {}))
        except Exception:
            plan = SpeechPlan()

        # Deterministic avatar actions are more reliable than asking the LLM to infer them.
        action = classify_avatar_action(latest_user)
        if action:
            plan.gesture = action
        if asks_to_laugh(latest_user):
            plan.emotion = "happy"
            plan.expression = "happy"
            plan.delivery = "playful"
            plan.vocalizations = [{"kind": "laugh", "intensity": 0.55, "placement": "after"}]
            reply = "That made me smile. Let's laugh together!"
        if asks_serious_expression(latest_user):
            plan.emotion = "neutral"
            plan.expression = "neutral"
            plan.delivery = "serious"
            plan.vocalizations = []
            reply = "Of course. I'll keep a composed, serious expression."
        if action in {"jump", "dance", "celebrate"}:
            plan.emotion = "excited"
            plan.expression = "happy"
            if plan.delivery == "conversational":
                plan.delivery = "playful"
        elif action == "stop":
            plan.emotion = "neutral"
            plan.expression = "relaxed"

        log.info(
            "Chat completed (%d chars; provider=%s; model=%s; intent=%s).",
            len(reply), provider.name, model_reply.model, agent_route.intent,
        )
        return ChatResponse(
            reply=reply,
            plan=plan,
            model=model_reply.model,
            language=response_language,
            agent_intent=agent_route.intent,
            agent_mode=agent_route.mode,
            requires_confirmation=agent_route.requires_confirmation,
        )
    except httpx.ConnectError as exc:
        raise HTTPException(
            status_code=503,
            detail="Cannot reach Ollama. Check that the Ollama service is running and the configured model is installed.",
        ) from exc
    except httpx.HTTPStatusError as exc:
        log.error("Ollama returned HTTP %s: %s", exc.response.status_code, exc.response.text[:1000])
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


