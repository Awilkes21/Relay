# Deployment

Relay can be deployed as a single Docker web service for a portfolio demo.

The production image:

- installs backend Python dependencies
- builds the React frontend
- serves the built frontend from FastAPI
- includes the committed `data/demo` snapshot when built from `demo`
- rebuilds the demo manifest and the pitcher and team indexes inside the image, without fetching data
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
http://localhost:8000/pitchers
http://localhost:8000/cache/metadata
```

## Render

The Render Blueprint (`render.yaml`) targets `demo` and checks `/pitchers`.
For a web service created manually, set these values in the existing service's
dashboard. Editing the Blueprint alone does not change a standalone service.

Recommended setup:

1. Make sure the GitHub `demo` branch includes the verified app and snapshot.
2. Under Settings, set Branch to `demo`. Leave Root Directory empty so the
   repository-root Dockerfile can copy `data/demo/`. Save and, if needed, use
   Manual Deploy > Deploy latest commit.
3. Confirm `/pitchers` returns a nonempty list, then set Health Check Path to
   `/pitchers`. The bundled demo opens the Parquet file at startup. The route
   can serve a prebuilt index, so also verify a real query. `/health` only
   checks the process.
4. Check `/cache/metadata` against the snapshot counts in
   [the demo README](../data/demo/README.md). Expect `source: "manifest"` in
   the packaged demo. Open a known pitcher profile and run an Ask Relay example.

If `/health` succeeds but `/pitchers` reports a missing `statcast_sample.parquet`,
that filename is the last fallback. Check the live deploy's commit against
`demo`, the Docker build context, and any mount hiding `/app/data`. Do not
rename the snapshot or add a legacy sample file.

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
