import { useEffect, useMemo, useRef, useState } from "react";
import { getTeamCoverage, type CachedPitcher, type TeamCoverage } from "../api";
import { teamName } from "../teams";
import { displayPitcherName } from "../pitcherNames";
import { profileHref, teamHref } from "../routes";
import ResearchLink from "./ResearchLink";

export type CoverageReturn = {
  unit: "pitchers" | "teams";
  query: string;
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
  const years = [...new Set(rows.flatMap(row => [...row.years.keys()]))].sort((a, b) => b - a);
  const phoneSeason = phoneYear && years.includes(phoneYear) ? phoneYear : years[0];
  const matching = rows.filter(row => `${row.name} ${row.id}`.toLowerCase().includes(query.trim().toLowerCase()));

  useEffect(() => {
    if (!pendingCell.current) return;
    const link = [...(matrix.current?.querySelectorAll<HTMLAnchorElement>(".coverage-cell") ?? [])]
      .find(cell => cell.getAttribute("href") === pendingCell.current && cell.getClientRects().length > 0);
    if (!link) return;
    pendingCell.current = undefined;
    const active = document.activeElement;
    if (active === document.body || active?.id === "workspace-content") link.focus();
  }, [rows, unit, query, phoneSeason]);

  return (
    <section ref={matrix} className="coverage-matrix" aria-labelledby="coverage-seasons-title">
      <div className="research-section-heading">
        <div>
          <h3 id="coverage-seasons-title">Coverage by season</h3>
          <span>{unit === "pitchers" ? "Cached pitcher seasons" : "Cached pitches by club"}</span>
        </div>
        <div className="coverage-matrix-tools">
          <div className="research-segments" aria-label="Coverage grouping">
            {(["pitchers", "teams"] as const).map(item => (
              <button key={item} type="button" aria-pressed={unit === item} onClick={() => {
                setUnit(item);
                setQuery("");
              }}>{item === "pitchers" ? "By pitcher" : "By team"}</button>
            ))}
          </div>
          <label className="index-search">
            <span className="sr-only">Filter coverage rows</span>
            <input type="search" value={query} onChange={event => setQuery(event.target.value)}
              placeholder={unit === "pitchers" ? "Find pitcher" : "Find club"} />
          </label>
          {years.length > 1 ? (
            <label className="coverage-year-picker filter-field">
              <span className="sr-only">Coverage season</span>
              <select value={phoneSeason} onChange={event => setPhoneYear(Number(event.target.value))}>
                {years.map(year => <option key={year}>{year}</option>)}
              </select>
            </label>
          ) : null}
        </div>
      </div>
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
        <div className="table-wrap coverage-matrix-scroll" role="region" aria-label="Season coverage table" tabIndex={0}>
          <table className="coverage-matrix-table">
            <caption className="sr-only">{unit === "pitchers" ? "Cached seasons by pitcher" : "Cached pitch count by team and season"}</caption>
            <thead><tr>
              <th scope="col">{unit === "pitchers" ? "Pitcher" : "Team"}</th>
              {years.map(year => <th scope="col" key={year} className={year === phoneSeason ? "is-phone-year" : ""}>{year}</th>)}
            </tr></thead>
            <tbody>{matching.map(row => (
              <tr key={row.id}>
                <th scope="row">{row.name}</th>
                {years.map(year => {
                  const value = row.years.get(year);
                  const href = value === undefined ? null : row.href(year);
                  return <td key={year} className={year === phoneSeason ? "is-phone-year" : ""}>
                    {href !== null && value !== undefined ? <ResearchLink className="coverage-cell" href={href}
                      aria-label={`Open ${row.name}, ${year}${value == null ? "" : `, ${value.toLocaleString("en-US")} pitches`}`}
                      onOpen={() => {
                        onLeave({ unit, query, year: phoneSeason ?? null, href });
                        row.open(year);
                      }}>{value == null ? "View" : value.toLocaleString("en-US")}</ResearchLink>
                    : <><span aria-hidden="true">-</span><span className="sr-only">Not cached</span></>}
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
