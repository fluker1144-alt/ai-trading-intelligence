"""Run: python3 -m unittest discover tests   (no network, no keys)"""
import os, sys, unittest
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ["AUTOTUBE_FAKE_TTS"] = "1"
from autotube import trends, scriptgen  # noqa: E402


class T(unittest.TestCase):
    def test_blocklist(self):
        self.assertFalse(trends.is_safe("Actor dies in crash"))
        self.assertTrue(trends.is_safe("New smartphone launched today"))
        self.assertTrue(trends.is_safe("Wartime history"))  # whole words only

    def test_template_script(self):
        s = scriptgen.finalize(scriptgen._template(
            {"topic": "Moon mission update", "context": "Agency announced the new mission window. Engineers said tests continue."}),
            {"topic": "Moon mission update", "source": "x"}, "template")
        self.assertGreaterEqual(len(s["scenes"]), 4)
        self.assertLessEqual(len(s["title"]), 70)

    def test_llm_json_parse(self):
        j = scriptgen._extract_json('```json\n{"a": 1}\n```')
        self.assertEqual(j["a"], 1)


if __name__ == "__main__":
    unittest.main()
