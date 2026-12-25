# Relay Demo Data

The curated snapshot tracked on `demo` contains 164,705 pitches with known pitch types for 12 pitchers, April 1, 2021 through September 27, 2026. `main` does not include the snapshot files. Not every pitcher has games in every season. Relay excludes rows without a pitch type from these counts.

The MLB velocity comparison is separate from this sample. Run `python backend/scripts/refresh_velocity_reference.py` from the repo root to refresh the 2021-2026 [Baseball Savant pitch arsenal](https://baseballsavant.mlb.com/leaderboard/pitch-arsenals?year=2025&type=avg_speed&min=100) histograms in `frontend/src/velocity-reference.json`, then rebuild the frontend. The leaderboard minimum is 100 pitches. Each pitcher's average counts once per pitch type and year. Percentiles count half of ties at 0.1 mph precision. Relay requires 30 pitches in the selected sample and 30 reference pitchers. Grouped curveball data is not used to rank individual subtypes.

Expected files:

```txt
data/demo/statcast.parquet
data/demo/statcast_manifest.json
```

Build or refresh the demo artifacts from an existing local cache:

```powershell
cd backend
python scripts\prepare_demo_cache.py
```

Install the demo artifacts as the active app cache:

```powershell
cd backend
python scripts\prepare_demo_cache.py --skip-build --install
```

Build and install in one step:

```powershell
cd backend
python scripts\prepare_demo_cache.py --install
```

The active app cache in `data/statcast.parquet` is ignored by Git. Update the
tracked snapshot files only on `demo`.
