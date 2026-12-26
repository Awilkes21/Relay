import json
import shutil
import sys
import tempfile
import unittest
from datetime import date
from pathlib import Path
from unittest.mock import patch


try:
    import duckdb
    import pandas as pd
except ModuleNotFoundError as exc:
    raise unittest.SkipTest(f"Batch ingestion test dependency is not installed: {exc}") from exc


BACKEND_DIR = Path(__file__).resolve().parents[1]
SCRIPTS_DIR = BACKEND_DIR / "scripts"
sys.path.insert(0, str(SCRIPTS_DIR))

from ingest_statcast_batch import (
    build_manifest,
    summarize_dataframe,
    summarize_parquet,
    unique_preserving_order,
    write_manifest,
)
from prepare_demo_cache import (
    DEFAULT_DEMO_SEASONS,
    build_demo_cache,
    build_league_cache,
    refresh_demo_index,
    write_manifest as write_demo_manifest,
)
from app.db.statcast import get_statcast_cache_metadata
from app.services.pitch_query_service import list_cached_pitchers
from app.services.team_query_service import get_team_coverage


class IngestStatcastBatchTests(unittest.TestCase):
    def test_demo_index_matches_direct_query_and_rejects_stale_rows(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "statcast.parquet"
            manifest = path.with_name("statcast_manifest.json")
            with duckdb.connect() as db:
                db.sql("""
                    SELECT 5 AS pitcher, 'Test, Sam' AS player_name, 2025 AS game_year,
                           DATE '2025-05-10' AS game_date, 10 AS game_pk, 'Bot' AS inning_topbot,
                           'TOR' AS home_team, 'BAL' AS away_team, pitch_type
                    FROM (VALUES ('FF'), ('PO')) p(pitch_type)
                """).write_parquet(str(path))
            expected = list_cached_pitchers(path), get_team_coverage(path)
            manifest.write_text(json.dumps({"generated_at": "2026-04-02", "demo": {"seasons": [2025]}}))
            refresh_demo_index(path, manifest, manifest)
            data = json.loads(manifest.read_text())
            self.assertEqual(data["generated_at"], "2026-04-02")
            self.assertEqual(data["cache"]["row_count"], 1)
            with patch("app.db.statcast.DEFAULT_STATCAST_MANIFEST", manifest):
                with patch("app.services.pitch_query_service.statcast_connection") as pitchers, \
                     patch("app.services.team_query_service.statcast_connection") as teams:
                    self.assertEqual((list_cached_pitchers(path), get_team_coverage(path)), expected)
                    pitchers.assert_not_called()
                    teams.assert_not_called()
                data["navigation"]["pitchers"][0]["pitch_count"] = 999
                data["navigation"]["teams"][0]["pitch_count"] = 999
                manifest.write_text(json.dumps(data))
                self.assertEqual((list_cached_pitchers(path), get_team_coverage(path)), expected)

    def test_league_snapshot_qualifies_pitchers_not_individual_years(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            source = Path(temp_dir)
            bundle = source / "bundle"
            # 150 qualifying pitchers across 30 clubs. Two more have either
            # only two full seasons or no qualifying season in the latest year.
            latest = DEFAULT_DEMO_SEASONS[-1]
            with duckdb.connect() as db:
                for year in DEFAULT_DEMO_SEASONS:
                    db.sql(f"""
                        SELECT {year} AS game_year, DATE '{year}-04-01' AS game_date,
                            IF(n = 102, 'F', 'R') AS game_type, {year} * 1000 + id AS game_pk,
                            n AS at_bat_number, 1 AS pitch_number, 'Bot' AS inning_topbot,
                            'VISITOR_OPPONENT' AS home_team, 'T' || (id % 30) AS away_team,
                            id AS pitcher, 'Hitter, Test' AS player_name, 200 AS batter,
                            'R' AS p_throws, 'L' AS stand, IF(n = 101, 'UN', 'FF') AS pitch_type,
                            94 AS release_speed, 2350 AS release_spin_rate, 1 AS release_pos_x,
                            6 AS release_pos_z, 32 AS arm_angle, 1 AS pfx_x, 1 AS pfx_z,
                            0 AS plate_x, 2 AS plate_z, NULL AS launch_speed, NULL AS launch_angle,
                            NULL AS bb_type, NULL AS hit_distance_sc, NULL AS estimated_ba_using_speedangle,
                            NULL AS estimated_woba_using_speedangle, NULL AS woba_value, 0 AS balls,
                            1 AS strikes, 'called_strike' AS description, NULL AS events,
                            NULL AS on_1b, NULL AS on_2b, NULL AS on_3b
                        FROM range(1, 153) p(id), range(1, 103) pitches(n)
                        WHERE CASE WHEN id = 152 THEN {year} < {latest} OR n != 100
                                   WHEN id = 151 THEN {year} > {latest - 2} OR n != 100
                                   ELSE {year} > {latest - 3} OR n = 1 END
                    """).write_parquet(str(source / f"mlb_statcast_{year}.parquet"))
            directory = source / f"players_{latest}.json"
            people = [{"id": i, "lastFirstName": f"Pitcher, {i}"} for i in range(1, 151)]
            directory.write_text(json.dumps({"people": people}), encoding="utf-8")
            build_league_cache(source, bundle)
            parquet = bundle / "statcast.parquet"
            manifest = bundle / "statcast_manifest.json"
            data = json.loads(manifest.read_text(encoding="utf-8"))
            self.assertEqual(data["cache"]["row_count"], 150 * (300 + len(DEFAULT_DEMO_SEASONS) - 3))
            self.assertEqual(data["demo"]["pitcher_ids"], list(range(1, 151)))
            self.assertEqual(data["cache"]["game_types"], ["R"])
            self.assertEqual(data["cache"]["pitch_types"], ["FF"])
            with duckdb.connect() as db:
                names = db.read_parquet(str(parquet)).select("player_name, batter_name").fetchone()
                self.assertEqual(names, ("Pitcher, 1", "Hitter, Test"))

            original = parquet.read_bytes()
            directory.write_text(json.dumps({"people": people[1:]}), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "incomplete identities"):
                build_league_cache(source, bundle)
            self.assertEqual(original, parquet.read_bytes())
            self.assertEqual(data, json.loads(manifest.read_text(encoding="utf-8")))

            # A custom subset without an ID list must not revert to a legacy shortlist.
            subset = source / "subset.parquet"
            build_demo_cache(parquet, subset, source / "subset.json", [], [latest], 1)
            with duckdb.connect() as db:
                rows = db.read_parquet(str(subset))
                self.assertNotIn("relay_demo_row_number", rows.columns)
                self.assertEqual(rows.count("*").fetchone()[0], 150)

    def test_demo_manifest_matches_parquet_after_moving_snapshot(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            bundle = Path(temp_dir) / "bundle"
            bundle.mkdir()
            parquet_path = bundle / "statcast.parquet"
            manifest_path = bundle / "statcast_manifest.json"
            with duckdb.connect() as connection:
                connection.execute(
                    "COPY (SELECT 605400 AS pitcher, 'Nola, Aaron' AS player_name, "
                    "DATE '2024-04-01' AS game_date, 'FF' AS pitch_type, 'R' AS game_type) "
                    f"TO '{parquet_path.as_posix()}' (FORMAT PARQUET)"
                )
            write_demo_manifest(
                parquet_path, manifest_path, source_path=Path("data/statcast.parquet"),
                pitcher_ids=[605400], seasons=[2024], max_pitches_per_pitcher_season=0,
            )
            self.assertEqual(json.loads(manifest_path.read_text(encoding="utf-8"))["output_path"], parquet_path.name)
            installed = Path(temp_dir) / "installed"
            shutil.move(str(bundle), str(installed))
            metadata = get_statcast_cache_metadata(installed / parquet_path.name, installed / manifest_path.name)
            self.assertTrue(metadata["source"].startswith("manifest"))
            self.assertEqual(metadata["pitch_count"], 1)

    def test_unique_preserving_order(self):
        self.assertEqual(unique_preserving_order([1, 2, 1, 3, 2]), [1, 2, 3])

    def test_summarize_dataframe_ignores_unknown_pitch_types(self):
        dataframe = pd.DataFrame(
            [
                {
                    "pitcher": 605400,
                    "player_name": "Nola, Aaron",
                    "game_date": "2024-04-01",
                    "pitch_type": "FF",
                    "game_type": "R",
                },
                {
                    "pitcher": 605400,
                    "player_name": "Nola, Aaron",
                    "game_date": "2024-04-02",
                    "pitch_type": "UN",
                    "game_type": "S",
                },
            ]
        )

        summary = summarize_dataframe(dataframe, 605400, requested_name="Aaron Nola")

        self.assertEqual(summary["pitcher_id"], 605400)
        self.assertEqual(summary["requested_name"], "Aaron Nola")
        self.assertEqual(summary["row_count"], 2)
        self.assertEqual(summary["player_name"], "Nola, Aaron")
        self.assertEqual(summary["pitch_types"], ["FF"])
        self.assertEqual(summary["game_types"], ["R", "S"])

    def test_summarize_parquet_indexes_cache(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            parquet_path = Path(temp_dir) / "statcast.parquet"
            duckdb.connect().execute(
                "COPY ("
                "SELECT 605400 AS pitcher, 'Nola, Aaron' AS player_name, "
                "DATE '2024-04-01' AS game_date, 'FF' AS pitch_type, 'R' AS game_type "
                "UNION ALL "
                "SELECT 605400 AS pitcher, 'Nola, Aaron' AS player_name, "
                "DATE '2024-04-02' AS game_date, 'UN' AS pitch_type, 'R' AS game_type "
                "UNION ALL "
                "SELECT 669373 AS pitcher, 'Skubal, Tarik' AS player_name, "
                "DATE '2024-04-03' AS game_date, 'SL' AS pitch_type, 'S' AS game_type"
                f") TO '{parquet_path.as_posix()}' (FORMAT PARQUET)"
            )

            summary = summarize_parquet(parquet_path)

        self.assertTrue(summary["exists"])
        self.assertEqual(summary["row_count"], 2)
        self.assertEqual(summary["pitcher_count"], 2)
        self.assertEqual(summary["pitch_types"], ["FF", "SL"])
        self.assertEqual(summary["game_types"], ["R", "S"])
        self.assertEqual(
            [(pitcher["pitcher_id"], pitcher["row_count"]) for pitcher in summary["pitchers"]],
            [(605400, 1), (669373, 1)],
        )
        self.assertIn("data_quality", summary)

    def test_builds_and_writes_manifest(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            parquet_path = Path(temp_dir) / "statcast.parquet"
            manifest_path = Path(temp_dir) / "statcast_manifest.json"
            duckdb.connect().execute(
                "COPY ("
                "SELECT 605400 AS pitcher, 'Nola, Aaron' AS player_name, "
                "DATE '2024-04-01' AS game_date, 'FF' AS pitch_type"
                f") TO '{parquet_path.as_posix()}' (FORMAT PARQUET)"
            )

            manifest = build_manifest(
                parquet_path,
                manifest_path,
                date(2024, 4, 1),
                date(2024, 4, 30),
                [{"pitcher_id": 605400, "row_count": 1, "status": "ok"}],
                replace=False,
                game_types=("R",),
            )
            write_manifest(manifest_path, manifest)

            self.assertTrue(manifest_path.exists())
            self.assertEqual(manifest["cache"]["row_count"], 1)
            self.assertEqual(manifest["date_range"]["start"], "2024-04-01")
            self.assertEqual(manifest["game_types"], ["R"])
            self.assertIn("data_quality", manifest["cache"])


if __name__ == "__main__":
    unittest.main()
