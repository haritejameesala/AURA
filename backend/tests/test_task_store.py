import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from app import task_store


class AgentTaskStoreTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.db_patch = patch.object(task_store, "_DB", Path(self.temp.name) / "tasks.sqlite3")
        self.db_patch.start()
        self.env_patch = patch.dict(os.environ, {"DATABASE_URL": ""})
        self.env_patch.start()

    def tearDown(self):
        self.env_patch.stop()
        self.db_patch.stop()
        self.temp.cleanup()

    def test_create_update_and_list_task(self):
        task = task_store.create_task("profile-a", "Research a topic")
        self.assertEqual(task["status"], "queued")
        updated = task_store.update_task(
            "profile-a", task["id"], status="running",
            plan=[{"id": 1, "status": "pending"}],
        )
        self.assertEqual(updated["status"], "running")
        self.assertEqual(len(task_store.list_tasks("profile-a")), 1)

    def test_tasks_are_isolated_by_profile(self):
        task = task_store.create_task("profile-a", "Private goal")
        self.assertIsNone(task_store.get_task("profile-b", task["id"]))
        self.assertEqual(task_store.list_tasks("profile-b"), [])

    def test_interrupted_tasks_are_requeued(self):
        task = task_store.create_task("profile-a", "Resume me")
        task_store.update_task("profile-a", task["id"], status="running")
        self.assertEqual(task_store.recover_interrupted_tasks(), 1)
        self.assertEqual(task_store.get_task("profile-a", task["id"])["status"], "queued")

    def test_invalid_status_is_rejected(self):
        task = task_store.create_task("profile-a", "Bad state")
        with self.assertRaises(ValueError):
            task_store.update_task("profile-a", task["id"], status="magically_done")


if __name__ == "__main__":
    unittest.main()
