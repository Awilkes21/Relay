import { useEffect, useRef, useState } from "react";
import CompareDeltaHeatmap from "../components/CompareDeltaHeatmap";
import CompareMovementChart from "../components/CompareMovementChart";
import PairedPitchHeatmaps from "../components/PairedPitchHeatmaps";
import ResearchLink from "../components/ResearchLink";
import ResearchActions from "../components/ResearchActions";
import type { BookmarkAction } from "../components/BookmarkButton";
import Icon from "../components/Icon";
import LoadingSkeleton from "../components/LoadingSkeleton";
import PitcherCombobox from "../components/PitcherCombobox";
import { formatPitchType, formatPitchTypeWithCode } from "../pitchTypes";
import { countLabel } from "../text";
import { COMPARISON_NAME_LIMIT } from "../savedComparisons";
import type { PeriodMetrics, PitcherCompareResponse, PitchResult, SavedComparison } from "../api";
import { COMPARE_SAMPLE_LIMIT } from "../comparisonPeriods";
import { compareSectionForTarget, type CompareSection } from "../routes";
import { strikeRateDefinition as strikeEventsDefinition, whiffRateDefinition as whiffsDefinition, zoneRateDefinition } from "../statcastLabels";

type CompareViewContext = Record<string, any> & {
  activeCompareFilterList: any[];
  compareFields: readonly any[];
  compareOptions: {
    batter_hands: any[];
    game_dates: any[];
    pitch_types: any[];
  };
  comparePitchTypes: string[];
  drilldownA: PitchResult[];
  drilldownB: PitchResult[];
  pitchTypes: string[];
  savedComparisons: SavedComparison[];
  visiblePitchTypes: string[];
  compareSection: CompareSection;
  bookmark?: BookmarkAction;
  selectCompareSection: (section: CompareSection) => void;
};

type CompareViewProps = {
  hidden: boolean;
  context: CompareViewContext;
};

const comparisonSections = {
  summary: { label: "Summary", id: "relay-compare-summary" },
  movement: { label: "Movement", id: "relay-compare-movement", needsPitch: true },
  location_delta: { label: "Location delta", id: "relay-delta-heatmap" },
  period_heatmaps: { label: "Heatmaps", id: "relay-period-heatmaps", disclosure: "periodHeatmaps" },
  comparison_table: { label: "Pitch changes", id: "relay-comparison-table", needsPitch: true, disclosure: "diffTable" },
  period_tables: { label: "Period tables", id: "relay-period-tables", needsPitch: true, disclosure: "periodTables" },
} as const satisfies Record<CompareSection, { label: string; id: string; needsPitch?: true; disclosure?: "periodHeatmaps" | "diffTable" | "periodTables" }>;
const sectionKeys = Object.keys(comparisonSections) as CompareSection[];

const periodColumns = [
  ["Velo (mph)", "average_velocity", 1], ["Spin (rpm)", "average_spin_rate", 0],
  ["IVB (in)", "average_induced_vertical_break", 1], ["HB (in)", "average_horizontal_break", 1],
  ["Arm (deg)", "average_arm_angle", 1],
] as const;

type TableMode = "mix" | "shape" | "full";
type DeltaSortKey = "pitch" | "usage_a" | "usage_b" | "usage_delta" | "velocity" | "hb" | "ivb" | "spin" | "arm";
type DeltaSort = { key: DeltaSortKey; descending: boolean };

function pitchSortValue(comparison: PitcherCompareResponse, key: Exclude<DeltaSortKey, "pitch">, type: string) {
  switch (key) {
    case "usage_a": return comparison.period_a.metrics.pitch_usage[type]?.rate;
    case "usage_b": return comparison.period_b.metrics.pitch_usage[type]?.rate;
    case "usage_delta": return comparison.deltas.pitch_usage[type]?.rate;
    case "velocity": return comparison.deltas.average_velocity[type];
    case "hb": return pitcherViewHB(comparison.deltas.average_horizontal_break[type]);
    case "ivb": return comparison.deltas.average_induced_vertical_break[type];
    case "spin": return comparison.deltas.average_spin_rate[type];
    case "arm": return comparison.deltas.average_arm_angle[type];
  }
}

function TableModes({ label, value, onChange }: { label: string; value: TableMode; onChange: (mode: TableMode) => void }) {
  return <div className="compare-table-modes" role="group" aria-label={label}>
    {([["mix", "Mix"], ["shape", "Shape"], ["full", "All metrics"]] as const).map(([mode, name]) => (
      <button key={mode} type="button" aria-pressed={value === mode} onClick={() => onChange(mode)}>{name}</button>
    ))}
  </div>;
}

function pitcherViewHB(value: number | null | undefined) {
  return value == null ? null : -value;
}

