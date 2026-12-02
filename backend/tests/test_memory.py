import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from app import memory


class MemoryStoreTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.db_path = Path(self.temp_dir.name) / "memory.sqlite3"
        self.path_patch = patch.object(memory, "_DB", self.db_path)
        self.path_patch.start()

    def tearDown(self):
        self.path_patch.stop()
        self.temp_dir.cleanup()

    def test_add_and_list_memory(self):
        saved = memory.add_memory("profile-a", "  prefers   concise answers  ")
        self.assertEqual(saved["content"], "prefers concise answers")
        self.assertEqual(memory.list_memories("profile-a")[0]["id"], saved["id"])

    def test_duplicate_memory_is_not_duplicated(self):
        first = memory.add_memory("profile-a", "likes cricket")
        second = memory.add_memory("profile-a", "likes cricket")
        self.assertEqual(first["id"], second["id"])
        self.assertEqual(len(memory.list_memories("profile-a")), 1)

    def test_profiles_are_isolated(self):
        memory.add_memory("profile-a", "likes cricket")
        self.assertEqual(memory.list_memories("profile-b"), [])

    def test_delete_and_clear(self):
        first = memory.add_memory("profile-a", "likes cricket")
        second = memory.add_memory("profile-a", "studies computer science")
        self.assertTrue(memory.delete_memory("profile-a", first["id"]))
        self.assertFalse(memory.delete_memory("profile-a", first["id"]))
        self.assertEqual(memory.clear_memories("profile-a"), 1)
        self.assertEqual(memory.list_memories("profile-a"), [])

    def test_semantic_memory_search_uses_stored_embeddings(self):
        memory.add_memory("profile-a", "likes cricket", "preference", 0.8, [1.0, 0.0])
        memory.add_memory("profile-a", "studies computer science", "profile", 0.7, [0.0, 1.0])
        results = memory.search_memories("profile-a", [0.9, 0.1], limit=1)
        self.assertEqual(results[0]["content"], "likes cricket")

    def test_memory_length_is_validated(self):
        with self.assertRaises(ValueError):
            memory.add_memory("profile-a", " ")
        with self.assertRaises(ValueError):
            memory.add_memory("profile-a", "x" * 1201)


if __name__ == "__main__":
    unittest.main()
