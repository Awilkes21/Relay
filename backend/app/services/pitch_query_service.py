from __future__ import annotations

from collections.abc import Generator
from datetime import date, datetime
from decimal import Decimal
from functools import lru_cache
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any

from app.db.statcast import (
    BALL_IN_PLAY_SQL,
    DEFAULT_STATCAST_PARQUET,
    FIELDING_TEAM_SQL,
    LEGACY_STATCAST_PARQUET,
    cache_metadata_signature,
    duckdb_string_literal,
    get_statcast_cache_metadata,
    resolve_statcast_parquet,
    statcast_connection,
    table_columns,
)

ZONE_LEFT = -0.83
ZONE_RIGHT = 0.83
ZONE_BOTTOM = 1.5
ZONE_TOP = 3.5
HEATMAP_X_MIN = -2.5
HEATMAP_X_MAX = 2.5
HEATMAP_Z_MIN = 0.0
HEATMAP_Z_MAX = 5.0
HARD_CONTACT_MIN_LAUNCH_SPEED = 95
EXPORT_BATCH_SIZE = 1024
WHIFF_DESCRIPTIONS = ("swinging_strike", "swinging_strike_blocked", "missed_bunt")
STRIKE_DESCRIPTIONS = (
    "called_strike",
    "foul",
    "foul_bunt",
    "foul_tip",
    "hit_into_play",
    "hit_into_play_no_out",
    "hit_into_play_score",
    "swinging_strike",
    "swinging_strike_blocked",
)
PITCH_TYPE_GROUPS = {
    "fastball": ("FF", "SI", "FC", "FA"),
    "breaking": ("SL", "ST", "CU", "KC", "SV", "CS"),
    "offspeed": ("CH", "FS", "FO", "SC", "EP"),
}


def _pitch_type_values(value: Any) -> list[str]:
    if value is None:
        return []
    if isinstance(value, str):
        return [item.strip() for item in value.split(",") if item.strip()]
    if isinstance(value, (list, tuple, set)):
        return [str(item).strip() for item in value if str(item).strip()]
    return [str(value).strip()]


def _pitcher_name_patterns(value: Any) -> list[str]:
    raw_name = str(value).strip().lower()
    if not raw_name:
        return []

    patterns = [f"%{raw_name}%"]
    if "," not in raw_name:
        parts = raw_name.split()
        if len(parts) >= 2:
            first = parts[0]
            last = " ".join(parts[1:])
            patterns.append(f"%{last}, {first}%")

    return list(dict.fromkeys(patterns))


def _zone_condition() -> str:
    return (
        f"(plate_x BETWEEN {ZONE_LEFT} AND {ZONE_RIGHT} "
        f"AND plate_z BETWEEN {ZONE_BOTTOM} AND {ZONE_TOP})"
    )


def _build_where_clause(filters: dict[str, Any]) -> tuple[str, list[Any]]:
    where_clauses: list[str] = []
    params: list[Any] = []

    exact_filters = {
        "pitcher_id": "pitcher",
        "season": "game_year",
        "pitch_type": "pitch_type",
        "balls": "balls",
        "strikes": "strikes",
        "batter_hand": "stand",
        "description": "description",
        "events": "events",
    }

    for filter_name, column_name in exact_filters.items():
        value = filters.get(filter_name)
        if value is not None:
            if filter_name == "pitch_type":
                pitch_types = _pitch_type_values(value)
                if len(pitch_types) == 1:
                    where_clauses.append("pitch_type = ?")
                    params.append(pitch_types[0])
                elif len(pitch_types) > 1:
                    placeholders = ", ".join("?" for _pitch_type in pitch_types)
                    where_clauses.append(f"pitch_type IN ({placeholders})")
                    params.extend(pitch_types)
            else:
                where_clauses.append(f"{column_name} = ?")
                params.append(value)

    if filters.get("team"):
        where_clauses.append(f"({FIELDING_TEAM_SQL}) = ?")
        params.append(filters["team"])

    pitch_type_group = filters.get("pitch_type_group")
    if pitch_type_group in PITCH_TYPE_GROUPS:
        pitch_types = PITCH_TYPE_GROUPS[pitch_type_group]
        placeholders = ", ".join("?" for _pitch_type in pitch_types)
        where_clauses.append(f"pitch_type IN ({placeholders})")
        params.extend(pitch_types)

    pitcher_name = filters.get("pitcher_name")
    if pitcher_name:
        pitcher_name_patterns = _pitcher_name_patterns(pitcher_name)
        where_clauses.append(
            "(" + " OR ".join("LOWER(player_name) LIKE ?" for _pattern in pitcher_name_patterns) + ")"
        )
        params.extend(pitcher_name_patterns)

    min_velocity = filters.get("min_velocity")
    if min_velocity is not None:
        where_clauses.append("release_speed >= ?")
        params.append(min_velocity)

    max_velocity = filters.get("max_velocity")
    if max_velocity is not None:
        where_clauses.append("release_speed <= ?")
        params.append(max_velocity)

    base_state = filters.get("base_state")
    if base_state == "runners_on":
        where_clauses.append("(on_1b IS NOT NULL OR on_2b IS NOT NULL OR on_3b IS NOT NULL)")
    elif base_state == "bases_empty":
        where_clauses.append("(on_1b IS NULL AND on_2b IS NULL AND on_3b IS NULL)")

    count_group = filters.get("count_group")
    if count_group == "ahead":
        where_clauses.append("strikes > balls")
    elif count_group == "behind":
        where_clauses.append("balls > strikes")
    elif count_group == "even":
        where_clauses.append("balls = strikes")
    elif count_group == "two_strikes":
        where_clauses.append("strikes = 2")
    elif count_group == "full_count":
        where_clauses.append("(balls = 3 AND strikes = 2)")

    location_filter = filters.get("location_filter")
    if location_filter == "zone":
        where_clauses.append(_zone_condition())
    elif location_filter in {"out_of_zone", "chase"}:
        where_clauses.append(f"(plate_x IS NOT NULL AND plate_z IS NOT NULL AND NOT {_zone_condition()})")

    start_date = filters.get("start_date")
    if start_date is not None:
        where_clauses.append("game_date >= ?")
        params.append(start_date)

    end_date = filters.get("end_date")
    if end_date is not None:
        where_clauses.append("game_date <= ?")
        params.append(end_date)

    where_sql = ""
    if where_clauses:
        where_sql = " WHERE " + " AND ".join(where_clauses)

    return where_sql, params


