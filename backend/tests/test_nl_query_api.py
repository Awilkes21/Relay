import sys
import unittest
from pathlib import Path
from unittest.mock import patch

try:
    from fastapi.testclient import TestClient
except (ModuleNotFoundError, RuntimeError) as exc:
    raise unittest.SkipTest(f"FastAPI test dependencies are not installed: {exc}") from exc


BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))

from app.main import app


class NaturalLanguageQueryApiTests(unittest.TestCase):
    def test_post_query_returns_skill_call(self):
        payload = {
            "skill": "get_pitch_heatmap",
            "args": {
                "pitcher_name": "Paul Skenes",
                "pitch_type": "FF",
                "mode": "whiffs",
            },
            "warnings": [],
            "parser": "rule_based",
        }

        with patch("app.api.nl_query.parse_natural_language_query", return_value=payload) as parse:
            response = TestClient(app).post(
                "/query",
                json={"query": "show Skenes fastball whiff heatmap"},
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), payload)
        parse.assert_called_once_with("show Skenes fastball whiff heatmap")

    def test_post_query_returns_non_executable_club_warning_for_both_parsers(self):
        pitchers = [{"pitcher": 592332, "player_name": "Gausman, Kevin"}]
        for provider in ("rule_based", "ollama"):
            with (
                self.subTest(provider=provider),
                patch.dict("os.environ", {"RELAY_NL_PARSER": provider}),
                patch("app.services.nl_query_service.list_cached_pitchers", return_value=pitchers),
                patch("app.services.local_intent.interpret", return_value={"view": "pitch_mix"}) as interpret,
            ):
                response = TestClient(app).post(
                    "/query", json={"query": "How did Gausman get hitters out for Toronto in 2026?"}
                )

                self.assertEqual(response.status_code, 200)
                result = response.json()
                self.assertEqual(result["args"], {})
                self.assertEqual(result["warnings"], [
                    "Ask recognized a pitching club in your question, but cannot filter by club yet. "
                    "In Teams, choose the club and season, then click Explore beside the pitcher."
                ])
                interpret.assert_not_called()

    def test_query_requires_text(self):
        response = TestClient(app).post("/query", json={"query": ""})

        self.assertEqual(response.status_code, 422)


if __name__ == "__main__":
    unittest.main()
