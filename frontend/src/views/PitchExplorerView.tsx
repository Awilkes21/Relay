import { useEffect, useLayoutEffect, useRef, useState } from "react";
import MovementChart from "../components/MovementChart";
import PitchHeatmap from "../components/PitchHeatmap";
import StrikeZoneChart from "../components/StrikeZoneChart";
import Icon from "../components/Icon";
import LoadingSkeleton from "../components/LoadingSkeleton";
import NoResultsSuggestions, { type NoResultsSuggestion } from "../components/NoResultsSuggestions";
import TeamLink from "../components/TeamLink";
import ResearchActions from "../components/ResearchActions";
import type { BookmarkAction } from "../components/BookmarkButton";
import ResearchTable from "../components/ResearchTable";
import ResearchLink from "../components/ResearchLink";
import StartingPitchers from "../components/StartingPitchers";
import type { CachedPitcher, DataQualityMetric, PitchArsenalSummary, PitchFilters, PitchResult } from "../api";
import { formatPitchType, formatPitchTypeWithCode, pitchColor } from "../pitchTypes";
import { countLabel, pitchSampleLabel } from "../text";
import type { ExplorerLocationPanel, ExplorerTab, TeamScope } from "../routes";
import { teamName } from "../teams";
import { armAngleQualityMessage, battedBallQualityMessage, formatCoverageRate } from "../statcastLabels";
import { singlePitchSeason } from "../queryFilters";

const tabs = [
  ["overview", "Overview"],
  ["locations", "Locations"],
  ["movement", "Movement"],
  ["log", "Pitch Log"],
] as const;

type PitchExplorerViewContext = Record<string, any> & {
  activePitchFilterList: any[];
  querySource: string;
  appliedPitchRestrictions: Array<{ name: string; label: string; value: string }>;
  arsenalSummary: PitchArsenalSummary[];
  pitchers: CachedPitcher[];
  pins: number[];
  openLatest: (pitcher: CachedPitcher) => void;
  dataQualityMetrics: DataQualityMetric[];
  dataQualityPitchCount: number;
  noResultsDiagnostics: Array<{
    label: string;
    status: "ok" | "warning" | "fail" | "unknown";
    detail: string;
  }>;
  noResultsSuggestions: NoResultsSuggestion[];
  results: PitchResult[];
  sortedResults: PitchResult[];
  explorerTab: ExplorerTab;
  bookmark?: BookmarkAction;
  selectExplorerTab: (tab: ExplorerTab) => void;
  explorerLocationPanel: ExplorerLocationPanel | null;
  selectExplorerLocationPanel: (panel: ExplorerLocationPanel) => void;
  openTeamSeason: (scope: TeamScope) => void;
};

type PitchExplorerViewProps = {
  hidden: boolean;
  context: PitchExplorerViewContext;
};

function PanelStatus({ title, loading, error, retry }: {
  title: string; loading: boolean; error: string | null; retry: () => void;
}) {
  if (!loading && !error) return null;
  return (
    <div className="explorer-panel-status">
      <div role="status">
        <strong>{title}</strong>
        <p>{loading ? "Loading..." : error}</p>
      </div>
      {error && <button className="secondary-button" onClick={retry} type="button">Retry {title.toLowerCase()}</button>}
    </div>
  );
}

