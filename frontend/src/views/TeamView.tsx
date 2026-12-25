import { useEffect, useId, useMemo, useRef, useState } from "react";
import { getTeamCoverage, getTeamProfile, type TeamCoverage, type TeamProfile } from "../api";
import LoadingSkeleton from "../components/LoadingSkeleton";
import ResearchActions from "../components/ResearchActions";
import type { BookmarkAction } from "../components/BookmarkButton";
import TeamLink from "../components/TeamLink";
import ResearchLink from "../components/ResearchLink";
import { formatPitchTypeWithCode, pitchColor } from "../pitchTypes";
import { explorerHref, profileHref, type TeamScope } from "../routes";
import { matchesTeamSearch, teamName } from "../teams";
import { countLabel } from "../text";
import { displayPitcherName, matchesPitcherName, normalizePitcherQuery } from "../pitcherNames";
import { strikeRateDefinition, whiffRateDefinition } from "../statcastLabels";

type Props = {
  scope: TeamScope;
  onScopeChange: (scope: TeamScope) => void;
  shareHref: string;
  makeBookmark: (title: string, detail: string) => BookmarkAction;
  onOpenPitcher: (id: number, team: string, season: string, view: "profile" | "explorer") => void;
  pitchersReady: boolean;
};

const number = (value: number) => value.toLocaleString("en-US");
const rate = (value: number | null) => value === null ? "-" : `${(100 * value).toFixed(1)}%`;
const average = (value: number | null) => value === null ? "-" : value.toFixed(1);
const pitcherColumns = [
  ["player_name", "Pitcher"], ["pitch_count", "Pitches"], ["game_count", "Games"],
  ["velocity", "Velo (mph)"], ["whiff_rate", "Whiffs / pitch"],
] as const;
type PitcherSort = typeof pitcherColumns[number][0];
const monthMetrics = [["pitch_count", "Pitches"], ["strike_rate", "Strike events / pitch"], ["whiff_rate", "Whiffs / pitch"]] as const;
type MonthMetric = typeof monthMetrics[number][0];
const dateLabel = (iso: string, monthOnly = false) => new Intl.DateTimeFormat("en-US", {
  month: "short", ...(monthOnly ? {} : { day: "numeric" }), timeZone: "UTC",
}).format(new Date(monthOnly ? iso + "-01" : iso));

function SortMark({ descending }: { descending: boolean }) {
  return <span aria-hidden="true" className="team-sort-mark">{descending ? "\u2193" : "\u2191"}</span>;
}

