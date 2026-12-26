import { useEffect, useMemo, useState } from "react";
import type { CachedPitcher, ProfileBucketRow, ProfileSummaryResponse } from "../api";
import LoadingSkeleton from "../components/LoadingSkeleton";
import ResearchActions from "../components/ResearchActions";
import type { BookmarkAction } from "../components/BookmarkButton";
import PitcherCombobox from "../components/PitcherCombobox";
import StartingPitchers from "../components/StartingPitchers";
import TeamLink from "../components/TeamLink";
import ResearchLink from "../components/ResearchLink";
import ProfileVelocityReference, { VelocityRank } from "../components/ProfileVelocityReference";
import Icon from "../components/Icon";
import {
  TimeSeriesChart,
  TimeSeriesGrid,
  TrendChart,
  formatBucketLabel,
  trendMetrics,
  type TimeBucketMode,
  type TrendMetric,
} from "../components/ProfileTrendCharts";
import { formatPitchTypeWithCode, pitchColor } from "../pitchTypes";
import { countLabel } from "../text";
import { velocityRank } from "../velocityReference";
import { explorerHref, type TeamScope } from "../routes";
import { teamName } from "../teams";
import { whiffRateDefinition as whiffMethodology, strikeRateDefinition as strikeMethodology, zoneRateDefinition as zoneMethodology, hardHitRateDefinition as hardContactMethodology } from "../statcastLabels";

type PitcherProfileViewContext = Record<string, any> & {
  pitchers: CachedPitcher[];
  pins: number[];
  profilePitcherId: string;
  profilePitcherName: string;
  profileSeason: string;
  profilePitchType: string;
  profileSummary: ProfileSummaryResponse | null;
  profileTotalPitchCount: number;
  openTeamSeason: (scope: TeamScope) => void;
  openProfileClubInExplorer: (pitcher: CachedPitcher, season: string, team: string) => void;
  bookmark?: BookmarkAction;
};

type PitcherProfileViewProps = {
  hidden: boolean;
  context: PitcherProfileViewContext;
};

const analysisViews = ["Shape", "Outcomes", "Tracking"] as const;
type AnalysisView = typeof analysisViews[number];
type ArsenalSortKey = "pitchType" | "count" | "usage" | "velocity" | "spin" | "ivb" | "hb" | "strikes" | "whiffs" | "rank";
const numericStyle = { textAlign: "right", fontVariantNumeric: "tabular-nums" } as const;

function profileSummaryPitchRows(summary: ProfileSummaryResponse | null) {
  return (summary?.arsenal ?? []).map((pitch) => ({
    pitchType: pitch.pitch_type,
    count: pitch.count,
    velocity: pitch.velocity === null ? [] : [pitch.velocity],
    spin: pitch.spin === null ? [] : [pitch.spin],
    ivb: pitch.ivb === null ? [] : [pitch.ivb],
    hb: pitch.hb === null ? [] : [pitch.hb],
    whiffs: pitch.whiffs,
    strikes: pitch.strikes,
    locatedCount: pitch.located_count,
    zoneCount: pitch.zone_count,
  }));
}

function rate(numerator: number, denominator: number) {
  return denominator ? numerator / denominator : null;
}

function rowsForMode(summary: ProfileSummaryResponse | null, mode: TimeBucketMode) {
  return summary?.bucketed[mode] ?? [];
}

function sortedBucketKeysFromRows(rows: ProfileBucketRow[]) {
  return Array.from(new Set(rows.map((row) => row.bucket).filter(Boolean))).sort((a, b) => a.localeCompare(b));
}

