# API

Relay's backend is a FastAPI app. It reads cached Statcast Parquet data through DuckDB and exposes deterministic endpoints for pitch search, heatmaps, metadata, comparisons, and natural-language skill parsing.

Base local URL:

```txt
http://127.0.0.1:8000
```

OpenAPI docs:

```txt
http://127.0.0.1:8000/docs
```

## Health

### `GET /health`

Returns:

```json
{ "status": "ok" }
```

## Cache Metadata

### `GET /cache/metadata`

Returns cache-level metadata, pitcher list, pitch types, seasons, date ranges, game types, and data-quality reporting.

Relay uses a current manifest or falls back to DuckDB. All analysis, including filters, cache totals, and CSV exports, excludes pitchouts and unknown pitch types.

## Pitchers

### `GET /pitchers`

Returns cached pitchers. The descending `seasons` list includes only years with cached games.

Example response shape:

```json
{
  "count": 1,
  "results": [
    {
      "pitcher": 605400,
      "player_name": "Nola, Aaron",
      "pitch_count": 3000,
      "first_game_date": "2024-04-05",
      "last_game_date": "2024-09-29",
      "seasons": [2024]
    }
  ]
}
```

## Pitch Options

### Team coverage

- `GET /teams` lists team-season samples with distinct pitcher and game counts and the count of known pitches. Missing team fields are reported in `missing_fields`.
- `GET /teams/TOR?season=2025` returns totals by cached pitcher, by pitch type, and by month for the selected club. Only the pitch-type rows in `arsenal` include velocity and spin. An uncovered club-season returns 404.
- Explorer endpoints accept an optional `team` code alongside their usual filters. The fielding club is the home team in the top half and away team in the bottom half. These counts describe only the cached sample, not the team's full season.

### `GET /pitch-options`

Returns filter options for the current pitcher/scope:

- seasons
- game dates and, when available, `game_pk` for each game (two games can share a date)
- pitch types
- batter sides
- counts
- velocity range
- descriptions
- events

Common query params:

```txt
pitcher_id
pitcher_name
season
game_pk
start_date
end_date
pitch_type
pitch_type_group
batter_hand
count_group
location_filter
base_state
description
events
```

## Pitch Search

### `GET /pitches`

Searches cached pitch-level rows.

Common query params:

- `pitcher_id` or `pitcher_name`
- `season`
- `start_date`, `end_date`: inclusive calendar dates in `YYYY-MM-DD` format. Invalid or reversed dates return HTTP 422. Bounds need not be game days.
- `game_pk`: optional Statcast game ID. With only a date, both games of a doubleheader match.
- `pitch_type`
- `pitch_type_group`: `fastball`, `breaking`, `offspeed`
- `balls`, `strikes`
- `count_group`: `ahead`, `behind`, `even`, `two_strikes`, `full_count`
- `min_velocity`, `max_velocity`
- `batter_hand`: `L` or `R`
- `description`: exact description or `whiffs` for swinging strikes, blocked swinging strikes and missed bunts
- `events`
- `base_state`: `runners_on` or `bases_empty`
- `location_filter`: `zone` or `out_of_zone`
- `result_order`: `latest`, `oldest`, or `random`
- `limit`: 1 to 5000

Example:

```txt
GET /pitches?pitcher_name=Paul%20Skenes&pitch_type_group=fastball&min_velocity=97&batter_hand=L
```

Response:

```json
{
  "count": 500,
  "total_count": 837,
  "movement": {
    "display": "Relay displays pfx_x and pfx_z as inches by multiplying by 12."
  },
  "results": []
}
```

## Pitcher Profile

`GET /pitches/profile/summary` requires a pitcher and season. The season `metrics` are strike events per pitch, whiffs per pitch, and zone rate among located pitches. Release velocity (mph) and spin (rpm) are grouped by pitch type in `arsenal` and the game and month buckets.

In `bucketed.game`, use both `bucket` (ISO date) and `game_pk` to distinguish games. Older caches without IDs return null and group by date. Month buckets are unchanged.

## Pitch Heatmap

### `GET /pitches/heatmap`

Builds chart-ready location bins for the current pitch filters. Mixed-pitch bins have a null `average_velocity`. Exit velocity describes contact, not release speed, and uses its own measurement count.

Additional query params:

- `mode`: `all`, `whiffs`, `hard_contact`, `in_zone`
- `x_bins`: 10 to 60
- `z_bins`: 10 to 60

Example:

```txt
GET /pitches/heatmap?pitcher_name=Cade%20Povich&pitch_type=CU&season=2026&mode=all
```

## Pitcher Comparison

### `GET /compare/pitcher`

Compares two inclusive date ranges. By default both use the same pitcher. Pass `b_pitcher_id` to use a different pitcher for Period 2, including its heatmap. Deltas are Period 2 minus Period 1. Strike and whiff rates use all pitches; zone rates use pitches with both plate coordinates.

Required:

- `pitcher_id` or `pitcher_name`
- `a_start`
- `a_end`
- `b_start`
- `b_end`

Optional:

- `b_pitcher_id`: second pitcher's MLBAM ID (returned as `period_b.pitcher_id`)
- `a_game_pk`, `b_game_pk`: restrict either period to a specific game within its dates, including the corresponding heatmap
- `pitch_type`: one pitch code or comma-separated pitch codes
- `batter_hand`: `L` or `R`
- `heatmap_mode`: `all`, `whiffs`, `hard_contact`, `in_zone`
- `include_heatmaps`: boolean
- `x_bins`, `z_bins`

Example:

```txt
GET /compare/pitcher?pitcher_name=Aaron%20Nola&a_start=2024-04-05&a_end=2024-07-02&b_start=2024-07-03&b_end=2024-09-29
```

Comparison metrics include:

- pitch usage by pitch type
- average velocity by pitch type
- average spin by pitch type
- induced vertical break by pitch type
- horizontal break by pitch type
- arm angle by pitch type
- strike rate
- whiff rate
- zone rate
- deltas between periods

## Natural Language

### `GET /query/capabilities`

Returns `{"cloudflare_enabled":false}` unless the server has the hosted parser selected and credentials configured. No inference or account lookup occurs.

### `POST /query`

Translates a user query into a structured skill call.

This endpoint does not return raw SQL. Optional `allow_cloud` must be a JSON boolean (default `false`). Only `true` permits forwarding this question to the configured Cloudflare classifier. The backend chooses the provider. The `parser` field identifies the actual path: `rule_based`, `ollama`, or `cloudflare`. A provider failure can still return HTTP 200 with `rule_based` and a warning; an unsupported question can return empty arguments and a clarification.

Request:

```json
{
  "query": "show Skenes fastballs over 97 to left handed hitters as a heatmap"
}
```

Response:

```json
{
  "skill": "get_pitch_heatmap",
  "args": {
    "pitcher_name": "Paul Skenes",
    "pitch_type_group": "fastball",
    "min_velocity": 97,
    "batter_hand": "L",
    "focus": "heatmap",
    "mode": "all"
  },
  "warnings": [],
  "parser": "rule_based"
}
```

### `GET /query/skills`

Returns the allowed skill registry and supported argument names.
