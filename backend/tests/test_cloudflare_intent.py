import asyncio
import json
import os
import sys
import unittest
from contextlib import nullcontext
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.main import app
from app.services import cloudflare_intent as cloud
from app.services.intent_contract import SYSTEM, schema_for


ENV = {
    "RELAY_NL_PARSER": "cloudflare",
    "CLOUDFLARE_ACCOUNT_ID": "a" * 32,
    "CLOUDFLARE_API_TOKEN": "test-only-secret",
}
QUESTION = "Which offerings did Tarik Skubal prefer with two strikes against lefties in August 2025?"
FILTERED_VIEWS = ("pitch_rows", "location_dots", "location_density", "pitch_mix", "pitch_shape")
FILTERS = {
    "pitcher_name": "Tarik Skubal", "season": 2025, "strikes": 2, "batter_hand": "L",
    "start_date": "2025-08-01", "end_date": "2025-08-31",
}


def response(intent, status=200):
    return nullcontext(httpx.Response(
        status, request=httpx.Request("POST", "https://example.invalid"),
        json={"success": True, "result": {"response": intent}},
    ))


class ProviderLoggingTests(unittest.TestCase):
    @patch.dict(os.environ, ENV)
    def test_verbose_application_logs_do_not_include_provider_request_details(self):
        # Exercise HTTPX's real request logging without making a network call.
        reply = httpx.Response(200, json={"success": True, "result": {"response": {"view": "pitch_mix"}}})
        with (patch.object(httpx.AsyncHTTPTransport, "handle_async_request", return_value=reply),
              self.assertNoLogs(level="INFO")):
            self.assertEqual(asyncio.run(cloud._request(QUESTION, FILTERED_VIEWS)), {"view": "pitch_mix"})


class HostedIntentTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.dict(os.environ, ENV))
        self.enterContext(patch("app.services.nl_query_service.list_cached_pitchers", return_value=[
            {"pitcher": 669373, "player_name": "Skubal, Tarik"},
            {"pitcher": 592332, "player_name": "Gausman, Kevin"},
        ]))
        self.classifier = cloud.CloudflareClassifier()
        self.enterContext(patch.object(cloud, "classifier", self.classifier))
        self.upstream = self.enterContext(patch.object(cloud.httpx, "AsyncClient", autospec=True))
        self.upstream.return_value.__aenter__.return_value = self.upstream.return_value
        self.stream = self.upstream.return_value.stream
        self.stream.return_value = response({"view": "pitch_mix"})
        self.client = TestClient(app)

    def ask(self, question=QUESTION, **kwargs):
        reply = self.client.post("/query", json={"query": question, "allow_cloud": True}, **kwargs)
        self.assertEqual(reply.status_code, 200)
        self.assertNotIn(ENV["CLOUDFLARE_API_TOKEN"], reply.text)
        return reply.json()

    def test_only_valid_server_configuration_and_explicit_boolean_opt_in_allow_cloud(self):
        for invalid in [{"CLOUDFLARE_ACCOUNT_ID": "bad/path"}, {"CLOUDFLARE_API_TOKEN": ""},
                        {"CLOUDFLARE_API_TOKEN": "a\nb"}, {"RELAY_NL_PARSER": "rule_based"}]:
            with patch.dict(os.environ, invalid):
                self.assertEqual(self.client.get("/query/capabilities").json(), {"cloudflare_enabled": False})
                self.assertEqual(self.ask()["parser"], "rule_based")
        capabilities = self.client.get("/query/capabilities")
        self.assertEqual(capabilities.json(), {"cloudflare_enabled": True})
        self.assertEqual(capabilities.headers["cache-control"], "no-store")
        for flags in [{}, {"allow_cloud": False}]:
            reply = self.client.post("/query", json={"query": QUESTION, **flags}).json()
            self.assertEqual(reply["parser"], "rule_based")
            self.assertEqual(reply["args"], FILTERS)
        for value in [1, "true", "false", None]:
            reply = self.client.post("/query", json={"query": QUESTION, "allow_cloud": value})
            self.assertEqual(reply.status_code, 422)
        self.stream.assert_not_called()

    def test_provider_only_selects_view_and_receives_no_history_or_request_headers(self):
        result = self.ask(headers={"Authorization": "private", "X-Forwarded-For": "203.0.113.41"})
        self.assertEqual(result, {
            "skill": "summarize_arsenal", "args": {**FILTERS, "focus": "arsenal"},
            "warnings": [], "parser": "cloudflare",
        })
        self.stream.assert_called_once()
        args, kwargs = self.stream.call_args
        self.assertEqual(args, ("POST", "https://api.cloudflare.com/client/v4/accounts/"
                                + ENV["CLOUDFLARE_ACCOUNT_ID"] + "/ai/run/" + cloud.MODEL))
        self.assertEqual(kwargs["headers"], {"Authorization": "Bearer test-only-secret", "Accept-Encoding": "identity"})
        options = self.upstream.call_args.kwargs
        self.assertFalse(options["trust_env"])
        self.assertFalse(options["follow_redirects"])
        self.assertLessEqual(options["timeout"].read, 5)
        self.assertEqual(kwargs["json"], {
            "messages": [{"role": "system", "content": SYSTEM}, {"role": "user", "content": QUESTION}],
            "response_format": {"type": "json_schema", "json_schema": schema_for(FILTERED_VIEWS)},
            "temperature": 0, "max_tokens": 32, "stream": False,
        })

    def test_known_scopes_and_unresolved_names_do_not_spend_quota(self):
        for question in [
            "Kevin Gausman 2025", "Skubal pitch mix", "Skubal 2025 sliders", "Skubal 2025 whiffs",
            "Show me Kevin Gausman splitters in 2025", "Kevin Gausman splitters in 2025?",
            "Where did Gausman put his splitter?", "What did Tarik Skubal lean on in 2025?",
            "How did Tarik Skubal change?", "Compare Gausman and Skubal 2025",
            "What did Greg Maddux prefer?", "What about Skubal in August?",
            "Find Tarik Skubal sliders in 2025", "Which team will win next season?",
        ]:
            with self.subTest(question=question):
                self.assertEqual(self.ask(question)["parser"], "rule_based")
        self.stream.assert_not_called()

    def test_reaching_for_routes_to_filtered_pitch_mix_with_or_without_consent(self):
        for phrase in ("was Tarik Skubal reaching for", "did Skubal reach for", "does Skubal reach for"):
            question = f"What {phrase} with two strikes against lefties in August 2025?"
            for allow in (True, False):
                with self.subTest(phrase=phrase, allow=allow):
                    result = self.client.post("/query", json={"query": question, "allow_cloud": allow}).json()
                    self.assertEqual(result, {
                        "skill": "summarize_arsenal", "args": {**FILTERS, "focus": "arsenal"},
                        "warnings": [], "parser": "rule_based",
                    })
        self.stream.assert_not_called()

    def test_incompatible_model_views_keep_the_working_search(self):
        for view in ("profile", "compare", "compare_location"):
            self.stream.return_value = response(json.dumps({"view": view}))
            reply = self.ask()
            self.assertEqual(reply["skill"], "search_pitches")
            self.assertEqual(reply["args"], FILTERS)
            self.assertEqual(reply["parser"], "rule_based")
            self.assertTrue(reply["warnings"])
        self.stream.return_value = response({"view": "profile"})
        result = self.ask("Which offerings did Tarik Skubal prefer with two strikes?")
        self.assertEqual(result["args"], {"pitcher_name": "Tarik Skubal", "strikes": 2})
        self.assertEqual(result["parser"], "rule_based")
        self.assertEqual(self.stream.call_count, 4)

    def test_explicit_view_conflicts_and_unsupported_requests_still_clarify(self):
        self.assertEqual(self.ask("Tarik Skubal profile in August 2025")["args"], {})
        self.stream.assert_not_called()
        self.stream.return_value = response({"view": "unsupported"})
        reply = self.ask()
        self.assertEqual(reply["args"], {})
        self.assertEqual(reply["parser"], "cloudflare")
        self.assertTrue(reply["warnings"])
        self.stream.return_value = response(json.dumps({"view": "profile"}))
        result = self.ask("Give me the rundown on Kevin Gausman")
        self.assertEqual(result["skill"], "open_pitcher_profile")
        self.assertEqual(result["args"], {"pitcher_name": "Kevin Gausman"})
        schema = self.stream.call_args.kwargs["json"]["response_format"]["json_schema"]
        self.assertIn("profile", schema["properties"]["view"]["enum"])

    def test_bad_responses_fall_back_without_leaks_or_retries(self):
        for bad in [
            response({"view": "pitch_mix", "season": 2023}),
            response({"view": "arbitrary"}), response({"view": []}), response(None),
            response("{" + " " * cloud.MAX_RESPONSE_BYTES),
            response("not-json"), response("secret", 302), response("secret", 403), response("secret", 500),
            nullcontext(httpx.Response(200, content=b"not-json", request=httpx.Request("POST", "https://example.invalid"))),
        ]:
            with patch.object(cloud, "classifier", cloud.CloudflareClassifier()):
                self.stream.reset_mock()
                self.stream.return_value = bad
                reply = self.ask()
                self.assertEqual(reply["parser"], "rule_based")
                self.assertEqual(reply["args"], FILTERS)
                self.assertTrue(reply["warnings"])
                self.assertNotIn("secret", str(reply))
                self.stream.assert_called_once()

    def test_cooldown_and_failed_requests_count_toward_the_day_limit(self):
        with patch.object(cloud, "monotonic") as clock, patch.object(cloud, "DAILY_ATTEMPTS", 2):
            clock.return_value = 0
            self.stream.side_effect = [response(None, 429), httpx.ReadTimeout("private")]
            self.assertEqual(self.ask()["parser"], "rule_based")
            clock.return_value = 59
            self.assertEqual(self.ask()["parser"], "rule_based")
            self.stream.assert_called_once()
            clock.return_value = 60
            reply = self.ask()
            self.assertEqual(reply["args"], FILTERS)
            self.assertNotIn("private", str(reply))
            clock.return_value = 1800
            self.assertEqual(self.ask()["parser"], "rule_based")
            self.assertEqual(self.stream.call_count, 2)

    def test_daily_free_exhaustion_disables_hosted_calls_until_utc_rollover(self):
        self.stream.side_effect = [
            nullcontext(httpx.Response(429, json={"success": False, "errors": [{"code": 3036}]})),
            response({"view": "pitch_mix"}),
        ]
        with patch.object(cloud, "datetime") as dates, patch.object(cloud, "monotonic") as clock:
            dates.now.return_value = datetime(2026, 1, 1, tzinfo=timezone.utc)
            clock.return_value = 0
            self.assertEqual(self.ask()["parser"], "rule_based")
            clock.return_value = 3600
            self.assertEqual(self.ask()["parser"], "rule_based")
            self.stream.assert_called_once()
            dates.now.return_value = datetime(2026, 1, 2, tzinfo=timezone.utc)
            self.assertEqual(self.ask()["parser"], "cloudflare")

    def test_bad_schema_does_not_disable_other_questions(self):
        self.stream.side_effect = [response({"unknown": True}), response({"view": "pitch_mix"})]
        self.assertEqual(self.ask()["parser"], "rule_based")
        self.assertEqual(self.ask()["parser"], "cloudflare")

    def test_overall_timeout_cancels_slow_stream_and_releases_slot(self):
        class SlowBody(httpx.AsyncByteStream):
            async def __aiter__(self):
                yield b"{"
                await asyncio.sleep(2)
                yield b"}"

        self.stream.return_value = nullcontext(httpx.Response(
            200, request=httpx.Request("POST", "https://example.invalid"), stream=SlowBody(),
        ))
        with patch.object(cloud, "DEADLINE_SECONDS", 0.02):
            self.assertEqual(self.ask()["parser"], "rule_based")
        self.assertGreater(self.classifier._retry_at, 0)
        self.assertFalse(self.classifier._slot.locked())

    def test_busy_or_oversize_question_skips_provider(self):
        with self.classifier._slot:
            self.assertEqual(self.ask()["parser"], "rule_based")
        self.assertEqual(self.ask(QUESTION + " " + "x" * cloud.MAX_QUESTION_BYTES)["parser"], "rule_based")
        self.stream.assert_not_called()

    def test_managed_demo_defaults_to_hosted_only_with_credentials_and_consent(self):
        with patch.dict(os.environ, {"RELAY_DEFAULT_NL_PARSER": "cloudflare"}):
            del os.environ["RELAY_NL_PARSER"]
            self.assertEqual(self.client.post("/query", json={"query": QUESTION}).json()["parser"], "rule_based")
            self.assertEqual(self.ask()["parser"], "cloudflare")
            os.environ["RELAY_NL_PARSER"] = "rule_based"
            self.assertEqual(self.ask()["parser"], "rule_based")
            del os.environ["RELAY_NL_PARSER"]
            for key in ("CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN"):
                with self.subTest(missing=key), patch.dict(os.environ):
                    del os.environ[key]
                    self.assertFalse(cloud.configured())
                    self.assertEqual(self.ask()["parser"], "rule_based")
            self.stream.assert_called_once()

    def test_per_visitor_window_and_global_limit_are_independent(self):
        self.client = TestClient(app, client=("172.19.0.1", 4576))
        with (patch.dict(os.environ, {"RELAY_TRUST_CADDY": "1"}),
              patch.object(cloud, "monotonic") as clock, patch.object(cloud, "datetime") as dates,
              patch.object(cloud, "VISITOR_ATTEMPTS_PER_MINUTE", 1), patch.object(cloud, "DAILY_ATTEMPTS", 3)):
            dates.now.return_value = datetime(2026, 1, 1, tzinfo=timezone.utc)
            clock.return_value = 1
            visitor = {"X-Forwarded-For": "104.16.1.4", "CF-Connecting-IP": "192.0.2.1"}
            other = {"X-Forwarded-For": "104.16.1.4", "CF-Connecting-IP": "192.0.2.2"}
            self.assertEqual(self.ask(headers=visitor)["parser"], "cloudflare")
            self.assertEqual(self.ask(headers={**visitor, "X-Forwarded-For": "2606:4700::1"})["parser"], "rule_based")
            self.assertEqual(self.ask(headers=other)["parser"], "cloudflare")
            clock.return_value = 61
            self.assertEqual(self.ask(headers=visitor)["parser"], "cloudflare")
            self.assertEqual(self.ask(headers=other)["parser"], "rule_based")
            dates.now.return_value = datetime(2026, 1, 2, tzinfo=timezone.utc)
            self.assertEqual(self.ask(headers=other)["parser"], "cloudflare")
            self.assertEqual(self.stream.call_count, 4)

    @patch.dict(os.environ, {"RELAY_TRUST_CADDY": "1"})
    @patch.object(cloud, "VISITOR_ATTEMPTS_PER_MINUTE", 1)
    def test_direct_origin_spoofed_and_duplicate_headers_do_not_create_visitors(self):
        self.client = TestClient(app, client=("172.19.0.1", 4576))
        direct = {"X-Forwarded-For": "192.0.2.1"}
        self.assertEqual(self.ask(headers=direct)["parser"], "cloudflare")
        self.assertEqual(self.ask(headers={**direct, "CF-Connecting-IP": "192.0.2.3"})["parser"], "rule_based")
        self.assertEqual(self.ask(headers={"X-Forwarded-For": "::ffff:192.0.2.1"})["parser"], "rule_based")
        self.assertEqual(self.ask()["parser"], "cloudflare")
        for forwarded in ["", "invalid", "192.0.2.1, 104.16.1.4", "2606:4700::1%zone"]:
            headers = {"X-Forwarded-For": forwarded, "CF-Connecting-IP": "192.0.2.3"}
            self.assertEqual(self.ask(headers=headers)["parser"], "rule_based")
        self.assertEqual(self.ask(headers=[("X-Forwarded-For", "104.16.1.4"),
                                           ("X-Forwarded-For", "203.0.113.4")])["parser"], "rule_based")
        self.assertEqual(self.stream.call_count, 2)

    @patch.object(cloud, "VISITOR_ATTEMPTS_PER_MINUTE", 1)
    def test_public_peer_and_unconfigured_instances_ignore_forwarded_headers(self):
        for peer, trust in [("203.0.113.2", "1"), ("172.18.0.1", "0")]:
            self.client = TestClient(app, client=(peer, 4576))
            with self.subTest(peer=peer), patch.dict(os.environ, {"RELAY_TRUST_CADDY": trust}):
                self.assertEqual(self.ask()["parser"], "cloudflare")
                headers = {"X-Forwarded-For": "104.16.1.4", "CF-Connecting-IP": "192.0.2.3"}
                self.assertEqual(self.ask(headers=headers)["parser"], "rule_based")
        self.assertEqual(self.stream.call_count, 2)
