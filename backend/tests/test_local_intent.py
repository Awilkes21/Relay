import json
import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.services import local_intent as client
from app.services.nl_query_service import ModelIntentParser, QueryContext, create_intent_parser


INTENT = {"view": "pitch_mix"}
VIEWS = ("pitch_rows", "pitch_mix")
CONTEXT = QueryContext(cached_pitchers=[{"player_name": "Gausman, Kevin"}, {"player_name": "Cease, Dylan"}])


class LocalClientTests(unittest.TestCase):
    @staticmethod
    def envelope(intent):
        return json.dumps({"done": True, "message": {"content": json.dumps(intent)}}).encode()

    @patch.object(client, "HTTPConnection")
    def test_wire_contract(self, connect):
        conn = connect.return_value
        res = conn.getresponse.return_value
        res.status = 200
        res.read.return_value = self.envelope(INTENT)
        question = "What did Gausman lean on?"
        self.assertEqual(client.interpret(question, VIEWS), INTENT)
        connect.assert_called_once_with("127.0.0.1", 11434, timeout=20)
        method, path, data, _headers = conn.request.call_args.args
        self.assertEqual((method, path), ("POST", "/api/chat"))
        payload = json.loads(data)
        self.assertEqual(payload["format"]["properties"]["view"]["enum"], [*VIEWS, "unsupported"])
        self.assertFalse(payload["stream"])
        self.assertNotIn("tools", payload)
        self.assertEqual(payload["messages"][-1], {"role": "user", "content": question})
        conn.close.assert_called_once()

    @patch.object(client, "HTTPConnection")
    def test_malformed_unknown_oversize_and_redirect_rejected(self, connect):
        res = connect.return_value.getresponse.return_value
        for status, body in [(302, b""), (200, b"{"), (200, b" " * 16385),
                             (200, self.envelope({**INTENT, "sql": "ignored"})),
                             (200, self.envelope({**INTENT, "pitch": "invented"})),
                             (200, self.envelope({})), (200, b'{"done":false}')]:
            with self.subTest(status=status, length=len(body)):
                res.status, res.read.return_value = status, body
                with self.assertRaises(ValueError):
                    client.interpret("question", VIEWS)

    @patch.object(client, "HTTPConnection")
    def test_busy_does_not_queue_or_connect(self, connect):
        with client._slot:
            with self.assertRaisesRegex(ValueError, "busy"):
                client.interpret("question", VIEWS)
        connect.assert_not_called()


class HybridParserTests(unittest.TestCase):
    def parse(self, question, **fields):
        with patch.object(client, "interpret", return_value=INTENT | fields):
            return ModelIntentParser().parse(question, CONTEXT)

    def test_conversational_mix_with_grounded_filters(self):
        result = self.parse("Which offerings did Gausman prefer in 2025 versus lefties?")
        self.assertEqual(result.skill, "summarize_arsenal")
        self.assertEqual(result.args, {"pitcher_name": "Kevin Gausman", "focus": "arsenal",
                                       "season": 2025, "batter_hand": "L"})
        self.assertEqual(result.parser, "ollama")

    def test_explicit_profile_pitch_beats_model_guess(self):
        result = self.parse("Kevin Gausman FS profiel 2025", pitch="slider")
        self.assertEqual(result.skill, "open_pitcher_profile")
        self.assertEqual(result.args["pitch_type"], "FS")

    def test_season_range_is_not_velocity(self):
        result = self.parse("How did Gausman change between 2024 and 2025?", view="compare")
        self.assertEqual(result.args["period_a_season"], 2024)
        self.assertEqual(result.args["period_b_season"], 2025)
        self.assertFalse(result.warnings)

    def test_no_invented_comparisons_or_unfiltered_results(self):
        for question, view in [("Predict Gausman's next game", "unsupported"),
                               ("Compare Gausman", "compare"),
                               ("Gausman profile against lefties", "profile")]:
            with self.subTest(question=question):
                result = self.parse(question, view=view)
                self.assertEqual(result.args, {})
                self.assertTrue(result.warnings)

    def test_model_preserves_date_and_whiff_filters_even_on_incompatible_views(self):
        query = "Which Gausman offerings got whiffs in August 2025?"
        for view in ("pitch_rows", "pitch_mix", "pitch_shape", "location_density"):
            with self.subTest(view=view):
                result = self.parse(query, view=view)
                self.assertEqual(result.parser, "ollama")
                self.assertEqual(result.args["start_date"], "2025-08-01")
                self.assertEqual(result.args["end_date"], "2025-08-31")
                if view == "location_density":
                    self.assertEqual(result.args["mode"], "whiffs")
                    self.assertNotIn("description", result.args)
                else:
                    self.assertEqual(result.args["description"], "whiffs")
        for view in ("profile", "compare", "compare_table"):
            with self.subTest(view=view):
                result = self.parse(query, view=view)
                self.assertEqual(result.parser, "rule_based")
                self.assertEqual(result.args, {
                    "pitcher_name": "Kevin Gausman", "season": 2025,
                    "start_date": "2025-08-01", "end_date": "2025-08-31", "description": "whiffs",
                })
                self.assertTrue(result.warnings)

    @patch.object(client, "interpret")
    def test_date_clarifications_and_homepage_rules_do_not_call_model(self, interpret):
        for query in ["Gausman whiffs in August", "Profile of Gausman on 2025-05-01",
                      "Compare Gausman and Cease in July 2025"]:
            with self.subTest(query=query):
                result = ModelIntentParser().parse(query, CONTEXT)
                self.assertEqual(result.args, {})
                self.assertTrue(result.warnings)
        self.assertEqual(ModelIntentParser().parse("How does Gausman's splitter look?", CONTEXT).skill,
                         "open_pitcher_profile")
        self.assertEqual(ModelIntentParser().parse("How did Cease change?", CONTEXT).skill,
                         "compare_pitcher_periods")
        interpret.assert_not_called()

    @patch.object(client, "interpret")
    def test_default_and_ambiguous_queries_do_not_call_model(self, interpret):
        with patch.dict(os.environ, {"RELAY_NL_PARSER": "rule_based"}):
            self.assertEqual(create_intent_parser().parse("Gausman", CONTEXT).parser, "rule_based")
        for question in ["nobody", "Kevin Gausman vs Cease", "Gausmania"]:
            self.assertNotIn("pitcher_name", ModelIntentParser().parse(question, CONTEXT).args)
        for question in ["Gausman 2025", "Gausman pitch mix", "Gausman slider profile", "Cease table",
                         "Where did Gausman put his splitter?"]:
            self.assertEqual(ModelIntentParser().parse(question, CONTEXT).parser, "rule_based")
        interpret.assert_not_called()

    @patch.object(client, "interpret", side_effect=ValueError("offline"))
    def test_offline_model_falls_back(self, _interpret):
        with patch.dict(os.environ, {"RELAY_NL_PARSER": "ollama"}):
            result = create_intent_parser().parse("Which offerings did Gausman prefer in 2025?", CONTEXT)
        self.assertEqual(result.parser, "rule_based")
        self.assertEqual(result.args["season"], 2025)
        self.assertTrue(result.warnings)
