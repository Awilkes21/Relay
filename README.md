# Relay

Relay is a baseball analytics app for querying, visualizing, and comparing cached Statcast pitch-level data.

The core idea is query-first baseball analysis: ask for a pitcher, pitch type, chart, table, or comparison in plain language, then open the full Pitch Explorer or Compare workbench when you want deeper control.

## What Relay Does

- Ingests Statcast pitch-level data into a local Parquet cache.
- Queries cached data through a FastAPI backend using DuckDB.
- Provides a React + TypeScript frontend with:
  - Ask Relay natural-language query entry
  - Pitcher Profile with available seasons, arsenal, MLB velocity percentiles and game trends
  - Pitch Explorer filters, tables, heatmaps, strike-zone views, and movement charts
  - Compare two pitchers in one season or one pitcher across periods, with movement, heatmaps and pitch-type differences
- Translates questions into validated research actions using built-in rules or an optional local language model. Neither path generates SQL.

## Repository Layout

```txt
backend/
  app/
    api/          FastAPI route modules
    db/           DuckDB/parquet cache helpers
    services/     pitch search, comparison, and query parsing logic
    main.py       FastAPI app entrypoint
  scripts/        Statcast ingestion scripts and provider layer
  tests/          backend unit tests

frontend/
  src/
    components/   chart and reusable UI components
    views/        Pitch Explorer and Compare workbench views
    App.tsx       app shell, Ask Relay flow, shared state

data/             local Statcast cache and manifest, ignored by git
docs/             project documentation
```

## Quickstart

### 1. Backend

From the repo root:

```powershell
cd backend
python -m venv ..\.venv
..\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload
```

The API runs at `http://127.0.0.1:8000`.

Useful checks:

- Health: `http://127.0.0.1:8000/health`
- OpenAPI docs: `http://127.0.0.1:8000/docs`

### 2. Frontend

In another terminal:

```powershell
cd frontend
npm install
npm run dev
```

The Vite dev server usually runs at `http://localhost:5173`.

The frontend reads `VITE_API_URL`; if unset, it defaults to `http://localhost:8000`.

### 3. Use Demo Data

The [portfolio snapshot](data/demo/README.md) on `demo` covers 466 pitchers, all
30 clubs and six regular seasons (2021-2026). The club views report cached
pitches, not complete league totals. With no active cache, the app uses this
snapshot automatically. To replace your active cache with it instead:

```powershell
cd backend
python scripts\prepare_demo_cache.py --skip-build --install
```

`main` has no bundled dataset. To recreate the cohort from source or build a
custom subset of an existing cache, see [data ingestion](docs/data-ingestion.md#portfolio-demo-cache).
An active `data/statcast.parquet` takes priority over bundled data, even when older.

### 4. Ingest Sample Data

Relay needs a local Statcast cache before pitch searches or comparisons are useful.

Example batch ingestion:

```powershell
cd backend
..\.venv\Scripts\Activate.ps1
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

By default ingestion keeps regular-season games only. Use `--include-spring-training` or `--all-game-types` only when you explicitly want those rows.

## Common Commands

Backend tests:

```powershell
.\.venv\Scripts\python.exe -m unittest discover backend\tests
```

Frontend build:

```powershell
cd frontend
npm run build
```

Rebuild the cache manifest without fetching new data:

```powershell
cd backend
python scripts\ingest_statcast_batch.py `
  --start-date 2024-04-01 `
  --end-date 2026-05-21 `
  --output ..\data\statcast.parquet `
  --manifest ..\data\statcast_manifest.json `
  --index-only
```

## Production Demo

Relay can be deployed as a single Docker web service for a portfolio demo.
Build and deploy from `demo` to include the curated snapshot. Use `main`
for the same application with a separately provided cache.

Local production check:

```powershell
docker build -t relay-demo .
docker run --rm -p 8000:8000 relay-demo
```

Then open `http://localhost:8000`.

See [docs/deployment.md](docs/deployment.md) for deployment notes.

## Documentation

- [docs/development.md](docs/development.md): local setup, commands, and environment variables
- [docs/deployment.md](docs/deployment.md): production demo Docker deployment
- [docs/data-ingestion.md](docs/data-ingestion.md): Statcast cache, manifest, game types, and ingestion scripts
- [docs/api.md](docs/api.md): backend endpoint overview and example requests
- [docs/natural-language.md](docs/natural-language.md): Ask Relay skill-call contract and supported phrasing
- [docs/frontend.md](docs/frontend.md): frontend views, charts, and query-first UX
- [docs/architecture.md](docs/architecture.md): system architecture and future direction

## Notes

- `data/statcast.parquet` and `data/statcast_manifest.json` are local cache artifacts, not source-controlled app code.
- MLBAM pitcher ID is the canonical identity; names are display/search labels.
- Ask Relay works without a model or API key. Optional view classification supports [local Ollama](docs/natural-language.md#optional-local-model-windows) or [opt-in Cloudflare Workers AI for the demo](docs/deployment.md#optional-cloudflare-ai).
