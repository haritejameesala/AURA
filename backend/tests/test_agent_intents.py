import unittest

from app.agent_intents import (
    asks_serious_expression, asks_to_laugh, asks_user_name,
    classify_avatar_action, extract_user_name, extract_memory_candidates,
)


class AgentIntentTests(unittest.TestCase):
    def test_english_identity_extraction(self):
        self.assertEqual(extract_user_name([{"role": "user", "content": "I am Hariteja"}]), "Hariteja")

    def test_telugu_identity_extraction(self):
        self.assertEqual(extract_user_name([{"role": "user", "content": "హలో రా నా పేరు హరితేజ"}]), "హరితేజ")

    def test_identity_ignores_assistant_messages(self):
        self.assertIsNone(extract_user_name([{"role": "assistant", "content": "My name is AURA"}]))

    def test_name_question_with_prefix(self):
        self.assertTrue(asks_user_name("Noara what is my name"))

    def test_telugu_name_question(self):
        self.assertTrue(asks_user_name("నా పేరు ఏంటి"))

    def test_telugu_dance(self):
        self.assertEqual(classify_avatar_action("డాన్స్ చెయ్యు"), "dance")

    def test_telugu_laugh(self):
        self.assertTrue(asks_to_laugh("నవ్వు"))

    def test_automatic_preference_memory(self):
        facts = extract_memory_candidates("I prefer concise answers")
        self.assertTrue(any(category == "preference" for _, category, _ in facts))

    def test_project_statement_is_not_misread_as_name(self):
        self.assertIsNone(extract_user_name([{"role": "user", "content": "I am building AURA"}]))

    def test_telugu_dance_spelling_from_chat(self):
        self.assertEqual(classify_avatar_action("డాన్స్ చెయ్యు"), "dance")

    def test_automatic_project_memory(self):
        facts = extract_memory_candidates("I am building AURA")
        self.assertTrue(any(category == "project" for _, category, _ in facts))

    def test_serious_expression(self):
        self.assertTrue(asks_serious_expression("can you give serious expression"))


if __name__ == "__main__":
    unittest.main()
