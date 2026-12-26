import sys
import tempfile
import unittest
from pathlib import Path

import duckdb

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.services.pitch_query_service import get_pitcher_profile_summary, search_pitches
from app.services.team_query_service import get_team_coverage, get_team_profile


class TeamCoverageTests(unittest.TestCase):
    def test_team_counts_use_game_ids_and_fall_back_to_dates_for_legacy_rows(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "games.parquet"
            legacy = Path(directory) / "legacy.parquet"
            with duckdb.connect() as connection:
                pitches = connection.sql("""
                    SELECT 'Top' AS inning_topbot, 'TOR' AS home_team, 'BAL' AS away_team,
                           2025 AS game_year, 1 AS pitcher, 'Alpha, Pat' AS player_name, 'FF' AS pitch_type, *
                    FROM (VALUES (DATE '2025-06-03', 101), (DATE '2025-06-03', 102),
                                 (DATE '2025-06-05', NULL), (DATE '2025-06-05', NULL)) t(game_date, game_pk)
                """)
                pitches.write_parquet(str(path))
                pitches.project("* EXCLUDE (game_pk)").write_parquet(str(legacy))

            for cache, expected in [(path, 3), (legacy, 2)]:
                with self.subTest(cache=cache):
                    self.assertEqual(get_team_coverage(cache)["results"][0]["game_count"], expected)
                    profile = get_team_profile("TOR", 2025, cache)
                    for row in [profile["summary"], *profile["pitchers"], *profile["months"], *profile["arsenal"]]:
                        self.assertEqual(row["game_count"], expected)

    def test_team_scope_follows_fielding_club_not_current_roster_or_venue(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "sample.parquet"
            with duckdb.connect() as connection:
                connection.execute("""
                    CREATE TABLE pitches AS SELECT *, 0.2 AS pfx_x, 1.2 AS pfx_z, 50 AS arm_angle,
                        NULL::DOUBLE AS plate_x, NULL::DOUBLE AS plate_z, NULL::DOUBLE AS launch_speed
                    FROM (VALUES
                        ('Top', 'TOR', 'BAL', 2025, DATE '2025-04-02', 1, 10, 'Alpha, Pat', 'FF', 95.0, 2200, 'called_strike'),
                        ('Bot', 'BAL', 'TOR', 2025, DATE '2025-04-07', 2, 10, 'Alpha, Pat', 'SL', 89.0, 2450, 'swinging_strike'),
                        ('Bot', 'TOR', 'BAL', 2025, DATE '2025-06-04', 3, 10, 'Alpha, Pat', 'FF', 94.0, 2100, 'ball'),
                        ('Top', 'TOR', 'BAL', 2025, DATE '2025-06-05', 4, 10, 'Alpha, Pat', 'PO', 82.0, 1500, 'ball'),
                        ('Top', 'TOR', 'BAL', 2025, DATE '2025-06-06', 5, 10, 'Alpha, Pat', 'FF', 83.0, 1450, 'pitchout'),
                        ('Top', 'TOR', 'BAL', 2025, DATE '2025-04-02', 1, 10, 'Alpha, Pat', 'UN', 96.0, 2300, 'ball')
                    ) AS t(inning_topbot, home_team, away_team, game_year, game_date, game_pk, pitcher,
                           player_name, pitch_type, release_speed, release_spin_rate, description)
                """)
                connection.execute(f"COPY pitches TO '{path.as_posix()}' (FORMAT PARQUET)")

            coverage = get_team_coverage(path)["results"]
            self.assertEqual([(row["team"], row["pitch_count"], row["game_count"]) for row in coverage],
                             [("TOR", 2, 2), ("BAL", 1, 1)])
            profile = get_team_profile("TOR", 2025, path)
            self.assertEqual(profile["summary"]["pitch_count"], 2)
            self.assertEqual(profile["months"][0]["month"], "2025-04")
            for row in [profile["summary"], *profile["pitchers"], *profile["months"]]:
                self.assertNotIn("velocity", row)
                self.assertNotIn("spin", row)
                self.assertEqual(row["whiff_rate"], 0.5)
                self.assertIsNone(row["zone_rate"])
            self.assertEqual(
                {row["pitch_type"]: (row["velocity"], row["spin"]) for row in profile["arsenal"]},
                {"FF": (95.0, 2200), "SL": (89.0, 2450)},
            )
            self.assertIsNone(get_team_profile("TOR", 2024, path))
            self.assertEqual(search_pitches({"pitcher_id": 10, "team": "BAL", "season": 2025}, path)["total_count"], 1)
            pitcher = get_pitcher_profile_summary({"pitcher_id": 10, "season": 2025}, path)
            self.assertEqual(pitcher["pitch_count"], 3)
            self.assertEqual(pitcher["metrics"], {"strike_rate": 2 / 3, "whiff_rate": 1 / 3, "zone_rate": None})
            self.assertEqual(
                {row["pitch_type"]: (row["velocity"], row["spin"]) for row in pitcher["arsenal"]},
                {"FF": (94.5, 2150), "SL": (89.0, 2450)},
            )
            self.assertEqual(sum(row["count"] for row in pitcher["bucketed"]["month"]), 3)
            self.assertEqual(len(pitcher["bucketed"]["game"]), 3)
            empty = get_pitcher_profile_summary({"pitcher_id": 10, "pitch_type": "PO"}, path)
            self.assertEqual(empty["pitch_count"], 0)
            self.assertTrue(all(value is None for value in empty["metrics"].values()))
            self.assertEqual(pitcher["clubs"], [{"team": "TOR", "pitch_count": 2}, {"team": "BAL", "pitch_count": 1}])
            with duckdb.connect() as connection:
                older_path = Path(directory) / "old.parquet"
                connection.execute(f"""COPY (SELECT * EXCLUDE (inning_topbot, home_team, away_team)
                    FROM read_parquet('{path.as_posix()}')) TO '{older_path.as_posix()}' (FORMAT PARQUET)""")
            older_profile = get_pitcher_profile_summary({"pitcher_id": 10, "season": 2025}, older_path)
            self.assertEqual(older_profile["pitch_count"], 3)
            self.assertEqual(older_profile["clubs"], [])


if __name__ == "__main__":
    unittest.main()
