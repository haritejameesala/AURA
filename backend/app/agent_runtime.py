"""Intent routing and guarded tool registry for the AURA agent runtime."""
from __future__ import annotations

from dataclasses import dataclass, field
import re
from typing import Any

from .agent_intents import classify_avatar_action, asks_user_name, asks_to_laugh, asks_serious_expression


@dataclass
class AgentRoute:
    intent: str
    mode: str
    tool_calls: list[dict[str, Any]] = field(default_factory=list)
    requires_confirmation: bool = False
    explanation: str = ""


class AgentRuntime:
    """Routes clear intents to local tools; delegates open-ended reasoning to the LLM."""

    TOOL_CATALOG = {
        "memory.search": {
            "description": "Search this browser profile's saved memories.",
            "side_effect": False,
        },
        "memory.remember": {
            "description": "Save an explicit user-approved fact or preference.",
            "side_effect": True,
        },
        "memory.forget": {
            "description": "Delete a selected saved memory.",
            "side_effect": True,
        },
        "avatar.perform": {
            "description": "Trigger a supported avatar gesture or expression.",
            "side_effect": False,
        },
        "avatar.perform_sequence": {
            "description": "Perform a sequence of supported avatar gestures one by one.",
            "side_effect": False,
        },
        "agent.task.create": {
            "description": "Create a durable, profile-scoped goal for the task planner.",
            "side_effect": True,
        },
        "agent.task.run": {
            "description": "Plan a task and execute only explicitly allowlisted local tools.",
            "side_effect": True,
        },
        "agent.task.inspect": {
            "description": "Inspect task progress, step observations and approval requirements.",
            "side_effect": False,
        },
    }

    EXTERNAL_ACTION_PATTERNS = (
        r"^(?:please\s+)?(?:send|email|post|publish|purchase|buy|book|order|install|delete)\b",
        r"\b(?:transfer money|submit (?:the )?application|share my .+|upload my .+)\b",
    )

    ACTION_ORDER = ("wave", "nod", "shakeHead", "explain", "point", "celebrate", "jump", "dance")

    def extract_sequence(self, text: str, history: list[dict[str, str]] | None = None) -> list[str]:
        """Parse ordered gestures and repetitions without an LLM call."""
        aliases = [
            ("shakeHead", r"\bshake\s*(?:your\s+|my\s+)?head\b|\bshakehead\b"),
            ("wave", r"\bwave(?:\s+at\s+me)?\b|\bwaving\b"),
            ("nod", r"\bnod(?:ding)?\b"),
            ("explain", r"\bexplain(?:ing)?\b"),
            ("point", r"\bpoint(?:ing)?\b"),
            ("celebrate", r"\bcelebrat(?:e|ing)\b"),
            ("jump", r"\bjump(?:ing)?\b|\bhop\b"),
            ("dance", r"\bdanc(?:e|ing)\b|\bgroove\b"),
        ]

        def parse_actions(source: str) -> list[str]:
            found = []
            for action, pattern in aliases:
                match = re.search(pattern, source, re.IGNORECASE)
                if match:
                    found.append((match.start(), action))
            return [action for _, action in sorted(found)]

        value = (text or "").strip()
        actions = parse_actions(value)
        repetition_match = re.search(r"\b(\d{1,2})\s*(?:times|repetitions|rounds)\b", value, re.IGNORECASE)
        repeat = min(5, max(1, int(repetition_match.group(1)))) if repetition_match else 1
        sequence_words = bool(re.search(
            r"\b(sequence|in order|one by one|each|repeat|times|do all|all of those|do those)\b",
            value, re.IGNORECASE,
        ))

        if len(actions) < 2 or not sequence_words:
            previous_user = next(
                (item.get("content", "") for item in reversed(history or [])
                 if item.get("role") == "user" and parse_actions(item.get("content", ""))),
                "",
            )
            if not previous_user:
                previous_user = next(
                    (item.get("content", "") for item in reversed(history or [])
                     if item.get("role") == "assistant" and len(parse_actions(item.get("content", ""))) >= 2),
                    "",
                )
                # Assistant capability lists are canonicalized to the engine's
                # advertised action order; explicit user sequences retain order.
                if previous_user:
                    available = parse_actions(previous_user)
                    actions = [action for action in self.ACTION_ORDER if action in available]
            follow_up = bool(re.fullmatch(
                r"\s*(?:do(?: it| that| them)?\s*)?(?:for\s*)?\d*\s*(?:times|more times)?\s*"
                r"(?:again|repeat|do it|do that|do for \d+ times)?\s*[.!]?\s*",
                value, re.IGNORECASE,
            )) or bool(re.search(r"\b(?:do it|do for|do all those|all of those|repeat that|again)\b", value, re.IGNORECASE))
            if follow_up and previous_user:
                actions = parse_actions(previous_user)
                previous_repeat = re.search(r"\b(\d{1,2})\s*(?:times|repetitions|rounds)\b", previous_user, re.IGNORECASE)
                if not repetition_match and previous_repeat:
                    repeat = min(5, max(1, int(previous_repeat.group(1))))
            elif len(actions) < 2:
                return []

        if len(actions) < 2:
            return []
        return (actions * repeat)[:40]

    def route(self, text: str, history: list[dict[str, str]] | None = None) -> AgentRoute:
        value = (text or "").strip()
        sequence = self.extract_sequence(value, history)
        if sequence:
            return AgentRoute(
                intent="avatar_action_sequence",
                mode="execute",
                tool_calls=[{"name": "avatar.perform_sequence", "arguments": {"actions": sequence}}],
                explanation="The user asked to perform the previously discussed avatar actions one by one.",
            )
        action = classify_avatar_action(value)
        if action or asks_to_laugh(value) or asks_serious_expression(value):
            return AgentRoute(
                intent="avatar_action",
                mode="execute",
                tool_calls=[{"name": "avatar.perform", "arguments": {"action": action or (
                    "laugh" if asks_to_laugh(value) else "serious"
                )}}],
                explanation="A supported avatar action was recognized deterministically.",
            )
        remember_match = re.search(r"^(?:please\s+)?remember that\s+(.+)$", value, re.IGNORECASE)
        forget_match = re.search(r"^(?:please\s+)?forget\s+(.+)$", value, re.IGNORECASE)
        if remember_match:
            return AgentRoute(
                intent="memory",
                mode="execute",
                tool_calls=[{"name": "memory.remember", "arguments": {"content": remember_match.group(1).strip()}}],
                explanation="The user explicitly requested that this fact be saved.",
            )
        if forget_match:
            return AgentRoute(
                intent="memory",
                mode="execute",
                tool_calls=[{"name": "memory.forget", "arguments": {"query": forget_match.group(1).strip()}}],
                explanation="The user explicitly requested deletion of a saved memory.",
            )
        if asks_user_name(value) or re.search(
            r"\b(what do you remember|list my memories|show my memories)\b",
            value, re.IGNORECASE
        ):
            return AgentRoute(
                intent="memory",
                mode="execute",
                tool_calls=[{"name": "memory.search", "arguments": {}}],
                explanation="A memory-related request was recognized.",
            )
        if any(re.search(pattern, value, re.IGNORECASE) for pattern in self.EXTERNAL_ACTION_PATTERNS):
            return AgentRoute(
                intent="external_action",
                mode="confirmation_required",
                requires_confirmation=True,
                explanation="This request could affect an external service or user data. No external action is available or will be taken without explicit confirmation and an authorized tool.",
            )
        if re.search(r"^(?:please\s+)?(?:plan|organize|build|create|implement|research|compare|design)\b|^(?:help me|let.s)\s+(?:to\s+)?(?:plan|organize|build|create|implement|research|compare|design)\b", value, re.IGNORECASE):
            return AgentRoute(
                intent="multi_step_task",
                mode="plan",
                explanation="This request benefits from a structured plan and progress-aware response.",
            )
        return AgentRoute(intent="conversation", mode="respond")

    def public_tools(self) -> list[dict[str, str]]:
        return [
            {"name": name, "description": spec["description"]}
            for name, spec in self.TOOL_CATALOG.items()
        ]


agent_runtime = AgentRuntime()
