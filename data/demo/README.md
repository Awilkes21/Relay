# Relay Demo Data

The portfolio snapshot on `demo` provides **2,605,479 eligible regular-season pitches for 466 pitchers**, April 1, 2021 through September 27, 2026. The original Parquet has 2,605,630 rows, including 151 pitchouts excluded from analysis. `main` does not include the snapshot files.

Each pitcher recorded at least 100 eligible pitches in 2026 and in at least two other seasons in this window. For those pitchers, Relay uses every eligible regular-season pitch, even in shorter seasons and across trades. All 30 clubs appear each year. Team totals reflect this group, **not complete MLB staffs**. Requiring recent activity favors longer careers and leaves out rookies and pitchers who last appeared before 2026.

| Season | Pitches | Pitchers | Pitchers per club |
| --- | ---: | ---: | ---: |
| 2021 | 293,048 | 253 | 5-14 |
| 2022 | 358,970 | 308 | 5-17 |
| 2023 | 427,543 | 365 | 9-19 |
| 2024 | 485,080 | 428 | 10-22 |
| 2025 | 521,333 | 430 | 9-23 |
| 2026 | 519,505 | 466 | 14-27 |

Source: [SportsDataverse Statcast files](https://github.com/sportsdataverse/sportsdataverse-data/releases/tag/mlb_statcast), with pitcher names joined by MLBAM ID from the [MLB player directory](https://statsapi.mlb.com/api/v1/sports/1/players?season=2026&fields=people,id,lastFirstName). See [rebuild instructions](../../docs/data-ingestion.md#portfolio-demo-cache). Upstream revisions may change counts or classifications.

The MLB velocity comparison is separate from this sample. Run `python backend/scripts/refresh_velocity_reference.py` from the repo root to refresh the 2021-2026 [Baseball Savant pitch arsenal](https://baseballsavant.mlb.com/leaderboard/pitch-arsenals?year=2025&type=avg_speed&min=100) histograms in `frontend/src/velocity-reference.json`, then rebuild the frontend. The leaderboard minimum is 100 pitches. Each pitcher's average counts once per pitch type and year. Percentiles count half of ties at 0.1 mph precision. Relay requires 30 pitches in the selected sample and 30 reference pitchers. Grouped curveball data is not used to rank individual subtypes.

Expected files:

```txt
data/demo/statcast.parquet
data/demo/statcast_manifest.json
```

On `demo` the app falls back to these files automatically. To overwrite an older active cache:

```powershell
cd backend
python scripts\prepare_demo_cache.py --skip-build --install
```

The active app cache in `data/statcast.parquet` is ignored by Git. Update the
tracked snapshot files only on `demo`.