def _build_pitch_query(filters: dict[str, Any]) -> tuple[str, list[Any]]:
    return _build_pitch_query_with_select(filters, "*")


def _build_pitch_query_with_select(filters: dict[str, Any], select_sql: str) -> tuple[str, list[Any]]:
    where_sql, params = _build_where_clause(filters)
    query = f"SELECT {select_sql} FROM statcast_pitches" + where_sql

    result_order = filters.get("result_order", "latest")
    if result_order == "oldest":
        query += " ORDER BY game_date ASC"
    elif result_order == "random":
        query += " ORDER BY random()"
    else:
        query += " ORDER BY game_date DESC"

    limit = filters.get("limit", 100)
    if limit is not None:
        query += " LIMIT ?"
        params.append(int(limit))

    return query, params


def _select_sql_for_fields(columns: set[str], fields: list[str] | tuple[str, ...] | None) -> str:
    if not fields:
        return "*"

    expressions = [
        field if field in columns else f"NULL AS {field}"
        for field in fields
    ]
    return ", ".join(expressions)


def _build_pitch_count_query(filters: dict[str, Any]) -> tuple[str, list[Any]]:
    where_sql, params = _build_where_clause(filters)
    return "SELECT count(*) FROM statcast_pitches" + where_sql, params


def _append_where_condition(where_sql: str, condition: str) -> str:
    return f"{where_sql} AND {condition}" if where_sql else f" WHERE {condition}"


