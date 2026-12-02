import unittest

from app.llm_provider import OllamaProvider


class LLMProviderTests(unittest.TestCase):
    def test_ollama_provider_is_model_configurable(self):
        provider = OllamaProvider(
            "http://127.0.0.1:11434/",
            "llama3:latest",
            "nomic-embed-text",
        )
        self.assertEqual(provider.base_url, "http://127.0.0.1:11434")
        self.assertEqual(provider.model, "llama3:latest")
        self.assertEqual(provider.embedding_model, "nomic-embed-text")

    def test_provider_exposes_chat_and_embedding_contract(self):
        provider = OllamaProvider(
            "http://127.0.0.1:11434",
            "llama3:latest",
            "nomic-embed-text",
        )
        self.assertTrue(callable(provider.chat))
        self.assertTrue(callable(provider.embed))


if __name__ == "__main__":
    unittest.main()
