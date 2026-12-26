import argparse
import json
import logging
import shutil
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.db.statcast import (  # noqa: E402
    FIELDING_TEAM_SQL,
    duckdb_string_literal,
    eligible_pitch_condition,
    statcast_connection,
)
from ingest_statcast_batch import summarize_parquet  # noqa: E402
from app.services.pitch_query_service import list_cached_pitchers  # noqa: E402
from app.services.team_query_service import get_team_coverage  # noqa: E402


LOGGER = logging.getLogger("relay.prepare_demo_cache")
DEFAULT_DEMO_SEASONS = [2021, 2022, 2023, 2024, 2025, 2026]
MIN_SEASON_PITCHES = 100
MIN_SEASONS = 3


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Create or install a curated Relay demo Statcast cache."
    )
    inputs = parser.add_mutually_exclusive_group()
    inputs.add_argument(
        "--source",
        default="../data/statcast.parquet",
        help="Source parquet to subset when building demo data.",
    )
    inputs.add_argument(
        "--league-dir",
        type=Path,
        help="Build the portfolio cohort from SportsDataverse season files and MLB player names.",
    )
    parser.add_argument(
        "--demo-dir",
        default="../data/demo",
        help="Directory for committed-friendly demo cache artifacts.",
    )
    parser.add_argument(
        "--active-output",
        default="../data/statcast.parquet",
        help="Active app parquet path to write when --install is used.",
    )
    parser.add_argument(
        "--active-manifest",
        default="../data/statcast_manifest.json",
        help="Active app manifest path to write when --install is used.",
    )
    parser.add_argument(
        "--pitcher-id",
        action="append",
        type=int,
        default=[],
        help="Pitcher MLBAM ID to include. Defaults to all pitchers in the local cache.",
    )
    parser.add_argument(
        "--season",
        action="append",
        type=int,
        default=[],
        help="Season to include. Defaults to the curated demo seasons.",
    )
    parser.add_argument(
        "--max-pitches-per-pitcher-season",
        type=int,
        default=0,
        help="Optional cap per pitcher-season. Use 0 to keep every matching row.",
    )
    parser.add_argument(
        "--index-only",
        action="store_true",
        help="Refresh the demo manifest and navigation indexes without rebuilding the Parquet.",
    )
    parser.add_argument(
        "--skip-build",
        action="store_true",
        help="Do not rebuild demo artifacts; only install existing demo artifacts.",
    )
    parser.add_argument(
        "--install",
        action="store_true",
        help="Install the demo artifacts into the active data/statcast cache paths.",
    )
    args = parser.parse_args()
    if args.index_only and (args.league_dir or args.skip_build or args.install or args.pitcher_id or args.season
                            or args.max_pitches_per_pitcher_season):
        parser.error("--index-only takes only an existing --demo-dir")
    if args.league_dir and (args.skip_build or args.pitcher_id or args.season or args.max_pitches_per_pitcher_season):
        parser.error("--league-dir builds the full portfolio cohort; use --source for custom subsets")
    return args


def import_duckdb() -> Any:
    try:
        import duckdb
    except ImportError as exc:
        raise RuntimeError(
            "duckdb is not installed. Run `pip install -r backend/requirements.txt`."
        ) from exc

    return duckdb


def unique_ints(values: list[int], defaults: list[int]) -> list[int]:
    return list(dict.fromkeys(values or defaults))


