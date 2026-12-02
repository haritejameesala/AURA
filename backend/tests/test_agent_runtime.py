import unittest

from app.agent_runtime import AgentRuntime


class AgentRuntimeTests(unittest.TestCase):
    def setUp(self):
        self.runtime = AgentRuntime()

    def test_multi_action_request_uses_previous_assistant_capabilities(self):
        history = [
            {"role": "assistant", "content": "I can wave, nod, shake my head, explain, point, celebrate, dance, and jump."}
        ]
        route = self.runtime.route("do all those things one by one", history)
        self.assertEqual(route.intent, "avatar_action_sequence")
        self.assertEqual(
            route.tool_calls[0]["arguments"]["actions"],
            ["wave", "nod", "shakeHead", "explain", "point", "celebrate", "jump", "dance"],
        )

    def test_explicit_sequence_preserves_order_and_repeats_five_times(self):
        actions = self.runtime.extract_sequence(
            "shakeHead, point, nod, wave for 5 times in this sequence"
        )
        self.assertEqual(actions, ["shakeHead", "point", "nod", "wave"] * 5)

    def test_follow_up_repeat_uses_previous_user_sequence(self):
        history = [
            {"role": "user", "content": "shakeHead, point, nod, wave in this sequence"},
            {"role": "assistant", "content": "I'll do shakeHead, point, nod, wave one by one."},
        ]
        self.assertEqual(self.runtime.extract_sequence("do for 5 times", history),
                         ["shakeHead", "point", "nod", "wave"] * 5)

    def test_single_gesture_is_not_a_sequence(self):
        self.assertEqual(self.runtime.extract_sequence("wave at me"), [])
    def test_comma_separated_repeated_sequence_routes_to_avatar(self):
        route = self.runtime.route("shakeHead, point, nod, wave for 5 times in this sequence")
        self.assertEqual(route.intent, "avatar_action_sequence")
        self.assertEqual(route.tool_calls[0]["arguments"]["actions"],
                         ["shakeHead", "point", "nod", "wave"] * 5)
    def test_single_dance_command_is_not_a_sequence(self):
        route = self.runtime.route("dance")
        self.assertEqual(route.intent, "avatar_action")
        self.assertEqual(route.tool_calls[0]["arguments"]["action"], "dance")

    def test_avatar_action_routes_to_avatar_tool(self):
        route = self.runtime.route("dance")
        self.assertEqual(route.intent, "avatar_action")
        self.assertEqual(route.tool_calls[0]["name"], "avatar.perform")
        self.assertEqual(route.tool_calls[0]["arguments"]["action"], "dance")

    def test_memory_save_requires_explicit_user_wording(self):
        route = self.runtime.route("remember that I prefer concise answers")
        self.assertEqual(route.intent, "memory")
        self.assertEqual(route.tool_calls[0]["name"], "memory.remember")

    def test_explicit_memory_forget_routes_to_forget_tool(self):
        route = self.runtime.route("forget my old preference")
        self.assertEqual(route.tool_calls[0]["name"], "memory.forget")
        self.assertEqual(route.tool_calls[0]["arguments"]["query"], "my old preference")

    def test_memory_search(self):
        route = self.runtime.route("what do you remember?")
        self.assertEqual(route.tool_calls[0]["name"], "memory.search")

    def test_external_side_effect_requires_confirmation(self):
        route = self.runtime.route("send an email to my professor")
        self.assertEqual(route.mode, "confirmation_required")
        self.assertTrue(route.requires_confirmation)

    def test_multi_step_task_is_planned(self):
        route = self.runtime.route("plan my project roadmap")
        self.assertEqual(route.intent, "multi_step_task")
        self.assertEqual(route.mode, "plan")

    def test_question_about_message_passing_is_conversation(self):
        route = self.runtime.route("Explain message passing in transformers")
        self.assertEqual(route.intent, "conversation")

    def test_how_to_install_is_not_an_execution_request(self):
        route = self.runtime.route("How do I install Python?")
        self.assertFalse(route.requires_confirmation)

    def test_normal_conversation_does_not_call_tools(self):
        route = self.runtime.route("What is a transformer model?")
        self.assertEqual(route.intent, "conversation")
        self.assertEqual(route.tool_calls, [])


if __name__ == "__main__":
    unittest.main()
