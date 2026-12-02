"""Deterministic companion intent and profile extraction helpers."""
from __future__ import annotations
import re

def classify_avatar_action(text: str) -> str | None:
    value = text.lower().strip()
    patterns = [
        ("stop", r"(?:stop dancing|stop moving|stop animation|stop the animation|ఆపు|ఆపేయ్|रुको)"),
        ("dance", r"(?<![a-z])(dance|dancing|groove|boogie)(?![a-z])|నాట్యం చేయి|డాన్స్ చేయి|డాన్స్ చెయ్యి|డాన్స్ చెయ్|డాన్స్ చెయ్యు|నాట్యం చేయి|నాట్యం చెయ్యి|नाचो"),
        ("jump", r"(?<![a-z])(jump|jumping|hop)(?![a-z])|దూకు|कूदो"),
        ("wave", r"(?<![a-z])(wave|say hi|greet me)(?![a-z])|చేయి ఊపు|हाथ हिलाओ"),
        ("celebrate", r"(?<![a-z])(celebrate|congratulate|yay)(?![a-z])|సెలబ్రేట్ చేయి"),
        ("nod", r"(?<![a-z])(nod|nodding|agree with me)(?![a-z])|తల ఊపు"),
        ("shakeHead", r"(?<![a-z])(shake\s*(your\s+|my\s+)?head|shakehead)(?![a-z])|తల అడ్డంగా ఊపు"),
        ("point", r"(?<![a-z])(point|pointing)(?![a-z])|చూపించు"),
    ]
    for action, pattern in patterns:
        if re.search(pattern, value, re.IGNORECASE):
            return action
    return None

def extract_user_name(messages: list[dict]) -> str | None:
    patterns = [
        r"\b(?:my name is|i am|i'm|this is)\s+([A-Za-z][A-Za-z'-]{1,30})\b",
        r"నా పేరు\s+([\u0C00-\u0C7F]{2,20})",
        r"मेरा नाम\s+([\u0900-\u097F]{2,20})",
    ]
    for item in reversed(messages):
        if item.get("role") != "user":
            continue
        for pattern in patterns:
            match = re.search(pattern, item.get("content", ""), re.IGNORECASE)
            if match:
                name = match.group(1).strip()
                if name.lower() not in {"aura", "here", "fine", "good", "not", "happy", "sad", "tired", "okay", "ok", "ready", "busy", "hungry", "sorry", "excited", "confused", "student", "developer", "building", "working", "studying", "learning", "trying", "going", "feeling", "doing", "looking", "making", "using", "planning", "from", "a", "an", "the"}:
                    return name[:40]
    return None

def asks_user_name(text: str) -> bool:
    return bool(re.search(r"\b(what is|what's|tell me)\s+(?:my|the user's)\s+name\b|\bdo you know my name\b|నా పేరు ఏంటి|నా పేరు ఏమిటి|मेरा नाम क्या है", text, re.IGNORECASE))

def asks_to_laugh(text: str) -> bool:
    return bool(re.search(r"\b(laugh|giggle|chuckle)\b|నవ్వు|हँसो|हंसो", text, re.IGNORECASE))

def asks_serious_expression(text: str) -> bool:
    return bool(re.search(r"\b(serious expression|look serious|be serious)\b|గంభీరంగా|गंभीर चेहरा", text, re.IGNORECASE))


def extract_memory_candidates(text: str) -> list[tuple[str, str, float]]:
    """Extract explicit, high-confidence profile facts without guessing."""
    value = " ".join(text.split()).strip()
    if not value or len(value) > 1200:
        return []
    candidates: list[tuple[str, str, float]] = []
    name = extract_user_name([{"role": "user", "content": value}])
    if name:
        candidates.append((f"User's name is {name}", "identity", 1.0))
    patterns = [
        (r"\bI\s+(?:really\s+)?(?:like|love|enjoy|prefer)\s+(.{3,180})", "preference", 0.78),
        (r"\bI\s+(?:hate|dislike)\s+(.{3,180})", "preference", 0.78),
        (r"\bI\s+(?:study|am studying)\s+(.{3,160})", "profile", 0.75),
        (r"\bI\s+(?:work on|am working on|am building)\s+(.{3,180})", "project", 0.82),
        (r"\bmy goal is\s+(.{3,180})", "goal", 0.9),
        (r"\bI live in\s+(.{3,100})", "profile", 0.8),
        (r"\bI am from\s+(.{3,100})", "profile", 0.8),
        (r"\bనేను\s+(.{3,120})\s+(?:ఇష్టపడతాను|చదువుతున్నాను)", "preference", 0.75),
        (r"నాకు\s+(.{2,120})\s+ఇష్టం", "preference", 0.78),
        (r"నా లక్ష్యం\s+(.{3,150})", "goal", 0.9),
        (r"मुझे\s+(.{2,120})\s+पसंद है", "preference", 0.78),
        (r"मेरा लक्ष्य\s+(.{3,150})", "goal", 0.9),
        (r"मैं\s+(.{3,150})\s+पर काम कर रहा हूं", "project", 0.82),
    ]
    for pattern, category, importance in patterns:
        match = re.search(pattern, value, re.IGNORECASE)
        if match:
            detail = match.group(1).strip(" .,!;")
            if detail and len(detail) <= 180:
                candidates.append((f"User {category}: {detail}", category, importance))
    # Preserve order while removing duplicate facts.
    seen: set[str] = set()
    return [item for item in candidates if not (item[0].casefold() in seen or seen.add(item[0].casefold()))]
