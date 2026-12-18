import sys
import tempfile
import unittest
from pathlib import Path

import duckdb

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.services.pitch_query_service import get_pitcher_profile_summary, search_pitches
from app.services.team_query_service import get_team_coverage, get_team_profile


class TeamCoverageTests(unittest.TestCase):
    def test_team_scope_follows_fielding_club_not_current_roster_or_venue(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "sample.parquet"
            with duckdb.connect() as connection:
                connection.execute("""
                    CREATE TABLE pitches AS SELECT *, 2200 AS release_spin_rate,
                        0.2 AS pfx_x, 1.2 AS pfx_z, 50 AS arm_angle,
                        NULL::DOUBLE AS plate_x, NULL::DOUBLE AS plate_z, NULL::DOUBLE AS launch_speed
                    FROM (VALUES
                        ('Top', 'TOR', 'BAL', 2025, DATE '2025-04-02', 1, 10, 'Alpha, Pat', 'FF', 95.0, 'called_strike'),
                        ('Bot', 'BAL', 'TOR', 2025, DATE '2025-04-07', 2, 10, 'Alpha, Pat', 'SL', 89.0, 'swinging_strike'),
                        ('Bot', 'TOR', 'BAL', 2025, DATE '2025-06-04', 3, 10, 'Alpha, Pat', 'FF', 94.0, 'ball'),
                        ('Top', 'TOR', 'BAL', 2025, DATE '2025-04-02', 1, 10, 'Alpha, Pat', 'UN', 96.0, 'ball')
                    ) AS t(inning_topbot, home_team, away_team, game_year, game_date, game_pk, pitcher,
                           player_name, pitch_type, release_speed, description)
                """)
                connection.execute(f"COPY pitches TO '{path.as_posix()}' (FORMAT PARQUET)")

            coverage = get_team_coverage(path)["results"]
            self.assertEqual([(row["team"], row["pitch_count"], row["game_count"]) for row in coverage],
                             [("TOR", 2, 2), ("BAL", 1, 1)])
            profile = get_team_profile("TOR", 2025, path)
            self.assertEqual(profile["summary"]["pitch_count"], 2)
            self.assertEqual(profile["summary"]["whiff_rate"], 0.5)
            self.assertIsNone(profile["summary"]["zone_rate"])
            self.assertEqual(profile["months"][0]["month"], "2025-04")
            self.assertIsNone(get_team_profile("TOR", 2024, path))
            self.assertEqual(search_pitches({"pitcher_id": 10, "team": "BAL", "season": 2025}, path)["total_count"], 1)
            pitcher = get_pitcher_profile_summary({"pitcher_id": 10, "season": 2025}, path)
            self.assertEqual(pitcher["pitch_count"], 3)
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
