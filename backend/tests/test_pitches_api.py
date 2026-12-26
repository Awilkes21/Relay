import asyncio
import csv
import sys
import unittest
from io import StringIO
from pathlib import Path
from unittest.mock import patch

import duckdb

try:
    from fastapi.testclient import TestClient
except (ModuleNotFoundError, RuntimeError) as exc:
    raise unittest.SkipTest(f"FastAPI test dependencies are not installed: {exc}") from exc


BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))

from app.api.pitches import PITCH_FIELDS
from app.main import app


class PitchesApiTests(unittest.TestCase):
    def test_get_pitches_returns_count_and_compact_results(self):
        row = {
            "game_date": "2024-04-01",
            "game_pk": 712345,
            "player_name": "Example Pitcher",
            "pitcher": 605400,
            "batter": 123456,
            "pitch_type": "FF",
            "release_speed": 97.5,
            "release_spin_rate": 2450,
            "arm_angle": 48.0,
            "pfx_x": -0.75,
            "pfx_z": 1.42,
            "plate_x": -0.2,
            "plate_z": 2.6,
            "balls": 1,
            "strikes": 2,
            "description": "called_strike",
            "events": None,
            "extra_column": "ignored",
        }

        with patch(
            "app.api.pitches.search_pitches",
            return_value={"total_count": 42, "results": [row]},
        ) as search:
            response = TestClient(app).get(
                "/pitches",
                params={
                    "pitcher_id": 605400,
                    "pitcher_name": "skubal",
                    "season": 2024,
                    "game_pk": 712345,
                    "pitch_type": "FF",
                    "balls": 1,
                    "strikes": 2,
                    "min_velocity": 95,
                    "max_velocity": 100,
                    "limit": 10,
                },
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(),
            {
                "count": 1,
                "total_count": 42,
                "movement": {
                    "raw_pitch_fields": {
                        "pfx_x": "horizontal movement in feet from Statcast",
                        "pfx_z": "vertical movement in feet from Statcast",
                    },
                    "display": "Relay displays pfx_x and pfx_z as inches by multiplying by 12.",
                },
                "results": [
                    {
                        "game_date": "2024-04-01",
                        "game_pk": 712345,
                        "player_name": "Example Pitcher",
                        "pitcher": 605400,
                        "batter": 123456,
                        "batter_name": None,
                        "p_throws": None,
                        "stand": None,
                        "pitch_type": "FF",
                        "release_speed": 97.5,
                        "release_spin_rate": 2450,
                        "release_pos_x": None,
                        "release_pos_z": None,
                        "arm_angle": 48.0,
                        "pfx_x": -0.75,
                        "pfx_z": 1.42,
                        "plate_x": -0.2,
                        "plate_z": 2.6,
                        "launch_speed": None,
                        "launch_angle": None,
                        "bb_type": None,
                        "hit_distance_sc": None,
                        "estimated_ba_using_speedangle": None,
                        "estimated_woba_using_speedangle": None,
                        "woba_value": None,
                        "balls": 1,
                        "strikes": 2,
                        "description": "called_strike",
                        "events": None,
                        "on_1b": None,
                        "on_2b": None,
                        "on_3b": None,
                    }
                ],
            },
        )
        search.assert_called_once()
        self.assertEqual(
            search.call_args.args[0],
            {
                "pitcher_id": 605400,
                "pitcher_name": "skubal",
                "season": 2024,
                "game_pk": 712345,
                "start_date": None,
                "end_date": None,
                "pitch_type": "FF",
                "pitch_type_group": None,
                "balls": 1,
                "strikes": 2,
                "min_velocity": 95.0,
                "max_velocity": 100.0,
                "batter_hand": None,
                "description": None,
                "events": None,
                "base_state": None,
                "count_group": None,
                "location_filter": None,
                "result_order": "latest",
                "limit": 10,
            },
        )
        self.assertIn("select_fields", search.call_args.kwargs)

    def test_rejects_impossible_dates_and_reversed_ranges_before_querying(self):
        client = TestClient(app)
        for params in ({"start_date": "2025-02-29"}, {"end_date": "2025-09-31"},
                       {"start_date": "2025-09-23", "end_date": "2025-09-22"}):
            with self.subTest(params=params):
                self.assertEqual(client.get("/pitches", params=params).status_code, 422)

    def test_game_pk_requires_one_positive_integer(self):
        client = TestClient(app)
        for value in ("0", "-1", "1,2"):
            with self.subTest(value=value):
                self.assertEqual(client.get("/pitches", params={"game_pk": value}).status_code, 422)

    def test_whiff_export_is_scoped_to_the_selected_game(self):
        with duckdb.connect() as connection:
            connection.execute("""
                CREATE VIEW statcast_pitches AS SELECT DATE '2025-06-03' AS game_date, * FROM (VALUES
                    (101, 'swinging_strike'), (102, 'swinging_strike_blocked'),
                    (102, 'missed_bunt'), (102, 'ball')
                ) t(game_pk, description)
            """)
            with patch("app.services.pitch_query_service.statcast_connection", return_value=connection):
                response = TestClient(app).get("/pitches/export", params={"game_pk": 102, "description": "whiffs"})

        self.assertEqual(response.status_code, 200)
        rows = list(csv.DictReader(StringIO(response.text)))
        self.assertCountEqual([(row["game_pk"], row["description"]) for row in rows],
                              [("102", "swinging_strike_blocked"), ("102", "missed_bunt")])

    def test_rejects_invalid_velocity_range(self):
        response = TestClient(app).get(
            "/pitches",
            params={"min_velocity": 100, "max_velocity": 90},
        )

        self.assertEqual(response.status_code, 422)

    def test_get_pitch_summary_uses_filters(self):
        summary = {
            "pitch_count": 42,
            "arsenal": [
                {
                    "pitch_type": "FF",
                    "count": 30,
                    "velocity": 96.1,
                    "spin": 2400,
                    "ivb": 15.2,
                    "hb": -8.3,
                    "strikes": 20,
                    "whiffs": 6,
                    "located_count": 29,
                    "zone_count": 14,
                    "balls_in_play": 8,
                    "contacted_count": 7,
                    "hard_contact_count": 2,
                    "average_exit_velocity": 88.2,
                    "max_exit_velocity": 103.5,
                }
            ],
        }

        with patch("app.api.pitches.get_pitch_summary", return_value=summary) as get_summary:
            response = TestClient(app).get(
                "/pitches/summary",
                params={"pitcher_id": 605400, "season": 2024, "pitch_type": "FF"},
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), summary)
        get_summary.assert_called_once()
        self.assertEqual(get_summary.call_args.args[0]["pitcher_id"], 605400)
        self.assertEqual(get_summary.call_args.args[0]["season"], 2024)
        self.assertEqual(get_summary.call_args.args[0]["pitch_type"], "FF")

    def test_export_returns_every_match_in_order_across_csv_batches(self):
        with duckdb.connect() as connection:
            connection.execute("""
                CREATE VIEW statcast_pitches AS SELECT * FROM (VALUES
                    (DATE '2026-04-03', 'Example, Pat', 605400, 97.50),
                    (DATE '2026-04-02', 'Other, Sam', 123456, 95.20),
                    (DATE '2026-04-01', 'Example, Pat', 605400, NULL)
                ) AS t(game_date, player_name, pitcher, release_speed)
            """)
            with (
                patch("app.services.pitch_query_service.statcast_connection", return_value=connection),
                patch("app.services.pitch_query_service.EXPORT_BATCH_SIZE", 1),
            ):
                response = TestClient(app).get(
                    "/pitches/export",
                    params={"pitcher_id": 605400, "result_order": "oldest", "limit": 1},
                )

        self.assertEqual(response.status_code, 200)
        self.assertIn("text/csv", response.headers["content-type"])
        self.assertEqual(response.headers["content-disposition"], 'attachment; filename="relay-pitches.csv"')
        reader = csv.DictReader(StringIO(response.text))
        self.assertEqual(reader.fieldnames, PITCH_FIELDS)
        rows = list(reader)
        self.assertEqual([row["game_date"] for row in rows], ["2026-04-01", "2026-04-03"])
        self.assertEqual(rows[0]["player_name"], "Example, Pat")
        self.assertEqual(rows[0]["batter_name"], "")
        self.assertEqual([row["release_speed"] for row in rows], ["", "97.5"])

    def test_empty_export_has_only_the_header(self):
        with duckdb.connect() as connection:
            connection.execute("CREATE VIEW statcast_pitches AS SELECT CURRENT_DATE AS game_date WHERE FALSE")
            with patch("app.services.pitch_query_service.statcast_connection", return_value=connection):
                response = TestClient(app).get("/pitches/export")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.text, ",".join(PITCH_FIELDS) + "\r\n")

    def test_export_reports_missing_cache_before_streaming(self):
        with patch("app.services.pitch_query_service.statcast_connection", side_effect=FileNotFoundError("missing cache")):
            response = TestClient(app).get("/pitches/export")

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {"detail": "missing cache"})

    def test_export_disconnect_closes_batches_without_draining_them(self):
        def batches():
            for i in range(50):
                yield [(i,)]
            self.fail("The disconnected export was drained")

        async def receive():
            await sent.wait()
            return {"type": "http.disconnect"}

        async def send(message):
            if message["type"] == "http.response.body":
                sent.set()

        sent = asyncio.Event()
        scope = {"type": "http", "method": "GET", "path": "/pitches/export", "headers": [], "query_string": b""}
        stream = batches()
        with patch("app.api.pitches.iter_pitch_export_batches", return_value=stream):
            asyncio.run(asyncio.wait_for(app(scope, receive, send), timeout=5))

        self.assertTrue(sent.is_set())
        self.assertIsNone(next(stream, None))

    def test_get_profile_pitches_requires_pitcher_and_season_and_disables_limit(self):
        row = {
            "game_date": "2024-04-01",
            "player_name": "Example Pitcher",
            "pitcher": 605400,
            "pitch_type": "FF",
            "release_speed": 97.5,
        }

        with patch(
            "app.api.pitches.search_pitches",
            return_value={"total_count": 1, "results": [row]},
        ) as search:
            response = TestClient(app).get(
                "/pitches/profile",
                params={"pitcher_id": 605400, "season": 2024},
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["count"], 1)
        self.assertIsNone(response.json()["results"][0]["game_pk"])
        search.assert_called_once()
        self.assertEqual(search.call_args.args[0]["limit"], None)
        self.assertEqual(search.call_args.args[0]["result_order"], "oldest")
        self.assertIn("select_fields", search.call_args.kwargs)

    def test_get_profile_pitches_requires_scoped_profile_filters(self):
        missing_pitcher = TestClient(app).get("/pitches/profile", params={"season": 2024})
        missing_season = TestClient(app).get("/pitches/profile", params={"pitcher_id": 605400})

        self.assertEqual(missing_pitcher.status_code, 422)
        self.assertEqual(missing_season.status_code, 422)

    def test_get_profile_summary_requires_pitcher_and_season(self):
        summary = {
            "pitch_count": 100,
            "metrics": {
                "strike_rate": 0.65,
                "whiff_rate": 0.28,
                "zone_rate": 0.52,
            },
            "arsenal": [],
            "bucketed": {"game": [], "month": []},
            "clubs": [{"team": "DET", "pitch_count": 100}],
        }

        with patch("app.api.pitches.get_pitcher_profile_summary", return_value=summary) as get_summary:
            response = TestClient(app).get(
                "/pitches/profile/summary",
                params={"pitcher_id": 605400, "season": 2024},
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), summary)
        get_summary.assert_called_once()
        self.assertEqual(get_summary.call_args.args[0]["pitcher_id"], 605400)
        self.assertEqual(get_summary.call_args.args[0]["season"], 2024)

    def test_get_profile_summary_requires_scoped_profile_filters(self):
        missing_pitcher = TestClient(app).get("/pitches/profile/summary", params={"season": 2024})
        missing_season = TestClient(app).get("/pitches/profile/summary", params={"pitcher_id": 605400})

        self.assertEqual(missing_pitcher.status_code, 422)
        self.assertEqual(missing_season.status_code, 422)

    def test_get_pitch_heatmap_uses_same_filters(self):
        heatmap = {
            "mode": "whiffs",
            "x_bins": 25,
            "z_bins": 25,
            "domain": {"x_min": -2.5, "x_max": 2.5, "z_min": 0.0, "z_max": 5.0},
            "total_count": 12,
            "max_count": 4,
            "cells": [
                {
                    "x_bin": 10,
                    "z_bin": 14,
                    "x_start": -0.5,
                    "x_end": -0.3,
                    "z_start": 2.8,
                    "z_end": 3.0,
                    "count": 4,
                    "density": 1.0,
                }
            ],
        }

        with patch("app.api.pitches.get_pitch_heatmap", return_value=heatmap) as get_heatmap:
            response = TestClient(app).get(
                "/pitches/heatmap",
                params={
                    "pitcher_id": 605400,
                    "pitcher_name": "skubal",
                    "season": 2024,
                    "pitch_type": "FF",
                    "balls": 1,
                    "strikes": 2,
                    "batter_hand": "R",
                    "x_bins": 25,
                    "z_bins": 25,
                    "mode": "whiffs",
                },
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), heatmap)
        get_heatmap.assert_called_once_with(
            {
                "pitcher_id": 605400,
                "pitcher_name": "skubal",
                "season": 2024,
                "start_date": None,
                "end_date": None,
                "pitch_type": "FF",
                "pitch_type_group": None,
                "balls": 1,
                "strikes": 2,
                "min_velocity": None,
                "max_velocity": None,
                "batter_hand": "R",
                "description": None,
                "events": None,
                "base_state": None,
                "count_group": None,
                "location_filter": None,
            },
            x_bins=25,
            z_bins=25,
            mode="whiffs",
        )

    def test_pitch_options_use_context_but_ignore_velocity_bounds(self):
        options = {
            "seasons": [2024],
            "game_dates": [],
            "pitch_types": ["FF"],
            "batter_hands": ["R"],
            "descriptions": [],
            "events": [],
            "velocity": {"min": 94.2, "max": 98.7},
        }

        with patch("app.api.pitches.list_pitch_filter_options", return_value=options) as list_options:
            response = TestClient(app).get(
                "/pitch-options",
                params={
                    "pitcher_name": "skubal",
                    "season": 2024,
                    "pitch_type": "FF",
                    "start_date": "2024-04-01",
                    "end_date": "2024-04-15",
                    "min_velocity": 95,
                    "max_velocity": 100,
                },
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), options)
        list_options.assert_called_once_with(
            {
                "pitcher_id": None,
                "pitcher_name": "skubal",
                "season": 2024,
                "start_date": "2024-04-01",
                "end_date": "2024-04-15",
                "pitch_type": "FF",
                "pitch_type_group": None,
                "balls": None,
                "strikes": None,
                "min_velocity": None,
                "max_velocity": None,
                "batter_hand": None,
                "description": None,
                "events": None,
                "base_state": None,
                "count_group": None,
                "location_filter": None,
            }
        )

    def test_get_cache_metadata_returns_service_payload(self):
        metadata = {
            "path": "C:/repos/Relay/data/statcast.parquet",
            "file_size_bytes": 123,
            "pitch_count": 10,
            "pitcher_count": 1,
            "first_game_date": "2024-04-01",
            "last_game_date": "2024-04-02",
            "seasons": [2024],
            "pitch_types": ["FF"],
            "data_quality": {
                "pitch_count": 10,
                "metrics": [
                    {
                        "key": "arm_angle",
                        "label": "Arm Angle",
                        "fields": ["arm_angle"],
                        "denominator": "all_pitches",
                        "denominator_count": 10,
                        "available_count": 8,
                        "missing_count": 2,
                        "missing_rate": 0.2,
                        "available_rate": 0.8,
                        "missing_fields": [],
                    }
                ],
            },
        }

        with patch("app.api.pitches.get_cache_metadata", return_value=metadata) as get_metadata:
            response = TestClient(app).get("/cache/metadata")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), metadata)
        get_metadata.assert_called_once_with()


if __name__ == "__main__":
    unittest.main()