function PitchExplorerView({ hidden, context }: PitchExplorerViewProps) {
  const {
    pitchOptionsError,
    appliedFilters,
    appliedPitchRestrictions,
    explorerTab,
    selectExplorerTab,
    explorerLocationPanel,
    selectExplorerLocationPanel,
    appliedPitcher,
    hasUnappliedChanges,
    hasCompletedPitchSearch,
    discardPitchEdits,
    selectedExplorerPitcher,
    formatDate,
    formatPersonName,
    resolvableExplorerPitcher,
    renderPitchFilterField,
    pitchField,
    activePitchFilterList,
    removePitchFilter,
    isSearching,
    waitingForLinkedPitcher,
    clearPitchFilters,
    openExplorerPitcherProfile,
    explorerProfileLink,
    handleSearch,
    searchError,
    retryPitchSearch,
    totalResultCount,
    resultCount,
    results,
    exportAllMatchingPitches,
    formatBatter,
    describePlateLocation,
    formatBattedBall,
    formatNumber,
    arsenalSummary,
    formatRate,
    heatmap,
    heatmapMode,
    requestedHeatmapMode,
    isHeatmapLoading,
    heatmapError,
    arsenalStatus,
    qualityStatus,
    retryArsenal,
    retryQuality,
    updateHeatmapMode,
    renderSortableHeader,
    sortedResults,
    formatValue,
    formatBreak,
    formatDescription,
    formatEvent,
    dataQualityMetrics,
    dataQualityPitchCount,
    noResultsDiagnostics,
    noResultsSuggestions,
    applyNoResultsSuggestion,
    shareHref,
    bookmark,
    explorerFocus,
    lastAppliedQuery,
  } = context;
  const hasSearchResults = totalResultCount > 0 || results.length > 0;
  const resultFilters: PitchFilters = appliedFilters ?? {};
  const resultSeason = singlePitchSeason(resultFilters);
  const resultTeamName = resultFilters.team ? teamName(resultFilters.team, resultSeason) : "";
  const sampleLabel = pitchSampleLabel(resultCount, totalResultCount, resultFilters.result_order);
  const activeFocusTarget = explorerFocus?.target;
  const tabButtons = useRef<Array<HTMLButtonElement | null>>([]);
  const loadingQuestion = Boolean(lastAppliedQuery) && isSearching && !hasSearchResults;
  const [isSearchCollapsed, setIsSearchCollapsed] = useState(hasSearchResults);
  const [collapsedSections, setCollapsedSections] = useState({
    dataQuality: true,
    arsenal: false,
  });

  useLayoutEffect(() => {
    setIsSearchCollapsed(hasSearchResults);
  }, [hasSearchResults]);

  useEffect(() => {
    if (!activeFocusTarget || hidden || !hasSearchResults) return;

    const targetMap: Record<string, { id: string; section?: keyof typeof collapsedSections }> = {
      summary: { id: "relay-arsenal-summary" },
      data_quality: { id: "relay-data-quality", section: "dataQuality" },
      arsenal: { id: "relay-arsenal-summary", section: "arsenal" },
      heatmap: { id: "relay-pitch-heatmap" },
      strike_zone: { id: "relay-strike-zone" },
      movement: { id: "relay-movement" },
      table: { id: "relay-pitch-table" },
    };
    const target = targetMap[activeFocusTarget];
    if (!target) return;

    if (target.section) {
      setCollapsedSections((current) => ({
        ...current,
        [target.section as keyof typeof collapsedSections]: false,
      }));
    }

    const frame = window.requestAnimationFrame(() => {
      const section = document.getElementById(target.id);
      section?.focus({ preventScroll: true });
      section?.scrollIntoView({ behavior: "instant", block: "start" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeFocusTarget, explorerFocus, hidden, hasSearchResults]);

  function toggleSection(section: keyof typeof collapsedSections) {
    setCollapsedSections((current) => ({
      ...current,
      [section]: !current[section],
    }));
  }

  function disclosureIcon(isCollapsed: boolean) {
    return <Icon name={isCollapsed ? "chevronRight" : "chevronDown"} />;
  }

  function qualityScopeLabel(scope: string) {
    return scope === "balls_in_play" ? "balls in play" : "pitches";
  }

  function renderNoResultsDiagnostics() {
    if (!noResultsDiagnostics.length) return null;

    const statusLabels = {
      ok: "Yes",
      warning: "Maybe",
      fail: "No",
      unknown: "Check",
    };

    return (
      <div className="no-results-diagnostics">
        <div className="no-results-diagnostics-heading">Why no results?</div>
        <div className="no-results-diagnostics-grid">
          {noResultsDiagnostics.map((diagnostic) => (
            <div
              className={`diagnostic-item diagnostic-item--${diagnostic.status}`}
              key={diagnostic.label}
            >
              <span>{diagnostic.label}</span>
              <strong>{statusLabels[diagnostic.status]}</strong>
              <small>{diagnostic.detail}</small>
            </div>
          ))}
        </div>
      </div>
    );
  }

  function usesContactContext() {
    return (
      heatmapMode === "hard_contact" ||
      Boolean(resultFilters.description) ||
      Boolean(resultFilters.events) ||
      activeFocusTarget === "table"
    );
  }

  const contactNote = usesContactContext() && battedBallQualityMessage(dataQualityMetrics);
  const armNote = armAngleQualityMessage(dataQualityMetrics);

  function batterSideLabel(value: string) {
    if (value === "L") return "vs LHH";
    if (value === "R") return "vs RHH";
    return "vs both sides";
  }

  function pitchScopeLabel() {
    if (resultFilters.pitch_type) return formatPitchTypeWithCode(String(resultFilters.pitch_type));
    if (resultFilters.pitch_type_group) {
      const groupLabels: Record<string, string> = {
        fastball: "Fastballs",
        breaking: "Breaking Balls",
        offspeed: "Offspeed",
      };
      return groupLabels[resultFilters.pitch_type_group] ?? resultFilters.pitch_type_group;
    }
    return "All pitches";
  }

  function timeScopeLabel() {
    const { season, start_date, end_date, game_pk } = resultFilters;
    let dates = "";
    if (start_date && end_date) {
      dates = start_date === end_date ? formatDate(start_date) + (game_pk ? ` #${game_pk}` : "") : `${formatDate(start_date)} - ${formatDate(end_date)}`;
    } else if (start_date) {
      dates = `Since ${formatDate(start_date)}`;
    } else if (end_date) {
      dates = `Through ${formatDate(end_date)}`;
    }
    if (season && dates && !(start_date && end_date && start_date.startsWith(season) && end_date.startsWith(season))) {
      return `${season} season, ${dates}`;
    }
    return dates || season || "All dates";
  }

  function collapsedSearchSummary() {
    const pitcher =
      formatPersonName(appliedPitcher?.player_name) ||
      formatPersonName(resultFilters.pitcher_name) ||
      "Selected pitcher";

    return <>
      <b>{pitcher} | {timeScopeLabel()}</b>
      <span>{pitchScopeLabel()} &middot; {batterSideLabel(resultFilters.batter_hand ?? "")}</span>
      <span>{countLabel(totalResultCount, "pitch")}</span>
    </>;
  }

  const choosingPitcher = !appliedFilters && !selectedExplorerPitcher() && !resolvableExplorerPitcher();
  return (
      <section
        className="page-section explorer-view"
        aria-labelledby="pitch-explorer-title"
        hidden={hidden}
      >
        <div className="section-heading section-heading--share">
          <h2 id="pitch-explorer-title">Pitch Explorer</h2>
          <ResearchActions href={shareHref} bookmark={bookmark} />
        </div>

        {lastAppliedQuery ? (
          <div className="applied-query-context">
            <span>Asked Relay{context.querySource}</span>
            <strong>{lastAppliedQuery}</strong>
          </div>
        ) : null}

        {hasSearchResults ? (
          <div className="collapsed-search-bar explorer-search-bar">
            <div>
              <span className="sr-only">Applied Search</span>
              <strong>{resultFilters.team ? <>
                {resultSeason ? <TeamLink className="scope-team-link" scope={{ team: resultFilters.team, season: resultSeason }}
                  onOpen={context.openTeamSeason}>{resultFilters.season ? resultTeamName : `${resultTeamName} (${resultSeason} season)`}</TeamLink> : resultTeamName}{" | "}
              </> : null}{collapsedSearchSummary()}</strong>
              {appliedPitchRestrictions.length ? <ul className="explorer-applied-restrictions" aria-label="Applied pitch restrictions">
                {appliedPitchRestrictions.map(({ name, label, value }) => <li key={name}>{label}: {value}</li>)}
              </ul> : null}
            </div>
            <div className="explorer-scope-actions">
              {explorerProfileLink ? <ResearchLink className="secondary-button compact-action-button explorer-profile-link" {...explorerProfileLink}>{appliedFilters?.team ? "Season Profile" : "Open Pitcher Profile"}</ResearchLink> : null}
              <button className="secondary-button compact-action-button" onClick={() => setIsSearchCollapsed((current) => !current)} type="button"
                aria-expanded={!isSearchCollapsed} aria-controls="explorer-search-form">
                {isSearchCollapsed ? "Edit Search" : "Hide Search"}
              </button>
            </div>
          </div>
        ) : null}

        {searchError ? <div className="error-banner explorer-panel-status">
          <p role="status">{searchError}</p>
          {retryPitchSearch ? <button className="secondary-button" type="button" onClick={retryPitchSearch}>Retry search</button> : null}
        </div> : null}
        {hasSearchResults && isSearching ? <p className="route-pending-status" role="status">Updating search. Showing the previous results.</p> : null}

        {hasCompletedPitchSearch && hasUnappliedChanges ? (
          <div className="explorer-panel-status">
            <div role="status">
              <strong>Unapplied changes</strong>
              <p>Results and links still use the applied search.</p>
            </div>
            <button className="secondary-button" onClick={discardPitchEdits} type="button">Discard edits</button>
          </div>
        ) : null}

        <form
          id="explorer-search-form"
          className={isSearchCollapsed ? "filter-panel is-collapsed" : "filter-panel"}
          hidden={isSearchCollapsed || loadingQuestion}
          onSubmit={handleSearch}
        >
          {pitchOptionsError ? <div className="inline-note">{pitchOptionsError}</div> : null}
          {selectedExplorerPitcher() ? (
            <div className="inline-note">
              Cached range: {formatDate(selectedExplorerPitcher()?.first_game_date)} to{" "}
              {formatDate(selectedExplorerPitcher()?.last_game_date)}
            </div>
          ) : null}
          <section className="filter-group explorer-identity">
            <h3 className="sr-only">Pitcher & Season</h3>
            <div className="filter-grid explorer-pitcher-grid">
              {renderPitchFilterField(pitchField("pitcher_name"))}
              {renderPitchFilterField(pitchField("season"))}
            </div>
          </section>

          <section className="filter-group explorer-window" hidden={choosingPitcher}>
            <h3>Time Window</h3>
            <div className="filter-grid explorer-time-grid">
              {renderPitchFilterField(pitchField("single_game"))}
              {renderPitchFilterField(pitchField("start_date"))}
              {renderPitchFilterField(pitchField("end_date"))}
            </div>
          </section>

          <section className="filter-group explorer-filters" hidden={choosingPitcher}>
            <h3>Pitch Filters</h3>
            <div className="filter-grid explorer-pitch-grid">
              {[
                "pitch_type",
                "min_velocity",
                "max_velocity",
                "batter_hand",
                "count",
                "base_state",
                "location_filter",
              ].map((name) => renderPitchFilterField(pitchField(name)))}
            </div>
          </section>

          <details className="filter-group explorer-secondary-filters">
            <summary>Results & Display</summary>
            <div className="filter-grid explorer-results-grid">
              {[
                "description",
                "events",
                "result_order",
                "limit",
              ].map((name) => renderPitchFilterField(pitchField(name)))}
            </div>
          </details>
          {activePitchFilterList.length > 0 ? (
            <div className="active-filter-bar">
                <span>Search Filters</span>
              {activePitchFilterList.map((filter) => (
                <button
                  className="filter-chip"
                  key={filter.name}
                  type="button"
                  onClick={() => removePitchFilter(filter.name)}
                >
                  <span>
                    {filter.label}: {filter.value}
                  </span>
                  <strong aria-hidden="true" className="filter-chip-remove">
                    ×
                  </strong>
                </button>
              ))}
            </div>
          ) : null}
          <div className="form-actions" hidden={choosingPitcher && !context.filters.pitcher_name && !activePitchFilterList.length}>
            <button
              className="search-button"
              disabled={isSearching || !resolvableExplorerPitcher()}
              type="submit"
            >
              {isSearching
                ? "Searching..."
                : resolvableExplorerPitcher()
                  ? "Search"
                  : "Choose Pitcher"}
            </button>
            <button className="secondary-button" onClick={clearPitchFilters} type="button">
              Clear Filters
            </button>
            {!hasSearchResults ? <button
              className="secondary-button"
              disabled={appliedFilters ? !appliedPitcher : !resolvableExplorerPitcher()}
              onClick={openExplorerPitcherProfile}
              type="button"
            >
              Open Pitcher Profile
            </button> : null}
          </div>
        </form>

        {hasCompletedPitchSearch && !isSearching && appliedFilters && !hasSearchResults && !searchError ? (
          <>
            <div className="focused-empty-notice">
              No pitches matched the applied search.
            </div>
            {renderNoResultsDiagnostics()}
            <NoResultsSuggestions suggestions={noResultsSuggestions} onApply={applyNoResultsSuggestion} />
          </>
        ) : null}

        {isSearching && !hasSearchResults ? <LoadingSkeleton label="Loading pitch results" /> : null}
        {hasSearchResults ? (
          <div className="research-tablist" role="tablist" aria-label="Explorer results">
            {tabs.map(([tab, label], index) => (
              <button
                key={tab}
                ref={element => { tabButtons.current[index] = element; }}
                id={`explorer-tab-${tab}`}
                role="tab"
                type="button"
                aria-selected={explorerTab === tab}
                aria-controls={`explorer-panel-${tab}`}
                tabIndex={explorerTab === tab ? 0 : -1}
                onClick={() => selectExplorerTab(tab)}
                onKeyDown={event => {
                  const last = tabs.length - 1;
                  const next = event.key === "Home" ? 0 : event.key === "End" ? last :
                    event.key === "ArrowLeft" ? (index + last) % tabs.length :
                    event.key === "ArrowRight" ? (index + 1) % tabs.length : -1;
                  if (next < 0) return;
                  event.preventDefault();
                  selectExplorerTab(tabs[next][0]);
                  tabButtons.current[next]?.focus();
                }}
              >{label}</button>
            ))}
          </div>
        ) : null}
        <section className="explorer-tabpanel explorer-overview" id="explorer-panel-overview" role="tabpanel"
          aria-labelledby="explorer-tab-overview" hidden={!hasSearchResults || explorerTab !== "overview"} tabIndex={0}>
        {appliedFilters ? (
          <PanelStatus title="Arsenal summary" loading={arsenalStatus.loading} error={arsenalStatus.error} retry={retryArsenal} />
        ) : null}
        {arsenalSummary.length > 0 ? (
          <section className="chart-panel focus-scroll-target" id="relay-arsenal-summary">
            <div className="chart-heading collapsible-heading">
              <h3>Arsenal Summary</h3>
              <div className="section-actions">
                <span>{countLabel(arsenalStatus.data.pitch_count, "matching pitch")}</span>
                <button
                  aria-label={collapsedSections.arsenal ? "Expand arsenal summary" : "Collapse arsenal summary"}
                  aria-expanded={!collapsedSections.arsenal}
                  className="disclosure-button"
                  onClick={() => toggleSection("arsenal")}
                  title={collapsedSections.arsenal ? "Expand" : "Collapse"}
                  type="button"
                >
                  {disclosureIcon(collapsedSections.arsenal)}
                </button>
              </div>
            </div>
            <div className="table-wrap compact-table-wrap" role="region" aria-label="Arsenal summary metrics" tabIndex={0} hidden={collapsedSections.arsenal}>
              <table className="mini-table" role="table">
                <thead>
                  <tr role="row">
                    <th>Pitch</th>
                    <th title="Number of matching pitches of this type.">Count</th>
                    <th title="Pitches of this type divided by all matching pitches, independent of the display limit.">Usage</th>
                    <th title="Average release speed in miles per hour among pitches with velocity data.">Velo (mph)</th>
                    <th title="Average release spin rate in revolutions per minute among pitches with spin data.">Spin (rpm)</th>
                    <th title="Average induced vertical break relative to a gravity-only trajectory, in inches.">IVB (in)</th>
                    <th title="Average horizontal break in inches, pitcher-view: HB = -12 x Statcast pfx_x.">HB (in)</th>
                    <th title="Whiffs divided by pitches of this type, not swings.">Whiffs / pitch</th>
                    <th title="Zone pitches divided by located pitches of this type.">Zone rate</th>
                  </tr>
                </thead>
                <tbody>
                  {arsenalSummary.map((pitch) => (
                    <tr role="row" key={pitch.pitch_type}>
                      <th scope="row"><span className="explorer-pitch" style={{ borderColor: pitchColor(pitch.pitch_type) }}>{formatPitchType(pitch.pitch_type)}</span></th>
                      <td><span className="arsenal-label" aria-hidden="true">Count</span>{pitch.count.toLocaleString()}</td>
                      <td><span className="arsenal-label" aria-hidden="true">Usage</span>
                        <div className="explorer-share">
                        <span aria-hidden="true"><i style={{ background: pitchColor(pitch.pitch_type), width: `${pitch.count / arsenalStatus.data.pitch_count * 100}%` }} /></span>
                        {formatRate(pitch.count / arsenalStatus.data.pitch_count)}
                        </div>
                      </td>
                      <td><span className="arsenal-label" aria-hidden="true">Velo (mph)</span>{formatNumber(pitch.velocity)}</td>
                      <td><span className="arsenal-label" aria-hidden="true">Spin (rpm)</span>{formatNumber(pitch.spin, 0)}</td>
                      <td><span className="arsenal-label" aria-hidden="true">IVB (in)</span>{formatNumber(pitch.ivb)}</td>
                      <td><span className="arsenal-label" aria-hidden="true">HB (in)</span>{formatNumber(pitch.hb)}</td>
                      <td><span className="arsenal-label" aria-hidden="true">Whiff/pitch</span>{formatRate(pitch.count ? pitch.whiffs / pitch.count : null)}</td>
                      <td><span className="arsenal-label" aria-hidden="true">Zone rate</span>{formatRate(pitch.located_count ? pitch.zone_count / pitch.located_count : null)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}

        {appliedFilters ? (
          <PanelStatus title="Data quality" loading={qualityStatus.loading} error={qualityStatus.error} retry={retryQuality} />
        ) : null}

        {dataQualityPitchCount > 0 && dataQualityMetrics.length > 0 ? (
          <section className="chart-panel data-quality-panel focus-scroll-target" id="relay-data-quality">
            <div className="chart-heading collapsible-heading">
              <div>
                <h3>Data Quality</h3>
                <p>
                  Availability across all {countLabel(dataQualityPitchCount, "matching pitch")} for these filters,
                  independent of the display limit.
                </p>
              </div>
              <div className="section-actions">
                <button
                  aria-label={collapsedSections.dataQuality ? "Expand data quality" : "Collapse data quality"}
                  aria-expanded={!collapsedSections.dataQuality}
                  className="disclosure-button"
                  onClick={() => toggleSection("dataQuality")}
                  title={collapsedSections.dataQuality ? "Expand" : "Collapse"}
                  type="button"
                >
                  {disclosureIcon(collapsedSections.dataQuality)}
                </button>
              </div>
            </div>
            <div className="data-quality-grid" hidden={collapsedSections.dataQuality}>
              {dataQualityMetrics.map((metric) => (
                <div className="data-quality-card" key={metric.key}>
                  <span>{metric.label}</span>
                  <strong>{formatCoverageRate(metric.available_rate)}</strong>
                  <small>
                    {metric.available_count} of {metric.denominator_count}{" "}
                    {qualityScopeLabel(metric.denominator)} available
                  </small>
                  {metric.missing_fields.length > 0 ? (
                    <small>Missing column: {metric.missing_fields.join(", ")}</small>
                  ) : (
                    <small>{formatCoverageRate(metric.missing_rate)} missing</small>
                  )}
                </div>
              ))}
            </div>
          </section>
        ) : null}
        </section>
        <section className="explorer-tabpanel" id="explorer-panel-log" role="tabpanel"
          aria-labelledby="explorer-tab-log" hidden={!hasSearchResults || explorerTab !== "log"} tabIndex={0}>
        {hasSearchResults ? (
          <div className="table-disclosure-bar focus-scroll-target" id="relay-pitch-table">
            <div>
              <span>Pitch Log</span>
              <strong>
                {totalResultCount > resultCount
                  ? `Showing ${resultCount} of ${countLabel(totalResultCount, "pitch")}`
                  : countLabel(resultCount, "pitch")}
              </strong>
            </div>
            {contactNote && <div className="contextual-quality-note">{contactNote}</div>}
          </div>
        ) : null}

        {results.length > 0 && explorerTab === "log" ? (
            <ResearchTable
              hidden={false}
              sortedResults={sortedResults}
              renderSortableHeader={renderSortableHeader}
              exportAllMatchingPitches={exportAllMatchingPitches}
              formatDate={formatDate}
              formatPersonName={formatPersonName}
              formatBatter={formatBatter}
              describePlateLocation={describePlateLocation}
              formatBattedBall={formatBattedBall}
              formatValue={formatValue}
              formatNumber={formatNumber}
              formatBreak={formatBreak}
              formatDescription={formatDescription}
              formatEvent={formatEvent}
            />
        ) : null}
        </section>
        {!waitingForLinkedPitcher && !appliedFilters && !isSearching && !searchError ? (
          choosingPitcher ? <>
            <p className="inline-note">Choose a pitcher to begin exploring cached Statcast pitches.</p>
            {!context.filters.pitcher_name && <StartingPitchers pitchers={context.pitchers} pins={context.pins} onPick={context.openLatest} />}
          </> : null
        ) : null}
        <section className="explorer-tabpanel explorer-locations" id="explorer-panel-locations" role="tabpanel"
          aria-labelledby="explorer-tab-locations" hidden={!hasSearchResults || explorerTab !== "locations"} tabIndex={0}>
        {hasSearchResults && explorerTab === "locations" ? (
        <>
        <nav className="explorer-location-index" id="explorer-location-index" tabIndex={-1} aria-label="Location charts">
          {([["heatmap", "Pitch heatmap"], ["strike_zone", "Strike zone"]] as const).map(([panel, label]) => (
            <button className="secondary-button compact-action-button" type="button" key={panel}
              aria-current={explorerLocationPanel === panel ? "location" : undefined}
              onClick={() => selectExplorerLocationPanel(panel)}>{label}</button>
          ))}
        </nav>
        <div className="focus-scroll-target" id="relay-pitch-heatmap" tabIndex={-1} role="group" aria-label="Pitch heatmap panel">
          {heatmapMode === "hard_contact" && contactNote && <div className="contextual-quality-note">{contactNote}</div>}
          <PitchHeatmap
            heatmap={heatmap}
            mode={heatmapMode}
            requestedMode={requestedHeatmapMode}
            isLoading={isHeatmapLoading}
            error={heatmapError}
            onModeChange={updateHeatmapMode}
            pitcherHand={results.find((pitch) => pitch.p_throws)?.p_throws}
            subtitle="All matching locations for this mode"
          />
        </div>
        <div className="focus-scroll-target" id="relay-strike-zone" tabIndex={-1} role="group" aria-label="Strike zone panel">
          <StrikeZoneChart pitches={results} sampleLabel={sampleLabel} scope={resultFilters} />
          <button className="secondary-button compact-action-button location-index-return" type="button" onClick={() => {
            const index = document.getElementById("explorer-location-index");
            index?.focus({ preventScroll: true });
            index?.scrollIntoView({ block: "start", behavior: "instant" });
          }}>Location charts</button>
        </div>
        </>
        ) : null}
        </section>
        <section className="explorer-tabpanel" id="explorer-panel-movement" role="tabpanel"
          aria-labelledby="explorer-tab-movement" hidden={!hasSearchResults || explorerTab !== "movement"} tabIndex={0}>
        {hasSearchResults && explorerTab === "movement" ? (
        <div className="focus-scroll-target" id="relay-movement">
          {armNote && <div className="contextual-quality-note">{armNote}</div>}
          <MovementChart pitches={results} sampleLabel={sampleLabel} />
        </div>
        ) : null}

        </section>
      </section>
  );
}

export default PitchExplorerView;
