import json
import sys
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier
from unittest.mock import Mock, patch


try:
    import duckdb
except ModuleNotFoundError as exc:
    raise unittest.SkipTest(f"DuckDB test dependency is not installed: {exc}") from exc


BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))

from app.db import statcast as statcast_db
from app.db.statcast import data_quality_report, get_statcast_cache_metadata, statcast_connection


class StatcastDbTests(unittest.TestCase):
    def test_catalog_is_shared_but_concurrent_cursors_and_export_settings_are_private(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "sample.parquet"
            with duckdb.connect() as db:
                db.sql("SELECT 'FF' AS pitch_type").write_parquet(str(path))
            barrier = Barrier(2)

            def read(value):
                with statcast_connection(path) as db:
                    db.execute("CREATE TEMP TABLE sample AS SELECT ? AS id FROM statcast_pitches", [value])
                    barrier.wait(timeout=5)
                    return db.execute("SELECT id FROM sample").fetchone()[0]

            with ThreadPoolExecutor(max_workers=2) as pool:
                self.assertEqual(list(pool.map(read, [1, 2])), [1, 2])
            with statcast_connection(path) as db, statcast_connection(path, isolated=True) as export:
                before = db.execute("SELECT current_setting('threads')").fetchone()
                export.execute("SET threads = 1")
                self.assertEqual(db.execute("SELECT current_setting('threads')").fetchone(), before)
                self.assertEqual(db.execute("SELECT count(*) FROM duckdb_tables() WHERE table_name='sample'").fetchone(), (0,))

            with duckdb.connect() as db:
                db.sql("SELECT 1 AS pitcher, 'pitchout' AS description").write_parquet(str(path))
            with statcast_connection(path) as db:
                self.assertEqual(db.execute("SELECT pitcher FROM statcast_pitches").fetchall(), [])

    def test_statcast_view_excludes_unknown_pitch_types(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            parquet_path = Path(temp_dir) / "statcast.parquet"
            duckdb.connect().execute(
                "COPY ("
                "SELECT 'FF' AS pitch_type, 1 AS pitch_id "
                "UNION ALL "
                "SELECT 'UN' AS pitch_type, 2 AS pitch_id "
                "UNION ALL "
                "SELECT 'Unknown' AS pitch_type, 3 AS pitch_id "
                "UNION ALL "
                "SELECT NULL AS pitch_type, 4 AS pitch_id "
                "UNION ALL SELECT ' po ', 5"
                f") TO '{parquet_path.as_posix()}' (FORMAT PARQUET)"
            )

            with statcast_connection(parquet_path) as connection:
                rows = connection.execute(
                    "SELECT pitch_type, pitch_id FROM statcast_pitches ORDER BY pitch_id"
                ).fetchall()

        self.assertEqual(rows, [("FF", 1)])

    def test_manifest_including_pitchouts_cannot_override_filtered_totals(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "statcast.parquet"
            manifest = path.with_suffix(".json")
            with duckdb.connect() as db:
                db.sql("""
                    SELECT 1 AS pitcher, DATE '2025-07-04' AS game_date, * FROM (VALUES
                        ('FF', NULL), ('PO', 'pitchout'), ('SI', 'swinging_pitchout'),
                        ('FF', ' foul_pitchout '), ('Pitchout', NULL)
                    ) t(pitch_type, description)
                """).write_parquet(str(path))
            manifest.write_text(json.dumps({
                "output_path": path.name,
                "cache": {"row_count": 5, "pitcher_count": 1, "pitch_types": ["FF", "SI", "PO"],
                          "seasons": [2025], "data_quality": {"pitch_count": 5}},
            }), encoding="utf-8")
            metadata = get_statcast_cache_metadata(path, manifest)
            self.assertEqual(metadata["source"], "duckdb")
            self.assertEqual(metadata["pitch_count"], 1)
            self.assertEqual(metadata["data_quality"]["pitch_count"], 1)
            self.assertEqual(metadata["pitch_types"], ["FF"])

    def test_stale_manifest_fallback_aggregates_eligible_pitches_in_one_query(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "statcast.parquet"
            manifest = path.with_suffix(".json")
            with duckdb.connect() as db:
                db.sql("""
                    SELECT *, 42 AS arm_angle, 2300 AS release_spin_rate, 0.1 AS plate_x,
                           2.5 AS plate_z, 0.4 AS pfx_x, 96 AS launch_speed FROM (VALUES
                        (2, DATE '2025-06-02', 2025, 'SL', 'hit_into_play_score', 1.1, 12),
                        (1, DATE '2024-04-01', 2024, 'FF', 'hit_into_play', NULL, NULL),
                        (1, DATE '2024-04-02', 2024, 'FF', 'called_strike', 1.0, 20),
                        (1, DATE '2024-04-03', NULL, 'FF', NULL, 1.0, NULL),
                        (3, DATE '2023-04-01', 2023, 'SI', ' swinging_pitchout ', 1.2, 10),
                        (4, DATE '2026-04-01', 2026, 'PO', 'hit_into_play', 1.3, 15)
                    ) t(pitcher, game_date, game_year, pitch_type, description, pfx_z, launch_angle)
                """).write_parquet(str(path))
            manifest.write_text(json.dumps({
                "output_path": path.name,
                "cache": {"pitch_eligibility_version": statcast_db.PITCH_ELIGIBILITY_VERSION - 1,
                          "row_count": 6, "pitcher_count": 4, "seasons": [2026],
                          "data_quality": {"pitch_count": 6}},
            }), encoding="utf-8")

            with statcast_connection(path) as connection:
                tracked = Mock(wraps=connection)
                with patch.object(statcast_db, "statcast_connection") as connect:
                    connect.return_value.__enter__.return_value = tracked
                    metadata = get_statcast_cache_metadata(path, manifest)
                selects = [
                    call.args[0] for call in tracked.execute.call_args_list
                    if call.args[0].lstrip().upper().startswith("SELECT")
                ]
                self.assertEqual(len(selects), 1, selects)
                self.assertEqual(metadata["data_quality"], data_quality_report(connection))

        self.assertEqual(metadata["source"], "duckdb")
        self.assertEqual(metadata["pitch_count"], 4)
        self.assertEqual(metadata["pitcher_count"], 2)
        self.assertEqual(metadata["first_game_date"], "2024-04-01")
        self.assertEqual(metadata["last_game_date"], "2025-06-02")
        self.assertEqual(metadata["seasons"], [2024, 2025])
        self.assertEqual(metadata["pitch_types"], ["FF", "SL"])
        metrics = {metric["key"]: metric for metric in metadata["data_quality"]["metrics"]}
        self.assertEqual(metrics["movement"]["available_rate"], 0.75)
        self.assertEqual(metrics["batted_ball"]["denominator_count"], 2)
        self.assertEqual(metrics["batted_ball"]["available_count"], 1)
        self.assertEqual(metrics["batted_ball"]["missing_rate"], 0.5)

    def test_metadata_handles_missing_columns_and_partial_measurements(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "statcast.parquet"
            with duckdb.connect() as db:
                db.sql("SELECT 0.5 AS pfx_x, 95 AS launch_speed, 10 AS launch_angle").write_parquet(str(path))
            metadata = get_statcast_cache_metadata(path, path.with_suffix(".json"))

        self.assertEqual(metadata["pitch_count"], 1)
        self.assertEqual(metadata["pitcher_count"], 0)
        self.assertIsNone(metadata["first_game_date"])
        self.assertIsNone(metadata["last_game_date"])
        self.assertEqual(metadata["seasons"], [])
        self.assertEqual(metadata["pitch_types"], [])
        metrics = {metric["key"]: metric for metric in metadata["data_quality"]["metrics"]}
        self.assertEqual(metrics["movement"]["missing_fields"], ["pfx_z"])
        self.assertEqual(metrics["movement"]["available_count"], 0)
        self.assertEqual(metrics["movement"]["missing_count"], 1)
        self.assertEqual(metrics["movement"]["missing_rate"], 1.0)
        self.assertEqual(metrics["batted_ball"]["missing_fields"], [])
        self.assertEqual(metrics["batted_ball"]["denominator_count"], 0)
        self.assertIsNone(metrics["batted_ball"]["available_rate"])

    def test_metadata_handles_empty_eligible_sample(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "statcast.parquet"
            with duckdb.connect() as db:
                db.sql("""
                    SELECT 1 AS pitcher, DATE '2025-04-01' AS game_date, 2025 AS game_year,
                           'FF' AS pitch_type, 'pitchout' AS description, 45 AS arm_angle
                """).write_parquet(str(path))
            metadata = get_statcast_cache_metadata(path, path.with_suffix(".json"))

        self.assertEqual(metadata["pitch_count"], 0)
        self.assertEqual(metadata["pitcher_count"], 0)
        self.assertIsNone(metadata["first_game_date"])
        self.assertIsNone(metadata["last_game_date"])
        self.assertEqual(metadata["seasons"], [])
        self.assertEqual(metadata["pitch_types"], [])
        self.assertEqual(metadata["data_quality"]["pitch_count"], 0)
        for metric in metadata["data_quality"]["metrics"]:
            self.assertEqual(metric["denominator_count"], 0)
            self.assertEqual(metric["available_count"], 0)
            self.assertEqual(metric["missing_count"], 0)
            self.assertIsNone(metric["available_rate"])
            self.assertIsNone(metric["missing_rate"])

    def test_data_quality_report_uses_expected_denominators(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            parquet_path = Path(temp_dir) / "statcast.parquet"
            duckdb.connect().execute(
                "COPY ("
                "SELECT 'FF' AS pitch_type, 1 AS pitch_id, 45.0 AS arm_angle, "
                "2400 AS release_spin_rate, 0.5 AS pfx_x, 1.2 AS pfx_z, "
                "0.1 AS plate_x, 2.5 AS plate_z, 'called_strike' AS description, "
                "NULL AS launch_speed, NULL AS launch_angle "
                "UNION ALL "
                "SELECT 'SL' AS pitch_type, 2 AS pitch_id, NULL AS arm_angle, "
                "2500 AS release_spin_rate, NULL AS pfx_x, 0.4 AS pfx_z, "
                "NULL AS plate_x, 2.2 AS plate_z, 'hit_into_play' AS description, "
                "96.0 AS launch_speed, 12.0 AS launch_angle "
                "UNION ALL "
                "SELECT 'CH' AS pitch_type, 3 AS pitch_id, 42.0 AS arm_angle, "
                "NULL AS release_spin_rate, 0.2 AS pfx_x, 1.0 AS pfx_z, "
                "-0.1 AS plate_x, 2.8 AS plate_z, 'hit_into_play' AS description, "
                "NULL AS launch_speed, 20.0 AS launch_angle"
                f") TO '{parquet_path.as_posix()}' (FORMAT PARQUET)"
            )

            with statcast_connection(parquet_path) as connection:
                report = data_quality_report(connection)

        metrics = {metric["key"]: metric for metric in report["metrics"]}
        self.assertEqual(report["pitch_count"], 3)
        self.assertEqual(metrics["arm_angle"]["available_count"], 2)
        self.assertEqual(metrics["spin"]["available_count"], 2)
        self.assertEqual(metrics["movement"]["available_count"], 2)
        self.assertEqual(metrics["plate_location"]["available_count"], 2)
        self.assertEqual(metrics["batted_ball"]["denominator_count"], 2)
        self.assertEqual(metrics["batted_ball"]["available_count"], 1)

    def test_cache_metadata_reads_matching_manifest(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            parquet_path = Path(temp_dir) / "statcast.parquet"
            manifest_path = Path(temp_dir) / "statcast_manifest.json"
            duckdb.connect().execute(
                "COPY ("
                "SELECT 'FF' AS pitch_type, 1 AS pitch_id, 605400 AS pitcher, "
                "DATE '2024-04-01' AS game_date, 2024 AS game_year"
                f") TO '{parquet_path.as_posix()}' (FORMAT PARQUET)"
            )
            manifest_path.write_text(
                json.dumps(
                    {
                        "generated_at": "2026-01-01T00:00:00+00:00",
                        "output_path": str(parquet_path),
                        "date_range": {"start": "2024-04-01", "end": "2024-04-30"},
                        "cache": {
                            "exists": True,
                            "pitch_eligibility_version": statcast_db.PITCH_ELIGIBILITY_VERSION,
                            "row_count": 99,
                            "pitcher_count": 3,
                            "first_game_date": "2024-04-01",
                            "last_game_date": "2024-04-30",
                            "seasons": [2024],
                            "pitch_types": ["FF", "SL"],
                            "data_quality": {"pitch_count": 99, "metrics": []},
                        },
                    }
                ),
                encoding="utf-8",
            )

            with patch.object(statcast_db, "statcast_connection") as connect:
                metadata = get_statcast_cache_metadata(parquet_path, manifest_path)
                connect.assert_not_called()

        self.assertEqual(metadata["source"], "manifest")
        self.assertEqual(metadata["pitch_count"], 99)
        self.assertEqual(metadata["pitcher_count"], 3)
        self.assertEqual(metadata["seasons"], [2024])
        self.assertEqual(metadata["manifest"]["path"], str(manifest_path))

    def test_cache_metadata_falls_back_when_manifest_is_invalid(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            parquet_path = Path(temp_dir) / "statcast.parquet"
            manifest_path = Path(temp_dir) / "statcast_manifest.json"
            duckdb.connect().execute(
                "COPY ("
                "SELECT 'FF' AS pitch_type, 1 AS pitch_id, 605400 AS pitcher, "
                "DATE '2024-04-01' AS game_date, 2024 AS game_year"
                f") TO '{parquet_path.as_posix()}' (FORMAT PARQUET)"
            )
            manifest_path.write_text("{not-json", encoding="utf-8")

            metadata = get_statcast_cache_metadata(parquet_path, manifest_path)

        self.assertEqual(metadata["source"], "duckdb")
        self.assertEqual(metadata["pitch_count"], 1)
        self.assertEqual(metadata["pitcher_count"], 1)

    def test_default_cache_falls_back_to_demo_cache(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            active_parquet_path = Path(temp_dir) / "statcast.parquet"
            active_manifest_path = Path(temp_dir) / "statcast_manifest.json"
            demo_dir = Path(temp_dir) / "demo"
            demo_dir.mkdir()
            demo_parquet_path = demo_dir / "statcast.parquet"
            demo_manifest_path = demo_dir / "statcast_manifest.json"
            duckdb.connect().execute(
                "COPY ("
                "SELECT 'FF' AS pitch_type, 1 AS pitch_id, 605400 AS pitcher, "
                "DATE '2024-04-01' AS game_date, 2024 AS game_year"
                f") TO '{demo_parquet_path.as_posix()}' (FORMAT PARQUET)"
            )
            demo_manifest_path.write_text(
                json.dumps(
                    {
                        "generated_at": "2026-01-01T00:00:00+00:00",
                        "output_path": str(demo_parquet_path),
                        "date_range": {"start": "2024-04-01", "end": "2024-04-01"},
                        "cache": {
                            "exists": True,
                            "pitch_eligibility_version": statcast_db.PITCH_ELIGIBILITY_VERSION,
                            "row_count": 1,
                            "pitcher_count": 1,
                            "first_game_date": "2024-04-01",
                            "last_game_date": "2024-04-01",
                            "seasons": [2024],
                            "pitch_types": ["FF"],
                            "data_quality": {"pitch_count": 1, "metrics": []},
                        },
                    }
                ),
                encoding="utf-8",
            )

            with (
                patch.object(statcast_db, "DEFAULT_STATCAST_PARQUET", active_parquet_path),
                patch.object(statcast_db, "DEFAULT_STATCAST_MANIFEST", active_manifest_path),
                patch.object(statcast_db, "DEMO_STATCAST_PARQUET", demo_parquet_path),
                patch.object(statcast_db, "DEMO_STATCAST_MANIFEST", demo_manifest_path),
            ):
                metadata = get_statcast_cache_metadata(active_parquet_path)

        self.assertEqual(metadata["path"], str(demo_parquet_path))
        self.assertEqual(metadata["source"], "manifest")
        self.assertEqual(metadata["pitch_count"], 1)


if __name__ == "__main__":
    unittest.main()