def _build_pitch_heatmap_query(
    filters: dict[str, Any],
    x_bins: int,
    z_bins: int,
    mode: str = "all",
) -> tuple[str, list[Any], dict[str, float]]:
    where_sql, where_params = _build_where_clause(filters)
    x_min = HEATMAP_X_MIN
    x_max = HEATMAP_X_MAX
    z_min = HEATMAP_Z_MIN
    z_max = HEATMAP_Z_MAX
    x_bin_width = (x_max - x_min) / x_bins
    z_bin_width = (z_max - z_min) / z_bins

    where_sql = _append_where_condition(where_sql, "plate_x IS NOT NULL")
    where_sql = _append_where_condition(where_sql, "plate_z IS NOT NULL")
    if mode == "whiffs":
        where_sql = _append_where_condition(
            where_sql,
            "description IN (" + ", ".join(_duckdb_string_literal(value) for value in WHIFF_DESCRIPTIONS) + ")",
        )
    elif mode == "hard_contact":
        where_sql = _append_where_condition(where_sql, f"launch_speed >= {HARD_CONTACT_MIN_LAUNCH_SPEED}")
    elif mode == "in_zone":
        where_sql = _append_where_condition(where_sql, _zone_condition())
    where_sql = _append_where_condition(where_sql, "plate_x >= ? AND plate_x < ?")
    where_sql = _append_where_condition(where_sql, "plate_z >= ? AND plate_z < ?")

    bin_expression_sql = (
        "CAST(FLOOR((plate_x - ?) / ?) AS INTEGER) AS x_bin, "
        "CAST(FLOOR((plate_z - ?) / ?) AS INTEGER) AS z_bin"
    )
    query = (
        "WITH binned AS ("
        "SELECT "
        f"{bin_expression_sql}, "
        "pitch_type, release_speed, launch_speed "
        "FROM statcast_pitches"
        f"{where_sql}"
        "), pitch_mix AS ("
        "SELECT x_bin, z_bin, pitch_type, count(*) AS pitch_type_count "
        "FROM binned WHERE pitch_type IS NOT NULL "
        "GROUP BY x_bin, z_bin, pitch_type"
        "), top_pitch AS ("
        "SELECT x_bin, z_bin, arg_max(pitch_type, pitch_type_count ORDER BY pitch_type) AS top_pitch_type, "
        "max(pitch_type_count) AS top_pitch_count, "
        "map(list(pitch_type ORDER BY pitch_type), list(pitch_type_count ORDER BY pitch_type)) AS pitch_type_counts "
        "FROM pitch_mix GROUP BY x_bin, z_bin"
        "), cells AS ("
        "SELECT x_bin, z_bin, count(*) AS pitch_count, "
        "avg(release_speed) AS average_velocity, "
        "count(release_speed) AS velocity_count, "
        "avg(launch_speed) AS average_exit_velocity, "
        "count(launch_speed) AS exit_velocity_count, "
        "max(launch_speed) AS max_exit_velocity "
        "FROM binned GROUP BY x_bin, z_bin"
        ") "
        "SELECT cells.x_bin, cells.z_bin, cells.pitch_count, "
        "cells.average_velocity, cells.average_exit_velocity, cells.max_exit_velocity, "
        "top_pitch.top_pitch_type, top_pitch.top_pitch_count, cells.velocity_count, "
        "cells.exit_velocity_count, top_pitch.pitch_type_counts "
        "FROM cells LEFT JOIN top_pitch "
        "ON cells.x_bin = top_pitch.x_bin AND cells.z_bin = top_pitch.z_bin "
        "ORDER BY cells.x_bin, cells.z_bin"
    )
    params = [
        x_min,
        x_bin_width,
        z_min,
        z_bin_width,
        *where_params,
        x_min,
        x_max,
        z_min,
        z_max,
    ]
    domain = {
        "x_min": x_min,
        "x_max": x_max,
        "z_min": z_min,
        "z_max": z_max,
        "x_bin_width": x_bin_width,
        "z_bin_width": z_bin_width,
    }
    return query, params, domain


def _to_json_value(value: Any) -> Any:
    if isinstance(value, (date, datetime)):
        return value.isoformat()
    if isinstance(value, Decimal):
        return float(value)
    return value


def _rows_to_dicts(columns: list[str], rows: list[tuple[Any, ...]]) -> list[dict[str, Any]]:
    return [
        {column: _to_json_value(value) for column, value in zip(columns, row)}
        for row in rows
    ]


def _freeze_filter_value(value: Any) -> Any:
    if isinstance(value, list):
        return tuple(_freeze_filter_value(item) for item in value)
    if isinstance(value, tuple):
        return tuple(_freeze_filter_value(item) for item in value)
    if isinstance(value, set):
        return tuple(sorted(_freeze_filter_value(item) for item in value))
    return value


def _filter_signature(filters: dict[str, Any]) -> tuple[tuple[str, Any], ...]:
    return tuple(
        sorted(
            (key, _freeze_filter_value(value))
            for key, value in filters.items()
            if value is not None and value != ""
        )
    )


def _filters_from_signature(signature: tuple[tuple[str, Any], ...]) -> dict[str, Any]:
    return dict(signature)


def _cache_signature(parquet_path: Path | str) -> tuple[str, int, int, str, int, int]:
    return cache_metadata_signature(parquet_path)


def _sql_in_values(values: tuple[str, ...]) -> str:
    return "(" + ", ".join(_duckdb_string_literal(value) for value in values) + ")"


def _duckdb_string_literal(value: str) -> str:
    return duckdb_string_literal(value)


def _table_columns(connection: Any, table_name: str) -> set[str]:
    return table_columns(connection, table_name)


def _resolve_statcast_parquet(parquet_path: Path | str) -> Path:
    return resolve_statcast_parquet(parquet_path)


def _filters_without(filters: dict[str, Any], *filter_names: str) -> dict[str, Any]:
    return {key: value for key, value in filters.items() if key not in filter_names}