def write_manifest(
    parquet_path: Path,
    manifest_path: Path,
    *,
    source_path: Path,
    pitcher_ids: list[int],
    seasons: list[int],
    max_pitches_per_pitcher_season: int,
    cohort: dict[str, Any] | None = None,
    generated_at: str | None = None,
) -> None:
    cache_summary = summarize_parquet(parquet_path)
    cache_summary["file_size_bytes"] = parquet_path.stat().st_size
    # The default cache and manifest travel together into the Docker image.
    output_path = parquet_path.name if parquet_path.parent.resolve() == manifest_path.parent.resolve() else parquet_path.as_posix()
    manifest = {
        "generated_at": generated_at or datetime.now(timezone.utc).isoformat(),
        "output_path": output_path,
        "manifest_path": manifest_path.name,
        "date_range": {
            "start": cache_summary.get("first_game_date"),
            "end": cache_summary.get("last_game_date"),
        },
        "game_types": "source_subset",
        "replace": True,
        "demo": {
            "source_path": source_path.name,
            "pitcher_ids": pitcher_ids or sorted(row["pitcher_id"] for row in cache_summary["pitchers"]),
            "seasons": seasons,
            "max_pitches_per_pitcher_season": max_pitches_per_pitcher_season or None,
            **({"cohort": cohort} if cohort else {}),
        },
        "ingestion_results": [
            {
                "pitcher_id": pitcher.get("pitcher_id"),
                "player_name": pitcher.get("player_name"),
                "row_count": pitcher.get("row_count"),
                "first_game_date": pitcher.get("first_game_date"),
                "last_game_date": pitcher.get("last_game_date"),
                "status": "ok",
            }
            for pitcher in cache_summary.get("pitchers", [])
        ],
        "cache": cache_summary,
        "navigation": {
            "pitchers": list_cached_pitchers(parquet_path),
            "teams": get_team_coverage(parquet_path)["results"],
        },
    }
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    manifest_path.write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8")


def select_league_pitchers(connection: Any, latest: int) -> list[int]:
    # Qualify on substantial seasons, then retain *all* their regular-season
    # pitches, including short seasons and stints on other teams.
    rows = connection.execute("""
        WITH seasons AS (
            SELECT pitcher, game_year
            FROM regular GROUP BY pitcher, game_year
            HAVING count(*) >= ?
        )
        SELECT pitcher FROM seasons GROUP BY pitcher
        HAVING count(*) >= ? AND max(game_year) = ?
        ORDER BY pitcher
    """, [MIN_SEASON_PITCHES, MIN_SEASONS, latest]).fetchall()
    return [row[0] for row in rows]


def validate_league_cache(connection: Any, output: Path, seasons: list[int]) -> None:
    if output.stat().st_size >= 100 * 1024 * 1024:
        raise ValueError("The demo snapshot must stay below 100 MiB for a single Git file")
    connection.read_parquet(str(output)).create_view("snapshot")
    count, unique, missing = connection.execute("""
        SELECT count(*), count(DISTINCT (game_pk, at_bat_number, pitch_number)),
               count(*) FILTER (WHERE nullif(trim(player_name), '') IS NULL
                  OR game_pk IS NULL OR at_bat_number IS NULL OR pitch_number IS NULL
                  OR inning_topbot NOT IN ('Top', 'Bot') OR inning_topbot IS NULL
                  OR home_team IS NULL OR away_team IS NULL)
        FROM snapshot
    """).fetchone()
    if not count or count != unique or missing:
        raise ValueError(f"Invalid snapshot: {count} pitches, {unique} unique, {missing} incomplete identities")
    coverage = connection.execute(f"""
        SELECT game_year, count(*), min(pitchers) FROM (
            SELECT game_year, {FIELDING_TEAM_SQL} AS team, count(DISTINCT pitcher) AS pitchers
            FROM snapshot GROUP BY game_year, team
        ) GROUP BY game_year ORDER BY game_year
    """).fetchall()
    if [row[0] for row in coverage] != seasons or any(clubs != 30 or minimum < 5 for _, clubs, minimum in coverage):
        raise ValueError(f"Expected 30 clubs with at least 5 pitchers each season, got {coverage}")


