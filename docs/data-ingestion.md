# Data Ingestion

Relay reads cached Statcast data from local Parquet files. The app does not fetch Statcast data during normal API requests.

## Cache Files

Default cache:

```txt
data/statcast.parquet
```

Recommended manifest:

```txt
data/statcast_manifest.json
```

The Parquet file is the actual pitch-level data cache. The manifest is metadata about that cache: row counts, pitchers, seasons, pitch types, game types, date ranges, and data-quality reporting.

## Portfolio Demo Cache

The [demo snapshot](../data/demo/README.md) consists of `data/demo/statcast.parquet`
and `data/demo/statcast_manifest.json`. Only `demo` tracks this pair. The app
uses it automatically unless there is a local `data/statcast.parquet`.

When the snapshot is present, Docker builds its filtered metadata, pitcher
index and team coverage from the bundled Parquet. No ingestion or network
access is needed for this step. To refresh just these indexes in a demo
checkout, run from the repository root:

```powershell
python backend/scripts/prepare_demo_cache.py --demo-dir data/demo --index-only
```

This rewrites the demo manifest, not the pitches. A missing or outdated
index falls back to querying DuckDB.

### Rebuild the portfolio cohort

From the root of a `demo` checkout with the backend environment activated,
download the six [SportsDataverse Statcast season files](https://github.com/sportsdataverse/sportsdataverse-data/releases/tag/mlb_statcast)
and the MLB player directory into an ignored directory. This step is offline
from the app: it is not performed on startup or in Docker builds.

```powershell
$ErrorActionPreference = 'Stop'
$dir = New-Item -ItemType Directory -Force -Path data/raw/league
$release = Invoke-RestMethod 'https://api.github.com/repos/sportsdataverse/sportsdataverse-data/releases/tags/mlb_statcast'
foreach ($year in 2021..2026) {
    $name = "mlb_statcast_$year.parquet"
    $asset = $release.assets | Where-Object { $_.name -eq $name }
    $path = Join-Path $dir.FullName $name
    curl.exe -fsSL --retry 2 -o $path $asset.browser_download_url
    if ($LASTEXITCODE -ne 0 -or (Get-Item $path).Length -ne $asset.size) { throw "Incomplete: $name" }
    if ($asset.digest -and $asset.digest -ne "sha256:$((Get-FileHash $path).Hash)") { throw "Digest mismatch: $name" }
}
Invoke-WebRequest -UseBasicParsing -OutFile data/raw/league/players_2026.json -Uri 'https://statsapi.mlb.com/api/v1/sports/1/players?season=2026&fields=people,id,fullName,lastFirstName'
python backend/scripts/prepare_demo_cache.py --league-dir data/raw/league --demo-dir data/demo
```

League files identify the batter in `player_name`. The builder keeps that as
`batter_name` and joins pitcher IDs to the directory. It requires 100 known-type
regular-season pitches in 2026 and at least two other years, **then** includes
all qualifying pitchers' regular-season history in 2021-2026, including short
stints. It checks unique pitch identities, player names, file size and all 30
clubs with at least five pitchers per year before replacing the pair. Keep
both files together. Upstream corrections can change later builds.

### Local copies and subsets

To replace the ignored active cache with the bundled snapshot, run from `backend/`:

```powershell
python scripts\prepare_demo_cache.py --skip-build --install
```

To make a separate local subset without overwriting the portfolio data:

```powershell
python scripts\prepare_demo_cache.py --source ../data/statcast.parquet --demo-dir ../data/processed/subset --pitcher-id 592332 --season 2025
```

Without pitcher IDs the local subset mode keeps all pitchers for the selected
seasons (default 2021-2026). It does not apply the league qualification rules.
`--max-pitches-per-pitcher-season` is for small fixtures, not the portfolio snapshot.

## Single-Pitcher Ingestion

Use this when testing one pitcher and date range:

```powershell
cd backend
python scripts\ingest_statcast.py `
  --start-date 2024-04-01 `
  --end-date 2024-04-07 `
  --pitcher-name "Aaron Nola" `
  --output ..\data\statcast.parquet
```

Use `--pitcher-id` if you already know the MLBAM ID:

```powershell
python scripts\ingest_statcast.py `
  --start-date 2024-04-01 `
  --end-date 2024-09-30 `
  --pitcher-id 605400 `
  --output ..\data\statcast.parquet `
  --append
```

## Multi-Pitcher Batch Ingestion

This is the preferred local workflow:

```powershell
cd backend
python scripts\ingest_statcast_batch.py `
  --start-date 2024-04-01 `
  --end-date 2026-05-21 `
  --pitcher-name "Aaron Nola" `
  --pitcher-name "Tarik Skubal" `
  --pitcher-name "Paul Skenes" `
  --pitcher-name "Nolan McLean" `
  --pitcher-name "Kyle Bradish" `
  --pitcher-name "Cade Povich" `
  --output ..\data\statcast.parquet `
  --manifest ..\data\statcast_manifest.json `
  --replace
```

Use `--replace` to rebuild the cache from scratch. Omit `--replace` to append and dedupe against the existing cache.

## Rebuild Metadata Only

If the Parquet cache already exists and you only need the manifest:

```powershell
cd backend
python scripts\ingest_statcast_batch.py `
  --start-date 2024-04-01 `
  --end-date 2026-05-21 `
  --output ..\data\statcast.parquet `
  --manifest ..\data\statcast_manifest.json `
  --index-only
```

## Game Types

Relay defaults to regular-season games only:

```txt
R
```

Supported game type codes:

- `R`: regular season
- `S`: spring training
- `F`: wild card
- `D`: division series
- `L`: league championship
- `W`: world series

Options:

```powershell
--game-type R
--game-type D
```

Include spring training in addition to selected game types:

```powershell
--include-spring-training
```

Keep every returned game type:

```powershell
--all-game-types
```

## Provider Layer

Ingestion uses `backend/scripts/statcast_provider.py`.

Current provider:

```txt
pybaseball
```

The provider layer isolates pybaseball so a direct Baseball Savant provider can be added later without changing app services or API code.

## Identity

Relay treats MLBAM pitcher ID as canonical.

Names are used for:

- search labels
- display labels
- resolving IDs during ingestion

If name matching is ambiguous, prefer `--pitcher-id`.

## Data Quality

`/cache/metadata` exposes data-quality rates for fields used by charts and analysis, including:

- arm angle
- spin
- movement
- plate location
- batted-ball metrics

Statcast fields are not equally complete. Missingness is expected and should be considered when interpreting charts.

## Pitch Eligibility

Relay excludes missing and unknown pitch codes and pitchouts before counting pitches, games, usage, or coverage. Pitchouts are identified by code (`PO`) or description (`pitchout`, `swinging_pitchout`, `foul_pitchout`). The raw cache can still contain these rows. A manifest built under earlier eligibility rules is bypassed in favor of the filtered DuckDB view. The index-only command above refreshes the manifest without redownloading pitches.