def search_pitches(
    filters: dict[str, Any],
    parquet_path: Path | str = DEFAULT_STATCAST_PARQUET,
    select_fields: list[str] | tuple[str, ...] | None = None,
) -> dict[str, Any]:
    with statcast_connection(parquet_path) as connection:
        select_sql = _select_sql_for_fields(table_columns(connection), select_fields)
        query, params = _build_pitch_query_with_select(filters, select_sql)
        cursor = connection.execute(query, params)
        columns = [description[0] for description in cursor.description]
        results = _rows_to_dicts(columns, cursor.fetchall())
        if filters.get("limit") is None:
            total_count = len(results)
        else:
            count_query, count_params = _build_pitch_count_query(filters)
            total_count = int(connection.execute(count_query, count_params).fetchone()[0])
        return {
            "total_count": total_count,
            "results": results,
        }


def iter_pitch_export_batches(
    filters: dict[str, Any],
    select_fields: list[str],
    parquet_path: Path | str = DEFAULT_STATCAST_PARQUET,
) -> Generator[list[tuple[Any, ...]], None, None]:
    """Yield all matches in CSV column order, keeping the connection open between batches."""
    with TemporaryDirectory(prefix="relay-export-") as spill_dir, statcast_connection(parquet_path) as connection:
        # ORDER BY can exceed RAM even with bounded Python batches. Isolate concurrent spills.
        connection.execute("SET threads = 1")
        connection.execute("SET memory_limit = '128MB'")
        connection.execute("SET temp_directory = ?", [spill_dir])
        select_sql = _select_sql_for_fields(table_columns(connection), select_fields)
        query, params = _build_pitch_query_with_select({**filters, "limit": None}, select_sql)
        cursor = connection.execute(query, params)
        while rows := cursor.fetchmany(EXPORT_BATCH_SIZE):
            yield [tuple(map(_to_json_value, row)) for row in rows]


def get_pitch_summary(
    filters: dict[str, Any],
    parquet_path: Path | str = DEFAULT_STATCAST_PARQUET,
) -> dict[str, Any]:
    return _get_pitch_summary_cached(
        _cache_signature(parquet_path),
        _filter_signature(filters),
    )


@lru_cache(maxsize=128)
def _get_pitch_summary_cached(
    cache_key: tuple[str, int, int, str, int, int],
    filter_signature: tuple[tuple[str, Any], ...],
) -> dict[str, Any]:
    return _get_pitch_summary_uncached(_filters_from_signature(filter_signature), cache_key[0])


def _get_pitch_summary_uncached(
    filters: dict[str, Any],
    parquet_path: Path | str = DEFAULT_STATCAST_PARQUET,
) -> dict[str, Any]:
    where_sql, params = _build_where_clause(filters)
    strike_values = _sql_in_values(STRIKE_DESCRIPTIONS)
    whiff_values = _sql_in_values(WHIFF_DESCRIPTIONS)
    zone_condition = _zone_condition()

    total_query = "SELECT count(*) AS pitch_count FROM statcast_pitches" + where_sql
    arsenal_query = (
        "SELECT "
        "COALESCE(pitch_type, 'Unknown') AS pitch_type, "
        "count(*) AS count, "
        "avg(release_speed) AS velocity, "
        "avg(release_spin_rate) AS spin, "
        "avg(pfx_z * 12) AS ivb, "
        "avg(pfx_x * -12) AS hb, "
        f"sum(CASE WHEN description IN {strike_values} THEN 1 ELSE 0 END) AS strikes, "
        f"sum(CASE WHEN description IN {whiff_values} THEN 1 ELSE 0 END) AS whiffs, "
        "sum(CASE WHEN plate_x IS NOT NULL AND plate_z IS NOT NULL THEN 1 ELSE 0 END) AS located_count, "
        f"sum(CASE WHEN {zone_condition} THEN 1 ELSE 0 END) AS zone_count, "
        f"sum(CASE WHEN {BALL_IN_PLAY_SQL} THEN 1 ELSE 0 END) AS balls_in_play, "
        "sum(CASE WHEN launch_speed IS NOT NULL THEN 1 ELSE 0 END) AS contacted_count, "
        "sum(CASE WHEN launch_speed >= 95 THEN 1 ELSE 0 END) AS hard_contact_count, "
        "avg(launch_speed) AS average_exit_velocity, "
        "max(launch_speed) AS max_exit_velocity "
        f"FROM statcast_pitches{where_sql} "
        "GROUP BY COALESCE(pitch_type, 'Unknown') "
        "ORDER BY count DESC"
    )

    with statcast_connection(parquet_path) as connection:
        pitch_count = int(connection.execute(total_query, params).fetchone()[0] or 0)
        arsenal_cursor = connection.execute(arsenal_query, params)
        arsenal_columns = [description[0] for description in arsenal_cursor.description]
        arsenal = _rows_to_dicts(arsenal_columns, arsenal_cursor.fetchall())

    return {
        "pitch_count": pitch_count,
        "arsenal": arsenal,
    }


