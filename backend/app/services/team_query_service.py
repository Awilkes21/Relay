from functools import lru_cache
from pathlib import Path
from typing import Any

from app.db.statcast import (
    DEFAULT_STATCAST_PARQUET, FIELDING_TEAM_SQL, cache_metadata_signature, navigation_index,
    statcast_connection, table_columns,
)
from app.services.pitch_query_service import STRIKE_DESCRIPTIONS, WHIFF_DESCRIPTIONS, _rows_to_dicts, _sql_in_values, _zone_condition


TEAM_COLUMNS = {"inning_topbot", "home_team", "away_team", "game_year", "game_date", "pitcher", "player_name", "pitch_type"}


def _game_count_sql(fields: set[str]) -> str:
    if "game_pk" not in fields:
        return "count(DISTINCT game_date)"
    return "count(DISTINCT game_pk) + count(DISTINCT game_date) FILTER (WHERE game_pk IS NULL)"


def _rows(connection: Any, sql: str, params: list[Any] | None = None) -> list[dict[str, Any]]:
    cursor = connection.execute(sql, params or [])
    return _rows_to_dicts([column[0] for column in cursor.description], cursor.fetchall())


def get_team_coverage(parquet_path: Path | str = DEFAULT_STATCAST_PARQUET) -> dict[str, Any]:
    return _coverage(cache_metadata_signature(parquet_path))


@lru_cache(maxsize=4)
def _coverage(signature: tuple[str, int, int, str, int, int]) -> dict[str, Any]:
    index = navigation_index(signature, "teams")
    if index is not None:
        return {"results": index, "missing_fields": []}
    with statcast_connection(signature[0]) as connection:
        fields = table_columns(connection)
        if not TEAM_COLUMNS.issubset(fields):
            return {"results": [], "missing_fields": sorted(TEAM_COLUMNS - fields)}
        return {"results": _rows(connection, f"""
            SELECT {FIELDING_TEAM_SQL} AS team, game_year AS season,
                count(*) AS pitch_count, count(DISTINCT pitcher) AS pitcher_count,
                {_game_count_sql(fields)} AS game_count
            FROM statcast_pitches
            WHERE ({FIELDING_TEAM_SQL}) IS NOT NULL AND game_year IS NOT NULL
            GROUP BY team, season ORDER BY season DESC, pitch_count DESC, team
        """), "missing_fields": []}


def get_team_profile(team: str, season: int, parquet_path: Path | str = DEFAULT_STATCAST_PARQUET) -> dict[str, Any] | None:
    return _profile(cache_metadata_signature(parquet_path), team, season)


@lru_cache(maxsize=64)
def _profile(signature: tuple[str, int, int, str, int, int], team: str, season: int) -> dict[str, Any] | None:
    with statcast_connection(signature[0]) as connection:
        fields = table_columns(connection)
        if not TEAM_COLUMNS.issubset(fields):
            return None
        # Keep coverage tied to the club on each pitch, not a player's current roster.
        optional = ", ".join(field if field in fields else f"NULL AS {field}" for field in (
            "game_pk", "release_speed", "release_spin_rate", "plate_x", "plate_z",
        ))
        description = "description" if "description" in fields else "NULL::VARCHAR AS description"
        connection.execute(f"""
            CREATE TEMP TABLE team_sample AS
            SELECT game_date, pitcher, player_name, pitch_type, {description}, {optional}
            FROM statcast_pitches WHERE game_year = ? AND ({FIELDING_TEAM_SQL}) = ?
        """, [season, team])
        aggregates = f"""
            count(*) AS pitch_count, {_game_count_sql(fields)} AS game_count,
            count(*) FILTER (WHERE description IN {_sql_in_values(WHIFF_DESCRIPTIONS)})
                / CASE WHEN count(description) > 0 THEN count(*) END AS whiff_rate,
            count(*) FILTER (WHERE description IN {_sql_in_values(STRIKE_DESCRIPTIONS)})
                / CASE WHEN count(description) > 0 THEN count(*) END AS strike_rate,
            count(*) FILTER (WHERE {_zone_condition()})
                / nullif(count(*) FILTER (WHERE plate_x IS NOT NULL AND plate_z IS NOT NULL), 0) AS zone_rate
        """
        summary = _rows(connection, f"""
            SELECT {aggregates}, count(DISTINCT pitcher) AS pitcher_count,
                min(game_date) AS first_game_date, max(game_date) AS last_game_date
            FROM team_sample
        """)[0]
        if not summary["pitch_count"]:
            return None
        return {
            "team": team, "season": season, "summary": summary,
            "pitchers": _rows(connection, f"""
                SELECT pitcher, any_value(player_name) AS player_name, {aggregates}
                FROM team_sample GROUP BY pitcher ORDER BY pitch_count DESC, pitcher
            """),
            "arsenal": _rows(connection, f"""
                SELECT pitch_type, {aggregates}, avg(release_speed) AS velocity, avg(release_spin_rate) AS spin
                FROM team_sample GROUP BY pitch_type ORDER BY pitch_count DESC, pitch_type
            """),
            "months": _rows(connection, f"""
                SELECT strftime(CAST(game_date AS DATE), '%Y-%m') AS month, {aggregates}
                FROM team_sample WHERE game_date IS NOT NULL GROUP BY month ORDER BY month
            """),
        }
