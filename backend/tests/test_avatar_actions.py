import unittest

from app.main import classify_avatar_action, resolve_language


class AvatarActionIntentTests(unittest.TestCase):
    def test_dance_request(self):
        self.assertEqual(classify_avatar_action("dance to song"), "dance")

    def test_jump_request(self):
        self.assertEqual(classify_avatar_action("jump"), "jump")

    def test_dance_synonyms(self):
        self.assertEqual(classify_avatar_action("let's groove"), "dance")

    def test_stop_animation(self):
        self.assertEqual(classify_avatar_action("stop dancing"), "stop")

    def test_wave_request(self):
        self.assertEqual(classify_avatar_action("wave at me"), "wave")

    def test_celebration_request(self):
        self.assertEqual(classify_avatar_action("let's celebrate"), "celebrate")

    def test_unrelated_text_has_no_action(self):
        self.assertIsNone(classify_avatar_action("what is a neural network?"))

    def test_explicit_english_language_switch(self):
        self.assertEqual(resolve_language("auto", "can you talk in Telugu"), "Telugu")

    def test_telugu_script_auto_detection(self):
        self.assertEqual(resolve_language("auto", "నాతో తెలుగులో మాట్లాడు"), "Telugu")

    def test_hindi_script_auto_detection(self):
        self.assertEqual(resolve_language("auto", "मुझसे हिंदी में बात करो"), "Hindi")

    def test_manual_language_preference(self):
        self.assertEqual(resolve_language("Tamil", "hello"), "Tamil")


if __name__ == "__main__":
    unittest.main()