def get_pitch_data_quality(
    filters: dict[str, Any],
    parquet_path: Path | str = DEFAULT_STATCAST_PARQUET,
) -> dict[str, Any]:
    where_sql, params = _build_where_clause(filters)
    query = (
        "SELECT "
        "count(*) AS pitch_count, "
        "sum(CASE WHEN plate_x IS NOT NULL AND plate_z IS NOT NULL THEN 1 ELSE 0 END) AS plate_location_available, "
        "sum(CASE WHEN pfx_x IS NOT NULL AND pfx_z IS NOT NULL THEN 1 ELSE 0 END) AS movement_available, "
        "sum(CASE WHEN release_spin_rate IS NOT NULL THEN 1 ELSE 0 END) AS spin_available, "
        "sum(CASE WHEN arm_angle IS NOT NULL THEN 1 ELSE 0 END) AS arm_angle_available, "
        f"sum(CASE WHEN {BALL_IN_PLAY_SQL} THEN 1 ELSE 0 END) AS batted_ball_denominator, "
        f"sum(CASE WHEN {BALL_IN_PLAY_SQL} AND launch_speed IS NOT NULL AND launch_angle IS NOT NULL THEN 1 ELSE 0 END) "
        "AS batted_ball_available "
        f"FROM statcast_pitches{where_sql}"
    )

    with statcast_connection(parquet_path) as connection:
        row = connection.execute(query, params).fetchone()

    pitch_count = int(row[0] or 0)
    batted_ball_denominator = int(row[5] or 0)
    metric_inputs = [
        ("plate_location", "Plate Location", "all_pitches", pitch_count, int(row[1] or 0)),
        ("movement", "Movement", "all_pitches", pitch_count, int(row[2] or 0)),
        ("spin", "Spin", "all_pitches", pitch_count, int(row[3] or 0)),
        ("arm_angle", "Arm Angle", "all_pitches", pitch_count, int(row[4] or 0)),
        (
            "batted_ball",
            "Batted-Ball Metrics",
            "balls_in_play",
            batted_ball_denominator,
            int(row[6] or 0),
        ),
    ]

    metrics = []
    for key, label, denominator, denominator_count, available_count in metric_inputs:
        missing_count = max(denominator_count - available_count, 0)
        metrics.append(
            {
                "key": key,
                "label": label,
                "denominator": denominator,
                "denominator_count": denominator_count,
                "available_count": available_count,
                "missing_count": missing_count,
                "available_rate": available_count / denominator_count if denominator_count else None,
                "missing_rate": missing_count / denominator_count if denominator_count else None,
                "missing_fields": [],
            }
        )

    return {"pitch_count": pitch_count, "metrics": metrics}


def get_pitcher_profile_summary(
    filters: dict[str, Any],
    parquet_path: Path | str = DEFAULT_STATCAST_PARQUET,
) -> dict[str, Any]:
    return _get_pitcher_profile_summary_cached(
        _cache_signature(parquet_path),
        _filter_signature(filters),
    )


@lru_cache(maxsize=128)
def _get_pitcher_profile_summary_cached(
    cache_key: tuple[str, int, int, str, int, int],
    filter_signature: tuple[tuple[str, Any], ...],
) -> dict[str, Any]:
    return _get_pitcher_profile_summary_uncached(_filters_from_signature(filter_signature), cache_key[0])


