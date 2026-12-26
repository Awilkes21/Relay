import { useEffect, useMemo, useRef, useState } from "react";
import { getTeamCoverage, type CachedPitcher, type TeamCoverage } from "../api";
import { matchesTeamSearch, teamName } from "../teams";
import { displayPitcherName, matchesPitcherName, normalizePitcherQuery } from "../pitcherNames";
import { profileHref, teamHref } from "../routes";
import { countLabel } from "../text";
import Icon from "./Icon";
import ResearchLink from "./ResearchLink";

const PAGE_SIZE = 25;

export type CoverageReturn = {
  unit: "pitchers" | "teams";
  query: string;
  page: number;
  year: number | null;
  href: string;
};

type Props = {
  pitchers: CachedPitcher[];
  pitchersUnavailable: boolean;
  pitchersLoading: boolean;
  revision: number;
  returnTo: CoverageReturn | null;
  onLeave: (scope: CoverageReturn) => void;
  onPitcher: (pitcher: CachedPitcher, season: string) => void;
  onTeam: (team: string, season: string) => void;
};

export default function CoverageMatrix({ pitchers, pitchersUnavailable, pitchersLoading, revision, returnTo, onLeave, onPitcher, onTeam }: Props) {
  const [unit, setUnit] = useState<CoverageReturn["unit"]>(returnTo?.unit ?? "pitchers");
  const [teamCoverage, setTeamCoverage] = useState<Awaited<ReturnType<typeof getTeamCoverage>> | null>(null);
  const teams: TeamCoverage[] | null = teamCoverage?.results ?? null;
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState(returnTo?.query ?? "");
  const [page, setPage] = useState(returnTo?.page ?? 0);
  const [phoneYear, setPhoneYear] = useState<number | null>(returnTo?.year ?? null);
  const matrix = useRef<HTMLElement>(null);
  const pendingCell = useRef(returnTo?.href);
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    getTeamCoverage(controller.signal).then(coverage => {
      if (!controller.signal.aborted) setTeamCoverage(coverage);
    }).catch((failure: Error) => {
      if (!controller.signal.aborted) setError(failure.message);
    });
    return () => controller.abort();
  }, [revision, attempt]);

  const rows = useMemo(() => {
    if (unit === "pitchers") return pitchers.map(pitcher => ({
      id: String(pitcher.pitcher),
      name: displayPitcherName(pitcher.player_name),
      years: new Map((pitcher.seasons ?? []).map(year => [year, null as number | null])),
      href: (year: number) => profileHref({ pitcherId: String(pitcher.pitcher), pitcherName: displayPitcherName(pitcher.player_name), season: String(year), pitchType: "" }),
      open: (year: number) => onPitcher(pitcher, String(year)),
    }));
    const clubs = new Map<string, Map<number, number>>();
    for (const row of teams ?? []) {
      if (!clubs.has(row.team)) clubs.set(row.team, new Map());
      clubs.get(row.team)?.set(row.season, row.pitch_count);
    }
    return [...clubs].map(([code, years]) => ({
      id: code,
      name: code === "CLE" ? "Cleveland" : teamName(code),
      years,
      href: (year: number) => teamHref({ team: code, season: String(year) }),
      open: (year: number) => onTeam(code, String(year)),
    })).sort((a, b) => a.name.localeCompare(b.name));
  }, [unit, pitchers, teams, onPitcher, onTeam]);
  // A pitcher entry is presence only (null); a team entry is a pitch count.
  // Keep both the annual totals and color scale independent of search.
  const { years, totals, maxPitches } = useMemo(() => {
    const totals = new Map<number, number>();
    let maxPitches = 0;
    for (const row of rows) {
      for (const [year, value] of row.years) {
        totals.set(year, (totals.get(year) ?? 0) + (value ?? 1));
        maxPitches = Math.max(maxPitches, value ?? 0);
      }
    }
    return { years: [...totals.keys()].sort((a, b) => b - a), totals, maxPitches };
  }, [rows]);
  const phoneSeason = phoneYear && years.includes(phoneYear) ? phoneYear : years[0];
  const search = normalizePitcherQuery(query);
  const matching = rows.filter(row => unit === "teams"
    ? matchesTeamSearch(row.id, years[0], search)
    : matchesPitcherName(row.name, search) || row.id.includes(search));
  const pageCount = unit === "pitchers" ? Math.max(1, Math.ceil(matching.length / PAGE_SIZE)) : 1;
  const currentPage = Math.min(page, pageCount - 1);
  const start = currentPage * PAGE_SIZE;
  const visibleRows = pageCount > 1 ? matching.slice(start, start + PAGE_SIZE) : matching;

  useEffect(() => {
    if (!pendingCell.current) return;
    const link = [...(matrix.current?.querySelectorAll<HTMLAnchorElement>(".coverage-cell") ?? [])]
      .find(cell => cell.getAttribute("href") === pendingCell.current && cell.getClientRects().length > 0);
    if (!link) return;
    pendingCell.current = undefined;
    const active = document.activeElement;
    if (active === document.body || active?.id === "workspace-content") link.focus();
  }, [rows, unit, query, currentPage, phoneSeason]);

  return (
    <section ref={matrix} className="coverage-matrix" aria-labelledby="coverage-seasons-title">
      <div className="research-section-heading">
        <div>
          <h3 id="coverage-seasons-title">Coverage by season</h3>
          <div className="coverage-key">
            {unit === "pitchers" ? (
              <span><b aria-hidden="true">{"\u2713"}</b> Cached season</span>
            ) : (
              <span>Cached pitches{maxPitches > 0 && (
                <span className="coverage-range">0 to {maxPitches.toLocaleString("en-US")}</span>
              )}</span>
            )}
            <span><b aria-hidden="true">{"\u2013"}</b> Not cached</span>
          </div>
        </div>
        <div className="coverage-matrix-tools">
          <div className="research-segments" role="group" aria-label="Coverage grouping">
            {(["pitchers", "teams"] as const).map(item => (
              <button key={item} type="button" aria-pressed={unit === item} onClick={() => {
                setUnit(item);
                setQuery("");
                setPage(0);
              }}>{item === "pitchers" ? "By pitcher" : "By team"}</button>
            ))}
          </div>
          {years.length > 1 ? (
            <label className="coverage-year-picker filter-field">
              <span className="sr-only">Coverage season</span>
              <select value={phoneSeason} onChange={event => setPhoneYear(Number(event.target.value))}>
                {years.map(year => <option key={year}>{year}</option>)}
              </select>
            </label>
          ) : null}
          <label className="index-search">
            <span className="sr-only">Filter coverage rows</span>
            <input type="search" value={query} onChange={event => {
              setQuery(event.target.value);
              setPage(0);
            }} placeholder={unit === "pitchers" ? "Find pitcher" : "Find club"} />
          </label>
        </div>
      </div>
      {pageCount > 1 && years.length > 0 ? (
        <div className="pitch-log-pages" role="group" aria-label="Coverage pagination">
          <span role="status">{start + 1}-{start + visibleRows.length} of {countLabel(matching.length, "matching pitcher")}</span>
          <div>
            <button className="icon-action-button" type="button" aria-label="Previous coverage page" title="Previous coverage page"
              aria-disabled={currentPage === 0} onClick={() => { if (currentPage > 0) setPage(currentPage - 1); }}><Icon name="chevronLeft" /></button>
            <select aria-label="Coverage page" value={currentPage} onChange={event => setPage(Number(event.target.value))}>
              {Array.from({ length: pageCount }, (_, index) => <option key={index} value={index}>{index + 1} of {pageCount}</option>)}
            </select>
            <button className="icon-action-button" type="button" aria-label="Next coverage page" title="Next coverage page"
              aria-disabled={currentPage === pageCount - 1} onClick={() => { if (currentPage < pageCount - 1) setPage(currentPage + 1); }}><Icon name="chevronRight" /></button>
          </div>
        </div>
      ) : null}
      {unit === "teams" && error ? (
        <div className="team-error" role="status">
          <p>{teams?.length ? `Showing last loaded team coverage. ${error}` : error}</p>
          <button className="secondary-button" type="button" onClick={() => setAttempt(value => value + 1)}>Retry team coverage</button>
        </div>
      ) : null}
      {unit === "teams" && !teams ? (
        !error ? <p role="status" className="inline-note">Loading team coverage...</p> : null
      ) : unit === "teams" && teamCoverage?.missing_fields?.length ? (
        <p role="status" className="inline-note">This cache does not contain the fields needed for team coverage.</p>
      ) : unit === "pitchers" && pitchers.length === 0 && (pitchersLoading || pitchersUnavailable) ? (
        <p role="status" className="inline-note">{pitchersLoading ? "Loading season coverage..." : "Pitcher coverage could not be loaded."}</p>
      ) : !years.length || !matching.length ? (
        <p role="status" className="inline-note">{query ? "No matches." : "Season coverage is unavailable for this cache."}</p>
      ) : (
        <div key={currentPage} className="table-wrap coverage-matrix-scroll" role="region" aria-label="Season coverage table" tabIndex={0}>
          <table className={`coverage-matrix-table coverage-by-${unit}`}>
            <caption className="sr-only">{unit === "pitchers" ? "Cached seasons by pitcher" : "Cached pitch count by team and season"}</caption>
            <thead><tr>
              <th scope="col">{unit === "pitchers" ? "Pitcher" : "Team"}</th>
              <th scope="col" className="coverage-span">Seasons</th>
              {years.map(year => <th scope="col" key={year} className={year === phoneSeason ? "is-phone-year" : ""}>{year}</th>)}
            </tr><tr className="coverage-totals">
              <th scope="row">{unit === "pitchers" ? "All pitchers" : "All teams"}</th>
              <td className="coverage-span">{years.length}</td>
              {years.map(year => <td key={year} className={year === phoneSeason ? "is-phone-year" : ""}>
                {countLabel(totals.get(year)!, unit === "pitchers" ? "pitcher" : "pitch")}
              </td>)}
            </tr></thead>
            <tbody>{visibleRows.map(row => (
              <tr key={row.id}>
                <th scope="row">{row.name}</th>
                <td className="coverage-span">{row.years.size}</td>
                {years.map(year => {
                  const value = row.years.get(year);
                  const href = value === undefined ? null : row.href(year);
                  return <td key={year} className={year === phoneSeason ? "is-phone-year" : ""}>
                    {href !== null && value !== undefined ? <ResearchLink className="coverage-cell" href={href}
                      style={value !== null && maxPitches > 0 ? {
                        backgroundColor: `color-mix(in srgb, var(--relay-data) ${5 + 28 * value / maxPitches}%, transparent)`,
                      } : undefined}
                      aria-label={`Open ${row.name}, ${year}${value === null ? "" : `, ${countLabel(value, "pitch")}`}`}
                      onOpen={() => {
                        onLeave({ unit, query, page: currentPage, year, href });
                        row.open(year);
                      }}>{value == null ? <span aria-hidden="true">{"\u2713"}</span> : value.toLocaleString("en-US")}</ResearchLink>
                    : <><span className="coverage-gap" aria-hidden="true">{"\u2013"}</span><span className="sr-only">Not cached</span></>}
                  </td>;
                })}
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}
