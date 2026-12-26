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
    def test_query_skills_advertise_dates_only_for_explorer_views(self):
        skills = TestClient(app).get("/query/skills").json()["skills"]
        for name, skill in skills.items():
            with self.subTest(skill=name):
                explorer = name not in {"open_pitcher_profile", "compare_pitcher_periods"}
                self.assertEqual("start_date" in skill["args"], explorer)
                self.assertEqual("end_date" in skill["args"], explorer)
                if explorer:
                    self.assertIn("whiffs", skill["args"]["description"])

    @patch.dict("os.environ", {"RELAY_NL_PARSER": "rule_based"})
    @patch("app.services.nl_query_service.list_cached_pitchers", return_value=[
        {"pitcher": 592332, "player_name": "Gausman, Kevin"},
        {"pitcher": 1, "player_name": "Weissert, Greg"},
        {"pitcher": 2, "player_name": "Kolek, Stephen"},
    ])
    def test_real_parser_passes_date_bounds_and_declines_unsafe_scopes(self, _pitchers):
        client = TestClient(app)
        result = client.post("/query", json={"query": "Gausman whiffs table in August 2025"}).json()
        self.assertEqual(result["skill"], "search_pitches")
        self.assertEqual(result["args"], {
            "pitcher_name": "Kevin Gausman", "description": "whiffs", "focus": "table", "season": 2025,
            "start_date": "2025-08-01", "end_date": "2025-08-31",
        })
        for query in ["Greg Maddux", "Stephen Strasburg", "Gausman profile August 2025",
                      "Compare Gausman April 2024 vs April 2025"]:
            with self.subTest(query=query):
                response = client.post("/query", json={"query": query})
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json()["args"], {})
                self.assertTrue(response.json()["warnings"])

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