def _get_pitcher_profile_summary_uncached(
    filters: dict[str, Any],
    parquet_path: Path | str = DEFAULT_STATCAST_PARQUET,
) -> dict[str, Any]:
    where_sql, params = _build_where_clause(filters)
    strike_values = _sql_in_values(STRIKE_DESCRIPTIONS)
    whiff_values = _sql_in_values(WHIFF_DESCRIPTIONS)
    zone_condition = _zone_condition()

    season_query = (
        "SELECT "
        "count(*) AS pitch_count, "
        "avg(release_speed) AS average_velocity, "
        "avg(release_spin_rate) AS average_spin, "
        f"sum(CASE WHEN description IN {strike_values} THEN 1 ELSE 0 END) AS strike_count, "
        f"sum(CASE WHEN description IN {whiff_values} THEN 1 ELSE 0 END) AS whiff_count, "
        "sum(CASE WHEN plate_x IS NOT NULL AND plate_z IS NOT NULL THEN 1 ELSE 0 END) AS located_count, "
        f"sum(CASE WHEN {zone_condition} THEN 1 ELSE 0 END) AS zone_count "
        f"FROM statcast_pitches{where_sql}"
    )
    arsenal_query = (
        "SELECT "
        "COALESCE(pitch_type, 'Unknown') AS pitch_type, "
        "count(*) AS count, "
        "avg(release_speed) AS velocity, "
        "avg(release_spin_rate) AS spin, "
        "avg(pfx_z * 12) AS ivb, "
        "avg(pfx_x * -12) AS hb, "
        f"sum(CASE WHEN description IN {strike_values} THEN 1 ELSE 0 END) AS strikes, "
        f"sum(CASE WHEN description IN {whiff_values} THEN 1 ELSE 0 END) AS whiffs, "
        "sum(CASE WHEN plate_x IS NOT NULL AND plate_z IS NOT NULL THEN 1 ELSE 0 END) AS located_count, "
        f"sum(CASE WHEN {zone_condition} THEN 1 ELSE 0 END) AS zone_count "
        f"FROM statcast_pitches{where_sql} "
        "GROUP BY COALESCE(pitch_type, 'Unknown') "
        "ORDER BY count DESC"
    )
    bucket_query_template = (
        "SELECT "
        "{bucket_expression} AS bucket, "
        "COALESCE(pitch_type, 'Unknown') AS pitch_type, "
        "count(*) AS count, "
        "avg(release_speed) AS velocity, "
        "avg(release_spin_rate) AS spin, "
        "avg(pfx_z * 12) AS ivb, "
        "avg(pfx_x * -12) AS hb, "
        "avg(arm_angle) AS arm_angle, "
        f"sum(CASE WHEN description IN {strike_values} THEN 1 ELSE 0 END) AS strikes, "
        f"sum(CASE WHEN description IN {whiff_values} THEN 1 ELSE 0 END) AS whiffs, "
        "sum(CASE WHEN plate_x IS NOT NULL AND plate_z IS NOT NULL THEN 1 ELSE 0 END) AS located_count, "
        f"sum(CASE WHEN {zone_condition} THEN 1 ELSE 0 END) AS zone_count, "
        f"sum(CASE WHEN {BALL_IN_PLAY_SQL} THEN 1 ELSE 0 END) AS balls_in_play, "
        "sum(CASE WHEN launch_speed IS NOT NULL THEN 1 ELSE 0 END) AS contacted_count, "
        "sum(CASE WHEN launch_speed >= 95 THEN 1 ELSE 0 END) AS hard_contact_count, "
        "avg(launch_speed) AS average_exit_velocity, "
        "max(launch_speed) AS max_exit_velocity "
        f"FROM statcast_pitches{where_sql} "
        "GROUP BY bucket, COALESCE(pitch_type, 'Unknown') "
        "ORDER BY bucket ASC, count DESC"
    )

    with statcast_connection(parquet_path) as connection:
        season_cursor = connection.execute(season_query, params)
        season_columns = [description[0] for description in season_cursor.description]
        season_row = _rows_to_dicts(season_columns, season_cursor.fetchall())[0]

        arsenal_cursor = connection.execute(arsenal_query, params)
        arsenal_columns = [description[0] for description in arsenal_cursor.description]
        arsenal = _rows_to_dicts(arsenal_columns, arsenal_cursor.fetchall())

        bucketed: dict[str, list[dict[str, Any]]] = {}
        for mode, bucket_expression in {
            "game": "CAST(game_date AS VARCHAR)",
            "month": "strftime('%Y-%m', CAST(game_date AS DATE))",
        }.items():
            cursor = connection.execute(
                bucket_query_template.format(bucket_expression=bucket_expression),
                params,
            )
            columns = [description[0] for description in cursor.description]
            bucketed[mode] = _rows_to_dicts(columns, cursor.fetchall())

        clubs: list[dict[str, Any]] = []
        if {"inning_topbot", "home_team", "away_team"}.issubset(table_columns(connection)):
            cursor = connection.execute(
                f"""SELECT team, count(*) AS pitch_count
                FROM (SELECT {FIELDING_TEAM_SQL} AS team FROM statcast_pitches{where_sql}) AS profile_pitches
                WHERE team IS NOT NULL AND team <> ''
                GROUP BY team ORDER BY pitch_count DESC, team""",
                params,
            )
            clubs = _rows_to_dicts([column[0] for column in cursor.description], cursor.fetchall())

    pitch_count = int(season_row["pitch_count"] or 0)
    located_count = int(season_row["located_count"] or 0)

    return {
        "pitch_count": pitch_count,
        "metrics": {
            "average_velocity": season_row["average_velocity"],
            "average_spin": season_row["average_spin"],
            "strike_rate": (int(season_row["strike_count"] or 0) / pitch_count) if pitch_count else None,
            "whiff_rate": (int(season_row["whiff_count"] or 0) / pitch_count) if pitch_count else None,
            "zone_rate": (int(season_row["zone_count"] or 0) / located_count) if located_count else None,
        },
        "arsenal": arsenal,
        "bucketed": bucketed,
        "clubs": clubs,
    }


