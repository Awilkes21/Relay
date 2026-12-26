from __future__ import annotations

import json
from contextlib import contextmanager
from functools import lru_cache
from pathlib import Path
from threading import Lock
from typing import Any, Iterator


DATA_DIR = Path(__file__).resolve().parents[3] / "data"
DEFAULT_STATCAST_PARQUET = DATA_DIR / "statcast.parquet"
DEFAULT_STATCAST_MANIFEST = DATA_DIR / "statcast_manifest.json"
DEMO_STATCAST_PARQUET = DATA_DIR / "demo" / "statcast.parquet"
DEMO_STATCAST_MANIFEST = DATA_DIR / "demo" / "statcast_manifest.json"
LEGACY_STATCAST_PARQUET = DATA_DIR / "statcast_sample.parquet"
STATCAST_VIEW_NAME = "statcast_pitches"
RAW_STATCAST_VIEW_NAME = "_raw_statcast_pitches"
FIELDING_TEAM_SQL = "CASE inning_topbot WHEN 'Top' THEN home_team WHEN 'Bot' THEN away_team END"
BALL_IN_PLAY_SQL = "description IN ('hit_into_play', 'hit_into_play_no_out', 'hit_into_play_score')"
EXCLUDED_PITCH_TYPES = frozenset({"", "unknown", "unkown", "un", "po", "pitchout", "pitch out"})
PITCHOUT_DESCRIPTIONS = frozenset({"pitchout", "swinging_pitchout", "foul_pitchout"})
PITCH_ELIGIBILITY_VERSION = 2
DATA_QUALITY_METRICS = (
    {
        "key": "arm_angle",
        "label": "Arm Angle",
        "fields": ("arm_angle",),
        "denominator": "all_pitches",
    },
    {
        "key": "spin",
        "label": "Spin",
        "fields": ("release_spin_rate",),
        "denominator": "all_pitches",
    },
    {
        "key": "movement",
        "label": "Movement",
        "fields": ("pfx_x", "pfx_z"),
        "denominator": "all_pitches",
    },
    {
        "key": "plate_location",
        "label": "Plate Location",
        "fields": ("plate_x", "plate_z"),
        "denominator": "all_pitches",
    },
    {
        "key": "batted_ball",
        "label": "Batted-Ball Metrics",
        "fields": ("launch_speed", "launch_angle"),
        "denominator": "balls_in_play",
    },
)


def is_eligible_pitch(pitch_type: Any, description: Any = None) -> bool:
    return (
        pitch_type is not None
        and str(pitch_type).strip().lower() not in EXCLUDED_PITCH_TYPES
        and str(description).strip().lower() not in PITCHOUT_DESCRIPTIONS
    )


def eligible_pitch_condition(columns: set[str]) -> str:
    conditions = []
    for column, excluded in (("pitch_type", EXCLUDED_PITCH_TYPES), ("description", PITCHOUT_DESCRIPTIONS)):
        if column not in columns:
            continue
        values = ", ".join(duckdb_string_literal(value) for value in sorted(excluded))
        # Null types are unknown; a missing description alone does not disqualify a pitch.
        conditions.append(f"lower(trim(coalesce(CAST({column} AS VARCHAR), ''))) NOT IN ({values})")
    return " AND ".join(conditions) or "TRUE"


