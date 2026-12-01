"""Deterministic companion intent and profile extraction helpers."""
from __future__ import annotations
import re

def classify_avatar_action(text: str) -> str | None:
    value = text.lower().strip()
    patterns = [
        ("stop", r"(?:stop dancing|stop moving|stop animation|stop the animation|ఆపు|ఆపేయ్|रुको)"),
        ("dance", r"(?<![a-z])(dance|dancing|groove|boogie)(?![a-z])|నాట్యం చేయి|డాన్స్ చేయి|డాన్స్ చెయ్యి|డాన్స్ చెయ్|నాట్యం చేయి|నాట్యం చెయ్యి|नाचो"),
        ("jump", r"(?<![a-z])(jump|jumping|hop)(?![a-z])|దూకు|कूदो"),
        ("wave", r"(?<![a-z])(wave|say hi|greet me)(?![a-z])|చేయి ఊపు|हाथ हिलाओ"),
        ("celebrate", r"(?<![a-z])(celebrate|congratulate|yay)(?![a-z])|సెలబ్రేట్ చేయి"),
        ("nod", r"(?<![a-z])(nod|agree with me)(?![a-z])|తల ఊపు"),
        ("shakeHead", r"(?<![a-z])(shake your head|shake head)(?![a-z])|తల అడ్డంగా ఊపు"),
        ("point", r"(?<![a-z])(point at|point to)(?![a-z])|చూపించు"),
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
                if name.lower() not in {"aura", "here", "fine", "good", "not", "happy", "sad", "tired", "okay", "ok", "ready", "busy", "hungry", "sorry", "excited", "confused", "student", "developer", "a", "an", "the"}:
                    return name[:40]
    return None

def asks_user_name(text: str) -> bool:
    return bool(re.search(r"\b(what is|what's|tell me)\s+(?:my|the user's)\s+name\b|\bdo you know my name\b|నా పేరు ఏంటి|నా పేరు ఏమిటి|मेरा नाम क्या है", text, re.IGNORECASE))

def asks_to_laugh(text: str) -> bool:
    return bool(re.search(r"\b(laugh|giggle|chuckle)\b|నవ్వు|हँसो|हंसो", text, re.IGNORECASE))

def asks_serious_expression(text: str) -> bool:
    return bool(re.search(r"\b(serious expression|look serious|be serious)\b|గంభీరంగా|गंभीर चेहरा", text, re.IGNORECASE))
