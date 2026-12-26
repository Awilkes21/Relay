import { useId, useMemo, useState } from "react";
import type { CachedPitcher } from "../api";
import { displayPitcherName, matchingPitchers } from "../pitcherNames";
import { countLabel } from "../text";
import Icon from "./Icon";
import ResearchLink from "./ResearchLink";
import { Search, Star } from "lucide-react";

type SortKey = "name" | "pitch_count" | "first_game_date" | "last_game_date";
type Props = {
  pitchers: CachedPitcher[];
  loading: boolean;
  unavailable?: boolean;
  pins: number[];
  onTogglePin: (id: number) => void;
  onOpen: (pitcher: CachedPitcher, view: "profile" | "explorer" | "compare") => void;
  seasonAction?: (pitcher: CachedPitcher, season: string) => { href: string; onOpen: () => void };
};
const pinKey = "relay.pinnedPitchers";
const PAGE_SIZE = 25;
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

export default function PitcherIndex({ pitchers, loading, unavailable, pins, onTogglePin, onOpen, seasonAction }: Props) {
  const headingId = useId();
  const [query, setQuery] = useState("");
  const [onlyPinned, setOnlyPinned] = useState(false);
  const [showCoverage, setShowCoverage] = useState(false);
  const [page, setPage] = useState(0);
  const [sort, setSort] = useState<{ key: SortKey; direction: 1 | -1 }>({ key: "name", direction: 1 });
  const pinIds = useMemo(() => new Set(pins), [pins]);
  // Both scales belong to the dataset, never the current page or search.
  const { totalPitchCount, maxCount, years } = useMemo(() => {
    const seasons = new Set<number>();
    let totalPitchCount = 0;
    let maxCount = 0;
    for (const { pitch_count, seasons: available } of pitchers) {
      totalPitchCount += pitch_count;
      maxCount = Math.max(maxCount, pitch_count);
      available?.forEach(year => seasons.add(year));
    }
    return { totalPitchCount, maxCount, years: [...seasons].sort((a, b) => a - b).slice(-6) };
  }, [pitchers]);
  const pinnedCount = useMemo(() => pitchers.filter(pitcher => pinIds.has(pitcher.pitcher)).length, [pitchers, pinIds]);
  const rows = useMemo(() => matchingPitchers(pitchers, query).filter(pitcher => !onlyPinned || pinIds.has(pitcher.pitcher)).sort((a, b) => {
    if (sort.key === "pitch_count") return (a.pitch_count - b.pitch_count) * sort.direction;
    const left = sort.key === "name" ? a.player_name : a[sort.key];
    const right = sort.key === "name" ? b.player_name : b[sort.key];
    return left.localeCompare(right) * sort.direction;
  }), [pitchers, query, onlyPinned, pinIds, sort]);
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const start = currentPage * PAGE_SIZE;
  const visibleRows = rows.slice(start, start + PAGE_SIZE);
  const range = `${start + 1}-${start + visibleRows.length} of ${countLabel(rows.length, "matching pitcher")}`;

  function setScope(pinned: boolean) {
    if (pinned === onlyPinned) return;
    setOnlyPinned(pinned);
    setPage(0);
  }

  function heading(key: SortKey, label: string) {
    const active = sort.key === key;
    return <th aria-sort={active ? sort.direction === 1 ? "ascending" : "descending" : "none"}>
      <button className="table-sort-button" onClick={() => {
        setSort({ key, direction: active && sort.direction === 1 ? -1 : 1 });
        setPage(0);
      }} type="button">{label}<span aria-hidden="true">{active ? sort.direction === 1 ? " \u2191" : " \u2193" : " \u2195"}</span></button>
    </th>;
  }
  if (!pitchers.length) return <section className="pitcher-index" aria-labelledby={headingId}>
    <div className="research-section-heading"><h3 id={headingId}>Pitcher index</h3></div>
    <p className="index-empty" role="status">{loading ? "Loading pitcher coverage..." : unavailable ? "Pitcher coverage could not be loaded." : "No pitchers are cached."}</p>
  </section>;

  return <section className="pitcher-index" aria-labelledby={headingId}>
    <div className="research-section-heading">
      <div><h3 id={headingId}>Pitcher index</h3><span>{countLabel(pitchers.length, "pitcher")} / {countLabel(totalPitchCount, "pitch")} in dataset</span></div>
      <div className="index-controls">
        <label className="index-search"><Search aria-hidden="true" size={16} /><span className="sr-only">Find a pitcher</span><input type="search" placeholder="Find a pitcher" value={query} onChange={(event) => {
          setQuery(event.target.value);
          setPage(0);
        }} onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing && query.trim() && rows.length === 1) onOpen(rows[0], "profile");
        }} /></label>
        <div className="research-segments" role="group" aria-label="Pitcher list scope">
          <button aria-pressed={!onlyPinned} onClick={() => setScope(false)} type="button">All pitchers</button>
          <button aria-pressed={onlyPinned} onClick={() => setScope(true)} type="button">Pinned ({pinnedCount})</button>
        </div>
        <label className="index-coverage-toggle"><input type="checkbox" checked={showCoverage} onChange={(event) => setShowCoverage(event.target.checked)} />Coverage columns</label>
      </div>
    </div>
    {pageCount > 1 ? <div className="pitch-log-pages" role="group" aria-label="Pitcher index pagination">
      <span role="status">{range}</span>
      <div>
        <button className="icon-action-button" type="button" aria-label="Previous pitcher page" title="Previous pitcher page"
          aria-disabled={currentPage === 0} onClick={() => { if (currentPage > 0) setPage(currentPage - 1); }}><Icon name="chevronLeft" /></button>
        <select aria-label="Pitcher index page" value={currentPage} onChange={event => setPage(Number(event.target.value))}>
          {Array.from({ length: pageCount }, (_, index) => <option key={index} value={index}>{index + 1} of {pageCount}</option>)}
        </select>
        <button className="icon-action-button" type="button" aria-label="Next pitcher page" title="Next pitcher page"
          aria-disabled={currentPage === pageCount - 1} onClick={() => { if (currentPage < pageCount - 1) setPage(currentPage + 1); }}><Icon name="chevronRight" /></button>
      </div>
    </div> : null}
    <div className="table-wrap index-table-wrap">
      <table className={showCoverage ? "research-table index-table" : "research-table index-table index-table--compact"}>
        <caption className="sr-only">Cached pitcher coverage. Pitch counts represent available data, not performance rankings. Bars are relative to the largest sample, {maxCount.toLocaleString()} pitches.</caption>
        <thead><tr>
          <th className="pin-column"><span className="sr-only">Pinned</span></th>
          {heading("name", "Pitcher")}{heading("pitch_count", "Pitches")}
          {seasonAction && years.length > 0 && <th className="index-seasons">Recent seasons</th>}
          {heading("first_game_date", "First game")}{heading("last_game_date", "Latest game")}
          <th className="index-actions-heading">Research</th>
        </tr></thead>
        <tbody>{visibleRows.map((pitcher) => <tr key={pitcher.pitcher}>
          <td className="pin-column">
            <label className="index-pin" title={`${pinIds.has(pitcher.pitcher) ? "Unpin" : "Pin"} ${displayName(pitcher.player_name)}`}>
              <input aria-label={`Pin ${displayName(pitcher.player_name)}`} type="checkbox" checked={pinIds.has(pitcher.pitcher)} onChange={() => onTogglePin(pitcher.pitcher)} />
              <Star size={16} aria-hidden="true" />
            </label>
          </td>
          <th scope="row">
            <button className="player-link" title={`MLBAM ${pitcher.pitcher}`} onClick={() => onOpen(pitcher, "profile")} type="button">{displayName(pitcher.player_name)}</button>
            {" "}<small className="index-phone-count">{countLabel(pitcher.pitch_count, "pitch")}</small>
          </th>
          <td className="numeric">
            <div className="index-volume">
              <span aria-hidden="true" title={`Largest sample: ${countLabel(maxCount, "pitch")}`}>
                <i style={{ width: `${maxCount ? pitcher.pitch_count / maxCount * 100 : 0}%` }} />
              </span>
              {pitcher.pitch_count.toLocaleString()}
            </div>
          </td>
          {seasonAction && years.length > 0 && <td className="index-seasons">
            <div>{pitcher.seasons ? years.map(year => pitcher.seasons?.includes(year)
              ? <ResearchLink key={year} {...seasonAction(pitcher, String(year))}
                  aria-label={`${displayName(pitcher.player_name)}, ${year} profile`} title={`${displayName(pitcher.player_name)}, ${year}`}>{String(year).slice(-2)}</ResearchLink>
              : <span key={year} title={`No data for ${year}`}>-</span>
            ) : "Unknown"}</div>
          </td>}
          <td className="numeric">{pitcher.first_game_date}</td><td className="numeric">{pitcher.last_game_date}</td>
          <td className="index-row-actions"><button aria-label={`Explore ${displayName(pitcher.player_name)}`} onClick={() => onOpen(pitcher, "explorer")} type="button">Explore</button><button aria-label={`Compare ${displayName(pitcher.player_name)}`} onClick={() => onOpen(pitcher, "compare")} type="button">Compare</button></td>
        </tr>)}</tbody>
      </table>
      {!rows.length ? <div className="index-empty" role="status">{onlyPinned ? "No pinned pitchers match this search." : "No pitchers match this search."}</div> : null}
    </div>
    <div className="table-footnote"><span role={pageCount === 1 && !!rows.length ? "status" : undefined}>{rows.length.toLocaleString("en-US")} of {countLabel(pitchers.length, "pitcher")}</span><span>Statcast / Curated coverage, not complete MLB leaderboards</span></div>
  </section>;
}