def duckdb_string_literal(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def import_duckdb() -> Any:
    try:
        import duckdb
    except ImportError as exc:
        raise RuntimeError(
            "duckdb is not installed. Run `pip install -r backend/requirements.txt`."
        ) from exc

    return duckdb


def resolve_statcast_parquet(parquet_path: Path | str = DEFAULT_STATCAST_PARQUET) -> Path:
    resolved_path = Path(parquet_path)
    if resolved_path == DEFAULT_STATCAST_PARQUET and not resolved_path.exists():
        if DEMO_STATCAST_PARQUET.exists():
            resolved_path = DEMO_STATCAST_PARQUET
        else:
            resolved_path = LEGACY_STATCAST_PARQUET

    if not resolved_path.exists():
        raise FileNotFoundError(f"Statcast parquet file not found: {resolved_path}")

    return resolved_path


def _register_views(connection: Any, path: str) -> None:
    connection.execute(
        f"CREATE VIEW {RAW_STATCAST_VIEW_NAME} AS "
        f"SELECT * FROM read_parquet({duckdb_string_literal(path)})"
    )
    raw_columns = table_columns(connection, RAW_STATCAST_VIEW_NAME)
    connection.execute(
        f"CREATE VIEW {STATCAST_VIEW_NAME} AS "
        f"SELECT * FROM {RAW_STATCAST_VIEW_NAME} "
        f"WHERE {eligible_pitch_condition(raw_columns)}"
    )


_catalog_lock = Lock()


@lru_cache(maxsize=1)
def _read_catalog(signature: tuple[str, int, int]) -> Any:
    # Share only the in-memory catalog, not query results or a request's cursor.
    connection = import_duckdb().connect(config={"threads": 2, "memory_limit": "160MB"})
    try:
        _register_views(connection, signature[0])
    except Exception:
        connection.close()
        raise
    return connection


@contextmanager
def statcast_connection(
    parquet_path: Path | str = DEFAULT_STATCAST_PARQUET,
    *,
    isolated: bool = False,
) -> Iterator[Any]:
    path = resolve_statcast_parquet(parquet_path).resolve()
    if isolated:
        # CSV export changes database-wide spill, memory and thread settings.
        with import_duckdb().connect() as connection:
            _register_views(connection, str(path))
            yield connection
        return

    signature = parquet_signature(path)
    with _catalog_lock:
        catalog = _read_catalog(signature)
        cursor = catalog.cursor()
    with cursor as connection:
        yield connection


def table_columns(connection: Any, table_name: str = STATCAST_VIEW_NAME) -> set[str]:
    return set(connection.table(table_name).columns)


def _aggregate_statcast(connection: Any, columns: set[str], *, include_metadata: bool) -> dict[str, Any]:
    # Share one pass over the eligible view, omitting expressions for absent columns.
    in_play = BALL_IN_PLAY_SQL if "description" in columns else "FALSE"
    aggregates = {
        "pitch_count": "count(*)",
        "balls_in_play": f"count(*) FILTER (WHERE {in_play})",
    }
    for metric in DATA_QUALITY_METRICS:
        if not columns.issuperset(metric["fields"]):
            continue
        present = " AND ".join(f"{field} IS NOT NULL" for field in metric["fields"])
        if metric["denominator"] == "balls_in_play":
            present = f"{in_play} AND {present}"
        aggregates[metric["key"]] = f"count(*) FILTER (WHERE {present})"

    if include_metadata:
        if "pitcher" in columns:
            aggregates["pitcher_count"] = "count(DISTINCT pitcher)"
        if "game_date" in columns:
            aggregates["first_game_date"] = "min(game_date)"
            aggregates["last_game_date"] = "max(game_date)"
        if "game_year" in columns:
            aggregates["seasons"] = (
                "list(DISTINCT game_year ORDER BY game_year) FILTER (WHERE game_year IS NOT NULL)"
            )
        if "pitch_type" in columns:
            aggregates["pitch_types"] = "list(DISTINCT pitch_type ORDER BY pitch_type)"

    row = connection.execute(
        f"SELECT {', '.join(aggregates.values())} FROM {STATCAST_VIEW_NAME}"
    ).fetchone()
    return dict(zip(aggregates, row, strict=True))


def data_quality_report(connection: Any) -> dict[str, Any]:
    columns = table_columns(connection)
    counts = _aggregate_statcast(connection, columns, include_metadata=False)
    return _format_data_quality(columns, counts)


def _format_data_quality(columns: set[str], counts: dict[str, Any]) -> dict[str, Any]:
    total_count = counts["pitch_count"]

    metrics: list[dict[str, Any]] = []
    for metric in DATA_QUALITY_METRICS:
        fields = tuple(metric["fields"])
        missing_fields = [field for field in fields if field not in columns]
        denominator_count = counts["balls_in_play"] if metric["denominator"] == "balls_in_play" else total_count
        available_count = 0 if missing_fields else counts[metric["key"]]

        missing_count = max(denominator_count - available_count, 0)
        metrics.append(
            {
                "key": metric["key"],
                "label": metric["label"],
                "fields": list(fields),
                "denominator": metric["denominator"],
                "denominator_count": denominator_count,
                "available_count": available_count,
                "missing_count": missing_count,
                "missing_rate": (missing_count / denominator_count) if denominator_count else None,
                "available_rate": (available_count / denominator_count) if denominator_count else None,
                "missing_fields": missing_fields,
            }
        )

    return {
        "pitch_count": total_count,
        "metrics": metrics,
    }


def parquet_signature(parquet_path: Path | str = DEFAULT_STATCAST_PARQUET) -> tuple[str, int, int]:
    resolved_path = resolve_statcast_parquet(parquet_path)
    stat = resolved_path.stat()
    return str(resolved_path), stat.st_mtime_ns, stat.st_size


def resolve_statcast_manifest(
    manifest_path: Path | str | None = None,
    parquet_path: Path | str | None = None,
) -> Path:
    if manifest_path is not None:
        return Path(manifest_path)

    resolved_parquet = Path(parquet_path) if parquet_path is not None else DEFAULT_STATCAST_PARQUET
    if resolved_parquet == DEMO_STATCAST_PARQUET and DEMO_STATCAST_MANIFEST.exists():
        return DEMO_STATCAST_MANIFEST

    return DEFAULT_STATCAST_MANIFEST


def cache_metadata_signature(
    parquet_path: Path | str = DEFAULT_STATCAST_PARQUET,
    manifest_path: Path | str | None = None,
) -> tuple[str, int, int, str, int, int]:
    resolved_parquet = resolve_statcast_parquet(parquet_path)
    parquet_stat = resolved_parquet.stat()
    resolved_manifest = resolve_statcast_manifest(manifest_path, resolved_parquet)
    if resolved_manifest.exists():
        manifest_stat = resolved_manifest.stat()
        manifest_modified_ns = manifest_stat.st_mtime_ns
        manifest_size_bytes = manifest_stat.st_size
    else:
        manifest_modified_ns = 0
        manifest_size_bytes = 0

    return (
        str(resolved_parquet),
        parquet_stat.st_mtime_ns,
        parquet_stat.st_size,
        str(resolved_manifest),
        manifest_modified_ns,
        manifest_size_bytes,
    )


def get_statcast_cache_metadata(
    parquet_path: Path | str = DEFAULT_STATCAST_PARQUET,
    manifest_path: Path | str | None = None,
) -> dict[str, Any]:
    return _get_statcast_cache_metadata_cached(
        *cache_metadata_signature(parquet_path, manifest_path)
    )


@lru_cache(maxsize=8)
def _get_statcast_cache_metadata_cached(
    parquet_path: str,
    modified_ns: int,
    file_size_bytes: int,
    manifest_path: str,
    manifest_modified_ns: int,
    manifest_size_bytes: int,
) -> dict[str, Any]:
    # The parquet and manifest timestamps are part of the cache key so metadata
    # refreshes after ingestion updates either file.
    manifest = _current_manifest(parquet_path, modified_ns, file_size_bytes, manifest_path,
                                 manifest_modified_ns, manifest_size_bytes)
    manifest_metadata = _metadata_from_manifest(manifest, parquet_path, file_size_bytes, manifest_path)
    if manifest_metadata is not None:
        if manifest_metadata.get("seasons") and manifest_metadata.get("data_quality"):
            return manifest_metadata

        duckdb_metadata = _metadata_from_duckdb(parquet_path, file_size_bytes)
        manifest_metadata["seasons"] = duckdb_metadata["seasons"]
        manifest_metadata["data_quality"] = duckdb_metadata["data_quality"]
        manifest_metadata["source"] = "manifest+duckdb"
        return manifest_metadata

    return _metadata_from_duckdb(parquet_path, file_size_bytes)


def _metadata_from_duckdb(parquet_path: str, file_size_bytes: int) -> dict[str, Any]:
    with statcast_connection(parquet_path) as connection:
        columns = table_columns(connection)
        row = _aggregate_statcast(connection, columns, include_metadata=True)

    first_date = row.get("first_game_date")
    last_date = row.get("last_game_date")
    return {
        "path": parquet_path,
        "file_size_bytes": file_size_bytes,
        "pitch_count": row["pitch_count"],
        "pitcher_count": row.get("pitcher_count", 0),
        "first_game_date": first_date.isoformat() if hasattr(first_date, "isoformat") else first_date,
        "last_game_date": last_date.isoformat() if hasattr(last_date, "isoformat") else last_date,
        "seasons": [int(season) for season in row.get("seasons") or []],
        "pitch_types": row.get("pitch_types") or [],
        "data_quality": _format_data_quality(columns, row),
        "source": "duckdb",
    }


@lru_cache(maxsize=4)
def _current_manifest(
    parquet_path: str,
    parquet_modified_ns: int,
    parquet_file_size_bytes: int,
    manifest_path: str,
    manifest_modified_ns: int,
    manifest_size_bytes: int,
) -> dict[str, Any] | None:
    if manifest_modified_ns == 0 or manifest_size_bytes == 0:
        return None
    if manifest_modified_ns < parquet_modified_ns:
        return None

    try:
        manifest = json.loads(Path(manifest_path).read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None

    if not isinstance(manifest, dict):
        return None
    if not _manifest_output_matches_parquet(manifest, Path(manifest_path), Path(parquet_path)):
        return None

    cache = manifest.get("cache")
    if not isinstance(cache, dict) or cache.get("exists") is False:
        return None
    if cache.get("row_count") is None or cache.get("pitcher_count") is None:
        return None
    # The pitch type list alone cannot detect a pitchout identified only by description.
    if cache.get("pitch_eligibility_version") != PITCH_ELIGIBILITY_VERSION:
        return None
    if cache.get("file_size_bytes", parquet_file_size_bytes) != parquet_file_size_bytes:
        return None
    return manifest


def navigation_index(signature: tuple[str, int, int, str, int, int], name: str) -> list[dict[str, Any]] | None:
    manifest = _current_manifest(*signature)
    if not manifest:
        return None
    index = manifest.get("navigation")
    if not isinstance(index, dict) or not isinstance(index.get(name), list):
        return None
    rows = index[name]
    required = (
        {"pitcher", "player_name", "first_game_date", "last_game_date", "seasons"}
        if name == "pitchers" else {"team", "season", "game_count", "pitcher_count"}
    )
    if not rows or not all(
        isinstance(row, dict) and required.issubset(row) and isinstance(row.get("pitch_count"), int)
        for row in rows
    ):
        return None
    if sum(row["pitch_count"] for row in rows) != manifest["cache"]["row_count"]:
        return None
    return rows


def _metadata_from_manifest(
    manifest: dict[str, Any] | None, parquet_path: str, parquet_file_size_bytes: int, manifest_path: str,
) -> dict[str, Any] | None:
    if manifest is None:
        return None
    cache = manifest["cache"]

    return {
        "path": str(parquet_path),
        "file_size_bytes": parquet_file_size_bytes,
        "pitch_count": int(cache["row_count"]),
        "pitcher_count": int(cache["pitcher_count"]),
        "first_game_date": cache.get("first_game_date"),
        "last_game_date": cache.get("last_game_date"),
        "seasons": cache.get("seasons") or [],
        "pitch_types": cache.get("pitch_types") or [],
        "data_quality": cache.get("data_quality"),
        "source": "manifest",
        "manifest": {
            "path": str(manifest_path),
            "generated_at": manifest.get("generated_at"),
            "date_range": manifest.get("date_range"),
        },
    }


def _manifest_output_matches_parquet(
    manifest: dict[str, Any],
    manifest_path: Path,
    parquet_path: Path,
) -> bool:
    output_path = manifest.get("output_path")
    if not isinstance(output_path, str) or not output_path.strip():
        return False

    raw_path = Path(output_path)
    candidates = [raw_path]
    if not raw_path.is_absolute():
        candidates.extend(
            [
                manifest_path.parent / raw_path,
                Path.cwd() / raw_path,
                Path.cwd() / "backend" / raw_path,
            ]
        )

    resolved_parquet = parquet_path.resolve(strict=False)
    return any(
        candidate.resolve(strict=False) == resolved_parquet
        for candidate in candidates
    )
