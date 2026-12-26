import sys
import tempfile
import unittest
from datetime import date
from pathlib import Path
from unittest.mock import patch


try:
    import duckdb
except ModuleNotFoundError as exc:
    raise unittest.SkipTest(f"DuckDB test dependency is not installed: {exc}") from exc


BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))

from app.services.pitch_compare_service import (
    _period_delta,
    _summarize_period,
    compare_pitcher_periods,
    resolve_pitcher_id_from_cache,
)


class PitchCompareServiceTests(unittest.TestCase):
    def test_same_day_periods_are_cached_by_game_and_date_only_still_combines_them(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "games.parquet"
            legacy = Path(directory) / "legacy.parquet"
            with duckdb.connect() as connection:
                pitches = connection.sql("""
                    SELECT 1 AS pitcher, DATE '2025-06-03' AS game_date, 'FF' AS pitch_type,
                           2200 AS release_spin_rate, 0 AS pfx_x, 1 AS pfx_z, 'ball' AS description,
                           0 AS plate_x, 2 AS plate_z, 'R' AS p_throws, 'L' AS stand, *
                    FROM (VALUES (101, 97), (102, 95), (102, 93)) t(game_pk, release_speed)
                """)
                pitches.write_parquet(str(path))
                pitches.project("* EXCLUDE (game_pk)").write_parquet(str(legacy))

            day = date(2025, 6, 3)
            result = compare_pitcher_periods(
                1, day, day, day, day, path, pitch_type="FF,SL", batter_hand="L", a_game_pk=101, b_game_pk=102,
            )
            self.assertEqual(result["period_a"]["game_pk"], 101)
            self.assertEqual(result["period_b"]["game_pk"], 102)
            self.assertEqual(result["period_a"]["metrics"]["pitch_count"], 1)
            self.assertEqual(result["period_b"]["metrics"]["pitch_count"], 2)
            self.assertEqual(result["deltas"]["average_velocity"]["FF"], -3)

            for cache in (path, legacy):
                result = compare_pitcher_periods(1, day, day, day, day, cache, b_game_pk=101)
                self.assertEqual(result["period_a"]["metrics"]["pitch_count"], 3)
                self.assertEqual(result["period_b"]["metrics"]["pitch_count"], 1 if cache == path else 0)

    def test_shared_period_reuses_only_metrics_for_matching_filters_and_file(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "pitches.parquet"
            path.touch()
            first, second, third = (date(2026, 4, day) for day in [1, 2, 3])
            with patch("app.services.pitch_compare_service._fetch_period_pitches", return_value=[]) as load:
                compare_pitcher_periods(1, first, first, second, second, path)
                compare_pitcher_periods(1, second, second, third, third, path)
                self.assertEqual(load.call_count, 3)
                compare_pitcher_periods(1, first, first, second, second, path, b_pitcher_id=2)
                self.assertEqual(load.call_count, 4)
                compare_pitcher_periods(1, first, first, second, second, path, batter_hand="L")
                self.assertEqual(load.call_count, 6)
                path.write_bytes(b"replacement")
                compare_pitcher_periods(1, first, first, second, second, path)
                self.assertEqual(load.call_count, 8)

    def test_movement_samples_report_each_axis_without_changing_averages(self):
        summary = _summarize_period([
            {"pitch_type": "FF", "pfx_x": -0.5, "pfx_z": 1.0},
            {"pitch_type": "FF", "pfx_x": 0.0, "pfx_z": None},
            {"pitch_type": "FF", "pfx_x": None, "pfx_z": 1.5},
            {"pitch_type": "FF", "pfx_z": 2.0},
            {"pitch_type": "SL"},
        ])
        self.assertEqual(summary["pitch_usage"]["FF"]["count"], 4)
        self.assertEqual(summary["movement_samples"], {
            "FF": {"horizontal": 2, "vertical": 3},
            "SL": {"horizontal": 0, "vertical": 0},
        })
        self.assertEqual(summary["average_horizontal_break"]["FF"], -3.0)
        self.assertEqual(summary["average_induced_vertical_break"]["FF"], 18.0)
        self.assertNotIn("SL", summary["average_horizontal_break"])

    def test_usage_delta_distinguishes_an_empty_sample_from_no_pitches_of_a_type(self):
        fastballs = _summarize_period([{"pitch_type": "FF"}])
        sliders = _summarize_period([{"pitch_type": "SL"}])
        empty = _summarize_period([])

        self.assertEqual(_period_delta(fastballs, sliders)["pitch_usage"]["FF"]["rate"], -1.0)
        self.assertIsNone(_period_delta(fastballs, empty)["pitch_usage"]["FF"]["rate"])
        self.assertIsNone(_period_delta(empty, fastballs)["pitch_usage"]["FF"]["rate"])

    def test_summarizes_pitch_usage_velocity_and_rates(self):
        summary = _summarize_period(
            [
                {
                    "pitch_type": "FF",
                    "release_speed": 96.0,
                    "release_spin_rate": 2400,
                    "pfx_z": 1.5,
                    "pfx_x": -0.75,
                    "description": "called_strike",
                    "plate_x": 0.0,
                    "plate_z": 2.5,
                    "p_throws": "R",
                    "arm_angle": 48.0,
                },
                {
                    "pitch_type": "FF",
                    "release_speed": 98.0,
                    "release_spin_rate": 2600,
                    "pfx_z": 1.7,
                    "pfx_x": -0.5,
                    "description": "swinging_strike",
                    "plate_x": 1.5,
                    "plate_z": 2.5,
                    "p_throws": "R",
                    "arm_angle": 50.0,
                },
                {
                    "pitch_type": "SL",
                    "release_speed": 86.0,
                    "release_spin_rate": 2500,
                    "pfx_z": 0.4,
                    "pfx_x": 0.25,
                    "description": "ball",
                    "plate_x": None,
                    "plate_z": None,
                    "p_throws": "R",
                    "arm_angle": 35.0,
                },
            ]
        )

        self.assertEqual(summary["pitch_count"], 3)
        self.assertEqual(summary["pitch_usage"]["FF"]["count"], 2)
        self.assertAlmostEqual(summary["pitch_usage"]["FF"]["rate"], 2 / 3)
        self.assertEqual(summary["pitch_usage"]["SL"]["count"], 1)
        self.assertEqual(summary["average_velocity"]["FF"], 97.0)
        self.assertEqual(summary["average_velocity"]["SL"], 86.0)
        self.assertEqual(summary["average_spin_rate"]["FF"], 2500)
        self.assertEqual(summary["average_spin_rate"]["SL"], 2500)
        self.assertAlmostEqual(summary["average_induced_vertical_break"]["FF"], 19.2)
        self.assertEqual(summary["average_horizontal_break"]["SL"], 3.0)
        self.assertEqual(summary["average_arm_angle"]["FF"], 49.0)
        self.assertEqual(summary["arm_angle"], 44.333333333333336)
        self.assertAlmostEqual(summary["strike_rate"], 2 / 3)
        self.assertAlmostEqual(summary["whiff_rate"], 1 / 3)
        self.assertAlmostEqual(summary["zone_rate"], 1 / 2)
        self.assertEqual(summary["pitcher_hand"], "R")

    def test_summarize_period_ignores_unknown_pitch_types(self):
        summary = _summarize_period(
            [
                {"pitch_type": "PO", "release_speed": 82.0},
                {"pitch_type": "FF", "description": "pitchout"},
                {
                    "pitch_type": "FF",
                    "release_speed": 96.0,
                    "description": "called_strike",
                    "plate_x": 0.0,
                    "plate_z": 2.5,
                },
                {
                    "pitch_type": "UN",
                    "release_speed": 80.0,
                    "description": "ball",
                    "plate_x": 0.0,
                    "plate_z": 2.5,
                },
                {
                    "pitch_type": None,
                    "release_speed": 82.0,
                    "description": "ball",
                    "plate_x": 0.0,
                    "plate_z": 2.5,
                },
            ]
        )

        self.assertEqual(summary["pitch_count"], 1)
        self.assertEqual(list(summary["pitch_usage"].keys()), ["FF"])
        self.assertEqual(summary["average_velocity"], {"FF": 96.0})

    def test_builds_period_deltas(self):
        period_a = _summarize_period(
            [
                {
                    "pitch_type": "FF",
                    "release_speed": 96.0,
                    "release_spin_rate": 2400,
                    "pfx_z": 1.5,
                    "pfx_x": -0.75,
                    "description": "called_strike",
                    "plate_x": 0.0,
                    "plate_z": 2.5,
                    "arm_angle": 45.0,
                }
            ]
        )
        period_b = _summarize_period(
            [
                {
                    "pitch_type": "FF",
                    "release_speed": 98.0,
                    "release_spin_rate": 2600,
                    "pfx_z": 1.75,
                    "pfx_x": -0.5,
                    "description": "ball",
                    "plate_x": 2.0,
                    "plate_z": 2.5,
                    "arm_angle": 48.0,
                },
                {
                    "pitch_type": "SL",
                    "release_speed": 87.0,
                    "release_spin_rate": 2500,
                    "pfx_z": 0.5,
                    "pfx_x": 0.25,
                    "description": "swinging_strike",
                    "plate_x": 0.0,
                    "plate_z": 2.5,
                    "arm_angle": 35.0,
                },
            ]
        )

        deltas = _period_delta(period_a, period_b)

        self.assertEqual(deltas["pitch_count"], 1)
        self.assertEqual(deltas["pitch_usage"]["FF"]["count"], 0)
        self.assertEqual(deltas["pitch_usage"]["SL"]["count"], 1)
        self.assertEqual(deltas["average_velocity"]["FF"], 2.0)
        self.assertIsNone(deltas["average_velocity"]["SL"])
        self.assertEqual(deltas["average_spin_rate"]["FF"], 200)
        self.assertEqual(deltas["average_induced_vertical_break"]["FF"], 3.0)
        self.assertEqual(deltas["average_horizontal_break"]["FF"], 3.0)
        self.assertEqual(deltas["average_arm_angle"]["FF"], 3.0)
        self.assertEqual(deltas["arm_angle"], -3.5)
        self.assertEqual(deltas["strike_rate"], -0.5)
        self.assertEqual(deltas["whiff_rate"], 0.5)
        self.assertEqual(deltas["zone_rate"], -0.5)

    def test_resolves_pitcher_id_from_cached_name(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            parquet_path = Path(temp_dir) / "statcast.parquet"
            duckdb.connect().execute(
                "COPY ("
                "SELECT 605400 AS pitcher, 'Nola, Aaron' AS player_name "
                "UNION ALL "
                "SELECT 669373 AS pitcher, 'Skubal, Tarik' AS player_name"
                f") TO '{parquet_path.as_posix()}' (FORMAT PARQUET)"
            )

            self.assertEqual(resolve_pitcher_id_from_cache("nola", parquet_path), 605400)
            self.assertEqual(resolve_pitcher_id_from_cache("Aaron Nola", parquet_path), 605400)
            self.assertEqual(resolve_pitcher_id_from_cache("Nola, Aaron", parquet_path), 605400)
            with self.assertRaisesRegex(RuntimeError, "no cached pitcher"):
                resolve_pitcher_id_from_cache("  ", parquet_path)


if __name__ == "__main__":
    unittest.main()