export default function TeamView({ scope, onScopeChange, shareHref, onOpenPitcher, pitchersReady, makeBookmark }: Props) {
  const [coverageResponse, setCoverageResponse] = useState<Awaited<ReturnType<typeof getTeamCoverage>> | null>(null);
  const coverage: TeamCoverage[] | null = coverageResponse?.results ?? null;
  const missingTeamFields = Boolean(coverageResponse?.missing_fields?.length);
  const [profile, setProfile] = useState<TeamProfile | null>(null);
  const [coverageError, setCoverageError] = useState("");
  const [profileError, setProfileError] = useState("");
  const [coverageAttempt, retryCoverage] = useState(0);
  const [profileAttempt, retryProfile] = useState(0);
  const [query, setQuery] = useState("");
  const [pitcherFilter, setPitcherFilter] = useState({ team: "", season: "", value: "" });
  const [sort, setSort] = useState<"pitches" | "club">("pitches");
  const [pitcherSort, setPitcherSort] = useState<{ key: PitcherSort; descending: boolean }>({ key: "pitch_count", descending: true });
  const [monthMetric, setMonthMetric] = useState<MonthMetric>("pitch_count");
  const scaleId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const focusHeading = useRef(false);
  const allYears = useMemo(() => [...new Set((coverage ?? []).map(row => String(row.season)))], [coverage]);
  const teamYears = scope.team ? [...new Set(coverage?.filter(row => row.team === scope.team).map(row => String(row.season)))] : allYears;
  const season = scope.season || teamYears[0] || allYears[0] || "";
  const currentProfile = profile?.team === scope.team && String(profile.season) === season ? profile : null;
  const isCountMetric = monthMetric === "pitch_count";
  const maxMonthValue = Math.max(0, ...(currentProfile?.months.map(row => row[monthMetric] ?? 0) ?? []));
  const monthScale = isCountMetric ? Math.max(100, Math.ceil(maxMonthValue / 100) * 100) : Math.max(1, Math.ceil(maxMonthValue * 10)) / 10;
  const monthScaleLabel = isCountMetric ? countLabel(monthScale, "pitch") : `${Math.round(monthScale * 100)}%`;
  const hasMonthlyMeasurements = currentProfile?.months.some(row => row[monthMetric] !== null);

  function openClub(next: TeamScope) {
    if (next.team !== scope.team) focusHeading.current = true;
    onScopeChange(next);
  }

  useEffect(() => {
    if (!focusHeading.current) return;
    focusHeading.current = false;
    window.scrollTo({ top: 0, behavior: "instant" });
    heading.current?.focus({ preventScroll: true });
  }, [scope.team]);

  useEffect(() => {
    const controller = new AbortController();
    setCoverageError("");
    getTeamCoverage(controller.signal).then(data => {
      if (!controller.signal.aborted) setCoverageResponse(data);
    }).catch((error: Error) => {
      if (!controller.signal.aborted) setCoverageError(error.message);
    });
    return () => controller.abort();
  }, [coverageAttempt]);

  useEffect(() => {
    if (!scope.team || !season || !teamYears.includes(season)) return;
    const controller = new AbortController();
    setProfileError("");
    setProfile(null);
    getTeamProfile(scope.team, season, controller.signal).then(data => {
      if (!controller.signal.aborted) setProfile(data);
    }).catch((error: Error) => {
      if (!controller.signal.aborted) setProfileError(error.message);
    });
    return () => controller.abort();
  }, [scope.team, season, coverage, profileAttempt]);

  useEffect(() => {
    if (scope.team && season && !scope.season) onScopeChange({ team: scope.team, season });
  }, [scope, season, onScopeChange]);

  const clubQuery = normalizePitcherQuery(query);
  const seasonClubs = (coverage ?? []).filter(row => String(row.season) === season);
  const rows = seasonClubs.filter(row => matchesTeamSearch(row.team, row.season, clubQuery));
  if (sort === "club") rows.sort((a, b) => teamName(a.team, a.season).localeCompare(teamName(b.team, b.season)));
  const missing = Boolean(scope.team && coverage && !teamYears.includes(season));
  const summary = currentProfile?.summary;
  const clubPitchers = currentProfile?.pitchers ?? [];
  const pitcherQuery = pitcherFilter.team === scope.team && pitcherFilter.season === season ? pitcherFilter.value : "";
  const normalizedPitcherQuery = normalizePitcherQuery(pitcherQuery);
  const sortedPitchers = clubPitchers.filter(row => matchesPitcherName(row.player_name, normalizedPitcherQuery)).sort((a, b) => {
    const av = a[pitcherSort.key];
    const bv = b[pitcherSort.key];
    if (av === null || bv === null) return Number(av === null) - Number(bv === null);
    const order = typeof av === "number" && typeof bv === "number" ? av - bv :
      String(av).localeCompare(String(bv));
    return (pitcherSort.descending ? -order : order) || a.pitcher - b.pitcher;
  });

  return (
    <section className="page-section team-view" aria-labelledby="team-title">
      <div className="section-heading section-heading--share">
        <h2 id="team-title" ref={heading} tabIndex={-1}>{scope.team ? teamName(scope.team, season) : "Team pitching"}</h2>
        {scope.team ? <ResearchActions href={shareHref}
          bookmark={summary ? makeBookmark(`${teamName(scope.team, season)} | ${season}`, "Team pitching") : undefined} /> : null}
        <p>{scope.team ? "Pitching from Relay's cached sample" : "Clubs represented in Relay's pitching cache"}</p>
      </div>
      {coverageError ? <div className="team-error" role="status">
        <p>{coverageError}</p>
        <button type="button" className="secondary-button" onClick={() => retryCoverage(n => n + 1)}>Retry coverage</button>
      </div> : !coverage ? <LoadingSkeleton label="Loading team coverage" metricCount={3} /> : null}
      {missingTeamFields ? <p className="empty-state" role="status">This cache does not contain the fields needed for team coverage.</p> : null}
      {coverage && !missingTeamFields ? (
        <div className="team-controls">
          {scope.team ? <TeamLink className="scope-team-link" scope={{ team: "", season }} onOpen={openClub}>All teams</TeamLink> : null}
          <label className="filter-field">
            <span>Season</span>
            <select aria-label="Team season" value={season} onChange={e => onScopeChange({ ...scope, season: e.target.value })}>
              {!teamYears.includes(season) && <option value={season}>{season || "No seasons"}</option>}
              {teamYears.map(year => <option key={year}>{year}</option>)}
            </select>
          </label>
          {!scope.team ? <label className="filter-field team-search"><span>Club</span>
            <input type="search" value={query} placeholder="Find a team" onChange={e => setQuery(e.target.value)} onKeyDown={event => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing && clubQuery && rows.length === 1) openClub({ team: rows[0].team, season });
            }} />
          </label> : null}
        </div>
      ) : null}
      {coverage && !missingTeamFields && !scope.team ? (
        <>
          {rows.length ? (
            <div className="table-wrap team-table-wrap">
              <table className="team-table">
                <caption className="sr-only">Pitching coverage by club in {season}</caption>
                <thead><tr>
                  <th scope="col" aria-sort={sort === "club" ? "ascending" : "none"}>
                    <button type="button" className="table-sort-button" onClick={() => setSort("club")}>Team{sort === "club" && <SortMark descending={false} />}</button>
                  </th>
                  <th scope="col" aria-sort={sort === "pitches" ? "descending" : "none"}>
                    <button type="button" className="table-sort-button" onClick={() => setSort("pitches")}>Pitches{sort === "pitches" && <SortMark descending />}</button>
                  </th>
                  <th scope="col">Pitchers</th><th scope="col">Games</th>
                </tr></thead>
                <tbody>{rows.map(row => (
                  <tr key={row.team}>
                    <th scope="row"><TeamLink className="scope-team-link" scope={{ team: row.team, season }}
                      onOpen={openClub}>{teamName(row.team, season)}</TeamLink></th>
                    <td>{number(row.pitch_count)}</td><td>{number(row.pitcher_count)}</td><td>{number(row.game_count)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : <p className="empty-state" role="status">{clubQuery && seasonClubs.length ? "No teams match this search." : "No team-tagged pitches are cached for this season."}</p>}
          {clubQuery && rows.length > 0 ? <p className="team-source-note" role="status">{rows.length} of {countLabel(seasonClubs.length, "cached club")}</p> : null}
          <p className="team-source-note">Only cached pitchers are represented. Games count appearances in the cache, not the full schedule.</p>
        </>
      ) : null}
      {coverage && missing && !missingTeamFields ? <p className="empty-state" role="status">No cached pitches for this club and season.</p> : null}
      {coverage && scope.team && !missing && !currentProfile && (
        profileError ? <div className="team-error" role="status">
          <p>{profileError}</p>
          <button type="button" className="secondary-button" onClick={() => retryProfile(n => n + 1)}>Retry team profile</button>
        </div> : <LoadingSkeleton label="Loading team profile" metricCount={3} />
      )}
      {currentProfile && summary ? (
        <>
          <dl className="team-summary">
            <div><dt>Cached pitches</dt><dd>{number(summary.pitch_count)}</dd></div>
            <div><dt>Pitchers</dt><dd>{number(summary.pitcher_count)}</dd></div>
            <div><dt>Games</dt><dd>{number(summary.game_count)}</dd></div>
            <div><dt>Cache dates</dt><dd>{dateLabel(summary.first_game_date)} to {dateLabel(summary.last_game_date)}</dd></div>
          </dl>
          <section className="team-section" aria-labelledby="team-pitchers">
            <div className="team-pitcher-tools">
              <h3 id="team-pitchers">Cached pitchers</h3>
              {clubPitchers.length >= 8 ? <label className="index-search">
                <span className="sr-only">Filter club pitchers</span>
                <input type="search" placeholder="Find a pitcher" value={pitcherQuery}
                  onChange={event => setPitcherFilter({ team: scope.team, season, value: event.target.value })} />
              </label> : null}
            </div>
            <p className="team-source-note team-pitcher-scope">Pitch totals are for this club. Pitcher profiles show the full cached season.</p>
            {normalizedPitcherQuery ? <p className="team-source-note" role="status">{sortedPitchers.length
              ? `${sortedPitchers.length} of ${countLabel(clubPitchers.length, "cached pitcher")}` : "No cached pitchers match this search."}</p> : null}
            {sortedPitchers.length ? <div className="table-wrap team-table-wrap"><table className="team-table team-pitchers">
              <thead><tr>{pitcherColumns.map(([key, label]) => (
                <th key={key} scope="col" aria-sort={pitcherSort.key === key ? (pitcherSort.descending ? "descending" : "ascending") : "none"}>
                  <button type="button" className="table-sort-button" onClick={() => setPitcherSort(current => ({
                    key, descending: current.key === key ? !current.descending : key !== "player_name",
                  }))}>{label}{pitcherSort.key === key && <SortMark descending={pitcherSort.descending} />}</button>
                </th>
              ))}<th scope="col"><span className="sr-only">Research</span></th>
              </tr></thead>
              <tbody>{sortedPitchers.map(row => {
                const pitcherName = displayPitcherName(row.player_name);
                const pitcherId = String(row.pitcher);
                return <tr key={row.pitcher}>
                  <th scope="row"><ResearchLink className="player-link" href={profileHref({ pitcherId, pitcherName, season, pitchType: "" })}
                    onOpen={pitchersReady ? () => onOpenPitcher(row.pitcher, scope.team, season, "profile") : undefined}>{pitcherName}</ResearchLink></th>
                  <td>{number(row.pitch_count)}</td><td>{number(row.game_count)}</td><td>{average(row.velocity)}</td><td>{rate(row.whiff_rate)}</td>
                  <td><ResearchLink className="player-link" href={explorerHref({ pitcher_id: pitcherId, pitcher_name: pitcherName, team: scope.team, season })}
                    aria-label={`Explore ${pitcherName} for ${scope.team}`}
                    onOpen={pitchersReady ? () => onOpenPitcher(row.pitcher, scope.team, season, "explorer") : undefined}>Explore</ResearchLink></td>
                </tr>;
              })}</tbody>
            </table></div> : null}
          </section>
          <div className="team-analysis-grid">
            <section className="team-section" aria-labelledby="team-mix">
              <h3 id="team-mix">Pitch mix</h3>
              <div className="table-wrap team-table-wrap"><table className="team-table">
                <thead><tr><th scope="col">Pitch</th><th scope="col">Usage</th><th scope="col">Velo (mph)</th><th scope="col">Pitches</th></tr></thead>
                <tbody>{currentProfile.arsenal.map(row => (
                  <tr key={row.pitch_type}>
                    <th scope="row"><span className="team-pitch-swatch" style={{ borderColor: pitchColor(row.pitch_type) }}>{formatPitchTypeWithCode(row.pitch_type)}</span></th>
                    <td>{rate(row.pitch_count / summary.pitch_count)}</td><td>{average(row.velocity)}</td><td>{number(row.pitch_count)}</td>
                  </tr>
                ))}</tbody>
              </table></div>
            </section>
            <section className="team-section" aria-labelledby="team-months">
              <h3 id="team-months">Monthly pitching</h3>
              <div className="team-month-metrics" role="group" aria-label="Monthly metric">
                {monthMetrics.map(([metric, label]) => (
                  <button type="button" key={metric} aria-pressed={monthMetric === metric} onClick={() => setMonthMetric(metric)}>{label}</button>
                ))}
              </div>
              <p id={scaleId} className="team-month-scale">{hasMonthlyMeasurements ? `Scale: 0 to ${monthScaleLabel}` : "No measurements for this metric"}</p>
              <ul className="team-month-chart" aria-describedby={scaleId} aria-label={`${monthMetrics.find(([metric]) => metric === monthMetric)?.[1]} by month`}>
                {currentProfile.months.map(row => {
                  const value = row[monthMetric];
                  return <li key={row.month}>
                    <time dateTime={row.month}>{dateLabel(row.month, true)}</time>
                    <span aria-hidden="true" className={value === null ? "team-month-track is-unavailable" : "team-month-track"}>
                      {value !== null && <i style={{ width: `${100 * value / monthScale}%` }} />}
                    </span>
                    <span>{isCountMetric ? countLabel(row.pitch_count, "pitch") : `${value === null ? "Unavailable" : rate(value)} (${countLabel(row.pitch_count, "pitch")})`}</span>
                  </li>;
                })}
              </ul>
              <p className="team-source-note">{monthMetric === "pitch_count"
                ? "Coverage varies by month. A missing month is not a zero for the club's season."
                : `${monthMetric === "strike_rate" ? strikeRateDefinition : whiffRateDefinition} The mix of cached pitchers can change month to month.`}</p>
            </section>
          </div>
        </>
      ) : null}
    </section>
  );
}