def build_league_cache(source: Path, demo_dir: Path) -> None:
    seasons = DEFAULT_DEMO_SEASONS
    latest = seasons[-1]
    files = [str(source / f"mlb_statcast_{year}.parquet") for year in seasons]
    players = source / f"players_{latest}.json"
    demo_dir.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=demo_dir) as stage:
        output = Path(stage) / "statcast.parquet"
        manifest = Path(stage) / "statcast_manifest.json"
        with import_duckdb().connect(config={"threads": 3, "memory_limit": "1450MB"}) as connection:
            league = connection.read_parquet(files, union_by_name=True)
            league.create_view("league")
            connection.execute(f"""
                CREATE VIEW regular AS SELECT * FROM league
                WHERE game_type = 'R' AND {eligible_pitch_condition(set(league.columns))}
                  AND game_year IN ({', '.join(map(str, seasons))})
            """)
            ids = select_league_pitchers(connection, latest)
            if not ids:
                raise ValueError("No pitchers met the demo cohort criteria")
            # These league exports are batter-oriented. The pitcher must come
            # from the MLB ID, never from the source player_name column.
            connection.execute("""
                CREATE TEMP TABLE names AS
                SELECT unnest(people, recursive := true) FROM read_json_auto(?)
            """, [str(players)])
            connection.execute(f"""
                COPY (
                    SELECT game_year, game_date, game_type, game_pk, at_bat_number, pitch_number,
                           inning_topbot, home_team, away_team, pitcher, lastFirstName AS player_name,
                           batter, regular.player_name AS batter_name, p_throws, stand, pitch_type,
                           release_speed, release_spin_rate, release_pos_x, release_pos_z, arm_angle,
                           pfx_x, pfx_z, plate_x, plate_z, launch_speed, launch_angle, bb_type,
                           hit_distance_sc, estimated_ba_using_speedangle, estimated_woba_using_speedangle,
                           woba_value, balls, strikes, description, events, on_1b, on_2b, on_3b
                    FROM regular LEFT JOIN names ON names.id = pitcher
                    WHERE pitcher IN (SELECT unnest(?))
                    ORDER BY game_year, pitcher, game_date, game_pk, at_bat_number, pitch_number
                ) TO {duckdb_string_literal(str(output))}
                (FORMAT PARQUET, COMPRESSION ZSTD, COMPRESSION_LEVEL 8, ROW_GROUP_SIZE 49152)
            """, [ids])
            validate_league_cache(connection, output, seasons)
        write_manifest(
            output, manifest, source_path=source, pitcher_ids=ids, seasons=seasons,
            max_pitches_per_pitcher_season=0,
            cohort={"source": "SportsDataverse mlb_statcast", "names": players.name,
                    "game_type": "R", "required_year": latest, "min_seasons": MIN_SEASONS,
                    "min_season_pitches": MIN_SEASON_PITCHES},
        )
        output.replace(demo_dir / output.name)
        manifest.replace(demo_dir / manifest.name)


def build_demo_cache(
    source_path: Path,
    demo_parquet_path: Path,
    demo_manifest_path: Path,
    pitcher_ids: list[int],
    seasons: list[int],
    max_pitches_per_pitcher_season: int,
) -> None:
    if not source_path.exists():
        raise FileNotFoundError(f"Source parquet not found: {source_path}")

    demo_parquet_path.parent.mkdir(parents=True, exist_ok=True)
    pitcher_list = ", ".join(str(pitcher_id) for pitcher_id in pitcher_ids)
    pitcher_filter = f"AND pitcher IN ({pitcher_list})" if pitcher_ids else ""
    season_list = ", ".join(str(season) for season in seasons)
    output_literal = duckdb_string_literal(str(demo_parquet_path))
    base_query = f"SELECT * FROM statcast_pitches WHERE game_year IN ({season_list}) {pitcher_filter}"

    if max_pitches_per_pitcher_season > 0:
        base_query = (
            "SELECT * EXCLUDE (relay_demo_row_number) FROM ("
            "SELECT *, row_number() OVER ("
            "PARTITION BY pitcher, game_year ORDER BY game_date, at_bat_number, pitch_number"
            ") AS relay_demo_row_number "
            f"FROM ({base_query})"
            f") WHERE relay_demo_row_number <= {max_pitches_per_pitcher_season}"
        )

    with statcast_connection(source_path, isolated=True) as connection:
        connection.execute(
            f"COPY ({base_query}) TO {output_literal} "
            "(FORMAT PARQUET, COMPRESSION ZSTD, COMPRESSION_LEVEL 8, ROW_GROUP_SIZE 49152)"
        )

    write_manifest(
        demo_parquet_path,
        demo_manifest_path,
        source_path=source_path,
        pitcher_ids=pitcher_ids,
        seasons=seasons,
        max_pitches_per_pitcher_season=max_pitches_per_pitcher_season,
    )


