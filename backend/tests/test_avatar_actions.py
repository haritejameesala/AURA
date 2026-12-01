import unittest

from app.main import classify_avatar_action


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


if __name__ == "__main__":
    unittest.main()
