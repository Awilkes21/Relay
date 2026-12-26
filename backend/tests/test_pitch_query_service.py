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
    WHIFF_DESCRIPTIONS,
    _build_pitch_heatmap_query,
    _build_pitch_query,
    _duckdb_string_literal,
    get_pitch_data_quality,
    get_pitch_heatmap,
    get_pitch_summary,
    get_pitcher_profile_summary,
    iter_pitch_export_batches,
    list_pitch_filter_options,
    search_pitches,
)

LATEST_ORDER = "ORDER BY game_date DESC, game_pk DESC, at_bat_number DESC, pitch_number DESC"


class PitchGameTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / "doubleheader.parquet"
        with duckdb.connect() as connection:
            connection.sql("""
                SELECT *, 1 AS pitcher, 2025 AS game_year, DATE '2025-06-03' AS game_date,
                    'TOR' AS home_team, 'BAL' AS away_team, 'Top' AS inning_topbot,
                    'R' AS stand, NULL AS events, 2200 AS release_spin_rate, 45 AS arm_angle,
                    0 AS plate_x, 2 AS plate_z, 0 AS pfx_x, 1 AS pfx_z,
                    NULL::DOUBLE AS launch_speed, NULL::DOUBLE AS launch_angle
                FROM (VALUES
                    (102, 9, 1, 'FF', 95, 'swinging_strike'),
                    (101, 40, 3, 'FF', 97, 'missed_bunt'),
                    (102, 9, 2, 'FF', 93, 'swinging_strike_blocked'),
                    (102, 8, 4, 'SL', 85, 'ball')
                ) t(game_pk, at_bat_number, pitch_number, pitch_type, release_speed, description)
            """).write_parquet(str(self.path))

    def test_game_list_and_trends_split_doubleheader_but_not_month(self):
        options = list_pitch_filter_options({"pitcher_id": 1, "game_pk": 101}, self.path)
        self.assertEqual(options["pitch_types"], ["FF"])
        self.assertEqual(options["velocity"], {"min": 97, "max": 97})
        self.assertEqual(
            [(g["game_date"], g["game_pk"], g["opponent_team"], g["pitch_count"]) for g in options["game_dates"]],
            [("2025-06-03", 102, "BAL", 3), ("2025-06-03", 101, "BAL", 1)],
        )
        buckets = get_pitcher_profile_summary({"pitcher_id": 1, "season": 2025}, self.path)["bucketed"]
        self.assertEqual(
            [(r["bucket"], r["game_pk"], r["pitch_type"], r["count"], r["velocity"]) for r in buckets["game"]],
            [("2025-06-03", 101, "FF", 1, 97), ("2025-06-03", 102, "FF", 2, 94),
             ("2025-06-03", 102, "SL", 1, 85)],
        )
        self.assertEqual([(r["bucket"], r["count"]) for r in buckets["month"]], [("2025-06", 3), ("2025-06", 1)])

    def test_limited_sample_and_export_use_game_then_at_bat_then_pitch(self):
        sample = search_pitches({"limit": 3}, self.path, select_fields=["release_speed"])
        self.assertEqual(sample["total_count"], 4)
        self.assertEqual([row["release_speed"] for row in sample["results"]], [93, 95, 85])
        export = iter_pitch_export_batches({"result_order": "oldest"}, ["game_pk", "release_speed"], self.path)
        self.assertEqual([row for batch in export for row in batch], [(101, 97), (102, 85), (102, 95), (102, 93)])

    def test_single_game_filters_apply_to_counts_summaries_quality_and_heatmaps(self):
        for game_pk, count in [(101, 1), (102, 3), (999, 0)]:
            with self.subTest(game_pk=game_pk):
                filters = {"pitcher_id": 1, "game_pk": game_pk, "start_date": "2025-06-03"}
                sample = search_pitches({**filters, "limit": 1}, self.path)
                self.assertEqual(sample["total_count"], count)
                self.assertEqual(get_pitch_summary(filters, self.path)["pitch_count"], count)
                self.assertEqual(get_pitcher_profile_summary(filters, self.path)["pitch_count"], count)
                self.assertEqual(get_pitch_data_quality(filters, self.path)["pitch_count"], count)
                self.assertEqual(get_pitch_heatmap(filters, parquet_path=self.path)["total_count"], count)

    def test_legacy_file_groups_by_date_and_cannot_match_an_explicit_id(self):
        legacy = self.path.with_name("legacy.parquet")
        with duckdb.connect() as connection:
            connection.read_parquet(str(self.path)).project(
                "* EXCLUDE (game_pk, at_bat_number, pitch_number)"
            ).write_parquet(str(legacy))
        options = list_pitch_filter_options({}, legacy)
        self.assertEqual([(g["game_pk"], g["pitch_count"]) for g in options["game_dates"]], [(None, 4)])
        games = get_pitcher_profile_summary({}, legacy)["bucketed"]["game"]
        self.assertEqual([(g["game_pk"], g["count"]) for g in games], [(None, 3), (None, 1)])
        sample = search_pitches({"limit": 1}, legacy, select_fields=["game_pk", "release_speed"])
        self.assertEqual(sample["results"], [{"game_pk": None, "release_speed": 85}])
        self.assertEqual(search_pitches({"game_pk": 101}, legacy)["total_count"], 0)

    def test_whiffs_alias_matches_heatmap_and_preserves_exact_description_filters(self):
        filters = {"description": "whiffs"}
        sample = search_pitches(filters, self.path)
        self.assertCountEqual([row["description"] for row in sample["results"]], WHIFF_DESCRIPTIONS)
        filtered = get_pitch_heatmap(filters, parquet_path=self.path)
        self.assertEqual(filtered["total_count"], 3)
        self.assertEqual(filtered["cells"], get_pitch_heatmap({}, mode="whiffs", parquet_path=self.path)["cells"])
        self.assertEqual(get_pitch_summary({**filters, "game_pk": 102}, self.path)["pitch_count"], 2)
        self.assertEqual(search_pitches({"description": "swinging_strike"}, self.path)["total_count"], 1)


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
                "game_pk": 1234,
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
            "WHERE pitcher = ? AND game_year = ? AND game_pk = ? AND pitch_type = ? "
            "AND balls = ? AND strikes = ? AND (LOWER(player_name) LIKE ?) "
            "AND release_speed >= ? "
            f"AND release_speed <= ? {LATEST_ORDER} LIMIT ?",
        )
        self.assertEqual(
            params,
            [605400, 2024, 1234, "FF", 1, 2, "%skubal%", 95.0, 101.0, 25],
        )

    def test_pitcher_name_filter_matches_display_order(self):
        query, params = _build_pitch_query({"pitcher_name": "Kevin Gausman", "limit": 25})

        self.assertEqual(
            query,
            "SELECT * FROM statcast_pitches "
            "WHERE (LOWER(player_name) LIKE ? OR LOWER(player_name) LIKE ?) "
            f"{LATEST_ORDER} LIMIT ?",
        )
        self.assertEqual(params, ["%kevin gausman%", "%gausman, kevin%", 25])

    def test_defaults_to_limit_100(self):
        query, params = _build_pitch_query({})

        self.assertEqual(
            query,
            f"SELECT * FROM statcast_pitches {LATEST_ORDER} LIMIT ?",
        )
        self.assertEqual(params, [100])

    def test_can_disable_limit(self):
        query, params = _build_pitch_query({"limit": None})

        self.assertEqual(query, f"SELECT * FROM statcast_pitches {LATEST_ORDER}")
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
            f"SELECT * FROM statcast_pitches WHERE strikes > balls {LATEST_ORDER} LIMIT ?",
        )
        self.assertEqual(params, [25])

    def test_builds_query_for_pitch_type_group(self):
        query, params = _build_pitch_query({"pitch_type_group": "fastball", "limit": 25})

        self.assertEqual(
            query,
            "SELECT * FROM statcast_pitches WHERE pitch_type IN (?, ?, ?, ?) "
            f"{LATEST_ORDER} LIMIT ?",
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
