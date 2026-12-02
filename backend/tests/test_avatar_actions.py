import unittest

from app.main import classify_avatar_action, resolve_language
from app.schemas import SpeechPlan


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

    def test_shakehead_camel_case_request(self):
        self.assertEqual(classify_avatar_action("shakeHead"), "shakeHead")

    def test_point_short_command(self):
        self.assertEqual(classify_avatar_action("point"), "point")

    def test_nod_short_command(self):
        self.assertEqual(classify_avatar_action("nod"), "nod")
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

    def test_speech_plan_accepts_one_vocalization(self):
        plan = SpeechPlan.model_validate({
            "vocalizations": [{"kind": "chuckle", "intensity": 0.4, "placement": "after"}]
        })
        self.assertEqual(plan.vocalizations[0].kind, "chuckle")

    def test_speech_plan_rejects_multiple_vocalizations(self):
        with self.assertRaises(ValueError):
            SpeechPlan.model_validate({
                "vocalizations": [
                    {"kind": "laugh", "intensity": 0.4, "placement": "before"},
                    {"kind": "gasp", "intensity": 0.4, "placement": "after"},
                ]
            })


if __name__ == "__main__":
    unittest.main()