function CompareView({ hidden, context }: CompareViewProps) {
  const {
    handleCompare,
    pitchers,
    compareDateRange,
    formatDate,
    formatPersonName,
    compareFilters,
    resultCompareFilters,
    resultFirstPitcher,
    resultSecondPitcher,
    hasUnappliedComparison,
    discardCompareEdits,
    completePitcherName,
    updateCompareFilter,
    selectComparePitcher,
    compareOptions,
    otherOptions,
    secondPitcher,
    presetYears,
    selectedPresetYear,
    setPresetSeason,
    hasComparePresetRange,
    setComparePreset,
    compareFields,
    formatShortDate,
    formatShortDateRange,
    activeCompareFilterList,
    removeCompareFilter,
    isComparing,
    canCompare,
    clearCompareFilters,
    openComparePitcherProfile,
    compareProfileAction,
    compareError,
    waitingForLinkedPitcher,
    retryCompareSearch,
    comparison,
    searchFiltersPitcherName,
    comparisonName,
    setComparisonName,
    saveCurrentComparison,
    comparisonSaveNotice,
    removeSavedComparison,
    openSavedComparison,
    swapComparison,
    clearComparisonScope,
    downloadCsv,
    visiblePitchTypes,
    savedComparisons,
    setCompareFilters,
    setComparePitchTypes,
    pitchTypes,
    comparePitchTypes,
    formatDelta,
    formatDeltaWithUnit,
    compareHeatmapA,
    compareHeatmapB,
    compareHeatmapMode,
    requestedCompareHeatmapMode,
    isCompareHeatmapLoading,
    compareHeatmapError,
    loadCompareHeatmaps,
    updateCompareHeatmapMode,
    formatRate,
    formatNumber,
    formatNumberWithUnit,
    drilldownPitchType,
    selectPitchTypeDrilldown,
    loadDrilldownSamples,
    drilldownSamplesLoaded,
    drilldownError,
    resetDrilldown,
    isDrilldownLoading,
    drilldownA,
    drilldownB,
    formatBatter,
    formatDescription,
    formatEvent,
    shareHref,
    bookmark,
    compareFocus,
    compareSection,
    selectCompareSection,
    lastAppliedQuery,
    focusedResultTarget
  } = context;
  const isFocusedResult = Boolean(focusedResultTarget);
  const activeFocusTarget = compareFocus?.target === compareSection ? compareSection : focusedResultTarget;
  const [isSearchCollapsed, setIsSearchCollapsed] = useState(false);
  const [periodMode, setPeriodMode] = useState<"presets" | "custom">("presets");
  const [pitchTableMode, setPitchTableMode] = useState<TableMode>("mix");
  const [deltaSorts, setDeltaSorts] = useState<Record<"mix" | "shape", DeltaSort>>({
    mix: { key: "pitch", descending: false }, shape: { key: "pitch", descending: false },
  });
  const [periodTableMode, setPeriodTableMode] = useState<TableMode>("mix");
  const firstDateInput = useRef<HTMLInputElement>(null);
  const secondDateInput = useRef<HTMLInputElement>(null);
  const [collapsedSections, setCollapsedSections] = useState({
    savedComparisons: true,
    periodHeatmaps: true,
    periodTables: true,
    diffTable: false,
    drilldownPitches: true,
  });
  const [autoHeatmapRequestKey, setAutoHeatmapRequestKey] = useState("");
  const hasCompareHeatmaps = Boolean(compareHeatmapA && compareHeatmapB);
  const hasBothSamples = Boolean(comparison?.period_a.metrics.pitch_count && comparison?.period_b.metrics.pitch_count);

  useEffect(() => {
    if (comparison) {
      setIsSearchCollapsed(true);
    } else {
      setIsSearchCollapsed(false);
    }
  }, [comparison]);

  useEffect(() => {
    if (!hasCompareHeatmaps) {
      setAutoHeatmapRequestKey("");
    }
  }, [hasCompareHeatmaps]);

  useEffect(() => {
    if (!activeFocusTarget || hidden || isComparing || !comparison) return;
    const target = comparisonSections[compareSectionForTarget(activeFocusTarget)];
    const disclosure = "disclosure" in target ? target.disclosure : undefined;
    if (disclosure) setCollapsedSections(current => ({ ...current, [disclosure]: false }));
    const frame = window.requestAnimationFrame(() => {
      const section = document.getElementById(target.id);
      section?.focus({ preventScroll: true });
      section?.scrollIntoView({ behavior: "instant", block: "start" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeFocusTarget, compareFocus, hidden, isComparing, comparison]);

  useEffect(() => {
    const wantsHeatmaps =
      activeFocusTarget &&
      ["heatmap", "period_heatmaps", "location_delta"].includes(activeFocusTarget);
    if (
      !wantsHeatmaps ||
      hidden ||
      !hasBothSamples ||
      hasCompareHeatmaps ||
      isCompareHeatmapLoading
    ) {
      return;
    }

    const requestKey = JSON.stringify({
      filters: resultCompareFilters,
      mode: compareHeatmapMode,
      target: activeFocusTarget,
    });
    if (requestKey === autoHeatmapRequestKey) return;

    setAutoHeatmapRequestKey(requestKey);
    void loadCompareHeatmaps(resultCompareFilters, compareHeatmapMode);
  }, [
    activeFocusTarget,
    autoHeatmapRequestKey,
    resultCompareFilters,
    compareHeatmapMode,
    comparison,
    hasBothSamples,
    hasCompareHeatmaps,
    hidden,
    isCompareHeatmapLoading,
    loadCompareHeatmaps,
  ]);

  function toggleSection(section: keyof typeof collapsedSections) {
    setCollapsedSections((current) => ({
      ...current,
      [section]: !current[section],
    }));
  }

  function jumpToSection(id: string) {
    window.requestAnimationFrame(() => {
      const target = document.getElementById(id);
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "start", behavior: "instant" });
    });
  }

  function disclosureIcon(isCollapsed: boolean) {
    return <Icon name={isCollapsed ? "chevronRight" : "chevronDown"} />;
  }

  function shouldShowResult(targets: string[]) {
    return (hasBothSamples || targets.includes("summary")) &&
      (!isFocusedResult || targets.includes(focusedResultTarget));
  }

  function compareArmAngleQualityNote() {
    if (!comparison) return null;

    const period1Missing = comparison.period_a.metrics.arm_angle === null;
    const period2Missing = comparison.period_b.metrics.arm_angle === null;
    if (!period1Missing && !period2Missing) return null;

    const missingPeriods = [
      period1Missing ? "Period 1" : null,
      period2Missing ? "Period 2" : null,
    ].filter(Boolean);

    return (
      <div className="contextual-quality-note">
        Arm angle is unavailable for {missingPeriods.join(" and ")}, so arm-slot references may be incomplete.
      </div>
    );
  }

  function batterSideLabel(value: string) {
    if (value === "L") return "vs LHH";
    if (value === "R") return "vs RHH";
    return "vs both sides";
  }

  function comparePitchScopeLabel() {
    const selectedTypes = resultCompareFilters.pitch_type
      .split(",")
      .map((pitchType: string) => pitchType.trim())
      .filter(Boolean);

    if (selectedTypes.length === 0) return "All pitches";
    return selectedTypes.map((pitchType: string) => formatPitchTypeWithCode(pitchType)).join(", ");
  }

  function comparisonNameLabel() {
    const first = resultFirstPitcher ? formatPersonName(resultFirstPitcher.player_name) : searchFiltersPitcherName(resultCompareFilters);
    return resultSecondPitcher ? first + " vs " + formatPersonName(resultSecondPitcher.player_name) : first;
  }

  const selectedScopePitchTypes = compareFilters.pitch_type
    .split(",")
    .map((pitchType: string) => pitchType.trim())
    .filter(Boolean);

  function pitchCount(period: "a" | "b", pitchType: string): number {
    return comparison?.[`period_${period}`].metrics.pitch_usage[pitchType]?.count ?? 0;
  }

  const labelA = resultSecondPitcher && resultFirstPitcher ? formatPersonName(resultFirstPitcher.player_name) : "Period 1";
  const labelB = resultSecondPitcher ? formatPersonName(resultSecondPitcher.player_name) : "Period 2";

  function pitchSampleLabel(pitchType: string) {
    return `${labelA} n=${pitchCount("a", pitchType)}, ${labelB} n=${pitchCount("b", pitchType)}`;
  }

  function sampleCountCell(period: "a" | "b", pitchType: string) {
    const count = pitchCount(period, pitchType);
    return <>{count}{count > 0 && count < 10 ? <small> (low n)</small> : null}</>;
  }

  function compactSampleCount(period: "a" | "b", pitchType: string) {
    const count = pitchCount(period, pitchType);
    return <small>n={count}{count > 0 && count < 10 ? <><span aria-hidden="true">*</span><span className="sr-only"> (low sample)</span></> : null}</small>;
  }

  function pitchDrilldownButton(pitchType: string) {
    return <button type="button" className="player-link compare-pitch-link" aria-controls={drilldownPitchType === pitchType ? "relay-drilldown" : undefined}
      aria-expanded={drilldownPitchType === pitchType} onClick={() => {
        setCollapsedSections(current => ({ ...current, drilldownPitches: true }));
        selectPitchTypeDrilldown(pitchType);
        if (drilldownPitchType !== pitchType) jumpToSection("relay-drilldown");
      }}
      title={formatPitchType(pitchType)}>
      {formatPitchType(pitchType)}
    </button>;
  }

  function closePitchDrilldown() {
    const link = document.querySelector<HTMLButtonElement>(".compare-pitch-link[aria-expanded='true']");
    resetDrilldown();
    link?.focus();
  }

  const compactMode = pitchTableMode === "full" ? "mix" : pitchTableMode;
  const deltaSort = deltaSorts[compactMode];
  const sortedDeltaPitches = comparison && pitchTableMode !== "full" ? [...visiblePitchTypes].sort((a, b) => {
    const byName = formatPitchType(a).localeCompare(formatPitchType(b));
    if (deltaSort.key === "pitch") return deltaSort.descending ? -byName : byName;
    const first = pitchSortValue(comparison, deltaSort.key, a);
    const second = pitchSortValue(comparison, deltaSort.key, b);
    if (first == null || second == null) return Number(first == null) - Number(second == null) || byName;
    return (deltaSort.descending ? second - first : first - second) || byName;
  }) : visiblePitchTypes;

  function deltaHeader(key: DeltaSortKey, label: string) {
    const active = deltaSort.key === key;
    return <th scope="col" aria-sort={active ? deltaSort.descending ? "descending" : "ascending" : undefined}>
      <button className="table-sort-button delta-sort-button" type="button" onClick={() => setDeltaSorts(current => ({
        ...current, [compactMode]: { key, descending: active ? !deltaSort.descending : key !== "pitch" },
      }))}>
        <span>{label}</span><span className="delta-sort-mark" aria-hidden="true">{active ? deltaSort.descending ? "\u2193" : "\u2191" : "\u2195"}</span>
      </button>
    </th>;
  }

  function renderPeriodTable(side: "a" | "b", metrics: PeriodMetrics, label: string) {
    const showUsage = periodTableMode !== "shape";
    const columns = periodTableMode === "mix" ? periodColumns.slice(0, 1) :
      periodTableMode === "shape" ? periodColumns.slice(1) : periodColumns;
    return (
      <section className="comparison-panel period-metric-panel" key={side}>
        <h3>{label}</h3>
        <div className="table-wrap" tabIndex={periodTableMode === "full" ? 0 : undefined} role="region" aria-label={`${label} pitch metrics`}>
          <table className="mini-table">
            <caption>Low n = 1-9 pitches. Means may use fewer measured pitches.</caption>
            <thead><tr>
              <th scope="col">Pitch</th>
              {showUsage ? <><th scope="col">Pitches</th><th scope="col">Usage</th></> : null}
              {columns.map(([title, key]) => <th scope="col" key={key}>{title}</th>)}
            </tr></thead>
            <tbody>{visiblePitchTypes.map(pitchType => (
              <tr key={pitchType}>
                <th scope="row">{formatPitchType(pitchType)}</th>
                {showUsage ? <><td>{sampleCountCell(side, pitchType)}</td><td>{formatRate(metrics.pitch_usage[pitchType]?.rate)}</td></> : null}
                {columns.map(([, key, digits]) => <td key={key}>{formatNumber(key === "average_horizontal_break" ?
                  pitcherViewHB(metrics[key][pitchType]) : metrics[key][pitchType], digits)}</td>)}
              </tr>
            ))}</tbody>
          </table>
        </div>
      </section>
    );
  }

  const lowSamplePitchTypes = comparison
    ? pitchTypes.filter((pitchType) =>
        (["a", "b"] as const).some((period) => {
          const count = pitchCount(period, pitchType);
          return count > 0 && count < 10;
        }),
      )
    : [];

  function pitchAvailabilityStatus(pitchType: string) {
    if (!comparison) return null;
    const periodACount = comparison.period_a.metrics.pitch_usage[pitchType]?.count ?? 0;
    const periodBCount = comparison.period_b.metrics.pitch_usage[pitchType]?.count ?? 0;

    if (periodACount === 0 && periodBCount > 0) return "Only Period 2";
    if (periodACount > 0 && periodBCount === 0) return "Only Period 1";
    return null;
  }

  function topPitchTypeDelta(
    values: Record<string, number | null | undefined>,
    minimumCount = 10,
  ) {
    return Object.entries(values)
      .filter((entry): entry is [string, number] =>
        typeof entry[1] === "number" && Number.isFinite(entry[1]) &&
        pitchCount("a", entry[0]) >= minimumCount &&
        pitchCount("b", entry[0]) >= minimumCount,
      )
      .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))[0] ?? null;
  }

  function comparisonInsightItems() {
    if (!comparison) return [];

    const insights: string[] = [];
    const usageRates: Record<string, number | null | undefined> = {};
    Object.entries(comparison.deltas.pitch_usage as Record<string, { rate: number | null | undefined }>).forEach(([pitchType, metric]) => {
      usageRates[pitchType] = metric.rate;
    });
    const direction = (delta: number) => resultSecondPitcher
      ? (delta > 0 ? "was higher by" : "was lower by")
      : (delta > 0 ? "rose" : "fell");
    const usageDelta = topPitchTypeDelta(usageRates);

    if (usageDelta && Math.abs(usageDelta[1]) >= 0.005) {
      insights.push(
        `${formatPitchType(usageDelta[0])} usage ${direction(usageDelta[1])} ${Math.abs(usageDelta[1] * 100).toFixed(1)} percentage points (${pitchSampleLabel(usageDelta[0])}).`,
      );
    }

    const velocityDelta = topPitchTypeDelta(comparison.deltas.average_velocity, 10);
    if (velocityDelta && Math.abs(velocityDelta[1]) >= 0.3) {
      insights.push(
        `${formatPitchType(velocityDelta[0])} mean velocity ${direction(velocityDelta[1])} ${Math.abs(velocityDelta[1]).toFixed(1)} mph (${pitchSampleLabel(velocityDelta[0])}).`,
      );
    }

    const spinDelta = topPitchTypeDelta(comparison.deltas.average_spin_rate, 10);
    if (spinDelta && Math.abs(spinDelta[1]) >= 50) {
      insights.push(
        `${formatPitchType(spinDelta[0])} mean spin ${direction(spinDelta[1])} ${Math.abs(spinDelta[1]).toFixed(0)} rpm (${pitchSampleLabel(spinDelta[0])}).`,
      );
    }

    return insights;
  }

  return (
      <section
        className="page-section"
        aria-labelledby="compare-title"
        hidden={hidden}
      >
          <div className="section-heading section-heading--share">
            <h2 id="compare-title">Compare</h2>
            <ResearchActions href={shareHref} bookmark={bookmark} />
            <p>Pitch mix, movement, and outcomes across pitchers or periods.</p>
          </div>

          {lastAppliedQuery ? (
            <div className="applied-query-context">
              <span>Asked Relay</span>
              <strong>{lastAppliedQuery}</strong>
            </div>
          ) : null}

          {!isFocusedResult && savedComparisons.length > 0 ? (
            <div className="collapsible-strip saved-comparisons">
              <div className="collapsible-strip-heading">
                <div>
                  <span>Saved Comparisons</span>
                  <strong>{countLabel(savedComparisons.length, "saved comparison")}</strong>
                </div>
                <button
                  aria-expanded={!collapsedSections.savedComparisons}
                  aria-controls="saved-comparison-list"
                  aria-label={collapsedSections.savedComparisons ? "Expand saved comparisons" : "Collapse saved comparisons"}
                  className="disclosure-button"
                  onClick={() => toggleSection("savedComparisons")}
                  title={collapsedSections.savedComparisons ? "Expand" : "Collapse"}
                  type="button"
                >
                  {disclosureIcon(collapsedSections.savedComparisons)}
                </button>
              </div>
              <ul id="saved-comparison-list" className="saved-comparison-list" hidden={collapsedSections.savedComparisons}>
                {savedComparisons.map((saved) => (
                  <li key={saved.id}>
                    <button className="saved-comparison-open" type="button" disabled={isComparing}
                      onClick={() => openSavedComparison(saved)}>
                      {saved.name}
                    </button>
                    <button className="icon-action-button" type="button"
                      aria-label={`Remove ${saved.name}`} title="Remove saved comparison"
                      onClick={() => removeSavedComparison(saved.id)}>
                      <Icon name="x" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <div role="status" className="comparison-save-notice">{comparisonSaveNotice}</div>

          {comparison && !isFocusedResult ? (
            <header className="compare-result-header">
              <div className="matchup-identity">
                {!resultSecondPitcher ? <h3>{comparisonNameLabel()}</h3> : null}
                <dl className="period-key matchup-periods">
                  {(["a", "b"] as const).map(side => {
                    const label = side === "a" ? labelA : labelB;
                    const { start, end } = comparison[`period_${side}`];
                    const profile = compareProfileAction(side);
                    return (
                      <div className={`matchup-side matchup-side--${side}`} key={side}>
                        <dt>{profile ? <ResearchLink className="comparison-profile-link" {...profile}
                          aria-label={`Open ${label} profile`}>{label}</ResearchLink> : label}</dt>
                        <dd>{formatShortDateRange(start, end)}</dd>
                      </div>
                    );
                  })}
                </dl>
                <p className="matchup-scope">{comparePitchScopeLabel()} | {batterSideLabel(resultCompareFilters.batter_hand)}</p>
              </div>
              <div className="matchup-actions">
                <div className="section-heading-actions">
                  <button className="icon-action-button" type="button" onClick={swapComparison} disabled={hasUnappliedComparison}
                    aria-label="Swap comparison sides" title="Swap comparison sides">
                    <Icon name="arrowLeftRight" />
                  </button>
                  <button className="secondary-button" type="button"
                    aria-expanded={!isSearchCollapsed} aria-controls="compare-setup"
                    onClick={() => setIsSearchCollapsed(current => !current)}>
                    {isSearchCollapsed ? "Edit Comparison" : "Hide Setup"}
                  </button>
                </div>
                {hasBothSamples ? <details className="matchup-save">
                  <summary>Save comparison</summary>
                  <form className="save-row" onSubmit={event => {
                    event.preventDefault();
                    saveCurrentComparison();
                  }}>
                    <input aria-label="Comparison name" placeholder="Name this comparison"
                      maxLength={COMPARISON_NAME_LIMIT} value={comparisonName}
                      onChange={event => setComparisonName(event.target.value)} />
                    <button className="secondary-button" disabled={!comparisonName.trim()} type="submit">Save</button>
                  </form>
                </details> : null}
              </div>
            </header>
          ) : null}

          {compareError ? <div className="error-banner explorer-panel-status">
            <p role="status">{compareError}</p>
            {retryCompareSearch ? <button className="secondary-button" type="button" onClick={retryCompareSearch}>Retry comparison</button> : null}
          </div> : null}
          {comparison && isComparing ? <p className="route-pending-status" role="status">Updating comparison. Showing the previous results.</p> : null}

          {comparison && hasUnappliedComparison ? <div className="explorer-panel-status">
            <div role="status"><strong>Unapplied changes</strong><p>Results and links still use the applied comparison.</p></div>
            <button className="secondary-button" type="button" onClick={discardCompareEdits}>Discard edits</button>
          </div> : null}
          <form
            id="compare-setup"
            className={isSearchCollapsed ? "filter-panel compare-workflow is-collapsed" : "filter-panel compare-workflow"}
            hidden={isSearchCollapsed || isFocusedResult}
            onSubmit={handleCompare}
          >
            {compareDateRange ? (
              <div className="inline-note">
                Cached range: {formatDate(compareDateRange.first_game_date)} to{" "}
                {formatDate(compareDateRange.last_game_date)}
              </div>
            ) : (
              <div className="inline-note pitcher-first-note">
                Choose a cached pitcher to unlock period presets and date ranges.
              </div>
            )}
            <section className="filter-group compare-step">
              <div className="compare-step-heading">
                <span>1</span>
                <div>
                  <h3>Choose pitchers</h3>
                </div>
              </div>
              <div className="filter-grid compare-filter-grid">
                <label className="filter-field">
                  <span>Pitcher</span>
                  <PitcherCombobox
                    formatDate={formatShortDate}
                    formatPersonName={formatPersonName}
                    id="compare-pitcher-search"
                    onBlur={() => {
                      setCompareFilters((currentFilters: any) =>
                        completePitcherName(currentFilters),
                      );
                    }}
                    onChange={(value) => updateCompareFilter("pitcher_name", value)}
                    onSelect={selectComparePitcher}
                    pitchers={pitchers}
                    value={compareFilters.pitcher_name}
                  />
                </label>
                <label className="filter-field">
                  <span>Compare against</span>
                  <select disabled={!compareDateRange} value={compareFilters.b_pitcher_id ?? ""}
                    onChange={event => updateCompareFilter("b_pitcher_id", event.target.value)}>
                    <option value="">Same pitcher</option>
                    {pitchers.filter((p: { pitcher: number }) => p.pitcher !== compareDateRange?.pitcher)
                      .map((p: { pitcher: number; player_name: string }) =>
                        <option key={p.pitcher} value={p.pitcher}>{formatPersonName(p.player_name)}</option>)}
                  </select>
                </label>
              </div>
            </section>
            <section className="filter-group compare-step">
              <div className="compare-step-heading">
                <span>2</span>
                <div>
                  <h3>Set Scope</h3>
                  <p>Narrow the comparison when you want a specific pitch type or batter side.</p>
                </div>
              </div>
              <div className="filter-grid compare-filter-grid">
                <div className="filter-field compare-pitch-scope-field">
                  <span>Pitch Types</span>
                  <div className="compare-pitch-scope-list" aria-label="Pitch type scope">
                    {compareOptions.pitch_types.length > 0 ? (
                      [...new Set([...compareOptions.pitch_types, ...otherOptions.pitch_types])].map((pitchType) => {
                        const isSelected = selectedScopePitchTypes.includes(pitchType);
                        return (
                          <button
                            aria-pressed={isSelected}
                            className={
                              isSelected
                                ? "pitch-scope-chip is-active"
                                : "pitch-scope-chip"
                            }
                            disabled={!compareDateRange}
                            key={pitchType}
                            onClick={() => {
                              const nextPitchTypes = isSelected
                                ? selectedScopePitchTypes.filter((value: string) => value !== pitchType)
                                : [...selectedScopePitchTypes, pitchType];
                              updateCompareFilter("pitch_type", nextPitchTypes.join(","));
                            }}
                            type="button"
                          >
                            {formatPitchTypeWithCode(pitchType)}
                          </button>
                        );
                      })
                    ) : (
                      <span className="empty-scope-note">Choose a pitcher first</span>
                    )}
                  </div>
                  <small className="field-help">
                    {selectedScopePitchTypes.length === 0
                      ? "All pitch types"
                      : countLabel(selectedScopePitchTypes.length, "pitch type")}
                  </small>
                </div>
                <label className="filter-field">
                  <span>Batter Side</span>
                  <select
                    disabled={!compareDateRange}
                    name="batter_hand"
                    value={compareFilters.batter_hand}
                    onChange={(event) => updateCompareFilter("batter_hand", event.target.value)}
                  >
                    <option value="">Both</option>
                    {(compareOptions.batter_hands.length ? compareOptions.batter_hands : ["L", "R"]).map((hand) => (
                      <option key={hand} value={hand}>
                        {hand === "L" ? "Left" : hand === "R" ? "Right" : hand}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </section>
            <section className="filter-group compare-step compare-step--periods">
              <div className="compare-step-heading">
                <span>3</span>
                <div>
                  <h3>Choose Periods</h3>
                </div>
              </div>
              <div className="research-segments compare-period-mode" role="group" aria-label="Comparison period mode">
                <button type="button" aria-pressed={periodMode === "presets"} onClick={() => setPeriodMode("presets")}>Presets</button>
                <button type="button" aria-pressed={periodMode === "custom"} onClick={() => setPeriodMode("custom")}>Custom dates</button>
              </div>
              <div hidden={periodMode !== "presets"}>
              <div className="compare-season">
                <label className="filter-field">
                  <span>{secondPitcher ? "Shared season" : "Preset season"}</span>
                  <select disabled={!presetYears.length} value={selectedPresetYear ?? ""}
                    onChange={event => setPresetSeason(event.target.value)}>
                    {!presetYears.length && <option value="">No available seasons</option>}
                    {presetYears.map((year: string) => <option key={year}>{year}</option>)}
                  </select>
                </label>
                {secondPitcher && <button className="secondary-button" type="button"
                  disabled={!selectedPresetYear} onClick={() => setComparePreset("previous_current_season")}>
                  Use full season
                </button>}
              </div>
              {!secondPitcher && <div className="preset-row compare-preset-row">
                <button
                  disabled={!hasComparePresetRange("previous_current_season", compareDateRange)}
                  type="button"
                  onClick={() => setComparePreset("previous_current_season")}
                >
                  Previous vs selected season
                </button>
                <button
                  disabled={!hasComparePresetRange("previous_current_ytd", compareDateRange)}
                  type="button"
                  onClick={() => setComparePreset("previous_current_ytd")}
                >
                  Match elapsed days
                </button>
                <button
                  disabled={!hasComparePresetRange("last30_previous30", compareDateRange)}
                  type="button"
                  onClick={() => setComparePreset("last30_previous30")}
                >
                  Previous 30 vs Last 30
                </button>
                <button
                  disabled={!hasComparePresetRange("latest_month_previous_month", compareDateRange)}
                  type="button"
                  onClick={() => setComparePreset("latest_month_previous_month")}
                >
                  Previous Month vs Latest Month
                </button>
                <button
                  disabled={!hasComparePresetRange("season_first_second", compareDateRange)}
                  type="button"
                  onClick={() => setComparePreset("season_first_second")}
                >
                  First vs second half of date range
                </button>
              </div>}
              <dl className="compare-period-preview">
                <div><dt>{secondPitcher && compareDateRange ? formatPersonName(compareDateRange.player_name) : "Period 1"}</dt><dd>{compareFilters.a_start && compareFilters.a_end ? formatShortDateRange(compareFilters.a_start, compareFilters.a_end) : "No dates selected"}</dd></div>
                <div><dt>{secondPitcher ? formatPersonName(secondPitcher.player_name) : "Period 2"}</dt><dd>{compareFilters.b_start && compareFilters.b_end ? formatShortDateRange(compareFilters.b_start, compareFilters.b_end) : "No dates selected"}</dd></div>
              </dl>
              </div>
              <div className="compare-period-layout" hidden={periodMode !== "custom"}>
                {(["a", "b"] as const).map((periodKey) => {
                  const isSecond = periodKey === "b" && secondPitcher;
                  const owner = isSecond ? secondPitcher : compareDateRange;
                  const options = isSecond ? otherOptions : compareOptions;
                  const periodFields = compareFields.filter((field) =>
                    field.name.startsWith(periodKey),
                  );
                  const periodNumber = periodKey === "a" ? "1" : "2";
                  const start = periodKey === "a" ? compareFilters.a_start : compareFilters.b_start;
                  const end = periodKey === "a" ? compareFilters.a_end : compareFilters.b_end;

                  return (
                    <section className="compare-period-card" key={periodKey}>
                      <div className="compare-period-card-heading">
                        <h4>Period {periodNumber}{secondPitcher && owner ? ": " + formatPersonName(owner.player_name) : ""}</h4>
                        <span>{start && end ? formatShortDateRange(start, end) : "Choose dates"}</span>
                      </div>
                      <div className="filter-grid compare-period-grid">
                        {periodFields.map((field) => (
                          <label className="filter-field" key={field.name}>
                            <span>{field.label.replace(`Period ${periodNumber} `, "")}</span>
                            {field.type === "select" ? (
                              <select
                                aria-label={field.label}
                                disabled={periodMode !== "custom" || !compareDateRange}
                                name={field.name}
                                value={compareFilters[field.name]}
                                onChange={(event) =>
                                  updateCompareFilter(field.name, event.target.value)
                                }
                              >
                                <option value="">Choose Game</option>
                                {options.game_dates.map((game: (typeof compareOptions.game_dates)[number]) => (
                                  <option key={`${field.name}-${game.game_date}`} value={game.game_date}>
                                    {[
                                      formatShortDate(game.game_date),
                                      game.opponent_team
                                        ? `vs ${game.opponent_team}`
                                        : game.away_team && game.home_team
                                          ? `${game.away_team} at ${game.home_team}`
                                          : null,
                                      countLabel(game.pitch_count, "pitch"),
                                    ]
                                      .filter(Boolean)
                                      .join(" - ")}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <input
                                aria-label={field.label}
                                ref={field.name === "a_start" ? firstDateInput : field.name === "b_start" ? secondDateInput : undefined}
                                name={field.name}
                                type={field.type}
                                min={field.type === "date" ? owner?.first_game_date : undefined}
                                max={field.type === "date" ? owner?.last_game_date : undefined}
                                value={compareFilters[field.name]}
                                onChange={(event) =>
                                  updateCompareFilter(field.name, event.target.value)
                                }
                                required={periodMode === "custom" && field.required}
                                disabled={periodMode !== "custom" || !compareDateRange}
                              />
                            )}
                          </label>
                        ))}
                      </div>
                    </section>
                  );
                })}
              </div>
            </section>
            {activeCompareFilterList.length > 0 ? (
              <div className="active-filter-bar">
                <span>Comparison Inputs</span>
                {activeCompareFilterList.map((filter) => (
                  <button
                    className="filter-chip"
                    key={filter.name}
                    type="button"
                    onClick={() => removeCompareFilter(filter.name)}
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
            <div className="form-actions">
              <button
                className="search-button"
                disabled={isComparing || !canCompare}
                type="submit"
              >
                {isComparing ? "Comparing..." : canCompare ? "Compare" : "Choose Periods"}
              </button>
              <button className="secondary-button" onClick={clearCompareFilters} type="button">
                Clear Compare
              </button>
              <button
                className="secondary-button"
                disabled={!compareDateRange}
                onClick={() => openComparePitcherProfile()}
                type="button"
              >
                Open Pitcher Profile
              </button>
            </div>
          </form>

          {isComparing && !comparison ? <LoadingSkeleton label="Loading comparison" metricCount={6} /> : null}

          {comparison ? (
            <>
              {!isFocusedResult && hasBothSamples ? <div className="compare-section-index focus-scroll-target" id="relay-compare-section-index" tabIndex={-1} role="group" aria-label="Jump to comparison section">
                {sectionKeys.map(section => {
                  const item = comparisonSections[section];
                  return "needsPitch" in item && !visiblePitchTypes.length ? null :
                    <button className="secondary-button" type="button" key={section}
                      aria-current={compareSection === section ? "location" : undefined}
                      onClick={() => selectCompareSection(section)}>{item.label}</button>;
                })}
              </div> : null}
              {!hasBothSamples ? (
                <div className="compare-empty-note" role="status">
                  <div>
                    <strong>No matching pitches in {
                      comparison.period_a.metrics.pitch_count ? labelB :
                      comparison.period_b.metrics.pitch_count ? labelA : "either sample"
                    }</strong>
                    <p>{countLabel(comparison.period_a.metrics.pitch_count, "pitch")} in {labelA} / {countLabel(comparison.period_b.metrics.pitch_count, "pitch")} in {labelB}</p>
                  </div>
                  <div className="section-heading-actions">
                    <button className="secondary-button" type="button" onClick={() => {
                      setIsSearchCollapsed(false);
                      setPeriodMode("custom");
                      const input = comparison.period_a.metrics.pitch_count ? secondDateInput : firstDateInput;
                      window.requestAnimationFrame(() => input.current?.focus());
                    }}>Adjust dates</button>
                    {(resultCompareFilters.pitch_type || resultCompareFilters.batter_hand) && !hasUnappliedComparison ? (
                      <button className="secondary-button" type="button" onClick={clearComparisonScope}>Compare all pitches</button>
                    ) : null}
                  </div>
                </div>
              ) : null}
              {shouldShowResult(["summary"]) ? (
              <section className="compare-context focus-scroll-target" id="relay-compare-summary" tabIndex={-1} aria-labelledby="compare-context-title">
                <h3 id="compare-context-title">{resultSecondPitcher ? "Pitcher comparison" : "Period comparison"}</h3>
                <div className="table-wrap">
                  <table className="mini-table" style={{ fontVariantNumeric: "tabular-nums" }}>
                    <caption>All matching pitches. {resultSecondPitcher ? "Difference" : "Change"} = {labelB} minus {labelA}; rates in percentage points.</caption>
                    <thead>
                      <tr>
                        <th scope="col">Metric</th>
                        <th scope="col"><span className="matchup-marker matchup-marker--a" aria-hidden="true" />{labelA}</th>
                        <th scope="col"><span className="matchup-marker matchup-marker--b" aria-hidden="true" />{labelB}</th>
                        <th scope="col">{resultSecondPitcher ? "Difference" : "Change"}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <th scope="row">Pitches</th>
                        <td>{comparison.period_a.metrics.pitch_count}</td>
                        <td>{comparison.period_b.metrics.pitch_count}</td>
                        <td>{hasBothSamples ? formatDeltaWithUnit(comparison.deltas.pitch_count, "number", "", 0) : "-"}</td>
                      </tr>
                      {[
                        { key: "strike_rate", label: "Strike events / pitch", definition: strikeEventsDefinition },
                        { key: "whiff_rate", label: "Whiffs / pitch", definition: whiffsDefinition },
                        { key: "zone_rate", label: "Zone rate", definition: zoneRateDefinition },
                      ].map((metric) => (
                        <tr key={metric.key}>
                          <th scope="row"><abbr title={metric.definition}>{metric.label}</abbr></th>
                          <td>{formatRate(comparison.period_a.metrics[metric.key])}</td>
                          <td>{formatRate(comparison.period_b.metrics[metric.key])}</td>
                          <td>{formatDelta(comparison.deltas[metric.key], "rate")}</td>
                        </tr>
                      ))}
                      <tr>
                        <th scope="row">Mean arm angle (deg)</th>
                        <td>{formatNumber(comparison.period_a.metrics.arm_angle, 1)}</td>
                        <td>{formatNumber(comparison.period_b.metrics.arm_angle, 1)}</td>
                        <td>{formatDeltaWithUnit(comparison.deltas.arm_angle, "number", "", 1)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                {hasBothSamples && (
                  <>
                    <ul className="compare-insights">{comparisonInsightItems().map(insight => <li key={insight}>{insight}</li>)}</ul>
                    <details className="profile-methodology">
                      <summary>Sample &amp; rate notes</summary>
                      <p>Highlights require at least 10 pitches of that type in both samples. Pitch totals include pitches with missing measurements.</p>
                      <p><strong>Strike events / pitch:</strong> {strikeEventsDefinition}</p>
                      <p><strong>Whiffs / pitch:</strong> {whiffsDefinition}</p>
                      <p><strong>Zone rate:</strong> {zoneRateDefinition}</p>
                    </details>
                  </>
                )}
                {hasBothSamples && lowSamplePitchTypes.length > 0 ? (
                  <p className="contextual-quality-note">
                    Low sample (1-9 pitches): {lowSamplePitchTypes.map((pitchType) => `${formatPitchType(pitchType)} (${pitchSampleLabel(pitchType)})`).join("; ")}. Usage and other estimates may be unstable.
                  </p>
                ) : null}
              </section>
              ) : null}

              {!isFocusedResult && hasBothSamples ? (
              <div className="display-pitch-filter-row">
                <div className="display-pitch-filter-heading">
                  <span>Pitch-type views</span>
                  <strong>{visiblePitchTypes.length} / {pitchTypes.length} pitch types</strong>
                </div>
                <div className="display-pitch-filter-actions">
                  <button
                    className="secondary-button compact-action-button"
                    onClick={() => setComparePitchTypes(pitchTypes)}
                    type="button"
                  >
                    All
                  </button>
                  <button
                    className="secondary-button compact-action-button"
                    onClick={() => setComparePitchTypes([])}
                    disabled={!visiblePitchTypes.length}
                    type="button"
                  >
                    Clear
                  </button>
                </div>
                <div className="display-pitch-chip-row" aria-label="Displayed pitch types">
                  {pitchTypes.map((pitchType) => (
                    <button
                      aria-pressed={comparePitchTypes.includes(pitchType)}
                      className={
                        comparePitchTypes.includes(pitchType)
                          ? "pitch-display-chip is-active"
                          : "pitch-display-chip"
                      }
                      key={pitchType}
                      onClick={() => {
                        setComparePitchTypes((current: string[]) =>
                          current.includes(pitchType)
                            ? current.filter((value: string) => value !== pitchType)
                            : [...current, pitchType],
                        );
                      }}
                      type="button"
                    >
                      {formatPitchType(pitchType)}
                    </button>
                  ))}
                </div>
              </div>
              ) : null}
              {hasBothSamples && !visiblePitchTypes.length && !isFocusedResult ? (
                <p className="inline-note" role="status">No pitch types selected.</p>
              ) : null}
              <div className={isFocusedResult ? "compare-visuals compare-visuals--focused" : "compare-visuals"}>
              {visiblePitchTypes.length > 0 && shouldShowResult(["movement", "movement_diff"]) ? (
              <div className="focus-scroll-target" id="relay-compare-movement" tabIndex={-1} aria-label="Movement comparison" role="region">
                {compareArmAngleQualityNote()}
                <CompareMovementChart
                  comparison={comparison}
                  visiblePitchTypes={visiblePitchTypes}
                  periodALabel={labelA}
                  periodBLabel={labelB}
                />
              </div>
              ) : null}
              {shouldShowResult(["location_delta"]) ? (
              <div className="focus-scroll-target" id="relay-delta-heatmap" tabIndex={-1} aria-label="Location share delta" role="group">
                <CompareDeltaHeatmap
                  periodA={compareHeatmapA?.mode === compareHeatmapMode ? compareHeatmapA : null}
                  periodB={compareHeatmapB?.mode === compareHeatmapMode ? compareHeatmapB : null}
                  isLoading={isCompareHeatmapLoading}
                  requestedMode={requestedCompareHeatmapMode}
                  error={compareHeatmapError}
                  periodALabel={labelA}
                  periodBLabel={labelB}
                  onSectionIndex={!isFocusedResult ? () => jumpToSection("relay-compare-section-index") : undefined}
                  onLoadHeatmaps={() => void loadCompareHeatmaps(resultCompareFilters)}
                  periodAStart={comparison.period_a.start}
                  periodAEnd={comparison.period_a.end}
                  periodBStart={comparison.period_b.start}
                  periodBEnd={comparison.period_b.end}
                  pitcherHand={comparison.period_a.metrics.pitcher_hand === comparison.period_b.metrics.pitcher_hand ? comparison.pitcher_hand : null}
                  pitchType={resultCompareFilters.pitch_type}
                  batterHand={resultCompareFilters.batter_hand}
                />
              </div>
              ) : null}
              </div>

              {shouldShowResult(["heatmap", "period_heatmaps"]) ? (
              <div className="results-header focus-scroll-target" id="relay-period-heatmaps" tabIndex={-1} role="group" aria-labelledby="period-heatmaps-heading">
                <h3 id="period-heatmaps-heading">Period Heatmaps</h3>
                <div className="results-header-actions">
                  {!isFocusedResult ? <button className="secondary-button compact-action-button" type="button" onClick={() => jumpToSection("relay-compare-section-index")}>Section index</button> : null}
                  {!compareHeatmapError || collapsedSections.periodHeatmaps ? <button
                    className="secondary-button compact-action-button"
                    disabled={isCompareHeatmapLoading}
                    onClick={() => void loadCompareHeatmaps(resultCompareFilters)}
                    type="button"
                  >
                    {isCompareHeatmapLoading
                      ? "Loading"
                        : compareHeatmapError
                          ? "Retry Heatmaps"
                          : hasCompareHeatmaps
                        ? "Refresh Heatmaps"
                        : "Load Heatmaps"}
                  </button> : null}
                  <button
                    aria-expanded={!collapsedSections.periodHeatmaps}
                    aria-label={collapsedSections.periodHeatmaps ? "Expand period heatmaps" : "Collapse period heatmaps"}
                    className="disclosure-button"
                    onClick={() => toggleSection("periodHeatmaps")}
                    title={collapsedSections.periodHeatmaps ? "Expand" : "Collapse"}
                    type="button"
                  >
                    {disclosureIcon(collapsedSections.periodHeatmaps)}
                  </button>
                </div>
              </div>
              ) : null}

              {shouldShowResult(["heatmap", "period_heatmaps"]) && !collapsedSections.periodHeatmaps ? (
              <div>
                <PairedPitchHeatmaps
                  first={{ heatmap: compareHeatmapA, title: `${labelA} Heatmap`, dates: formatShortDateRange(comparison.period_a.start, comparison.period_a.end), pitcherHand: comparison.period_a.metrics.pitcher_hand }}
                  second={{ heatmap: compareHeatmapB, title: `${labelB} Heatmap`, dates: formatShortDateRange(comparison.period_b.start, comparison.period_b.end), pitcherHand: comparison.period_b.metrics.pitcher_hand }}
                  mode={compareHeatmapMode}
                  requestedMode={requestedCompareHeatmapMode}
                  error={compareHeatmapError}
                  onRetry={() => void loadCompareHeatmaps(resultCompareFilters)}
                  isLoading={isCompareHeatmapLoading}
                  onModeChange={updateCompareHeatmapMode}
                  scope={[!resultSecondPitcher && comparisonNameLabel(), comparePitchScopeLabel(), batterSideLabel(resultCompareFilters.batter_hand)].filter(Boolean).join(" | ")}
                />
              </div>
              ) : null}

              {visiblePitchTypes.length > 0 && shouldShowResult(["period_tables"]) ? (
              <div className="results-header focus-scroll-target" id="relay-period-tables" tabIndex={-1} role="group" aria-label="Period tables">
                <h3>Period Tables</h3>
                <div className="results-header-actions">
                  <button
                    aria-expanded={!collapsedSections.periodTables}
                    aria-label={collapsedSections.periodTables ? "Expand period tables" : "Collapse period tables"}
                    className="disclosure-button"
                    onClick={() => toggleSection("periodTables")}
                    title={collapsedSections.periodTables ? "Expand" : "Collapse"}
                    type="button"
                  >
                    {disclosureIcon(collapsedSections.periodTables)}
                  </button>
                </div>
              </div>
              ) : null}

              {visiblePitchTypes.length > 0 && shouldShowResult(["period_tables"]) ? (
              <div className="compare-period-results" hidden={collapsedSections.periodTables && !isFocusedResult}>
                <TableModes label="Period table columns" value={periodTableMode} onChange={setPeriodTableMode} />
                <div className="comparison-panels">
                  {renderPeriodTable("a", comparison.period_a.metrics, labelA)}
                  {renderPeriodTable("b", comparison.period_b.metrics, labelB)}
                </div>
              </div>
              ) : null}

              {visiblePitchTypes.length > 0 && shouldShowResult(["table", "comparison_table"]) ? (
              <div className="results-header focus-scroll-target" id="relay-comparison-table" tabIndex={-1} role="group" aria-label="Pitch-type changes">
                <h3>{resultSecondPitcher ? "Pitch Type Differences" : "Pitch Type Changes"}</h3>
                <div className="results-header-actions">
                  <button
                    className="secondary-button compact-action-button"
                    onClick={() =>
                      downloadCsv(
                        "relay-comparison.csv",
                        visiblePitchTypes.map((pitchType) => ({
                          pitch_type: pitchType,
                          period_1_pitcher_id: comparison.pitcher_id,
                          period_1_pitcher: resultFirstPitcher ? formatPersonName(resultFirstPitcher.player_name) : "",
                          period_1_start: comparison.period_a.start,
                          period_1_end: comparison.period_a.end,
                          period_2_pitcher_id: comparison.period_b.pitcher_id ?? comparison.pitcher_id,
                          period_2_pitcher: resultSecondPitcher ? formatPersonName(resultSecondPitcher.player_name)
                            : !resultCompareFilters.b_pitcher_id && resultFirstPitcher ? formatPersonName(resultFirstPitcher.player_name) : "",
                          period_2_start: comparison.period_b.start,
                          period_2_end: comparison.period_b.end,
                          pitch_type_filter: comparison.filters.pitch_type ?? "all",
                          batter_side_filter: comparison.filters.batter_hand ?? "both",
                          period_1_pitch_count: pitchCount("a", pitchType),
                          period_2_pitch_count: pitchCount("b", pitchType),
                          period_1_usage: comparison.period_a.metrics.pitch_usage[pitchType]?.rate,
                          period_2_usage: comparison.period_b.metrics.pitch_usage[pitchType]?.rate,
                          period_2_minus_period_1_usage_delta: comparison.deltas.pitch_usage[pitchType]?.rate,
                          period_1_velocity: comparison.period_a.metrics.average_velocity[pitchType],
                          period_2_velocity: comparison.period_b.metrics.average_velocity[pitchType],
                          period_2_minus_period_1_velocity_delta: comparison.deltas.average_velocity[pitchType],
                          period_2_minus_period_1_spin_delta: comparison.deltas.average_spin_rate[pitchType],
                          period_2_minus_period_1_ivb_delta: comparison.deltas.average_induced_vertical_break[pitchType],
                          period_2_minus_period_1_pitcher_view_hb_delta_inches: pitcherViewHB(comparison.deltas.average_horizontal_break[pitchType]),
                          period_2_minus_period_1_arm_angle_delta: comparison.deltas.average_arm_angle[pitchType],
                        })),
                      )
                    }
                    type="button"
                  >
                    Export CSV
                  </button>
                  <button
                    aria-expanded={!collapsedSections.diffTable}
                    aria-label={collapsedSections.diffTable ? "Expand pitch-type diff table" : "Collapse pitch-type diff table"}
                    className="disclosure-button"
                    onClick={() => toggleSection("diffTable")}
                    title={collapsedSections.diffTable ? "Expand" : "Collapse"}
                    type="button"
                  >
                    {disclosureIcon(collapsedSections.diffTable)}
                  </button>
                </div>
              </div>
              ) : null}
              {visiblePitchTypes.length > 0 && shouldShowResult(["table", "comparison_table"]) ? (
              <div hidden={collapsedSections.diffTable && !isFocusedResult}>
                <TableModes label="Pitch change columns" value={pitchTableMode} onChange={setPitchTableMode} />
                {pitchTableMode !== "full" ? <div className="table-wrap compare-compact-wrap">
                  <table className="comparison-table comparison-table--compact">
                    <caption>Changes are Period 2 minus Period 1.{pitchTableMode === "mix" ? " * 1-9 pitches." : " Means may use fewer pitches."}</caption>
                    <thead><tr>
                      {deltaHeader("pitch", "Pitch")}
                      {pitchTableMode === "mix" ? <>
                        {deltaHeader("usage_a", "P1 usage")}{deltaHeader("usage_b", "P2 usage")}{deltaHeader("usage_delta", "Usage (pp)")}{deltaHeader("velocity", "Velo (mph)")}
                      </> : <>
                        {deltaHeader("hb", "HB (in)")}{deltaHeader("ivb", "IVB (in)")}{deltaHeader("spin", "Spin (rpm)")}{deltaHeader("arm", "Arm (deg)")}
                      </>}
                    </tr></thead>
                    <tbody>{sortedDeltaPitches.map(pitchType => (
                      <tr key={pitchType} className={drilldownPitchType === pitchType ? "is-selected" : undefined}>
                        <th scope="row">{pitchDrilldownButton(pitchType)}</th>
                        {pitchTableMode === "mix" ? <>
                          <td><span>{formatRate(comparison.period_a.metrics.pitch_usage[pitchType]?.rate)}</span>{compactSampleCount("a", pitchType)}</td>
                          <td><span>{formatRate(comparison.period_b.metrics.pitch_usage[pitchType]?.rate)}</span>{compactSampleCount("b", pitchType)}</td>
                          <td>{formatDeltaWithUnit(comparison.deltas.pitch_usage[pitchType]?.rate == null ? null : comparison.deltas.pitch_usage[pitchType].rate * 100, "number", "", 1)}</td>
                          <td>{formatDeltaWithUnit(comparison.deltas.average_velocity[pitchType], "number", "", 1)}</td>
                        </> : <>
                          <td>{formatDeltaWithUnit(pitcherViewHB(comparison.deltas.average_horizontal_break[pitchType]), "number", "", 1)}</td>
                          <td>{formatDeltaWithUnit(comparison.deltas.average_induced_vertical_break[pitchType], "number", "", 1)}</td>
                          <td>{formatDeltaWithUnit(comparison.deltas.average_spin_rate[pitchType], "number", "", 0)}</td>
                          <td>{formatDeltaWithUnit(comparison.deltas.average_arm_angle[pitchType], "number", "", 1)}</td>
                        </>}
                      </tr>
                    ))}</tbody>
                  </table>
                </div> : <div className="table-wrap compare-full-wrap" tabIndex={0} role="region" aria-label="All pitch change metrics">
                <table className="comparison-table comparison-table--full" style={{ fontVariantNumeric: "tabular-nums" }}>
                  <caption>
                    Period 2 minus Period 1. Usage change in percentage points. Low n = 1-9 pitches; means may use fewer measured pitches. Only Period 1/2 means observed only in that filtered sample, not an arsenal addition or removal.
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col" rowSpan={2}>Pitch</th>
                      <th scope="col" rowSpan={2}>Observed</th>
                      <th scope="colgroup" colSpan={2}>Pitches</th>
                      <th scope="colgroup" colSpan={3}>Usage (%)</th>
                      <th scope="colgroup" colSpan={3}>Mean velo (mph)</th>
                      <th scope="colgroup" colSpan={4}>Mean changes (P2 - P1)</th>
                    </tr>
                    <tr>
                      <th scope="col">P1 n</th>
                      <th scope="col">P2 n</th>
                      <th scope="col">P1</th>
                      <th scope="col">P2</th>
                      <th scope="col">Change (pp)</th>
                      <th scope="col">P1</th>
                      <th scope="col">P2</th>
                      <th scope="col">Change</th>
                      <th scope="col">Spin (rpm)</th>
                      <th scope="col">IVB (in)</th>
                      <th scope="col">HB (in)</th>
                      <th scope="col">Arm (deg)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visiblePitchTypes.map((pitchType) => (
                      <tr
                        className={[
                          drilldownPitchType === pitchType ? "is-selected" : "",
                          pitchAvailabilityStatus(pitchType) === "Only Period 2"
                            ? "is-new-pitch"
                            : "",
                          pitchAvailabilityStatus(pitchType) === "Only Period 1"
                            ? "is-missing-pitch"
                            : "",
                        ]
                          .filter(Boolean)
                          .join(" ")}
                        key={pitchType}
                      >
                        <th scope="row">{pitchDrilldownButton(pitchType)}</th>
                        <td>
                          {pitchAvailabilityStatus(pitchType) ? (
                            <span
                              className={
                                pitchAvailabilityStatus(pitchType) === "Only Period 2"
                                  ? "status-badge status-badge--new"
                                  : "status-badge status-badge--missing"
                              }
                            >
                              {pitchAvailabilityStatus(pitchType)}
                            </span>
                          ) : (
                            <span className="status-badge">Both</span>
                          )}
                        </td>
                        <td>{sampleCountCell("a", pitchType)}</td>
                        <td>{sampleCountCell("b", pitchType)}</td>
                        <td>
                          {formatRate(
                            comparison.period_a.metrics.pitch_usage[pitchType]
                              ?.rate,
                          )}
                        </td>
                        <td>
                          {formatRate(
                            comparison.period_b.metrics.pitch_usage[pitchType]
                              ?.rate,
                          )}
                        </td>
                        <td>
                          {formatDeltaWithUnit(
                            comparison.deltas.pitch_usage[pitchType]?.rate == null
                              ? null
                              : comparison.deltas.pitch_usage[pitchType].rate * 100,
                            "number", "", 1,
                          )}
                        </td>
                        <td>
                          {formatNumber(
                            comparison.period_a.metrics.average_velocity[
                              pitchType
                            ],
                            1,
                          )}
                        </td>
                        <td>
                          {formatNumber(
                            comparison.period_b.metrics.average_velocity[
                              pitchType
                            ],
                            1,
                          )}
                        </td>
                        <td>
                          {formatDeltaWithUnit(
                            comparison.deltas.average_velocity[pitchType],
                            "number",
                            "", 1,
                          )}
                        </td>
                        <td>
                          {formatDeltaWithUnit(
                            comparison.deltas.average_spin_rate[pitchType],
                            "number",
                            "",
                            0,
                          )}
                        </td>
                        <td>
                          {formatDeltaWithUnit(
                            comparison.deltas.average_induced_vertical_break[
                              pitchType
                            ],
                            "number",
                            "", 1,
                          )}
                        </td>
                        <td>
                          {formatDeltaWithUnit(
                            pitcherViewHB(comparison.deltas.average_horizontal_break[pitchType]),
                            "number",
                            "", 1,
                          )}
                        </td>
                        <td>
                          {formatDeltaWithUnit(
                            comparison.deltas.average_arm_angle[pitchType],
                            "number",
                            "", 1,
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>}
              </div>
              ) : null}
              {drilldownPitchType && visiblePitchTypes.includes(drilldownPitchType) && shouldShowResult(["drilldown"]) ? (
                <section className="compare-drilldown focus-scroll-target" id="relay-drilldown" tabIndex={-1} aria-labelledby="compare-drilldown-heading"
                  onKeyDown={event => {
                    if (event.key !== "Escape" || event.defaultPrevented) return;
                    event.preventDefault();
                    closePitchDrilldown();
                  }}>
                  <div className="chart-heading">
                    <div>
                      <h3 id="compare-drilldown-heading">{formatPitchType(drilldownPitchType)} Pitch Drilldown</h3>
                      <p>{pitchSampleLabel(drilldownPitchType)}.{lowSamplePitchTypes.includes(drilldownPitchType) ? " Low sample (1-9 pitches); estimates may be unstable." : ""}</p>
                    </div>
                    <button
                      className="icon-action-button"
                      aria-label="Clear pitch drilldown"
                      title="Clear pitch drilldown"
                      onClick={closePitchDrilldown}
                      type="button"
                    >
                      <Icon name="x" />
                    </button>
                  </div>
                  <div className="table-wrap drilldown-metrics">
                  <table className="mini-table">
                    <caption className="sr-only">Selected pitch measurements across both periods</caption>
                    <thead><tr><th scope="col">Metric</th><th scope="col">Period 1</th><th scope="col">Period 2</th><th scope="col">Change</th></tr></thead>
                    <tbody>
                    {[
                      {
                        label: "Usage",
                        period1: formatRate(
                          comparison.period_a.metrics.pitch_usage[drilldownPitchType]
                            ?.rate,
                        ),
                        period2: formatRate(
                          comparison.period_b.metrics.pitch_usage[drilldownPitchType]
                            ?.rate,
                        ),
                        delta: formatDelta(
                          comparison.deltas.pitch_usage[drilldownPitchType]?.rate,
                          "rate",
                        ),
                      },
                      {
                        label: "Whiffs / pitch",
                        definition: whiffsDefinition,
                        period1: formatRate(
                          comparison.period_a.metrics.whiff_rate_by_pitch_type[drilldownPitchType],
                        ),
                        period2: formatRate(
                          comparison.period_b.metrics.whiff_rate_by_pitch_type[drilldownPitchType],
                        ),
                        delta: formatDelta(
                          comparison.deltas.whiff_rate_by_pitch_type[drilldownPitchType],
                          "rate",
                        ),
                      },
                      {
                        label: "Zone rate",
                        definition: zoneRateDefinition,
                        period1: formatRate(
                          comparison.period_a.metrics.zone_rate_by_pitch_type[drilldownPitchType],
                        ),
                        period2: formatRate(
                          comparison.period_b.metrics.zone_rate_by_pitch_type[drilldownPitchType],
                        ),
                        delta: formatDelta(
                          comparison.deltas.zone_rate_by_pitch_type[drilldownPitchType],
                          "rate",
                        ),
                      },
                      {
                        label: "Avg Velo",
                        period1: formatNumberWithUnit(
                          comparison.period_a.metrics.average_velocity[
                            drilldownPitchType
                          ],
                          "mph",
                        ),
                        period2: formatNumberWithUnit(
                          comparison.period_b.metrics.average_velocity[
                            drilldownPitchType
                          ],
                          "mph",
                        ),
                        delta: formatDeltaWithUnit(
                          comparison.deltas.average_velocity[drilldownPitchType],
                          "number",
                          "mph",
                        ),
                      },
                      {
                        label: "Avg Spin",
                        period1: formatNumberWithUnit(
                          comparison.period_a.metrics.average_spin_rate[
                            drilldownPitchType
                          ],
                          "rpm",
                          0,
                        ),
                        period2: formatNumberWithUnit(
                          comparison.period_b.metrics.average_spin_rate[
                            drilldownPitchType
                          ],
                          "rpm",
                          0,
                        ),
                        delta: formatDeltaWithUnit(
                          comparison.deltas.average_spin_rate[drilldownPitchType],
                          "number",
                          "rpm",
                          0,
                        ),
                      },
                      {
                        label: "IVB",
                        period1: formatNumberWithUnit(
                          comparison.period_a.metrics
                            .average_induced_vertical_break[drilldownPitchType],
                          "in",
                        ),
                        period2: formatNumberWithUnit(
                          comparison.period_b.metrics
                            .average_induced_vertical_break[drilldownPitchType],
                          "in",
                        ),
                        delta: formatDeltaWithUnit(
                          comparison.deltas.average_induced_vertical_break[
                            drilldownPitchType
                          ],
                          "number",
                          "in",
                        ),
                      },
                      {
                        label: "HB",
                        period1: formatNumberWithUnit(
                          pitcherViewHB(comparison.period_a.metrics.average_horizontal_break[
                            drilldownPitchType
                          ]),
                          "in",
                        ),
                        period2: formatNumberWithUnit(
                          pitcherViewHB(comparison.period_b.metrics.average_horizontal_break[
                            drilldownPitchType
                          ]),
                          "in",
                        ),
                        delta: formatDeltaWithUnit(
                          pitcherViewHB(comparison.deltas.average_horizontal_break[
                            drilldownPitchType
                          ]),
                          "number",
                          "in",
                        ),
                      },
                      {
                        label: "Arm Angle",
                        period1: formatNumberWithUnit(
                          comparison.period_a.metrics.average_arm_angle[
                            drilldownPitchType
                          ],
                          "deg",
                        ),
                        period2: formatNumberWithUnit(
                          comparison.period_b.metrics.average_arm_angle[
                            drilldownPitchType
                          ],
                          "deg",
                        ),
                        delta: formatDeltaWithUnit(
                          comparison.deltas.average_arm_angle[drilldownPitchType],
                          "number",
                          "deg",
                        ),
                      },
                    ].map((metric) => (
                      <tr key={metric.label}>
                        <th scope="row" title={metric.definition}>{metric.label}</th>
                        <td>{metric.period1}</td><td>{metric.period2}</td><td>{metric.delta}</td>
                      </tr>
                    ))}
                    </tbody>
                  </table>
                  </div>
                  <div className="results-header drilldown-table-header">
                    <h3>Pitch Samples</h3>
                    <div className="results-header-actions">
                      <span>Latest {COMPARE_SAMPLE_LIMIT} pitches per period</span>
                      <button
                        aria-expanded={!collapsedSections.drilldownPitches}
                        aria-label={collapsedSections.drilldownPitches ? "Expand pitch samples" : "Collapse pitch samples"}
                        className="disclosure-button"
                        onClick={() => {
                          if (collapsedSections.drilldownPitches) void loadDrilldownSamples();
                          toggleSection("drilldownPitches");
                        }}
                        title={collapsedSections.drilldownPitches ? "Expand" : "Collapse"}
                        type="button"
                      >
                        {disclosureIcon(collapsedSections.drilldownPitches)}
                      </button>
                    </div>
                  </div>
                  {!collapsedSections.drilldownPitches && isDrilldownLoading ? <LoadingSkeleton label="Loading pitch samples" metricCount={2} /> : null}
                  {!collapsedSections.drilldownPitches && drilldownError ? <div className="explorer-panel-status">
                    <p role="status">{drilldownError}</p><button className="secondary-button" type="button" onClick={() => void loadDrilldownSamples()}>Retry samples</button>
                  </div> : null}
                  {drilldownSamplesLoaded && !collapsedSections.drilldownPitches ? <div className="comparison-panels drilldown-samples">
                    {[
                      {
                        label: "Period 1",
                        pitches: drilldownA,
                      },
                      {
                        label: "Period 2",
                        pitches: drilldownB,
                      },
                    ].map((period) => (
                      <section className="comparison-panel" key={period.label}>
                        <h3>{period.label}</h3>
                        <p>{countLabel(period.pitches.length, "pitch")}</p>
                        <div className="table-wrap compact-table-wrap" tabIndex={0} role="region" aria-label={`${period.label} raw pitches`}>
                          <table className="mini-table">
                            <thead>
                              <tr>
                                <th>Date</th>
                                <th>Batter</th>
                                <th>Velo (mph)</th>
                                <th>Count</th>
                                <th>Result</th>
                                <th>PA</th>
                              </tr>
                            </thead>
                            <tbody>
                              {period.pitches.length ? period.pitches.map((pitch, index) => (
                                  <tr key={`${period.label}-${pitch.game_date}-${index}`}>
                                    <td>{formatDate(pitch.game_date)}</td>
                                    <td>{formatBatter(pitch)}</td>
                                    <td>{formatNumber(pitch.release_speed)}</td>
                                    <td>
                                      {pitch.balls ?? ""}
                                      {pitch.balls !== null || pitch.strikes !== null ? "-" : ""}
                                      {pitch.strikes ?? ""}
                                    </td>
                                    <td>{formatDescription(pitch.description)}</td>
                                    <td>{formatEvent(pitch.events)}</td>
                                  </tr>
                              )) : <tr className="empty-sample-row"><td colSpan={6}>No matching pitches in {period.label}.</td></tr>}
                            </tbody>
                          </table>
                        </div>
                      </section>
                    ))}
                  </div> : null}
                </section>
              ) : null}
            </>
          ) : !waitingForLinkedPitcher && !isComparing && !compareError ? (
            <div className="empty-state bordered-empty">
              <p>
                {isFocusedResult
                    ? "No comparison matched this query. Try removing or modifying some filters."
                  : "Choose two date ranges to compare a pitcher's profile."}
              </p>
            </div>
          ) : null}
      </section>
  );
}

export default CompareView;