def get_pitch_heatmap(
    filters: dict[str, Any],
    x_bins: int = 25,
    z_bins: int = 25,
    mode: str = "all",
    parquet_path: Path | str = DEFAULT_STATCAST_PARQUET,
) -> dict[str, Any]:
    return _get_pitch_heatmap_cached(
        _cache_signature(parquet_path),
        _filter_signature(filters),
        x_bins,
        z_bins,
        mode,
    )


@lru_cache(maxsize=128)
def _get_pitch_heatmap_cached(
    cache_key: tuple[str, int, int, str, int, int],
    filter_signature: tuple[tuple[str, Any], ...],
    x_bins: int,
    z_bins: int,
    mode: str,
) -> dict[str, Any]:
    return _get_pitch_heatmap_uncached(
        _filters_from_signature(filter_signature),
        x_bins,
        z_bins,
        mode,
        cache_key[0],
    )


def _get_pitch_heatmap_uncached(
    filters: dict[str, Any],
    x_bins: int,
    z_bins: int,
    mode: str,
    parquet_path: Path | str = DEFAULT_STATCAST_PARQUET,
) -> dict[str, Any]:
    query, params, domain = _build_pitch_heatmap_query(filters, x_bins, z_bins, mode=mode)

    with statcast_connection(parquet_path) as connection:
        rows = connection.execute(query, params).fetchall()

    max_count = max((row[2] for row in rows), default=0)
    total_count = sum(row[2] for row in rows)
    cells = [
        {
            "x_bin": int(x_bin),
            "z_bin": int(z_bin),
            "x_start": domain["x_min"] + int(x_bin) * domain["x_bin_width"],
            "x_end": domain["x_min"] + (int(x_bin) + 1) * domain["x_bin_width"],
            "z_start": domain["z_min"] + int(z_bin) * domain["z_bin_width"],
            "z_end": domain["z_min"] + (int(z_bin) + 1) * domain["z_bin_width"],
            "count": int(count),
            "share": (int(count) / total_count) if total_count else 0,
            "density": (int(count) / max_count) if max_count else 0,
            "average_velocity": _to_json_value(average_velocity),
            "velocity_count": int(velocity_count),
            "average_exit_velocity": _to_json_value(average_exit_velocity),
            "exit_velocity_count": int(exit_velocity_count),
            "max_exit_velocity": _to_json_value(max_exit_velocity),
            "top_pitch_type": top_pitch_type,
            "top_pitch_count": _to_json_value(top_pitch_count),
            "top_pitch_share": (int(top_pitch_count) / int(count)) if top_pitch_count else 0,
            "pitch_type_counts": pitch_type_counts or {},
        }
        for (
            x_bin,
            z_bin,
            count,
            average_velocity,
            average_exit_velocity,
            max_exit_velocity,
            top_pitch_type,
            top_pitch_count,
            velocity_count,
            exit_velocity_count,
            pitch_type_counts,
        ) in rows
    ]

    return {
        "mode": mode,
        "x_bins": x_bins,
        "z_bins": z_bins,
        "domain": {
            "x_min": domain["x_min"],
            "x_max": domain["x_max"],
            "z_min": domain["z_min"],
            "z_max": domain["z_max"],
        },
        "total_count": total_count,
        "max_count": int(max_count),
        "cells": cells,
    }


def list_pitch_filter_options(
    filters: dict[str, Any],
    parquet_path: Path | str = DEFAULT_STATCAST_PARQUET,
) -> dict[str, Any]:
    return _list_pitch_filter_options_cached(
        _cache_signature(parquet_path),
        _filter_signature(filters),
    )


@lru_cache(maxsize=128)
def _list_pitch_filter_options_cached(
    cache_key: tuple[str, int, int, str, int, int],
    filter_signature: tuple[tuple[str, Any], ...],
) -> dict[str, Any]:
    return _list_pitch_filter_options_uncached(_filters_from_signature(filter_signature), cache_key[0])


