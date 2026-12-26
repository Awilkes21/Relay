import sys
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

import duckdb


BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))

from app.services.pitch_query_service import (
    EXPORT_BATCH_SIZE,
    _build_pitch_heatmap_query,
    _build_pitch_query,
    _duckdb_string_literal,
    get_pitch_data_quality,
    get_pitch_heatmap,
    iter_pitch_export_batches,
    list_pitch_filter_options,
    search_pitches,
)


class PitchQueryServiceTests(unittest.TestCase):
    def test_filter_options_ignore_only_their_own_constraints(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "scope.parquet"
            with duckdb.connect() as connection:
                connection.sql("""
                    SELECT *, 'R' AS stand, 'ball' AS description, NULL AS events FROM (VALUES
                        (1, 2025, DATE '2025-07-03', 'FF', 95),
                        (1, 2025, DATE '2025-06-05', 'FF', 98),
                        (1, 2025, DATE '2025-07-01', 'SL', 87),
                        (1, 2024, DATE '2024-07-01', 'FF', 94),
                        (1, 2025, DATE '2025-07-01', 'PO', 76),
                        (2, 2025, DATE '2025-07-05', 'SI', 91)
                    ) t(pitcher, game_year, game_date, pitch_type, release_speed)
                """).write_parquet(str(path))
            filters = {"pitcher_id": 1, "season": 2025, "pitch_type": "FF"}
            options = list_pitch_filter_options(filters, path)
            self.assertEqual(options["seasons"], [2024, 2025])
            self.assertEqual(options["pitch_types"], ["FF", "SL"])
            self.assertEqual(options["events"], [])
            self.assertEqual(options["velocity"], {"min": 95, "max": 98})
            scoped = list_pitch_filter_options({**filters, "start_date": "2025-07-01"}, path)
            self.assertEqual(scoped["seasons"], [2025])
            self.assertEqual(scoped["velocity"], {"min": 95, "max": 95})
            self.assertEqual([game["game_date"] for game in scoped["game_dates"]], ["2025-07-03", "2025-06-05"])
            empty = list_pitch_filter_options({**filters, "pitcher_id": 99}, path)
            self.assertEqual(empty["pitch_types"], [])
            self.assertEqual(empty["velocity"], {"min": None, "max": None})
            with patch("app.services.pitch_query_service._build_pitch_count_query") as count:
                self.assertEqual(search_pitches({**filters, "limit": 3}, path)["total_count"], 2)
                count.assert_not_called()
            self.assertEqual(search_pitches({**filters, "limit": 1}, path)["total_count"], 2)

    def test_quality_counts_only_balls_in_play_not_all_events_or_tracked_contact(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "sample.parquet"
            with duckdb.connect() as connection:
                connection.execute("""
                    CREATE TABLE pitches AS SELECT *, 'FF' AS pitch_type, 0 AS plate_x, 2 AS plate_z,
                        0 AS pfx_x, 0 AS pfx_z, 2000 AS release_spin_rate, 45 AS arm_angle FROM (VALUES
                        ('swinging_strike', 'strikeout', NULL, NULL),
                        ('foul', NULL, 81, 55),
                        ('hit_into_play', 'field_out', NULL, NULL),
                        ('hit_into_play_no_out', 'single', 87, 9),
                        ('hit_into_play_score', 'home_run', 103, 26)
                    ) AS t(description, events, launch_speed, launch_angle)
                """)
                connection.execute(f"COPY pitches TO '{path.as_posix()}' (FORMAT PARQUET)")

            def metric(filters):
                quality = get_pitch_data_quality(filters, path)
                return next(item for item in quality["metrics"] if item["key"] == "batted_ball")

            all_pitches = metric({})
            self.assertEqual(all_pitches["denominator_count"], 3)
            self.assertEqual(all_pitches["available_count"], 2)
            strikeouts = metric({"events": "strikeout"})
            self.assertEqual(strikeouts["denominator_count"], 0)
            self.assertIsNone(strikeouts["available_rate"])

    def test_builds_parameterized_query_for_supported_filters(self):
        query, params = _build_pitch_query(
            {
                "pitcher_id": 605400,
                "pitcher_name": "skubal",
                "season": 2024,
                "pitch_type": "FF",
                "balls": 1,
                "strikes": 2,
                "min_velocity": 95.0,
                "max_velocity": 101.0,
                "limit": 25,
            }
        )

        self.assertEqual(
            query,
            "SELECT * FROM statcast_pitches "
            "WHERE pitcher = ? AND game_year = ? AND pitch_type = ? "
            "AND balls = ? AND strikes = ? AND (LOWER(player_name) LIKE ?) "
            "AND release_speed >= ? "
            "AND release_speed <= ? ORDER BY game_date DESC LIMIT ?",
        )
        self.assertEqual(
            params,
            [605400, 2024, "FF", 1, 2, "%skubal%", 95.0, 101.0, 25],
        )

    def test_pitcher_name_filter_matches_display_order(self):
        query, params = _build_pitch_query({"pitcher_name": "Kevin Gausman", "limit": 25})

        self.assertEqual(
            query,
            "SELECT * FROM statcast_pitches "
            "WHERE (LOWER(player_name) LIKE ? OR LOWER(player_name) LIKE ?) "
            "ORDER BY game_date DESC LIMIT ?",
        )
        self.assertEqual(params, ["%kevin gausman%", "%gausman, kevin%", 25])

    def test_defaults_to_limit_100(self):
        query, params = _build_pitch_query({})

        self.assertEqual(
            query,
            "SELECT * FROM statcast_pitches ORDER BY game_date DESC LIMIT ?",
        )
        self.assertEqual(params, [100])

    def test_can_disable_limit(self):
        query, params = _build_pitch_query({"limit": None})

        self.assertEqual(query, "SELECT * FROM statcast_pitches ORDER BY game_date DESC")
        self.assertEqual(params, [])

    def test_export_fetches_on_demand_and_releases_connection_on_early_close(self):
        with (
            patch("app.services.pitch_query_service.statcast_connection") as connect,
            patch("app.services.pitch_query_service.table_columns", return_value={"game_date"}),
        ):
            connection = connect.return_value.__enter__.return_value
            cursor = connection.execute.return_value
            cursor.fetchmany.side_effect = [[("2026-04-01",)], [("2026-04-02",)], []]
            with closing(iter_pitch_export_batches({"limit": 1, "result_order": "random"}, ["game_date"])) as batches:
                self.assertEqual(next(batches), [("2026-04-01",)])
                connection.execute.assert_called_with("SELECT game_date FROM statcast_pitches ORDER BY random()", [])
                cursor.fetchmany.assert_called_once_with(EXPORT_BATCH_SIZE)
                cursor.fetchall.assert_not_called()
                connect.return_value.__exit__.assert_not_called()

            connect.return_value.__exit__.assert_called_once()
            cursor.fetchmany.assert_called_once()

    def test_builds_query_for_count_group(self):
        query, params = _build_pitch_query({"count_group": "ahead", "limit": 25})

        self.assertEqual(
            query,
            "SELECT * FROM statcast_pitches WHERE strikes > balls ORDER BY game_date DESC LIMIT ?",
        )
        self.assertEqual(params, [25])

    def test_builds_query_for_pitch_type_group(self):
        query, params = _build_pitch_query({"pitch_type_group": "fastball", "limit": 25})

        self.assertEqual(
            query,
            "SELECT * FROM statcast_pitches WHERE pitch_type IN (?, ?, ?, ?) "
            "ORDER BY game_date DESC LIMIT ?",
        )
        self.assertEqual(params, ["FF", "SI", "FC", "FA", 25])

    def test_escapes_duckdb_string_literals(self):
        self.assertEqual(
            _duckdb_string_literal("C:/relay/o'clock.parquet"),
            "'C:/relay/o''clock.parquet'",
        )

    def test_builds_heatmap_query_with_supported_filters(self):
        query, params, domain = _build_pitch_heatmap_query(
            {
                "pitcher_id": 605400,
                "pitch_type": "FF",
                "batter_hand": "R",
            },
            x_bins=25,
            z_bins=25,
        )

        self.assertIn("GROUP BY x_bin, z_bin", query)
        self.assertIn("pitcher = ? AND pitch_type = ? AND stand = ?", query)
        self.assertIn("plate_x >= ? AND plate_x < ?", query)
        self.assertEqual(
            params,
            [-2.5, 0.2, 0.0, 0.2, 605400, "FF", "R", -2.5, 2.5, 0.0, 5.0],
        )
        self.assertEqual(domain["x_min"], -2.5)
        self.assertEqual(domain["z_max"], 5.0)

    def test_builds_heatmap_query_for_whiffs_mode(self):
        query, _params, _domain = _build_pitch_heatmap_query({}, x_bins=25, z_bins=25, mode="whiffs")

        self.assertIn(
            "description IN ('swinging_strike', 'swinging_strike_blocked', 'missed_bunt')",
            query,
        )

    def test_builds_heatmap_query_for_hard_contact_mode(self):
        query, _params, _domain = _build_pitch_heatmap_query(
            {},
            x_bins=25,
            z_bins=25,
            mode="hard_contact",
        )

        self.assertIn("launch_speed >= 95", query)

    def test_heatmap_cells_keep_outcome_denominators_and_every_pitch_type(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "sample.parquet"
            with duckdb.connect() as connection:
                connection.execute("""
                    CREATE TABLE pitches AS SELECT * FROM (VALUES
                        (0.01, 2.43, 'FF', 95.0, 90.0),
                        (0.01, 2.43, 'SL', 88.0, NULL),
                        (0.01, 2.43, 'SL', NULL, NULL),
                        (0.21, 2.43, 'PO', 85.0, NULL),
                        (0.21, 2.43, 'FF', 96.0, 100.0)
                    ) AS t(plate_x, plate_z, pitch_type, release_speed, launch_speed)
                """)
                connection.execute(f"COPY pitches TO '{path.as_posix()}' (FORMAT PARQUET)")

            result = get_pitch_heatmap({}, x_bins=25, z_bins=25, mode="all", parquet_path=path)
            self.assertEqual(result["total_count"], 4)
            self.assertEqual(len(result["cells"]), 2)
            first, second = result["cells"]
            self.assertEqual(first["pitch_type_counts"], {"FF": 1, "SL": 2})
            self.assertEqual(first["velocity_count"], 2)
            self.assertIsNone(first["average_velocity"])
            self.assertEqual(second["average_velocity"], 96)
            self.assertEqual(first["exit_velocity_count"], 1)
            self.assertEqual(first["average_exit_velocity"], 90)
            self.assertEqual(second["pitch_type_counts"], {"FF": 1})


if __name__ == "__main__":
    unittest.main()