function buildTrendDataFromRows(rows: ProfileBucketRow[], selectedPitchType: string) {
  return rows
    .filter((row) => row.pitch_type === selectedPitchType)
    .map((row) => ({
      date: row.bucket,
      count: row.count,
      velocity: row.velocity,
      spin: row.spin,
      ivb: row.ivb,
      hb: row.hb,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

function buildPitchTypeBucketSeriesFromRows({
  rows,
  pitchTypes,
  buckets,
  metric,
}: {
  rows: ProfileBucketRow[];
  pitchTypes: string[];
  buckets: string[];
  metric: "usage" | "velocity";
}) {
  const bucketTotals = new Map<string, number>();
  rows.forEach((row) => {
    bucketTotals.set(row.bucket, (bucketTotals.get(row.bucket) ?? 0) + row.count);
  });

  return pitchTypes.map((pitchType) => ({
    key: pitchType,
    code: pitchType,
    label: formatPitchTypeWithCode(pitchType),
    color: pitchColor(pitchType),
    methodology: metric === "usage"
      ? "Pitch-type count divided by all pitches in this period, including pitch types omitted by the trend display filter."
      : "Average of non-null release speeds; pitch count may include missing measurements.",
    points: buckets.map((bucket) => {
      const row = rows.find((candidate) => candidate.bucket === bucket && candidate.pitch_type === pitchType);
      if (metric === "usage") {
        const total = bucketTotals.get(bucket) ?? 0;
        return {
          bucket,
          count: row?.count ?? 0,
          value: total ? (row?.count ?? 0) / total : null,
        };
      }

      return {
        bucket,
        count: row?.count ?? 0,
        value: row?.velocity ?? null,
      };
    }),
  }));
}

function buildSelectedPitchBucketSeriesFromRows({
  rows,
  buckets,
  selectedPitchType,
  metric,
}: {
  rows: ProfileBucketRow[];
  buckets: string[];
  selectedPitchType: string;
  metric: "movement" | "arm" | "outcomes";
}) {
  const selectedRows = rows.filter((row) => row.pitch_type === selectedPitchType);
  const color = pitchColor(selectedPitchType);

  if (metric === "movement") {
    return [
      {
        key: "ivb",
        label: "IVB",
        color,
        points: buckets.map((bucket) => {
          const row = selectedRows.find((candidate) => candidate.bucket === bucket);
          return { bucket, count: row?.count ?? 0, value: row?.ivb ?? null };
        }),
      },
      {
        key: "hb",
        label: "HB",
        color,
        dash: "6 4",
        points: buckets.map((bucket) => {
          const row = selectedRows.find((candidate) => candidate.bucket === bucket);
          return { bucket, count: row?.count ?? 0, value: row?.hb ?? null };
        }),
      },
    ];
  }

  if (metric === "arm") {
    return [
      {
        key: "arm-angle",
        label: "Arm Angle",
        color,
        points: buckets.map((bucket) => {
          const row = selectedRows.find((candidate) => candidate.bucket === bucket);
          return { bucket, count: row?.count ?? 0, value: row?.arm_angle ?? null };
        }),
      },
    ];
  }

  return [
    {
      key: "whiff",
      label: "Whiffs / pitch",
      color: "var(--relay-side-a)",
      methodology: whiffMethodology,
      sampleLabel: "pitch",
      points: buckets.map((bucket) => {
        const row = selectedRows.find((candidate) => candidate.bucket === bucket);
        return { bucket, count: row?.count ?? 0, value: row ? rate(row.whiffs, row.count) : null };
      }),
    },
    {
      key: "zone",
      label: "Zone",
      color: "var(--relay-side-b)",
      dash: "6 4",
      methodology: zoneMethodology,
      sampleLabel: "located pitch",
      points: buckets.map((bucket) => {
        const row = selectedRows.find((candidate) => candidate.bucket === bucket);
        return { bucket, count: row?.located_count ?? 0, value: row ? rate(row.zone_count, row.located_count) : null };
      }),
    },
    {
      key: "hard-contact",
      label: "Hard Hit",
      color: "var(--relay-warning)",
      dash: "2 4",
      methodology: hardContactMethodology,
      sampleLabel: "tracked contact",
      points: buckets.map((bucket) => {
        const row = selectedRows.find((candidate) => candidate.bucket === bucket);
        return { bucket, count: row?.contacted_count ?? 0, value: row ? rate(row.hard_contact_count, row.contacted_count) : null };
      }),
    },
  ];
}

function buildArmAngleDomainFromRows(rows: ProfileBucketRow[]) {
  const values = rows
    .flatMap(row => row.arm_angle !== null && Number.isFinite(row.arm_angle) ? [row.arm_angle] : []);

  if (values.length === 0) return undefined;

  const min = Math.min(...values);
  const max = Math.max(...values);
  const padding = Math.max((max - min) * 0.12, 0.5);

  return { min: min - padding, max: max + padding };
}

function jumpToProfileSection(id: string) {
  const section = document.getElementById(id);
  section?.focus({ preventScroll: true });
  section?.scrollIntoView({ block: "start", behavior: "instant" });
}

function TrendBucketControl({ value, onChange, label }: { value: TimeBucketMode; onChange: (mode: TimeBucketMode) => void; label: string }) {
  return <div className="profile-time-toggle" role="group" aria-label={label}>
    {(["game", "month"] as const).map(mode => (
      <button key={mode} aria-pressed={mode === value} className={`profile-time-toggle-button${mode === value ? " is-active" : ""}`}
        onClick={() => onChange(mode)} type="button">{mode === "game" ? "Game" : "Month"}</button>
    ))}
  </div>;
}

function buildOutcomeBucketContextFromRows({
  rows,
  bucket,
  mode,
  formatShortDate,
}: {
  rows: ProfileBucketRow[];
  bucket: string;
  mode: TimeBucketMode;
  formatShortDate: (value: string) => string;
}) {
  const row = rows.find((candidate) => candidate.bucket === bucket);

  return {
    label: bucket ? formatBucketLabel(bucket, mode, formatShortDate) : "-",
    pitchCount: row?.count ?? 0,
    contactedCount: row?.contacted_count ?? 0,
    locatedCount: row?.located_count ?? 0,
    whiffs: row?.whiffs ?? 0,
    zoneCount: row?.zone_count ?? 0,
    hardContactCount: row?.hard_contact_count ?? 0,
    hardContactRate: row ? rate(row.hard_contact_count, row.contacted_count) : null,
    averageExitVelocity: row?.average_exit_velocity ?? null,
    maxExitVelocity: row?.max_exit_velocity ?? null,
    whiffRate: row ? rate(row.whiffs, row.count) : null,
    zoneRate: row ? rate(row.zone_count, row.located_count) : null,
  };
}

function PitcherProfileView({ hidden, context }: PitcherProfileViewProps) {
  const {
    pitchers,
    profilePitcherName,
    profileSeason,
    profilePitchType,
    setProfilePitchType,
    profileSeasonOptions,
    updateProfileSeason,
    selectProfilePitcher,
    updateProfilePitcher,
    resolveAndLoadProfilePitcher,
    selectedProfilePitcher,
    isProfileLoading,
    profileLoadedSeasonCount,
    profileLoadingSeasonCount,
    profileError,
    waitingForLinkedPitcher,
    retryProfileSeason,
    profileSummary,
    profileTotalPitchCount,
    formatShortDate,
    formatPersonName,
    formatNumber,
    formatRate,
    averageNumbers,
    openProfileInExplorer,
    openProfileClubInExplorer,
    openProfileInCompare,
    openTeamSeason,
    shareHref,
    bookmark,
  } = context;
  const selectedPitcher = context.profilePitcherId ? selectedProfilePitcher() : undefined;
  const summaries = useMemo(
    () => profileSummaryPitchRows(profileSummary),
    [profileSummary],
  );
  const trendSummaries = summaries;
  const arsenalTrendMinimum = Math.max(5, Math.ceil(profileTotalPitchCount * 0.005));
  const qualifiedTrendSummaries = useMemo(
    () => summaries.filter((pitch) => pitch.count >= arsenalTrendMinimum),
    [arsenalTrendMinimum, summaries],
  );
  const excludedTrendPitchCount = summaries
    .filter((pitch) => pitch.count < arsenalTrendMinimum)
    .reduce((total, pitch) => total + pitch.count, 0);
  const availableSeasons = profileSeasonOptions();
  const activeSeason = profileSeason || availableSeasons[0] || "";
  const hasProfileData = Boolean(profileSummary && profileTotalPitchCount > 0);
  const clubs = profileSummary?.clubs ?? [];
  const unassignedClubCount = clubs.length ? Math.max(0, profileTotalPitchCount - clubs.reduce((total, club) => total + club.pitch_count, 0)) : 0;
  const showClubCounts = clubs.length > 1 || unassignedClubCount > 0;
  const [focusedTrendMetric, setFocusedTrendMetric] = useState<TrendMetric | null>(null);
  const analysisView = context.profileAnalysis as AnalysisView;
  const setAnalysisView = context.setProfileAnalysis as (view: AnalysisView) => void;
  const [arsenalSort, setArsenalSort] = useState<{ key: ArsenalSortKey; direction: "ascending" | "descending" }>({ key: "count", direction: "descending" });
  const ranks = useMemo(() => new Map(summaries.map(p => [
    p.pitchType, velocityRank(activeSeason, p.pitchType, p.velocity[0] ?? null, p.count),
  ])), [summaries, activeSeason]);
  const sortedSummaries = useMemo(() => {
    function sortValue(pitch: typeof summaries[number]): number | string | null {
      const key = arsenalSort.key;
      if (key === "pitchType") return formatPitchTypeWithCode(pitch.pitchType);
      if (key === "strikes" || key === "whiffs") return rate(pitch[key], pitch.count);
      if (key === "count") return pitch.count;
      if (key === "rank") return ranks.get(pitch.pitchType)?.percentile ?? null;
      if (key === "usage") return rate(pitch.count, profileTotalPitchCount);
      return pitch[key][0] ?? null;
    }
    return [...summaries].sort((a, b) => {
      const left = sortValue(a);
      const right = sortValue(b);
      if (left === null) return right === null ? a.pitchType.localeCompare(b.pitchType) : 1;
      if (right === null) return -1;
      const comparison = typeof left === "string" && typeof right === "string" ? left.localeCompare(right) : Number(left) - Number(right);
      return (arsenalSort.direction === "ascending" ? comparison : -comparison) || a.pitchType.localeCompare(b.pitchType);
    });
  }, [arsenalSort, profileTotalPitchCount, summaries, ranks]);
  const timeBucketMode = context.profileBucket as TimeBucketMode;
  const calendarKey = `${context.profilePitcherId}:${activeSeason}:${timeBucketMode}`;
  const setTimeBucketMode = context.setProfileBucket as (mode: TimeBucketMode) => void;
  const [inspectedOutcomeBucket, setInspectedOutcomeBucket] = useState("");
  const requestedPitchTypes = profilePitchType.split(",").map((value) => value.trim());
  const selectedTrendSummary = trendSummaries.find((pitch) => requestedPitchTypes.includes(pitch.pitchType)) ?? trendSummaries[0];
  const timeRows = useMemo(() => rowsForMode(profileSummary, timeBucketMode), [profileSummary, timeBucketMode]);
  const selectedTrendRows = useMemo(
    () =>
      selectedTrendSummary
        ? timeRows.filter((row) => row.pitch_type === selectedTrendSummary.pitchType)
        : [],
    [timeRows, selectedTrendSummary],
  );
  const trendData = useMemo(
    () => buildTrendDataFromRows(rowsForMode(profileSummary, "game"), selectedTrendSummary?.pitchType ?? ""),
    [profileSummary, selectedTrendSummary],
  );
  const selectedTrendGameCount = useMemo(
    () => new Set(rowsForMode(profileSummary, "game").filter((row) => row.pitch_type === selectedTrendSummary?.pitchType).map((row) => row.bucket)).size,
    [profileSummary, selectedTrendSummary],
  );
  const selectedTrendUsage = selectedTrendSummary ? selectedTrendSummary.count / profileTotalPitchCount : null;
  const timeBuckets = useMemo(() => sortedBucketKeysFromRows(timeRows), [timeRows]);
  const seasonGameCount = useMemo(
    () => new Set(rowsForMode(profileSummary, "game").map(row => row.bucket)).size,
    [profileSummary],
  );
  const timePitchTypes = useMemo(() => qualifiedTrendSummaries.map((pitch) => pitch.pitchType), [qualifiedTrendSummaries]);
  const timeUsageSeries = useMemo(
    () =>
      buildPitchTypeBucketSeriesFromRows({
        rows: timeRows,
        pitchTypes: timePitchTypes,
        buckets: timeBuckets,
        metric: "usage",
      }),
    [timeRows, timePitchTypes, timeBuckets],
  );
  const timeVelocitySeries = useMemo(
    () =>
      buildPitchTypeBucketSeriesFromRows({
        rows: timeRows,
        pitchTypes: timePitchTypes,
        buckets: timeBuckets,
        metric: "velocity",
      }),
    [timeRows, timePitchTypes, timeBuckets],
  );
  const timeMovementSeries = useMemo(
    () =>
      selectedTrendSummary
        ? buildSelectedPitchBucketSeriesFromRows({
            rows: timeRows,
            buckets: timeBuckets,
            selectedPitchType: selectedTrendSummary.pitchType,
            metric: "movement",
          })
        : [],
    [timeRows, selectedTrendSummary, timeBuckets],
  );
  const timeArmSeries = useMemo(
    () =>
      selectedTrendSummary
        ? buildSelectedPitchBucketSeriesFromRows({
            rows: timeRows,
            buckets: timeBuckets,
            selectedPitchType: selectedTrendSummary.pitchType,
            metric: "arm",
          })
        : [],
    [timeRows, selectedTrendSummary, timeBuckets],
  );
  const timeArmDomain = useMemo(
    () => buildArmAngleDomainFromRows(rowsForMode(profileSummary, "game")),
    [profileSummary],
  );
  const timeOutcomeSeries = useMemo(
    () =>
      selectedTrendSummary
        ? buildSelectedPitchBucketSeriesFromRows({
            rows: timeRows,
            buckets: timeBuckets,
            selectedPitchType: selectedTrendSummary.pitchType,
            metric: "outcomes",
          })
        : [],
    [timeRows, selectedTrendSummary, timeBuckets],
  );
  const activeOutcomeBucket = inspectedOutcomeBucket && timeBuckets.includes(inspectedOutcomeBucket)
    ? inspectedOutcomeBucket
    : selectedTrendRows.at(-1)?.bucket ?? "";
  const selectedOutcomeContext = useMemo(
    () =>
      selectedTrendSummary
        ? buildOutcomeBucketContextFromRows({
            rows: selectedTrendRows,
            bucket: activeOutcomeBucket,
            mode: timeBucketMode,
            formatShortDate,
          })
        : null,
    [activeOutcomeBucket, formatShortDate, selectedTrendRows, selectedTrendSummary, timeBucketMode],
  );
  const averageVelocity = profileSummary?.metrics.average_velocity ?? null;
  const averageSpin = profileSummary?.metrics.average_spin ?? null;
  const strikeRate = profileSummary?.metrics.strike_rate ?? null;
  const whiffRate = profileSummary?.metrics.whiff_rate ?? null;
  const inZoneRate = profileSummary?.metrics.zone_rate ?? null;
  const profileCacheProgress =
    isProfileLoading && profileLoadingSeasonCount > 0
      ? `Caching seasons ${Math.min(profileLoadedSeasonCount, profileLoadingSeasonCount)} of ${profileLoadingSeasonCount}`
      : "";

  useEffect(() => {
    if (trendSummaries.length === 0) {
      if (!isProfileLoading && profileSummary && profilePitchType) setProfilePitchType("");
      return;
    }

    const matchingPitch = profilePitchType.split(",").find((pitchType) => trendSummaries.some((pitch) => pitch.pitchType === pitchType.trim()));
    if (matchingPitch && matchingPitch.trim() !== profilePitchType) {
      setProfilePitchType(matchingPitch.trim());
    } else if (!matchingPitch) {
      setProfilePitchType(trendSummaries[0].pitchType);
    }
  }, [isProfileLoading, profilePitchType, profileSummary, setProfilePitchType, trendSummaries]);

  useEffect(() => {
    setInspectedOutcomeBucket("");
  }, [selectedTrendSummary?.pitchType, timeBucketMode, activeSeason]);

  useEffect(() => {
    setFocusedTrendMetric(null);
  }, [activeSeason, selectedTrendSummary?.pitchType]);

  function chooseTrendPitchType(pitchType: string) {
    setProfilePitchType(pitchType);
    setFocusedTrendMetric(null);
    setInspectedOutcomeBucket("");
  }

  function arsenalHeader(key: ArsenalSortKey, label: string, methodology?: string, compact?: string) {
    const active = arsenalSort.key === key;
    return (
      <th scope="col" data-arsenal-column={key} aria-sort={active ? arsenalSort.direction : "none"} style={key === "pitchType" ? undefined : numericStyle}>
        <button
          aria-label={`Sort by ${label}`}
          className={active ? "table-sort-button is-active" : "table-sort-button"}
          onClick={() => setArsenalSort((current) => ({
            key,
            direction: current.key === key && current.direction === "descending" ? "ascending" : "descending",
          }))}
          title={methodology ?? `Sort by ${label}`}
          type="button"
        >
          <span className={compact ? "profile-full-label" : undefined}>{label}</span>
          {compact ? <span className="profile-short-label">{compact}</span> : null}
          {active ? <Icon name="chevronDown" /> : null}
        </button>
      </th>
    );
  }

  return (
    <section className="page-section pitcher-profile-page" aria-labelledby="pitcher-profile-title" hidden={hidden}>
      <div className="section-heading">
        <div>
          <h2 id="pitcher-profile-title">Pitcher Profile</h2>
        </div>
        <ResearchActions href={shareHref} bookmark={bookmark} />
      </div>

      <section className="filter-panel profile-filter-panel">
        <label className="filter-field profile-pitcher-field">
          <span>Pitcher</span>
          <PitcherCombobox
            formatDate={formatShortDate}
            formatPersonName={formatPersonName}
            id="profile-pitcher-search"
            onBlur={resolveAndLoadProfilePitcher}
            onChange={updateProfilePitcher}
            onSelect={selectProfilePitcher}
            pitchers={pitchers}
            placeholder="Choose a cached pitcher"
            value={profilePitcherName}
          />
        </label>
        <div className="form-actions">
          {hasProfileData && !isProfileLoading && selectedPitcher ? <ResearchLink className="secondary-button explorer-profile-link"
            href={explorerHref({ pitcher_id: String(selectedPitcher.pitcher), pitcher_name: formatPersonName(selectedPitcher.player_name),
              season: activeSeason, pitch_type: profilePitchType })} onOpen={openProfileInExplorer}>Open Explorer</ResearchLink>
            : <button className="secondary-button" disabled type="button">Open Explorer</button>}
          <button className="secondary-button" disabled={!hasProfileData || isProfileLoading} onClick={openProfileInCompare} type="button">
            {selectedTrendGameCount >= 2 ? "Compare last two games" : "Choose comparison period"}
          </button>
        </div>
        {hasProfileData ? (
          <nav className="profile-section-index" id="profile-section-index" tabIndex={-1} aria-label="Pitcher profile sections">
            {[["profile-arsenal", "Arsenal"], ["profile-arsenal-trends", "Arsenal trends"], ["profile-pitch-trends", "Pitch trends"]].map(([id, label]) => (
              <ResearchLink key={id} href={`#${id}`} onOpen={() => jumpToProfileSection(id)}>{label}</ResearchLink>
            ))}
          </nav>
        ) : null}
      </section>

      {profileError ? <div className="explorer-panel-status error-banner">
        <p role="status">{profileError}</p>
        {retryProfileSeason ? <button className="secondary-button" type="button" onClick={retryProfileSeason}>Retry season</button> : null}
      </div> : null}
      {profileCacheProgress ? <div className="inline-note profile-cache-progress">{profileCacheProgress}</div> : null}

      {selectedPitcher ? (
        <section className="profile-hero">
          <div className="profile-player-heading">
            <h3>{formatPersonName(selectedPitcher.player_name)}{activeSeason ? <span> | {activeSeason}</span> : null}</h3>
            {isProfileLoading ? <p role="status">Loading season...</p> : profileSummary ? (
              <div className="profile-season-context">
                <p>{countLabel(profileTotalPitchCount, "pitch")}</p>
                {seasonGameCount > 0 ? <span>{countLabel(seasonGameCount, "game")}</span> : null}
                {clubs.length > 0 ? <ul aria-label="Clubs in this cached season" className={showClubCounts ? "profile-club-splits" : undefined}>
                  {clubs.map(({ team, pitch_count }) => {
                    const club = teamName(team, activeSeason);
                    const count = countLabel(pitch_count, "pitch");
                    return <li key={team}>
                      <TeamLink className="scope-team-link" scope={{ team, season: activeSeason }} onOpen={openTeamSeason}>{club}</TeamLink>
                      {showClubCounts ? <ResearchLink className="profile-club-sample" href={explorerHref({
                        pitcher_id: String(selectedPitcher.pitcher), pitcher_name: formatPersonName(selectedPitcher.player_name),
                        season: activeSeason, team,
                      })} aria-label={`Explore ${count} for ${club}`}
                        onOpen={() => openProfileClubInExplorer(selectedPitcher, activeSeason, team)}>{count}</ResearchLink> : null}
                    </li>;
                  })}
                  {unassignedClubCount > 0 ? <li><span>Club unknown</span><span>{countLabel(unassignedClubCount, "pitch")}</span></li> : null}
                </ul> : null}
              </div>
            ) : null}
          </div>
          <div className="profile-hero-side">
            <div className="profile-season-switcher" role="group" aria-label="Profile season">
              <span>Season</span>
              <div>
                {availableSeasons.map((season: string) => (
                  <button
                    aria-pressed={season === activeSeason}
                    className={season === activeSeason ? "profile-season-button is-active" : "profile-season-button"}
                    disabled={isProfileLoading}
                    key={season}
                    onClick={() => updateProfileSeason(season)}
                    type="button"
                  >
                    {season}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>
      ) : null}

      {isProfileLoading && !hasProfileData ? <LoadingSkeleton label="Loading pitcher profile" /> : null}

      {hasProfileData ? (
        <>
          <section className="profile-season-line" aria-label={`${activeSeason} season averages and pitch mix`}>
            <div className="profile-metric-grid">
              <div className="metric-card">
                <span>Avg. velocity</span>
                <strong>{formatNumber(averageVelocity)} <small>mph</small></strong>
              </div>
              <div className="metric-card">
                <span>Avg. spin</span>
                <strong>{formatNumber(averageSpin, 0)} <small>rpm</small></strong>
              </div>
              <div className="metric-card">
                <span title={strikeMethodology}>Strike events<span className="sr-only"> per pitch</span></span>
                <strong>{formatRate(strikeRate)}</strong>
              </div>
              <div className="metric-card">
                <span title={whiffMethodology}>Whiffs / pitch</span>
                <strong>{formatRate(whiffRate)}</strong>
              </div>
              <div className="metric-card">
                <span title={zoneMethodology}>Zone rate</span>
                <strong>{formatRate(inZoneRate)}</strong>
              </div>
            </div>
            <div className="profile-season-mix" aria-hidden="true">
              <div className="profile-mix-strip">
                {summaries.map(({ pitchType, count }) => (
                  <i key={pitchType} style={{ width: `${count / profileTotalPitchCount * 100}%`, background: pitchColor(pitchType) }}
                    title={`${formatPitchTypeWithCode(pitchType)}: ${countLabel(count, "pitch")} (${formatRate(rate(count, profileTotalPitchCount))})`} />
                ))}
              </div>
              <div className="profile-mix-key">
                {summaries.map(({ pitchType, count }) => (
                  <span key={pitchType}><i style={{ background: pitchColor(pitchType) }} />{pitchType} <strong>{formatRate(rate(count, profileTotalPitchCount))}</strong></span>
                ))}
              </div>
            </div>
          </section>
          <section className="chart-panel profile-arsenal profile-jump-target" id="profile-arsenal" tabIndex={-1} aria-labelledby="profile-arsenal-title">
            <div className="chart-heading">
              <h3 id="profile-arsenal-title">Arsenal</h3>
              <span>{countLabel(summaries.length, "pitch type")}</span>
              {selectedTrendSummary ? (
                <button className="comparison-profile-link profile-selected-jump" type="button" onClick={() => jumpToProfileSection("profile-pitch-trends")}>
                  {selectedTrendSummary.pitchType} pitch trends <Icon name="chevronDown" />
                </button>
              ) : null}
            </div>
            <div className="table-wrap compact-table-wrap">
              <table className="mini-table profile-arsenal-table">
                <thead>
                  <tr>
                    {arsenalHeader("pitchType", "Pitch")}
                    {arsenalHeader("count", "Count")}
                    {arsenalHeader("usage", "Usage", "Pitch count divided by all season pitches.")}
                    {arsenalHeader("velocity", "Velo (mph)", "Average velocity in mph.", "Velo")}
                    {arsenalHeader("spin", "Spin (rpm)", "Average spin in rpm.", "Spin")}
                    {arsenalHeader("ivb", "IVB (in)", "Induced vertical break: 12 * pfx_z, in inches.", "IVB")}
                    {arsenalHeader("hb", "HB (in)", "Horizontal break: -12 * pfx_x, in inches, pitcher-view.", "HB")}
                    {arsenalHeader("strikes", "Strike events / pitch", strikeMethodology, "Strike events")}
                    {arsenalHeader("whiffs", "Whiffs / pitch", whiffMethodology)}
                    {arsenalHeader("rank", "MLB velo percentile", "Velocity percentile among MLB pitcher averages for the same pitch and season")}
                  </tr>
                </thead>
                <tbody>
                  {sortedSummaries.map((pitch) => (
                    <tr
                      className={
                        pitch.pitchType === selectedTrendSummary?.pitchType
                          ? "profile-arsenal-row is-active"
                          : "profile-arsenal-row"
                      }
                      key={pitch.pitchType}
                      onClick={() => chooseTrendPitchType(pitch.pitchType)}
                    >
                      <td><button className="profile-arsenal-pick" type="button"
                        aria-pressed={pitch.pitchType === selectedTrendSummary?.pitchType}
                        onClick={event => { event.stopPropagation(); chooseTrendPitchType(pitch.pitchType); }}>
                        <i aria-hidden="true" style={{ background: pitchColor(pitch.pitchType) }} />
                        {formatPitchTypeWithCode(pitch.pitchType)}
                      </button></td>
                      <td style={numericStyle}>{pitch.count.toLocaleString("en-US")}</td>
                      <td style={numericStyle}>
                        <div className="profile-usage">
                          <span aria-hidden="true"><i style={{ width: `${pitch.count / profileTotalPitchCount * 100}%`, background: pitchColor(pitch.pitchType) }} /></span>
                          {formatRate(rate(pitch.count, profileTotalPitchCount))}
                        </div>
                      </td>
                      <td style={numericStyle}>{formatNumber(averageNumbers(pitch.velocity))}</td>
                      <td style={numericStyle}>{formatNumber(averageNumbers(pitch.spin), 0)}</td>
                      <td style={numericStyle}>{formatNumber(averageNumbers(pitch.ivb))}</td>
                      <td style={numericStyle}>{formatNumber(averageNumbers(pitch.hb))}</td>
                      <td style={numericStyle} title={`${pitch.strikes} events / ${pitch.count} pitches. ${strikeMethodology}`}>{formatRate(rate(pitch.strikes, pitch.count))}</td>
                      <td style={numericStyle} title={`${pitch.whiffs} whiffs / ${pitch.count} pitches. ${whiffMethodology}`}>{formatRate(rate(pitch.whiffs, pitch.count))}</td>
                      <td style={numericStyle}>
                        <VelocityRank rank={ranks.get(pitch.pitchType) ?? null} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {selectedTrendSummary ? (
              <div className="profile-arsenal-detail" aria-label="Selected pitch details">
                <div className="profile-arsenal-detail-heading">
                  <h4>{formatPitchTypeWithCode(selectedTrendSummary.pitchType)}</h4>
                  <button className="comparison-profile-link" type="button" onClick={() => jumpToProfileSection("profile-pitch-trends")}>
                    Pitch trends
                  </button>
                </div>
                <dl>
                  <div><dt>Pitches</dt><dd>{selectedTrendSummary.count.toLocaleString("en-US")}</dd></div>
                  <div><dt>Spin (rpm)</dt><dd>{formatNumber(averageNumbers(selectedTrendSummary.spin), 0)}</dd></div>
                  <div><dt>IVB (in)</dt><dd>{formatNumber(averageNumbers(selectedTrendSummary.ivb))}</dd></div>
                  <div><dt>HB (in)</dt><dd>{formatNumber(averageNumbers(selectedTrendSummary.hb))}</dd></div>
                  <div><dt title={strikeMethodology}>Strike events<span className="sr-only"> per pitch</span></dt><dd>{formatRate(rate(selectedTrendSummary.strikes, selectedTrendSummary.count))}</dd></div>
                  <div><dt title={whiffMethodology}>Whiffs / pitch</dt><dd>{formatRate(rate(selectedTrendSummary.whiffs, selectedTrendSummary.count))}</dd></div>
                </dl>
              </div>
            ) : null}
            {selectedTrendSummary ? <ProfileVelocityReference
              season={activeSeason}
              pitchType={selectedTrendSummary.pitchType}
              count={selectedTrendSummary.count}
              velocity={selectedTrendSummary.velocity[0] ?? null}
              rank={ranks.get(selectedTrendSummary.pitchType) ?? null}
            /> : null}
            <details className="profile-methodology">
              <summary>MLB velocity percentile</summary>
              <p>Higher means faster, not necessarily better. Each pitcher's average counts once.
                Relay compares the same pitch and season at 0.1 mph precision, counting half of ties.
                The histogram groups pitcher averages in 0.5 mph intervals. The dashed line marks the MLB median and the solid line marks this pitcher's average.
                The number of pitchers is the reference sample, not a rank denominator.
                No percentile for fewer than 30 pitches, fewer than 30 reference pitchers or unmatched pitch types.{" "}
                <a href={`https://baseballsavant.mlb.com/leaderboard/pitch-arsenals?year=${activeSeason}&type=avg_speed&min=100`}>
                  Baseball Savant pitch arsenals (100-pitch leaderboard minimum)
                </a>
              </p>
            </details>
          </section>

          <section className="profile-time-section profile-jump-target" id="profile-arsenal-trends" tabIndex={-1} aria-label="What changed over time">
            <div className="profile-time-heading">
              <div>
                <h3>Arsenal Trends</h3>
              </div>
              <div className="profile-time-controls">
                <TrendBucketControl value={timeBucketMode} onChange={setTimeBucketMode} label="Arsenal trend interval" />
              </div>
            </div>
            <p className="inline-note profile-trend-sample" title="Trend qualification: at least 5 pitches and 0.5% of the season. The threshold affects display only.">
              {countLabel(qualifiedTrendSummaries.length, "pitch type")} with at least {arsenalTrendMinimum} pitches (5 minimum, 0.5% of season).
              {excludedTrendPitchCount > 0 ? ` Mix includes ${countLabel(excludedTrendPitchCount, "unplotted pitch")}.` : ""}
            </p>
            <TimeSeriesGrid className="profile-time-grid--arsenal" key={calendarKey}>
              <TimeSeriesChart
                bucketMode={timeBucketMode}
                buckets={timeBuckets}
                digits={1}
                formatShortDate={formatShortDate}
                series={timeUsageSeries}
                subtitle={`Share of all pitches per ${timeBucketMode}`}
                title="Pitch Mix"
                unit="%"
              />
              <TimeSeriesChart
                bucketMode={timeBucketMode}
                buckets={timeBuckets}
                formatShortDate={formatShortDate}
                series={timeVelocitySeries}
                subtitle={`Average release speed per ${timeBucketMode} (mph)`}
                title="Velocity"
                unit="mph"
              />
            </TimeSeriesGrid>
          </section>

          <section className="profile-trends-section profile-jump-target" id="profile-pitch-trends" tabIndex={-1} aria-label="Pitch-specific trends">
            <div className="profile-trends-heading">
              <div>
                <h3>Pitch Trends</h3>
                <p>
                  {selectedTrendSummary
                    ? formatPitchTypeWithCode(selectedTrendSummary.pitchType)
                    : "Choose a pitch type"}
                </p>
              </div>
              <div className="profile-trend-controls" role="group" aria-label="Trend pitch type">
                {trendSummaries.map((pitch) => (
                  <button
                    aria-pressed={pitch.pitchType === selectedTrendSummary?.pitchType}
                    className={
                      pitch.pitchType === selectedTrendSummary?.pitchType
                        ? "profile-trend-button is-active"
                        : "profile-trend-button"
                    }
                    key={pitch.pitchType}
                    onClick={() => chooseTrendPitchType(pitch.pitchType)}
                    type="button"
                  >
                    <i aria-hidden="true" style={{ background: pitchColor(pitch.pitchType) }} />
                    {formatPitchTypeWithCode(pitch.pitchType)}
                  </button>
                ))}
              </div>
            </div>
            {selectedTrendSummary ? (
              <p className="inline-note profile-trend-sample" aria-label="Selected pitch sample">
                {countLabel(selectedTrendSummary.count, "pitch")} in {countLabel(selectedTrendGameCount, "game")} | {formatRate(selectedTrendUsage)} usage.
                {" "}Small samples can produce unstable averages and rates.
              </p>
            ) : null}
            <div className="profile-analysis-toolbar">
            <div className="profile-time-toggle profile-analysis-tabs" role="tablist" aria-label="Selected pitch analysis">
              {analysisViews.map((view, index) => (
                <button
                  aria-controls={`profile-analysis-${view.toLowerCase()}`}
                  aria-selected={analysisView === view}
                  className={analysisView === view ? "profile-time-toggle-button is-active" : "profile-time-toggle-button"}
                  id={`profile-analysis-tab-${view.toLowerCase()}`}
                  key={view}
                  onClick={() => setAnalysisView(view)}
                  onKeyDown={(event) => {
                    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
                    event.preventDefault();
                    const nextIndex = event.key === "Home" ? 0 : event.key === "End" ? analysisViews.length - 1 : (index + (event.key === "ArrowRight" ? 1 : -1) + analysisViews.length) % analysisViews.length;
                    const nextView = analysisViews[nextIndex];
                    setAnalysisView(nextView);
                    document.getElementById(`profile-analysis-tab-${nextView.toLowerCase()}`)?.focus();
                  }}
                  role="tab"
                  tabIndex={analysisView === view ? 0 : -1}
                  type="button"
                >
                  {view}
                </button>
              ))}
            </div>
            {analysisView !== "Tracking" ? <TrendBucketControl value={timeBucketMode} onChange={setTimeBucketMode} label="Selected pitch trend interval" /> : null}
            </div>
            {selectedTrendSummary ? (
              <>
              <section className="profile-time-selected-block" role="tabpanel" id="profile-analysis-shape" aria-labelledby="profile-analysis-tab-shape" hidden={analysisView !== "Shape"} tabIndex={0}>
                {analysisView === "Shape" ? <>
                <TimeSeriesGrid className="profile-time-grid--selected" key={`${calendarKey}:${selectedTrendSummary.pitchType}`}>
                  <TimeSeriesChart
                    bucketMode={timeBucketMode}
                    buckets={timeBuckets}
                    formatShortDate={formatShortDate}
                    series={timeMovementSeries}
                    subtitle="Average IVB and pitcher-view HB (in)"
                    title="Movement"
                    unit="in"
                  />
                  <TimeSeriesChart
                    bucketMode={timeBucketMode}
                    buckets={timeBuckets}
                    formatShortDate={formatShortDate}
                    series={timeArmSeries}
                    subtitle="Release slot on a shared season scale (deg)"
                    title="Arm Angle"
                    unit="deg"
                    yDomain={timeArmDomain}
                  />
                </TimeSeriesGrid>
                <details className="profile-methodology">
                  <summary>Shape methodology</summary>
                  <p>IVB = 12 * pfx_z; HB = -12 * pfx_x (pitcher-view), in inches. Averages use non-null measurements; pitch counts include pitches missing that measurement. Missing periods are gaps.</p>
                </details>
                </> : null}
              </section>
              <section className="profile-time-selected-block" role="tabpanel" id="profile-analysis-outcomes" aria-labelledby="profile-analysis-tab-outcomes" hidden={analysisView !== "Outcomes"} tabIndex={0}>
                {analysisView === "Outcomes" ? <>
                <TimeSeriesGrid className="profile-time-grid--selected" key={`${calendarKey}:${selectedTrendSummary.pitchType}`}>
                  <TimeSeriesChart
                    bucketMode={timeBucketMode}
                    buckets={timeBuckets}
                    digits={1}
                    formatShortDate={formatShortDate}
                    series={timeOutcomeSeries}
                    subtitle="Hard hit rate uses tracked contact"
                    title="Outcomes"
                    unit="%"
                    onInspectedBucketChange={setInspectedOutcomeBucket}
                  />
                  <section className="chart-panel profile-outcome-context">
                    <div className="chart-heading">
                      <div>
                        <h3>{timeBucketMode === "game" ? "Selected Game" : "Selected Month"}</h3>
                        <p>{selectedOutcomeContext?.label ?? "-"}</p>
                      </div>
                    </div>
                    <div className="profile-outcome-context-grid">
                      <div>
                        <span>Pitch Sample</span>
                        <strong>{countLabel(selectedOutcomeContext?.pitchCount ?? 0, "pitch")}</strong>
                        <em>{countLabel(selectedOutcomeContext?.locatedCount ?? 0, "located pitch")}</em>
                      </div>
                      <div>
                        <span title={whiffMethodology}>Whiffs / pitch</span>
                        <strong>{formatRate(selectedOutcomeContext?.whiffRate ?? null)}</strong>
                        <em>{selectedOutcomeContext?.whiffs ?? 0} / {countLabel(selectedOutcomeContext?.pitchCount ?? 0, "pitch")}</em>
                      </div>
                      <div>
                        <span title={zoneMethodology}>Zone Rate</span>
                        <strong>{formatRate(selectedOutcomeContext?.zoneRate ?? null)}</strong>
                        <em>{selectedOutcomeContext?.zoneCount ?? 0} / {countLabel(selectedOutcomeContext?.locatedCount ?? 0, "located pitch")}</em>
                      </div>
                      <div>
                        <span title={hardContactMethodology}>Hard Hit</span>
                        <strong>{formatRate(selectedOutcomeContext?.hardContactRate ?? null)}</strong>
                        <em>{selectedOutcomeContext?.hardContactCount ?? 0} / {countLabel(selectedOutcomeContext?.contactedCount ?? 0, "tracked contact")}</em>
                      </div>
                      <div>
                        <span>Exit Velocity</span>
                        <strong>{selectedOutcomeContext?.averageExitVelocity != null ? `${formatNumber(selectedOutcomeContext.averageExitVelocity)} mph` : "-"}</strong>
                        <em>{selectedOutcomeContext?.maxExitVelocity != null ? `max ${formatNumber(selectedOutcomeContext.maxExitVelocity)} mph` : "No tracked contact"}</em>
                      </div>
                    </div>
                  </section>
                </TimeSeriesGrid>
                <details className="profile-methodology">
                  <summary>Outcome methodology</summary>
                  <p>{whiffMethodology}</p>
                  <p>{zoneMethodology}</p>
                  <p>{hardContactMethodology} Exit velocity averages and maxima use tracked contact only.</p>
                  <p>A dash means no eligible observations, not zero. Rates with small denominators can vary widely.</p>
                </details>
                </> : null}
              </section>
              </>
            ) : <p className="empty-state">No pitch-specific observations are available for this season.</p>}
            <section className="profile-time-selected-block" role="tabpanel" id="profile-analysis-tracking" aria-labelledby="profile-analysis-tab-tracking" hidden={analysisView !== "Tracking"} tabIndex={0}>
            {analysisView === "Tracking" ? <>
            <div className={focusedTrendMetric ? "profile-trend-grid profile-trend-grid--focused" : "profile-trend-grid"}>
              {trendMetrics.map((metric) => (
                <TrendChart
                  color={pitchColor(selectedTrendSummary?.pitchType)}
                  data={trendData}
                  formatShortDate={formatShortDate}
                  key={metric}
                  metric={metric}
                  isLarge={focusedTrendMetric === metric}
                  onToggleFocus={() => setFocusedTrendMetric(current => current === metric ? null : metric)}
                />
              ))}
            </div>
            <details className="profile-methodology">
              <summary>Tracking methodology</summary>
              <p>Game averages use non-null measurements. Counts include all pitches of the selected type in that game, not just measured pitches. Missing game measurements are gaps; a single game is not a trend. IVB = 12 * pfx_z; HB = -12 * pfx_x (pitcher-view), in inches.</p>
            </details>
            </> : null}
            </section>
            <button className="secondary-button compact-action-button profile-section-return" type="button" onClick={() => jumpToProfileSection("profile-section-index")}>Profile sections</button>
          </section>
        </>
      ) : !waitingForLinkedPitcher && !isProfileLoading && !profileError ? (
        !selectedPitcher && !profilePitcherName && context.pitchers.length ? (
          <StartingPitchers pitchers={context.pitchers} pins={context.pins} onPick={context.selectProfilePitcher} />
        ) : <div className="empty-state profile-empty-state">
          <p>
            {selectedPitcher
                ? profileSummary && profileTotalPitchCount === 0 && !profileError
                  ? `No pitches are available for ${activeSeason}. Choose another season.`
                  : "Profile data will appear after Relay matches the selected cached pitcher."
                : "Choose a cached pitcher to begin."}
          </p>
        </div>
      ) : null}
    </section>
  );
}

export default PitcherProfileView;