def _list_pitch_filter_options_uncached(
    filters: dict[str, Any],
    parquet_path: Path | str = DEFAULT_STATCAST_PARQUET,
) -> dict[str, Any]:
    def distinct_query(column_name: str, option_filters: dict[str, Any]) -> tuple[str, list[Any]]:
        where_sql, params = _build_where_clause(option_filters)
        query = (
            f"SELECT DISTINCT {column_name} AS value FROM statcast_pitches"
            f"{where_sql} AND {column_name} IS NOT NULL "
            f"ORDER BY {column_name}"
            if where_sql
            else (
                f"SELECT DISTINCT {column_name} AS value FROM statcast_pitches "
                f"WHERE {column_name} IS NOT NULL ORDER BY {column_name}"
            )
        )
        return query, params

    def game_dates_query() -> tuple[str, list[Any]]:
        where_sql, params = _build_where_clause(_filters_without(filters, "start_date", "end_date"))
        return where_sql, params

    def velocity_query() -> tuple[str, list[Any]]:
        where_sql, params = _build_where_clause(_filters_without(filters, "min_velocity", "max_velocity"))
        return (
            f"SELECT min(release_speed), max(release_speed) FROM statcast_pitches{where_sql}",
            params,
        )

    def option_query_filters(option_name: str) -> dict[str, Any]:
        option_filter_fields = {
            "seasons": ("season",),
            "pitch_types": ("pitch_type",),
            "batter_hands": ("batter_hand",),
            "descriptions": ("description",),
            "events": ("events",),
        }
        return _filters_without(filters, *option_filter_fields[option_name])

    def append_where_not_null(where_sql: str, column_name: str) -> str:
        return (
            f"{where_sql} AND {column_name} IS NOT NULL"
            if where_sql
            else f" WHERE {column_name} IS NOT NULL"
        )

    with statcast_connection(parquet_path) as connection:
        columns = _table_columns(connection, "statcast_pitches")
        options: dict[str, Any] = {}
        for option_name, column_name in {
            "seasons": "game_year",
            "pitch_types": "pitch_type",
            "batter_hands": "stand",
            "descriptions": "description",
            "events": "events",
        }.items():
            query, option_params = distinct_query(
                column_name,
                option_query_filters(option_name),
            )
            cursor = connection.execute(query, option_params)
            options[option_name] = [_to_json_value(row[0]) for row in cursor.fetchall()]

        game_where_sql, game_params = game_dates_query()
        game_date_where_sql = append_where_not_null(game_where_sql, "game_date")
        if {"home_team", "away_team", "inning_topbot"}.issubset(columns):
            cursor = connection.execute(
                "SELECT game_date, any_value(away_team) AS away_team, "
                "any_value(home_team) AS home_team, "
                "any_value(CASE "
                "WHEN inning_topbot = 'Top' THEN away_team "
                "WHEN inning_topbot = 'Bot' THEN home_team "
                "ELSE NULL END) AS opponent_team, "
                "count(*) AS pitch_count "
                f"FROM statcast_pitches{game_date_where_sql} "
                "GROUP BY game_date ORDER BY game_date DESC",
                game_params,
            )
        elif "home_team" in columns and "away_team" in columns:
            cursor = connection.execute(
                "SELECT game_date, any_value(away_team) AS away_team, "
                "any_value(home_team) AS home_team, NULL AS opponent_team, "
                "count(*) AS pitch_count "
                f"FROM statcast_pitches{game_date_where_sql} "
                "GROUP BY game_date ORDER BY game_date DESC",
                game_params,
            )
        else:
            cursor = connection.execute(
                "SELECT game_date, NULL AS away_team, NULL AS home_team, "
                "NULL AS opponent_team, "
                "count(*) AS pitch_count "
                f"FROM statcast_pitches{game_date_where_sql} "
                "GROUP BY game_date ORDER BY game_date DESC",
                game_params,
            )
        options["game_dates"] = _rows_to_dicts(
            ["game_date", "away_team", "home_team", "opponent_team", "pitch_count"],
            cursor.fetchall(),
        )

        query, velocity_params = velocity_query()
        cursor = connection.execute(query, velocity_params)
        min_velocity, max_velocity = cursor.fetchone()
        options["velocity"] = {
            "min": _to_json_value(min_velocity),
            "max": _to_json_value(max_velocity),
        }

    return options


def list_cached_pitchers(
    parquet_path: Path | str = DEFAULT_STATCAST_PARQUET,
) -> list[dict[str, Any]]:
    return _list_cached_pitchers_cached(_cache_signature(parquet_path))


@lru_cache(maxsize=8)
def _list_cached_pitchers_cached(
    cache_key: tuple[str, int, int, str, int, int],
) -> list[dict[str, Any]]:
    with statcast_connection(cache_key[0]) as connection:
        cursor = connection.execute(
            "SELECT pitcher, player_name, count(*) AS pitch_count, "
            "min(game_date) AS first_game_date, max(game_date) AS last_game_date, "
            "list(DISTINCT year(CAST(game_date AS DATE)) ORDER BY year(CAST(game_date AS DATE)) DESC) AS seasons "
            "FROM statcast_pitches "
            "GROUP BY pitcher, player_name "
            "ORDER BY player_name"
        )
        columns = [description[0] for description in cursor.description]
        return _rows_to_dicts(columns, cursor.fetchall())


def get_cache_metadata(
    parquet_path: Path | str = DEFAULT_STATCAST_PARQUET,
) -> dict[str, Any]:
    return get_statcast_cache_metadata(parquet_path)