def install_demo_cache(
    demo_parquet_path: Path,
    demo_manifest_path: Path,
    active_output_path: Path,
    active_manifest_path: Path,
) -> None:
    if not demo_parquet_path.exists() or not demo_manifest_path.exists():
        raise FileNotFoundError(
            f"Demo cache artifacts not found in {demo_parquet_path.parent}. Build them first."
        )

    active_output_path.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(demo_parquet_path, active_output_path)

    refresh_demo_index(active_output_path, active_manifest_path, demo_manifest_path)


def refresh_demo_index(parquet_path: Path, manifest_path: Path, previous_manifest: Path) -> None:
    demo_manifest = json.loads(previous_manifest.read_text(encoding="utf-8")) if previous_manifest.exists() else {}
    demo = demo_manifest.get("demo") if isinstance(demo_manifest.get("demo"), dict) else {}
    write_manifest(
        parquet_path,
        manifest_path,
        source_path=Path(str(demo.get("source_path") or parquet_path)),
        pitcher_ids=[int(value) for value in demo.get("pitcher_ids", [])],
        seasons=[int(value) for value in demo.get("seasons", [])],
        max_pitches_per_pitcher_season=int(demo.get("max_pitches_per_pitcher_season") or 0),
        cohort=demo.get("cohort"),
        generated_at=demo_manifest.get("generated_at"),
    )


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")
    args = parse_args()
    source_path = Path(args.source)
    demo_dir = Path(args.demo_dir)
    demo_parquet_path = demo_dir / "statcast.parquet"
    demo_manifest_path = demo_dir / "statcast_manifest.json"
    active_output_path = Path(args.active_output)
    active_manifest_path = Path(args.active_manifest)
    pitcher_ids = unique_ints(args.pitcher_id, [])
    seasons = unique_ints(args.season, DEFAULT_DEMO_SEASONS)

    try:
        if args.index_only:
            refresh_demo_index(demo_parquet_path, demo_manifest_path, demo_manifest_path)
            return 0
        if args.league_dir:
            build_league_cache(args.league_dir, demo_dir)
        elif not args.skip_build:
            LOGGER.info("building demo cache: %s", demo_parquet_path)
            build_demo_cache(
                source_path,
                demo_parquet_path,
                demo_manifest_path,
                pitcher_ids,
                seasons,
                args.max_pitches_per_pitcher_season,
            )

        if args.install:
            LOGGER.info("installing demo cache to: %s", active_output_path)
            install_demo_cache(
                demo_parquet_path,
                demo_manifest_path,
                active_output_path,
                active_manifest_path,
            )

        demo_summary = summarize_parquet(demo_parquet_path)
        LOGGER.info(
            "demo rows: %s across %s pitchers",
            demo_summary.get("row_count", 0),
            demo_summary.get("pitcher_count", 0),
        )
        LOGGER.info("demo manifest: %s", demo_manifest_path)
    except Exception as exc:
        LOGGER.error("failed to prepare demo cache: %s", exc)
        return 1

    return 0


if __name__ == "__main__":
    sys.exit(main())
