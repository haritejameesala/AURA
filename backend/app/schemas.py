from typing import Literal
from pydantic import BaseModel, Field

Emotion = Literal["neutral", "happy", "curious", "concerned", "sad", "excited"]
Expression = Literal["neutral", "happy", "angry", "sad", "surprised", "relaxed"]
Gesture = Literal["none", "wave", "nod", "shakeHead", "explain", "point", "celebrate", "dance", "jump", "stop"]


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=12000)


class MemoryCreateRequest(BaseModel):
    session_id: str = Field(default="aura-browser-session", min_length=1, max_length=120)
    content: str = Field(min_length=1, max_length=1200)


class AgentTaskRequest(BaseModel):
    session_id: str = Field(min_length=1, max_length=120)
    goal: str = Field(min_length=3, max_length=4000)


class ChatRequest(BaseModel):
    messages: list[ChatMessage] = Field(min_length=1, max_length=32)
    session_id: str = Field(default="default", min_length=1, max_length=120)
    personality: str = Field(default="warm, youthful, expressive, playful and emotionally attentive", max_length=500)
    language: str = Field(default="auto", max_length=40)


class Vocalization(BaseModel):
    kind: Literal["laugh", "chuckle", "gasp", "sigh", "soft_laugh", "none"] = "none"
    intensity: float = Field(default=0, ge=0, le=1)
    placement: Literal["before", "during", "after"] = "after"


class SpeechPlan(BaseModel):
    emotion: Emotion = "neutral"
    expression: Expression = "neutral"
    gesture: Gesture = "none"
    gesture_sequence: list[Gesture] = Field(default_factory=list, max_length=40)
    delivery: Literal["conversational", "gentle", "excited", "playful", "serious", "empathetic"] = "conversational"
    vocalizations: list[Vocalization] = Field(default_factory=list, max_length=1)
    pause_ms: int = Field(default=0, ge=0, le=1800)


class ChatResponse(BaseModel):
    reply: str
    plan: SpeechPlan
    model: str
    language: str = "English"
    agent_intent: str = "conversation"
    agent_mode: str = "respond"
    requires_confirmation: bool = False


class SpeechRequest(BaseModel):
    text: str = Field(min_length=1, max_length=1800)
    delivery: Literal["conversational", "gentle", "excited", "playful", "serious", "empathetic"] = "conversational"
    voice: str = Field(default="af_heart", pattern=r"^af_(heart|bella|nicole|sarah|sky|aoede|jessica|kore|alloy)$")
