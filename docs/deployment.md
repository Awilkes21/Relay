# Deployment

Relay can be deployed as a single Docker web service for a portfolio demo.

The production image:

- installs backend Python dependencies
- builds the React frontend
- serves the built frontend from FastAPI
- includes the committed `data/demo` snapshot when built from `demo`
- uses same-origin API requests in production

## Local Production Check

From the repo root on `demo`:

```powershell
docker build -t relay-demo .
docker run --rm -p 8000:8000 relay-demo
```

Then open:

```txt
http://localhost:8000
```

Useful checks:

```txt
http://localhost:8000/health
http://localhost:8000/cache/metadata
```

## Render

This repo includes `render.yaml` for a Docker web service.

Recommended setup:

1. Make sure the GitHub `demo` branch includes the verified app and snapshot.
2. Set the portfolio web service to deploy `demo`, using the repository-root Dockerfile.
3. Confirm `/health` returns `{"status":"ok"}` and `/cache/metadata` reports pitches.
4. Open a known pitcher profile and run an Ask Relay example. A green health check alone does not verify the cache.

The app does not need a separate frontend deployment when using this Docker path.

## Data

`demo` serves the committed snapshot at:

```txt
data/demo/statcast.parquet
data/demo/statcast_manifest.json
```

`main` does not include a pitch cache. Local development on either branch can use the ignored active cache:

```txt
data/statcast.parquet
data/statcast_manifest.json
```

If the active local cache is missing, the backend falls back to the demo cache
when present. To run a `main` image with a cache already available on the local
host:

```powershell
docker build -t relay .
docker run --rm -p 8000:8000 --mount "type=bind,source=$((Resolve-Path data).Path),target=/app/data,readonly" relay
```

Merge code from `main` into `demo` when releasing the portfolio build. Keep
snapshot updates on `demo` and do not merge that branch back into `main`.
