"""Build compact pitcher-average MPH distributions from Savant's regular-season leaderboard."""

import csv
import io
import json
from collections import Counter
from pathlib import Path

import requests


SOURCE = "https://baseballsavant.mlb.com/leaderboard/pitch-arsenals?year={year}&type=avg_speed&min=100&csv=true"
OUTPUT = Path(__file__).resolve().parents[2] / "frontend/src/velocity-reference.json"
# Savant groups some curves together; do not compare a single subtype to that group.
CODES = ("FF", "SI", "FC", "SL", "CH", "FS", "KN", "ST", "SV")


def distribution(rows):
    pitchers = {}
    for row in rows:
        pitchers[int(row["pitcher"])] = row
    if len(pitchers) < 200:
        raise ValueError("Incomplete league leaderboard")
    result = {}
    for code in CODES:
        key = code.lower() + "_avg_speed"
        values = Counter(round(float(row[key]) * 10) for row in pitchers.values() if row.get(key))
        if sum(values.values()) >= 30:
            result[code] = sorted(values.items())
    if "FF" not in result:
        raise ValueError("Missing four-seam reference")
    return result


if __name__ == "__main__":
    seasons = {}
    for year in range(2021, 2027):
        with requests.get(SOURCE.format(year=year), timeout=25) as response:
            response.raise_for_status()
            seasons[year] = distribution(csv.DictReader(io.StringIO(response.content.decode("utf-8-sig"))))
        print(year, {k: sum(n for _, n in bins) for k, bins in seasons[year].items()}, flush=True)
    OUTPUT.write_text(json.dumps(seasons, separators=(",", ":")) + "\n", encoding="utf-8")
