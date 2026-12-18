import { useId, useMemo, useState } from "react";
import type { CachedPitcher } from "../api";
import { displayPitcherName, matchingPitchers } from "../pitcherNames";

type SortKey = "name" | "pitch_count" | "first_game_date" | "last_game_date";
type Props = {
  pitchers: CachedPitcher[];
  loading: boolean;
  unavailable?: boolean;
  pins: number[];
  onTogglePin: (id: number) => void;
  onOpen: (pitcher: CachedPitcher, view: "profile" | "explorer" | "compare") => void;
};
const pinKey = "relay.pinnedPitchers";
const displayName = displayPitcherName;
function readPins(): number[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(pinKey) ?? "[]");
    return Array.isArray(value) ? value.filter((id): id is number => typeof id === "number" && Number.isFinite(id)) : [];
  } catch { return []; }
}

export function usePitcherPins() {
  const [pins, setPins] = useState(readPins);
  function togglePin(id: number) {
    const next = pins.includes(id) ? pins.filter((value) => value !== id) : [...pins, id];
    setPins(next);
    try { localStorage.setItem(pinKey, JSON.stringify(next)); } catch { /* Session pins still work when storage is unavailable. */ }
  }
  return { pins, togglePin };
}

export default function PitcherIndex({ pitchers, loading, unavailable, pins, onTogglePin, onOpen }: Props) {
  const headingId = useId();
  const [query, setQuery] = useState("");
  const [onlyPinned, setOnlyPinned] = useState(false);
  const [showCoverage, setShowCoverage] = useState(false);
  const [sort, setSort] = useState<{ key: SortKey; direction: 1 | -1 }>({ key: "name", direction: 1 });
  const rows = useMemo(() => matchingPitchers(pitchers, query).filter(pitcher => !onlyPinned || pins.includes(pitcher.pitcher)).sort((a, b) => {
    if (sort.key === "pitch_count") return (a.pitch_count - b.pitch_count) * sort.direction;
    const left = sort.key === "name" ? a.player_name : a[sort.key];
    const right = sort.key === "name" ? b.player_name : b[sort.key];
    return left.localeCompare(right) * sort.direction;
  }), [pitchers, query, onlyPinned, pins, sort]);
  function heading(key: SortKey, label: string) {
    const active = sort.key === key;
    return <th aria-sort={active ? sort.direction === 1 ? "ascending" : "descending" : "none"}>
      <button className="table-sort-button" onClick={() => setSort({ key, direction: active && sort.direction === 1 ? -1 : 1 })} type="button">{label}<span aria-hidden="true">{active ? sort.direction === 1 ? " ↑" : " ↓" : " ↕"}</span></button>
    </th>;
  }
  if (!pitchers.length) return <section className="pitcher-index" aria-labelledby={headingId}>
    <div className="research-section-heading"><h3 id={headingId}>Pitcher index</h3></div>
    <p className="index-empty" role="status">{loading ? "Loading pitcher coverage..." : unavailable ? "Pitcher coverage could not be loaded." : "No pitchers are cached."}</p>
  </section>;

  return <section className="pitcher-index" aria-labelledby={headingId}>
    <div className="research-section-heading">
      <div><h3 id={headingId}>Pitcher index</h3><span>{pitchers.length} pitchers / {pitchers.reduce((total, pitcher) => total + pitcher.pitch_count, 0).toLocaleString()} pitches in dataset</span></div>
      <div className="index-controls">
        <label className="index-search"><span className="sr-only">Find a pitcher</span><input type="search" placeholder="Find a pitcher" value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing && query.trim() && rows.length === 1) onOpen(rows[0], "profile");
        }} /></label>
        <div className="research-segments" role="group" aria-label="Pitcher list scope">
          <button aria-pressed={!onlyPinned} onClick={() => setOnlyPinned(false)} type="button">All pitchers</button>
          <button aria-pressed={onlyPinned} onClick={() => setOnlyPinned(true)} type="button">Pinned ({pins.filter((id) => pitchers.some((pitcher) => pitcher.pitcher === id)).length})</button>
        </div>
        <label className="index-coverage-toggle"><input type="checkbox" checked={showCoverage} onChange={(event) => setShowCoverage(event.target.checked)} />Coverage columns</label>
      </div>
    </div>
    <div className="table-wrap index-table-wrap">
      <table className={showCoverage ? "research-table index-table" : "research-table index-table index-table--compact"}>
        <caption className="sr-only">Cached pitcher coverage. Pitch counts represent available data, not performance rankings.</caption>
        <thead><tr><th className="pin-column"><span className="sr-only">Pinned</span></th>{heading("name", "Pitcher")}{heading("pitch_count", "Pitches")}{heading("first_game_date", "First game")}{heading("last_game_date", "Latest game")}<th className="index-actions-heading">Research</th></tr></thead>
        <tbody>{rows.map((pitcher) => <tr key={pitcher.pitcher}>
          <td className="pin-column"><input aria-label={`Pin ${displayName(pitcher.player_name)}`} type="checkbox" checked={pins.includes(pitcher.pitcher)} onChange={() => onTogglePin(pitcher.pitcher)} /></td>
          <th scope="row"><button className="player-link" title={`MLBAM ${pitcher.pitcher}`} onClick={() => onOpen(pitcher, "profile")} type="button">{displayName(pitcher.player_name)}</button></th>
          <td className="numeric">{pitcher.pitch_count.toLocaleString()}</td><td className="numeric">{pitcher.first_game_date}</td><td className="numeric">{pitcher.last_game_date}</td>
          <td className="index-row-actions"><button aria-label={`Explore ${displayName(pitcher.player_name)}`} onClick={() => onOpen(pitcher, "explorer")} type="button">Explore</button><button aria-label={`Compare ${displayName(pitcher.player_name)}`} onClick={() => onOpen(pitcher, "compare")} type="button">Compare</button></td>
        </tr>)}</tbody>
      </table>
      {!rows.length ? <div className="index-empty" role="status">{onlyPinned ? "No pinned pitchers match this search." : "No pitchers match this search."}</div> : null}
    </div>
    <div className="table-footnote"><span>{rows.length} of {pitchers.length} pitchers</span><span>Statcast / Curated coverage, not complete MLB leaderboards</span></div>
  </section>;
}
