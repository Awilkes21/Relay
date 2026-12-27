import { createComparisonOptionsLoader, useComparisonOptions } from "./useComparisonOptions";
import { useExplorerPanels } from "./useExplorerPanels";
import { countValue, gameOptions, gameValue, samePitchFilters, singlePitchSeason, skillArgsToCompareFilters, skillArgsToPitchFilters } from "./queryFilters";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import ResearchLoadBoundary from "./components/ResearchLoadBoundary";
import { loadView } from "./components/loadView";
import type { CoverageReturn } from "./components/CoverageMatrix";
import {
  API_URL,
  type CachedPitcher,
  type CacheMetadataResponse,
  type CompareFilters,
  type HeatmapMode,
  type PitchDataQualityResponse,
  type PitchHeatmapResponse,
  type PitchFilterOptions,
  type PitcherCompareResponse,
  type PitchFilters,
  type PitchResult,
  type RelaySkillCall,
  type SavedComparison,
  comparePitcher,
  downloadPitchCsv,
  getCacheMetadata,
  getPitchDataQuality,
  getPitchHeatmap,
  getHealth,
  getPitchFilterOptions,
  getPitchers,
  getProfileSummary,
  getQueryCapabilities,
  parseNaturalLanguageQuery,
  searchPitches,
  type ProfileSummaryResponse,
} from "./api";
const PitchExplorerView = loadView(() => import("./views/PitchExplorerView"));
const CompareView = loadView(() => import("./views/CompareView"));
const PitcherProfileView = loadView(() => import("./views/PitcherProfileView"));
const DataView = loadView(() => import("./views/DataView"));
const TeamView = loadView(() => import("./views/TeamView"));
const MovementChart = lazy(() => import("./components/MovementChart"));
const PitchHeatmap = lazy(() => import("./components/PitchHeatmap"));
const PairedPitchHeatmaps = lazy(() => import("./components/PairedPitchHeatmaps"));
const StrikeZoneChart = lazy(() => import("./components/StrikeZoneChart"));
const CompareMovementChart = lazy(() => import("./components/CompareMovementChart"));
const CompareDeltaHeatmap = lazy(() => import("./components/CompareDeltaHeatmap"));
import Icon from "./components/Icon";
import PitcherCombobox from "./components/PitcherCombobox";
import PitcherIndex, { usePitcherPins } from "./components/PitcherIndex";
import ResearchLink from "./components/ResearchLink";
import { ArrowRight, MessageSquareText } from "lucide-react";
import Methodology from "./components/Methodology";
import NoResultsSuggestions, { type NoResultsSuggestion } from "./components/NoResultsSuggestions";
import { formatPitchType, formatPitchTypeWithCode } from "./pitchTypes";
import { countLabel, pitchSampleLabel } from "./text";
import { armAngleQualityMessage, battedBallQualityMessage } from "./statcastLabels";
import { teamName } from "./teams";
import { readResearchBookmarks, writeResearchBookmarks, type ResearchBookmark } from "./savedResearch";
import { displayPitcherName, exactPitcherMatch, normalizePitcherQuery, resolvePitcher } from "./pitcherNames";
import "./App.css";
import "./workspace.css";

import { initialFilters, initialCompareFilters, routeUrl, profileHref, readRouteState, explorerTabForTarget, explorerLocationPanelForTarget, compareSectionForTarget, defaultComparePresentation, type ComparePresentation, type ActiveView, type ExplorerLocationPanel, type ExplorerTab, type ProfileAnalysis, type RouteState } from "./routes";
import { availableSeasons, COMPARE_SAMPLE_LIMIT, compareFiltersWithPreset, compareFiltersWithSeasonYears, swapComparePeriods, type ComparePreset } from "./comparisonPeriods";
import { COMPARISON_NAME_LIMIT, readSavedComparisons, writeSavedComparisons } from "./savedComparisons";

type BackendStatus = "checking" | "connected" | "error";
type ThemeMode = "light" | "dark";
type QueryFocusTarget = {
  target: string;
  nonce: number;
};
type NoResultsDiagnostic = {
  label: string;
  status: "ok" | "warning" | "fail" | "unknown";
  detail: string;
};
type QueryOutcome = "no_matches" | "needs_input" | "not_loaded";
type ExplorerAnswerSnapshot = {
  filters: PitchFilters;
  results: PitchResult[];
  resultCount: number;
  totalResultCount: number;
  heatmap: PitchHeatmapResponse | null;
  heatmapMode: HeatmapMode;
  heatmapError?: string;
  dataQuality: PitchDataQualityResponse | null;
  dataQualityError?: string;
  noResultsDiagnostics: NoResultsDiagnostic[];
  noResultsSuggestions: NoResultsSuggestion[];
};

type CompareAnswerSnapshot = {
  filters: CompareFilters;
  comparison: PitcherCompareResponse | null;
  heatmapA: PitchHeatmapResponse | null;
  heatmapB: PitchHeatmapResponse | null;
  heatmapMode: HeatmapMode;
  visiblePitchTypes: string[];
};

type ProfileAnswerSnapshot = {
  pitcherId: string;
  pitcherName: string;
  season: string;
  pitchType: string;
};

type HomeAnswer = {
  id: string;
  view: "explorer" | "compare" | "profile";
  target: string;
  query: string;
  parser?: string;
  createdAt: number;
  explorer?: ExplorerAnswerSnapshot;
  compare?: CompareAnswerSnapshot;
  profile?: ProfileAnswerSnapshot;
};

type HomeHeatmapRequest = {
  mode: HeatmapMode;
  error?: string;
};
type StoredQuery = {
  version?: number;
  id: string;
  query: string;
  skill: RelaySkillCall["skill"];
  args?: RelaySkillCall["args"];
  warnings?: string[];
  parser?: string;
  target: string;
  view: "explorer" | "compare" | "profile";
  created_at: string;
  outcome?: QueryOutcome;
};
type DemoQuery = {
  query: string;
  detail: string;
};
type SortDirection = "asc" | "desc";
type PitchSortKey =
  | "game_date"
  | "player_name"
  | "batter_name"
  | "pitch_type"
  | "release_speed"
  | "release_spin_rate"
  | "pfx_z"
  | "pfx_x"
  | "location"
  | "bb_type"
  | "launch_speed"
  | "launch_angle"
  | "hit_distance_sc"
  | "estimated_ba_using_speedangle"
  | "estimated_woba_using_speedangle"
  | "count"
  | "description"
  | "events";


const filterFields = [
  { name: "pitcher_name", label: "Pitcher", type: "text" },
  { name: "season", label: "Season", type: "select" },
  { name: "single_game", label: "Game", type: "select" },
  { name: "start_date", label: "From", type: "date" },
  { name: "end_date", label: "To", type: "date" },
  { name: "pitch_type", label: "Pitch Type", type: "select" },
  { name: "min_velocity", label: "Min velo (mph)", type: "number" },
  { name: "max_velocity", label: "Max velo (mph)", type: "number" },
  { name: "batter_hand", label: "Batter Side", type: "select" },
  { name: "count", label: "Count", type: "select" },
  { name: "base_state", label: "Base State", type: "select" },
  { name: "location_filter", label: "Pitch Location", type: "select" },
  { name: "description", label: "Pitch Result", type: "text" },
  { name: "events", label: "PA Result", type: "text" },
  { name: "result_order", label: "Sample", type: "select" },
  { name: "limit", label: "Pitches Shown", type: "select" },
] as const;

type FilterField = (typeof filterFields)[number];

function pitchField(name: FilterField["name"]) {
  return filterFields.find((field) => field.name === name)!;
}

const filterGroups: Array<{ title: string; fields: FilterField[] }> = [
  {
    title: "Pitcher",
    fields: filterFields.filter((field) => ["pitcher_name", "season"].includes(field.name)),
  },
  {
    title: "Display",
    fields: filterFields.filter((field) =>
      ["result_order", "limit"].includes(field.name),
    ),
  },
  {
    title: "Game & Dates",
    fields: filterFields.filter((field) =>
      ["single_game", "start_date", "end_date"].includes(field.name),
    ),
  },
  {
    title: "Pitch Traits",
    fields: filterFields.filter((field) =>
      ["pitch_type", "min_velocity", "max_velocity", "batter_hand"].includes(field.name),
    ),
  },
  {
    title: "Count & Location",
    fields: filterFields.filter((field) =>
      ["count", "base_state", "location_filter"].includes(field.name),
    ),
  },
  {
    title: "Outcome",
    fields: filterFields.filter((field) =>
      ["description", "events"].includes(field.name),
    ),
  },
];

const emptyPitchOptions: PitchFilterOptions = {
  seasons: [],
  game_dates: [],
  pitch_types: [],
  batter_hands: [],
  descriptions: [],
  events: [],
  velocity: {
    min: null,
    max: null,
  },
};


const RECENT_QUERIES_STORAGE_KEY = "relay.recentQueries";
const SAVED_QUERIES_STORAGE_KEY = "relay.savedQueries";
const MAX_STORED_QUERIES = 8;


function readStoredQueries(key: string): StoredQuery[] {
  try {
    const stored = window.localStorage.getItem(key);
    const parsed: unknown = stored ? JSON.parse(stored) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is StoredQuery => item && typeof item === "object" && typeof item.id === "string" && typeof item.query === "string" && typeof item.skill === "string").slice(0, MAX_STORED_QUERIES);
  } catch {
    return [];
  }
}

const compareFields = [
  { name: "a_game", label: "Period 1 Game", type: "select", required: false },
  { name: "a_start", label: "Period 1 Start", type: "date", required: true },
  { name: "a_end", label: "Period 1 End", type: "date", required: true },
  { name: "b_game", label: "Period 2 Game", type: "select", required: false },
  { name: "b_start", label: "Period 2 Start", type: "date", required: true },
  { name: "b_end", label: "Period 2 End", type: "date", required: true },
] as const;

const descriptionLabels: Record<string, string> = {
  ball: "Ball",
  blocked_ball: "Blocked Ball",
  called_strike: "Called Strike",
  foul: "Foul",
  foul_bunt: "Foul Bunt",
  foul_tip: "Foul Tip",
  hit_by_pitch: "Hit By Pitch",
  hit_into_play: "Ball In Play",
  hit_into_play_no_out: "Ball In Play, No Out",
  hit_into_play_score: "Ball In Play, Run Scores",
  missed_bunt: "Missed Bunt",
  swinging_strike: "Swinging Strike",
  swinging_strike_blocked: "Swinging Strike, Blocked",
};

const eventLabels: Record<string, string> = {
  double: "Double",
  field_error: "Field Error",
  field_out: "Field Out",
  fielders_choice: "Fielder's Choice",
  fielders_choice_out: "Fielder's Choice Out",
  force_out: "Force Out",
  grounded_into_double_play: "Grounded Into Double Play",
  hit_by_pitch: "Hit By Pitch",
  home_run: "Home Run",
  sac_bunt: "Sac Bunt",
  sac_fly: "Sac Fly",
  single: "Single",
  strikeout: "Strikeout",
  strikeout_double_play: "Strikeout Double Play",
  triple: "Triple",
  walk: "Walk",
};

const battedBallLabels: Record<string, string> = {
  ground_ball: "Ground Ball",
  line_drive: "Line Drive",
  fly_ball: "Fly Ball",
  popup: "Popup",
};

function formatValue(value: string | number | null | undefined) {
  return value ?? "";
}

const longDate = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric" });
const shortDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });
const monthDay = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });

function formatDate(value: string | null | undefined) {
  if (!value) return "";
  const date = dateFromIso(value);
  if (Number.isNaN(date.getTime())) return value;
  return longDate.format(date);
}

function formatShortDate(value: string | null | undefined) {
  if (!value) return "";
  const date = dateFromIso(value);
  if (Number.isNaN(date.getTime())) return value;
  return shortDate.format(date);
}

function formatDateRange(start: string | null | undefined, end: string | null | undefined) {
  return `${formatDate(start)} to ${formatDate(end)}`;
}

function formatShortDateRange(start: string | null | undefined, end: string | null | undefined) {
  if (!start || !end) return "";
  const startDate = dateFromIso(start);
  const endDate = dateFromIso(end);

  if (
    !Number.isNaN(startDate.getTime()) &&
    !Number.isNaN(endDate.getTime()) &&
    startDate.getFullYear() === endDate.getFullYear()
  ) {
    return `${monthDay.format(startDate)} - ${monthDay.format(endDate)}, ${endDate.getFullYear()}`;
  }

  return `${formatShortDate(start)} - ${formatShortDate(end)}`;
}

function formatNumber(value: number | null | undefined, digits = 1) {
  return value === null || value === undefined ? "-" : value.toFixed(digits);
}

function formatBreak(value: number | null | undefined) {
  return value === null || value === undefined ? "-" : (value * 12).toFixed(1);
}

function csvEscape(value: string | number | null | undefined) {
  const text = value === null || value === undefined ? "" : String(value);
  return `"${text.replaceAll('"', '""')}"`;
}

function downloadCsv(filename: string, rows: Array<Record<string, string | number | null | undefined>>) {
  if (rows.length === 0) return;
  const columns = Object.keys(rows[0]);
  const csv = [
    columns.map(csvEscape).join(","),
    ...rows.map((row) => columns.map((column) => csvEscape(row[column])).join(",")),
  ].join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function formatRate(value: number | null | undefined) {
  return value === null || value === undefined ? "-" : `${(value * 100).toFixed(1)}%`;
}

function formatQualityRate(value: number | null | undefined) {
  if (value === null || value === undefined) return "-";
  const percent = value * 100;
  if (percent === 0 || percent === 100) return `${percent.toFixed(0)}%`;
  if (percent < 0.1) return "<0.1%";
  if (percent > 99.9) return ">99.9%";
  if (percent < 1 || percent > 99) return `${percent.toFixed(1)}%`;
  return `${percent.toFixed(0)}%`;
}

function contextualQualityNote(message: string | null) {
  return message ? <div className="contextual-quality-note">{message}</div> : null;
}

function NoResultsDiagnostics({ diagnostics }: { diagnostics: NoResultsDiagnostic[] }) {
  if (diagnostics.length === 0) return null;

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
        {diagnostics.map((diagnostic) => (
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

const pitchTypeGroups: Record<string, string[]> = {
  fastball: ["FF", "SI", "FC", "FA"],
  breaking: ["SL", "CU", "KC", "ST", "SV", "CS"],
  offspeed: ["CH", "FS", "FO", "SC", "EP"],
};

function splitPitchTypes(value: PitchFilters["pitch_type"]) {
  if (Array.isArray(value)) return value.filter(Boolean);
  return String(value ?? "")
    .split(",")
    .map((pitchType) => pitchType.trim())
    .filter(Boolean);
}

function isDateWithinRange(dateValue: string, startValue?: string, endValue?: string) {
  const date = new Date(`${dateValue}T00:00:00`);
  if (Number.isNaN(date.getTime())) return false;
  if (startValue) {
    const start = new Date(`${startValue}T00:00:00`);
    if (!Number.isNaN(start.getTime()) && date < start) return false;
  }
  if (endValue) {
    const end = new Date(`${endValue}T00:00:00`);
    if (!Number.isNaN(end.getTime()) && date > end) return false;
  }
  return true;
}

function formatDelta(value: number | null | undefined, kind: "rate" | "number") {
  if (value === null || value === undefined) return "-";
  const sign = value > 0 ? "+" : "";
  return kind === "rate"
    ? `${sign}${(value * 100).toFixed(1)} pts`
    : `${sign}${value.toFixed(1)}`;
}

function formatDeltaWithUnit(
  value: number | null | undefined,
  kind: "rate" | "number",
  unit = "",
  digits = 1,
) {
  if (value === null || value === undefined) return "-";
  if (kind === "rate") return formatDelta(value, "rate");
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(digits)}${unit ? ` ${unit}` : ""}`;
}

function formatNumberWithUnit(
  value: number | null | undefined,
  unit: string,
  digits = 1,
) {
  if (value === null || value === undefined) return "-";
  return `${value.toFixed(digits)} ${unit}`;
}

function titleCaseCode(value: string) {
  return value
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function formatDescription(value: string | null | undefined) {
  if (!value) return "";
  return descriptionLabels[value] ?? titleCaseCode(value);
}

function formatEvent(value: string | null | undefined) {
  if (!value) return "";
  return eventLabels[value] ?? titleCaseCode(value);
}

function formatBattedBall(value: string | null | undefined) {
  if (!value) return "-";
  return battedBallLabels[value] ?? titleCaseCode(value);
}

function formatBatter(pitch: PitchResult) {
  return pitch.batter_name || (pitch.batter === null ? "-" : `MLBAM ${pitch.batter}`);
}

function formatPersonName(value: string | null | undefined) {
  return displayPitcherName(value);
}

function searchFiltersPitcherName(filters: Pick<CompareFilters, "pitcher_name" | "pitcher_id">) {
  return formatPersonName(filters.pitcher_name) || (filters.pitcher_id ? "selected pitcher" : "selected pitcher");
}

function pitchPhraseFromTypes(pitchTypes: string[] | undefined, preferredTypes: string[]) {
  const availableTypes = new Set(pitchTypes ?? []);
  const pitchType = preferredTypes.find((type) => availableTypes.has(type));
  const phrases: Record<string, string> = {
    FF: "four seam fastballs",
    SI: "sinkers",
    FC: "cutters",
    SL: "sliders",
    ST: "sweepers",
    CU: "curveballs",
    KC: "knuckle curves",
    CH: "changeups",
    FS: "splitters",
  };
  return pitchType ? phrases[pitchType] ?? formatPitchType(pitchType).toLowerCase() : null;
}

function pitchSortValue(pitch: PitchResult, key: PitchSortKey) {
  if (key === "pfx_x") return pitch.pfx_x === null ? null : -pitch.pfx_x;
  if (key === "batter_name") return formatBatter(pitch);
  if (key === "location") return describePlateLocation(pitch);
  if (key === "count") {
    if (pitch.balls === null || pitch.strikes === null) return null;
    return pitch.balls * 10 + pitch.strikes;
  }
  return pitch[key];
}

function compareSortValues(
  aValue: string | number | null | undefined,
  bValue: string | number | null | undefined,
) {
  const aMissing = aValue === null || aValue === undefined || aValue === "";
  const bMissing = bValue === null || bValue === undefined || bValue === "";
  if (aMissing && bMissing) return 0;
  if (aMissing) return 1;
  if (bMissing) return -1;

  if (typeof aValue === "number" && typeof bValue === "number") {
    return aValue - bValue;
  }

  return String(aValue).localeCompare(String(bValue), undefined, {
    numeric: true,
    sensitivity: "base",
  });
}

function describePlateLocation(pitch: PitchResult) {
  if (pitch.plate_x === null || pitch.plate_z === null) return "";

  if (pitch.plate_z > 3.5) return "Above Zone";
  if (pitch.plate_z < 1.5) return "Below Zone";

  const vertical = pitch.plate_z >= 2.5 ? "High" : "Low";
  if (Math.abs(pitch.plate_x) <= 0.28) return `${vertical} Heart`;

  if (Math.abs(pitch.plate_x) > 0.83) {
    return pitch.plate_x < 0 ? `${vertical} Off Left` : `${vertical} Off Right`;
  }

  if (pitch.stand === "R") {
    return pitch.plate_x < 0 ? `${vertical} Inside` : `${vertical} Away`;
  }
  if (pitch.stand === "L") {
    return pitch.plate_x > 0 ? `${vertical} Inside` : `${vertical} Away`;
  }

  return pitch.plate_x < 0 ? `${vertical} Left` : `${vertical} Right`;
}

function dateFromIso(value: string) {
  return new Date(`${value}T00:00:00`);
}

function collectPitchTypes(comparison: PitcherCompareResponse) {
  return Array.from(
    new Set([
      ...Object.keys(comparison.period_a.metrics.pitch_usage),
      ...Object.keys(comparison.period_b.metrics.pitch_usage),
      ...Object.keys(comparison.deltas.pitch_usage),
      ...Object.keys(comparison.period_a.metrics.average_velocity),
      ...Object.keys(comparison.period_b.metrics.average_velocity),
      ...Object.keys(comparison.period_a.metrics.average_spin_rate),
      ...Object.keys(comparison.period_b.metrics.average_spin_rate),
      ...Object.keys(comparison.period_a.metrics.average_induced_vertical_break),
      ...Object.keys(comparison.period_b.metrics.average_induced_vertical_break),
      ...Object.keys(comparison.period_a.metrics.average_horizontal_break),
      ...Object.keys(comparison.period_b.metrics.average_horizontal_break),
      ...Object.keys(comparison.period_a.metrics.average_arm_angle),
      ...Object.keys(comparison.period_b.metrics.average_arm_angle),
    ]),
  ).sort();
}

function largestDeltaLabel(
  values: Record<string, number | null | undefined>,
  kind: "rate" | "number",
) {
  const largest = Object.entries(values)
    .filter((entry): entry is [string, number] => entry[1] !== null && entry[1] !== undefined)
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))[0];

  return largest ? `${formatPitchType(largest[0])} ${formatDelta(largest[1], kind)}` : "-";
}

function averageNumbers(values: number[]) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

function App() {
  const initialRoute = useMemo(() => readRouteState(), []);
  const [backendStatus, setBackendStatus] = useState<BackendStatus>("checking");
  const [statusText, setStatusText] = useState("Checking backend...");
  const [connectionAttempt, setConnectionAttempt] = useState(0);
  const [activeView, setActiveView] = useState<ActiveView>(initialRoute.activeView);
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try { return window.localStorage.getItem("relay.theme") === "dark" ? "dark" : "light"; }
    catch { return "light"; }
  });
  const [filters, setFilters] = useState<PitchFilters>(initialRoute.pitchFilters);
  const [explorerTab, setExplorerTab] = useState<ExplorerTab>(initialRoute.explorerTab);
  const [explorerLocationPanel, setExplorerLocationPanel] = useState(initialRoute.explorerLocationPanel);
  const [teamScope, setTeamScope] = useState(initialRoute.teamScope);
  const [appliedPitchFilters, setAppliedPitchFilters] = useState<PitchFilters | null>(
    initialRoute.hasPitchFilters ? initialRoute.pitchFilters : null,
  );
  const [results, setResults] = useState<PitchResult[]>([]);
  const [resultCount, setResultCount] = useState(0);
  const [totalResultCount, setTotalResultCount] = useState(0);
  const explorerPanels = useExplorerPanels();
  const { arsenal: arsenalPanel, heatmap: heatmapPanel, quality: qualityPanel } = explorerPanels;
  const [heatmapMode, setHeatmapMode] = useState<HeatmapMode>(initialRoute.heatmapMode);
  const [requestedHeatmapMode, setRequestedHeatmapMode] = useState<HeatmapMode | null>(null);
  const [noResultsDiagnostics, setNoResultsDiagnostics] = useState<NoResultsDiagnostic[]>([]);
  const [noResultsSuggestions, setNoResultsSuggestions] = useState<NoResultsSuggestion[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [hasCompletedPitchSearch, setHasCompletedPitchSearch] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [failedPitchSearch, setFailedPitchSearch] = useState<{ filters: PitchFilters; mode: HeatmapMode } | null>(null);
  const [pitchSort, setPitchSort] = useState<{
    key: PitchSortKey;
    direction: SortDirection;
  }>({ key: "game_date", direction: "desc" });
  const [pitchers, setPitchers] = useState<CachedPitcher[]>([]);
  const [pitcherError, setPitcherError] = useState<string | null>(null);
  const [pitcherIndexReady, setPitcherIndexReady] = useState(false);
  const [cacheMetadata, setCacheMetadata] = useState<CacheMetadataResponse | null>(null);
  const [metadataError, setMetadataError] = useState<string | null>(null);
  const [coverageRevision, setCoverageRevision] = useState(0);
  const [coverageReturn, setCoverageReturn] = useState<CoverageReturn | null>(null);
  const [isDataRefreshing, setIsDataRefreshing] = useState(true);
  const { pins, togglePin } = usePitcherPins();
  const [profilePitcherId, setProfilePitcherId] = useState(initialRoute.profilePitcherId);
  const [profilePitcherName, setProfilePitcherName] = useState(initialRoute.profilePitcherName);
  const [profileSeason, setProfileSeason] = useState(initialRoute.profileSeason);
  const [profilePitchType, setProfilePitchType] = useState(initialRoute.profilePitchType);
  const [profileAnalysis, setProfileAnalysis] = useState<ProfileAnalysis>(initialRoute.profileAnalysis);
  const [profileBucket, setProfileBucket] = useState(initialRoute.profileBucket);
  const [profileTotalPitchCount, setProfileTotalPitchCount] = useState(0);
  const [profileSummary, setProfileSummary] = useState<ProfileSummaryResponse | null>(null);
  const [profileSeasonSummaries, setProfileSeasonSummaries] = useState<Record<string, ProfileSummaryResponse>>({});
  const [profileLoadedSeasonCount, setProfileLoadedSeasonCount] = useState(0);
  const [profileLoadingSeasonCount, setProfileLoadingSeasonCount] = useState(0);
  const [isProfileLoading, setIsProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [failedProfileSeason, setFailedProfileSeason] = useState<string | null>(null);
  const [pitchOptions, setPitchOptions] = useState<PitchFilterOptions>(emptyPitchOptions);
  const [presetSeason, setPresetSeason] = useState("");
  const [pitchOptionsError, setPitchOptionsError] = useState<string | null>(null);
  const [compareFilters, setCompareFilters] = useState<CompareFilters>(
    initialRoute.compareFilters,
  );
  const [appliedCompareFilters, setAppliedCompareFilters] = useState<CompareFilters | null>(
    initialRoute.hasCompareFilters ? initialRoute.compareFilters : null,
  );
  const [comparison, setComparison] = useState<PitcherCompareResponse | null>(
    null,
  );
  const [isComparing, setIsComparing] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [failedCompareSearch, setFailedCompareSearch] = useState<{ filters: CompareFilters; mode: HeatmapMode; presentation: ComparePresentation } | null>(null);
  const [comparePresentation, setComparePresentation] = useState(initialRoute.comparePresentation);
  const [compareHeatmapA, setCompareHeatmapA] = useState<PitchHeatmapResponse | null>(null);
  const [compareHeatmapB, setCompareHeatmapB] = useState<PitchHeatmapResponse | null>(null);
  const [compareHeatmapMode, setCompareHeatmapMode] = useState<HeatmapMode>(initialRoute.compareHeatmapMode);
  const [requestedCompareHeatmapMode, setRequestedCompareHeatmapMode] = useState<HeatmapMode | null>(null);
  const [isCompareHeatmapLoading, setIsCompareHeatmapLoading] = useState(false);
  const [compareHeatmapError, setCompareHeatmapError] = useState<string | null>(null);
  const [drilldownPitchType, setDrilldownPitchType] = useState<string | null>(null);
  const [drilldownA, setDrilldownA] = useState<PitchResult[]>([]);
  const [drilldownB, setDrilldownB] = useState<PitchResult[]>([]);
  const [drilldownSamplesLoaded, setDrilldownSamplesLoaded] = useState(false);
  const [drilldownError, setDrilldownError] = useState<string | null>(null);
  const [isDrilldownLoading, setIsDrilldownLoading] = useState(false);
  const [savedComparisons, setSavedComparisons] = useState<SavedComparison[]>([]);
  const [comparisonSaveNotice, setComparisonSaveNotice] = useState("");
  const [recentQueries, setRecentQueries] = useState<StoredQuery[]>([]);
  const [savedQueries, setSavedQueries] = useState<StoredQuery[]>([]);
  const [comparisonName, setComparisonName] = useState("");
  const [askQuery, setAskQuery] = useState("");
  const queryCapabilitiesRequested = useRef(false);
  const [cloudflareEnabled, setCloudflareEnabled] = useState(false);
  const [allowCloud, setAllowCloud] = useState(false);
  const [showExamples, setShowExamples] = useState(() => window.matchMedia("(min-width: 1024px)").matches);
  const [skillCall, setSkillCall] = useState<RelaySkillCall | null>(null);
  const [isParsingQuery, setIsParsingQuery] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const [askNotice, setAskNotice] = useState<string | null>(null);
  const [appliedQuestion, setAppliedQuestion] = useState<{
    view: "explorer" | "compare"; query: string; parser?: string; fallback?: boolean;
  } | null>(null);
  const [explorerFocus, setExplorerFocus] = useState<QueryFocusTarget | null>(null);
  const [compareFocus, setCompareFocus] = useState<QueryFocusTarget | null>(null);
  const [homeAnswers, setHomeAnswers] = useState<HomeAnswer[]>([]);
  const pendingAnswerFocus = useRef<{ id: string; origin: Element; navigation: number } | null>(null);
  const [collapsedHomeAnswers, setCollapsedHomeAnswers] = useState<Record<string, boolean>>({});
  const [homeHeatmapRequests, setHomeHeatmapRequests] = useState<Record<string, HomeHeatmapRequest>>({});
  const homeMapRequests = useRef(new Map<string, AbortController>());
  const [researchBookmarks, setResearchBookmarks] = useState(readResearchBookmarks);
  const [researchFilter, setResearchFilter] = useState("");
  const [bookmarkNotice, setBookmarkNotice] = useState("");
  const profileLoadRequestId = useRef(0);
  const profileSummaryRequest = useRef<AbortController | null>(null);
  const cacheRequest = useRef<AbortController | null>(null);
  const pitchSearchRequest = useRef<AbortController | null>(null);
  const homePitchSearchRequest = useRef<AbortController | null>(null);
  const compareSearchRequestId = useRef(0);
  const compareSearchRequest = useRef<AbortController | null>(null);
  const homeCompareSearchRequest = useRef<AbortController | null>(null);
  const compareMapRequest = useRef<AbortController | null>(null);
  const drilldownRequest = useRef<AbortController | null>(null);
  const previousView = useRef(activeView);
  const navigationVersion = useRef(0);
  const restoringHistory = useRef(false);
  const [pendingRoute, setPendingRoute] = useState<RouteState | null>(initialRoute);
  const waitingRoute = pendingRoute;
  const waitingForLinkedPitcher = waitingRoute?.activeView === activeView && (
    (activeView === "profile" && waitingRoute.hasProfilePitcher) ||
    (activeView === "explorer" && waitingRoute.hasPitchFilters) ||
    (activeView === "compare" && waitingRoute.hasCompareFilters && Boolean(waitingRoute.compareFilters.a_start &&
      waitingRoute.compareFilters.a_end && waitingRoute.compareFilters.b_start && waitingRoute.compareFilters.b_end))
  );

  function navigateToView(view: ActiveView, restore = false) {
    ++navigationVersion.current;
    if (!restore) {
      setPendingRoute(null);
      if (view !== previousView.current) setCoverageReturn(null);
    }
    if (!restore && view !== previousView.current) {
      window.scrollTo({ top: 0, behavior: "instant" });
      document.getElementById("workspace-content")?.focus({ preventScroll: true });
    }
    setActiveView(view);
  }

  function toggleTheme() {
    const nextTheme = theme === "dark" ? "light" : "dark";
    const documentWithTransition = document as Document & {
      startViewTransition?: (callback: () => void) => { finished: Promise<void> };
    };

    if (documentWithTransition.startViewTransition) {
      documentWithTransition.startViewTransition(() => setTheme(nextTheme));
    } else {
      setTheme(nextTheme);
    }
  }

  useEffect(() => {
    let isMounted = true;
    let retryTimeout: number | undefined;
    let healthController: AbortController | undefined;
    let healthTimeout: number | undefined;

    function checkHealth(attempt = 1) {
      healthController = new AbortController();
      healthTimeout = window.setTimeout(() => healthController?.abort(), 12000);
      getHealth(healthController.signal).then((health) => {
        if (!isMounted) return;
        setBackendStatus(health.status === "ok" ? "connected" : "error");
        setStatusText(
          health.status === "ok"
            ? "Backend connected"
            : "Demo connection needs attention",
        );
        if (health.status === "ok" && attempt > 1) void refreshCacheData();
      })
      .catch(() => {
        if (!isMounted) return;
        if (attempt < 5) {
          setBackendStatus("checking");
          setStatusText("Waking up demo backend...");
          retryTimeout = window.setTimeout(() => checkHealth(attempt + 1), 1800 * attempt);
          return;
        }
        setBackendStatus("error");
        setStatusText("Demo connection unavailable");
      }).finally(() => window.clearTimeout(healthTimeout));
    }

    checkHealth();

    return () => {
      isMounted = false;
      healthController?.abort();
      window.clearTimeout(healthTimeout);
      if (retryTimeout) window.clearTimeout(retryTimeout);
    };
  }, [connectionAttempt]);

  useEffect(() => {
    if (activeView !== "home" || queryCapabilitiesRequested.current) return;
    queryCapabilitiesRequested.current = true;
    getQueryCapabilities()
      .then(result => setCloudflareEnabled(result.cloudflare_enabled === true))
      .catch(() => setCloudflareEnabled(false));
  }, [activeView]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { window.localStorage.setItem("relay.theme", theme); } catch { /* Session-only theme. */ }

    const timeoutId = window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent("relay-theme-change"));
    }, 160);

    return () => window.clearTimeout(timeoutId);
  }, [theme]);

  useEffect(() => {
    setSavedComparisons(readSavedComparisons());
    setRecentQueries(readStoredQueries(RECENT_QUERIES_STORAGE_KEY));
    setSavedQueries(readStoredQueries(SAVED_QUERIES_STORAGE_KEY));
  }, []);

  function researchUrl(view: ActiveView) {
    return routeUrl(
      view,
      appliedPitchFilters ?? initialFilters,
      appliedCompareFilters ?? initialCompareFilters,
      profilePitcherId,
      profilePitcherName,
      profileSeason,
      profilePitchType,
      heatmapMode,
      compareHeatmapMode,
      profileAnalysis,
      profileBucket,
      explorerTab,
      teamScope,
      comparePresentation,
      explorerLocationPanel,
    );
  }

  useEffect(() => {
    const nextUrl = researchUrl(activeView);
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextUrl !== currentUrl) {
      const previousTeam = new URLSearchParams(window.location.search).get("team") ?? "";
      const openingDifferentTeam = activeView === "teams" && teamScope.team !== previousTeam;
      if ((previousView.current !== activeView || openingDifferentTeam) && !restoringHistory.current) {
        window.history.pushState(null, "", nextUrl);
      } else {
        window.history.replaceState(window.history.state, "", nextUrl);
      }
    }
    previousView.current = activeView;
    restoringHistory.current = false;
  }, [activeView, appliedPitchFilters, appliedCompareFilters, profilePitcherId, profilePitcherName, profileSeason, profilePitchType, heatmapMode, compareHeatmapMode, profileAnalysis, profileBucket, explorerTab, teamScope, comparePresentation, explorerLocationPanel]);

  useEffect(() => {
    function applyRouteFromHistory(event: PopStateEvent) {
      const route = readRouteState();
      restoringHistory.current = true;
      setCoverageReturn(route.activeView === "data" ? event.state?.coverageReturn ?? null : null);
      setPendingRoute(route);
      navigateToView(route.activeView, true);
      if (route.activeView === "teams") setTeamScope(route.teamScope);

      if (route.activeView === "explorer") {
        setExplorerTab(route.explorerTab);
        setExplorerLocationPanel(route.explorerLocationPanel);
        setHeatmapMode(route.heatmapMode);
        resetExplorerResults();
        setFilters(route.pitchFilters);
        setAppliedPitchFilters(route.hasPitchFilters ? route.pitchFilters : null);
      }

      if (route.activeView === "compare") {
        setCompareHeatmapMode(route.compareHeatmapMode);
        invalidateComparison();
        setComparePresentation(route.comparePresentation);
        setCompareFilters(route.compareFilters);
        setAppliedCompareFilters(route.hasCompareFilters ? route.compareFilters : null);
        setPresetSeason(route.compareFilters.b_end.slice(0, 4));
      }

      if (route.activeView === "profile") {
        ++profileLoadRequestId.current;
        profileSummaryRequest.current?.abort();
        setIsProfileLoading(false);
        setProfilePitcherId(route.profilePitcherId);
        setProfilePitcherName(route.profilePitcherName);
        setProfileSeason(route.profileSeason);
        setProfilePitchType(route.profilePitchType);
        setProfileAnalysis(route.profileAnalysis);
        setProfileBucket(route.profileBucket);
        setProfileTotalPitchCount(0);
        setProfileSummary(null);
        setProfileSeasonSummaries({});
        setProfileLoadedSeasonCount(0);
        setProfileLoadingSeasonCount(0);
        setProfileError(null);
        setFailedProfileSeason(null);
      }
    }

    window.addEventListener("popstate", applyRouteFromHistory);
    return () => window.removeEventListener("popstate", applyRouteFromHistory);
  }, []);

  useEffect(() => {
    if (!pendingRoute || !pitcherIndexReady) return;
    setPendingRoute(null);
    setAppliedQuestion(null);
    setExplorerFocus(null);
    setCompareFocus(null);
    loadLinkedResearch(pendingRoute);
  }, [pendingRoute, pitcherIndexReady]);

  function loadLinkedResearch(route: RouteState) {
    const missingPitcher = "The pitcher in this link is not in the current cache. Choose a cached pitcher.";
    if (route.activeView === "profile" && route.hasProfilePitcher) {
      const match = selectedPitcherForFilters(completePitcherName({
        pitcher_id: route.profilePitcherId,
        pitcher_name: route.profilePitcherName,
      }));
      if (match) void loadPitcherProfileForPitcher(match, route.profileSeason, route.profilePitchType);
      else setProfileError(missingPitcher);
    } else if (route.activeView === "explorer" && route.hasPitchFilters) {
      const scope = completePitcherName(route.pitchFilters);
      if (!selectedPitcherForFilters(scope)) {
        setSearchError(missingPitcher);
      } else {
        if (route.explorerLocationPanel) triggerExplorerFocus(route.explorerLocationPanel);
        void runPitchSearch(scope, route.heatmapMode);
      }
    } else if (route.activeView === "compare" && route.hasCompareFilters) {
      const scope = completePitcherName(route.compareFilters);
      if (!selectedPitcherForFilters(scope)) setCompareError(missingPitcher);
      else if (scope.b_pitcher_id && !pitchers.some(({ pitcher }) => String(pitcher) === scope.b_pitcher_id)) {
        setCompareError("The second pitcher in this link is not in the current cache. Choose another pitcher.");
      } else if (scope.a_start && scope.a_end && scope.b_start && scope.b_end) {
        void runCompareSearch(scope, route.compareHeatmapMode, route.comparePresentation);
      }
    }
  }

  async function refreshCacheData() {
    cacheRequest.current?.abort();
    const controller = new AbortController();
    cacheRequest.current = controller;
    const { signal } = controller;
    setIsDataRefreshing(true);
    await Promise.allSettled([
      getPitchers(signal).then(result => {
        if (signal.aborted) return;
        if (!Array.isArray(result.results)) throw new Error("The pitcher index returned an unreadable response.");
        setPitchers(result.results);
        setPitcherIndexReady(true);
        setPitcherError(null);
      }).catch(error => {
        if (!signal.aborted) setPitcherError(error instanceof Error ? error.message : "Cached pitchers failed to load.");
      }),
      getCacheMetadata(signal).then(metadata => {
        if (signal.aborted) return;
        setCacheMetadata(metadata);
        setMetadataError(null);
      }).catch(() => {
        if (!signal.aborted) setMetadataError("Snapshot details could not be refreshed. Try refreshing coverage.");
      }),
    ]);
    if (!signal.aborted) setIsDataRefreshing(false);
  }

  useEffect(() => {
    void refreshCacheData();
    return () => cacheRequest.current?.abort();
  }, []);

  const explorerOptionPitcherId = activeView === "explorer" ? resolvableExplorerPitcher()?.pitcher : undefined;
  useEffect(() => {
    setPitchOptions(emptyPitchOptions);
    setPitchOptionsError(null);
  }, [explorerOptionPitcherId]);

  useEffect(() => {
    if (!explorerOptionPitcherId) return;
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => {
      getPitchFilterOptions({
        pitcher_id: String(explorerOptionPitcherId),
        season: filters.season,
        team: filters.team,
        game_pk: filters.game_pk,
        start_date: filters.start_date,
        end_date: filters.end_date,
        pitch_type: filters.pitch_type,
        pitch_type_group: filters.pitch_type_group,
        count_group: filters.count_group,
        balls: filters.balls,
        strikes: filters.strikes,
        batter_hand: filters.batter_hand,
        description: filters.description,
        events: filters.events,
        base_state: filters.base_state,
        location_filter: filters.location_filter,
      }, controller.signal)
        .then((options) => {
          if (controller.signal.aborted) return;
          setPitchOptions(options);
          setPitchOptionsError(null);
        })
        .catch((error: Error) => {
          if (controller.signal.aborted) return;
          setPitchOptions(emptyPitchOptions);
          setPitchOptionsError(error.message);
        });
    }, 250);

    return () => { controller.abort(); window.clearTimeout(timeoutId); };
  }, [
    explorerOptionPitcherId,
    filters.season,
    filters.team,
    filters.game_pk,
    filters.start_date,
    filters.end_date,
    filters.pitch_type,
    filters.pitch_type_group,
    filters.count_group,
    filters.balls,
    filters.strikes,
    filters.batter_hand,
    filters.description,
    filters.events,
    filters.base_state,
    filters.location_filter,
  ]);

  const secondPitcher = pitchers.find(p => String(p.pitcher) === compareFilters.b_pitcher_id);
  const resultCompareFilters = appliedCompareFilters ?? compareFilters;
  const resultSecondPitcher = pitchers.find(p => String(p.pitcher) === resultCompareFilters.b_pitcher_id);
  const resultFirstPitcher = selectedPitcherForFilters(resultCompareFilters);
  const hasUnappliedComparison = Boolean(appliedCompareFilters && !samePitchFilters(compareFilters, appliedCompareFilters));
  const loadComparisonOptions = useMemo(createComparisonOptionsLoader, [pitchers, coverageRevision]);
  const compareOptions = useComparisonOptions(
    activeView === "compare" ? resolvableComparePitcher()?.pitcher : undefined, emptyPitchOptions, loadComparisonOptions,
  );
  const otherOptions = useComparisonOptions(
    activeView === "compare" ? secondPitcher?.pitcher : undefined, emptyPitchOptions, loadComparisonOptions,
  );
  const presetYears = useMemo(() => availableSeasons(compareOptions.game_dates)
    .filter(year => !secondPitcher || otherOptions.seasons.map(String).includes(year)),
    [compareOptions, secondPitcher, otherOptions]);
  const selectedPresetYear = presetYears.includes(presetSeason) ? presetSeason : presetYears[0];

  function matchesPitcherInput(
    pitcher: CachedPitcher,
    pitcherId: string | undefined,
    pitcherName: string | undefined,
  ) {
    const normalizedPitcherId = pitcherId?.trim();
    return normalizedPitcherId
      ? String(pitcher.pitcher) === normalizedPitcherId
      : exactPitcherMatch(pitcher, pitcherName ?? "");
  }

  function selectedPitcherForFilters(
    pitcherFilters: Pick<PitchFilters, "pitcher_id" | "pitcher_name">,
  ) {
    return pitchers.find((pitcher) =>
      matchesPitcherInput(pitcher, pitcherFilters.pitcher_id, pitcherFilters.pitcher_name),
    );
  }

  function selectedExplorerPitcher() {
    return selectedPitcherForFilters(filters);
  }

  function resolvableExplorerPitcher() {
    return selectedExplorerPitcher() ?? (!filters.pitcher_id ? bestPitcherNameMatch(filters.pitcher_name ?? "") : null);
  }

  function selectedComparePitcher() {
    return pitchers.find((pitcher) =>
      matchesPitcherInput(
        pitcher,
        compareFilters.pitcher_id,
        compareFilters.pitcher_name,
      ),
    );
  }

  function compareDateRangePitcher() {
    return resolvableComparePitcher();
  }

  function resolvableComparePitcher() {
    return selectedComparePitcher() ?? (!compareFilters.pitcher_id ? bestPitcherNameMatch(compareFilters.pitcher_name) : null);
  }

  function selectedProfilePitcher() {
    return pitchers.find((pitcher) =>
      matchesPitcherInput(
        pitcher,
        profilePitcherId,
        profilePitcherName,
      ),
    );
  }

  function resolvableProfilePitcher() {
    return selectedProfilePitcher() ?? (!profilePitcherId ? bestPitcherNameMatch(profilePitcherName) : null);
  }

  function profileSeasonOptions(pitcher = resolvableProfilePitcher()) {
    if (!pitcher) return [];
    if (pitcher.seasons?.length) return pitcher.seasons.map(String);
    const firstYear = dateFromIso(pitcher.first_game_date).getFullYear();
    const lastYear = dateFromIso(pitcher.last_game_date).getFullYear();
    if (Number.isNaN(firstYear) || Number.isNaN(lastYear)) return [];

    return Array.from(
      { length: lastYear - firstYear + 1 },
      (_unused, index) => String(lastYear - index),
    );
  }

  function latestProfileSeason(pitcher = resolvableProfilePitcher()) {
    return profileSeasonOptions(pitcher)[0] ?? "";
  }

  function buildNoResultsDiagnostics(
    searchFilters: PitchFilters,
    options: PitchFilterOptions,
    pitcher: CachedPitcher | undefined,
  ): NoResultsDiagnostic[] {
    const diagnostics: NoResultsDiagnostic[] = [];

    diagnostics.push({
      label: "Pitcher found",
      status: pitcher ? "ok" : "fail",
      detail: pitcher
        ? formatPersonName(pitcher.player_name)
        : "Relay could not match this to a cached pitcher.",
    });

    if (pitcher && (searchFilters.single_game || searchFilters.start_date || searchFilters.end_date || searchFilters.season)) {
      const availableDates = options.game_dates.map((game) => game.game_date).filter(Boolean);
      const hasDateMatch = searchFilters.single_game
        ? availableDates.includes(searchFilters.single_game)
        : availableDates.some((gameDate) =>
            isDateWithinRange(gameDate, searchFilters.start_date, searchFilters.end_date),
          );
      diagnostics.push({
        label: "Date range available",
        status: hasDateMatch ? "ok" : "fail",
        detail: hasDateMatch
          ? "Cached data overlaps the requested date scope."
          : "No cached games matched that date scope with the other filters.",
      });
    }

    const requestedPitchTypes = splitPitchTypes(searchFilters.pitch_type);
    const requestedGroupTypes = searchFilters.pitch_type_group
      ? pitchTypeGroups[searchFilters.pitch_type_group] ?? []
      : [];
    const pitchTypesToCheck = requestedPitchTypes.length ? requestedPitchTypes : requestedGroupTypes;
    if (pitchTypesToCheck.length > 0) {
      const missingPitchTypes = pitchTypesToCheck.filter((pitchType) => !options.pitch_types.includes(pitchType));
      diagnostics.push({
        label: "Pitch type exists",
        status: missingPitchTypes.length < pitchTypesToCheck.length ? "ok" : "fail",
        detail:
          missingPitchTypes.length < pitchTypesToCheck.length
            ? "This pitcher has matching pitch types in the cached data."
            : `${missingPitchTypes.map(formatPitchTypeWithCode).join(", ")} did not appear with the other filters.`,
      });
    }

    if (searchFilters.batter_hand) {
      const hasBatterSide = options.batter_hands.includes(searchFilters.batter_hand);
      diagnostics.push({
        label: "Batter side has pitches",
        status: hasBatterSide ? "ok" : "fail",
        detail: hasBatterSide
          ? `There are cached pitches vs ${searchFilters.batter_hand === "L" ? "left-handed" : "right-handed"} hitters.`
          : `No cached pitches matched vs ${searchFilters.batter_hand === "L" ? "left-handed" : "right-handed"} hitters with the other filters.`,
      });
    }

    const minVelocity = searchFilters.min_velocity ? Number(searchFilters.min_velocity) : null;
    const maxVelocity = searchFilters.max_velocity ? Number(searchFilters.max_velocity) : null;
    if (
      (minVelocity !== null && !Number.isNaN(minVelocity)) ||
      (maxVelocity !== null && !Number.isNaN(maxVelocity))
    ) {
      const availableMin = options.velocity.min;
      const availableMax = options.velocity.max;
      const tooHigh = minVelocity !== null && availableMax !== null && minVelocity > availableMax;
      const tooLow = maxVelocity !== null && availableMin !== null && maxVelocity < availableMin;
      diagnostics.push({
        label: "Velocity filter",
        status: tooHigh || tooLow ? "warning" : "ok",
        detail:
          tooHigh || tooLow
            ? `Requested velocity is outside the available range (${formatNumber(availableMin)}-${formatNumber(availableMax)} mph).`
            : `Available velocity range is ${formatNumber(availableMin)}-${formatNumber(availableMax)} mph before the velocity filter.`,
      });
    }

    if (diagnostics.length === 1 && pitcher) {
      diagnostics.push({
        label: "Likely cause",
        status: "unknown",
        detail: "The combination of filters may be too narrow. Try removing one condition at a time.",
      });
    }

    return diagnostics;
  }

  function buildNoResultsSuggestions(
    searchFilters: PitchFilters,
    scopedOptions: PitchFilterOptions,
    pitcher: CachedPitcher | undefined,
  ): NoResultsSuggestion[] {
    if (!pitcher) return [];

    const suggestions: NoResultsSuggestion[] = [];
    const addSuggestion = (
      id: string,
      label: string,
      detail: string,
      actionLabel: string,
      filters: PitchFilters,
    ) => {
      if (suggestions.some((suggestion) => suggestion.id === id)) return;
      suggestions.push({ id, label, detail, actionLabel, filters });
    };
    const baseFilters: PitchFilters = {
      ...searchFilters,
      pitcher_id: String(pitcher.pitcher),
      pitcher_name: formatPersonName(pitcher.player_name),
    };
    const availablePitchTypes = scopedOptions.pitch_types.filter(Boolean);
    const availableSeasons = Array.from(
      new Set(
        scopedOptions.game_dates
          .map((game) => dateFromIso(game.game_date).getFullYear())
          .filter((season) => !Number.isNaN(season)),
      ),
    ).sort((a, b) => b - a);

    if (searchFilters.season && availableSeasons.length > 0 && !availableSeasons.includes(Number(searchFilters.season))) {
      const season = String(availableSeasons[0]);
      addSuggestion(
        `season-${season}`,
        `Use ${season}`,
        `${formatPersonName(pitcher.player_name)} has cached pitches in ${season}.`,
        `Search ${season}`,
        {
          ...baseFilters,
          season,
          single_game: "",
          game_pk: "",
          start_date: "",
          end_date: "",
        },
      );
    }

    const requestedPitchTypes = splitPitchTypes(searchFilters.pitch_type);
    const requestedGroupTypes = searchFilters.pitch_type_group
      ? pitchTypeGroups[searchFilters.pitch_type_group] ?? []
      : [];
    const missingPitchTypes = (requestedPitchTypes.length ? requestedPitchTypes : requestedGroupTypes).filter(
      (pitchType) => !availablePitchTypes.includes(pitchType),
    );
    if (missingPitchTypes.length > 0 && availablePitchTypes.length > 0) {
      availablePitchTypes.slice(0, 3).forEach((pitchType) => {
        addSuggestion(
          `pitch-${pitchType}`,
          `Try ${formatPitchType(pitchType)}`,
          `${formatPersonName(pitcher.player_name)} has ${formatPitchTypeWithCode(pitchType)} in the cached data.`,
          "Search this pitch",
          {
            ...baseFilters,
            pitch_type: pitchType,
            pitch_type_group: "",
          },
        );
      });
    }

    if (searchFilters.game_pk || searchFilters.single_game || searchFilters.start_date || searchFilters.end_date) {
      addSuggestion(
        "clear-date",
        "Broaden the dates",
        "The selected game or date range may be eliminating the matching pitches.",
        "Clear date filters",
        {
          ...baseFilters,
          single_game: "",
          game_pk: "",
          start_date: "",
          end_date: "",
        },
      );
    }

    if (searchFilters.pitch_type || searchFilters.pitch_type_group) {
      addSuggestion(
        "clear-pitch",
        "Show all pitch types",
        "Keep the pitcher and time window, but remove the pitch-type restriction.",
        "Clear pitch filter",
        {
          ...baseFilters,
          pitch_type: "",
          pitch_type_group: "",
        },
      );
    }

    if (searchFilters.batter_hand) {
      addSuggestion(
        "clear-batter-side",
        "Use both batter sides",
        "The handedness split may be too narrow with the other filters.",
        "Clear batter side",
        {
          ...baseFilters,
          batter_hand: "",
        },
      );
    }

    if (searchFilters.min_velocity || searchFilters.max_velocity) {
      addSuggestion(
        "clear-velocity",
        "Remove velocity limits",
        "Velocity cutoffs can hide otherwise valid pitches.",
        "Clear velocity",
        {
          ...baseFilters,
          min_velocity: "",
          max_velocity: "",
        },
      );
    }

    if (searchFilters.count || searchFilters.count_group || searchFilters.balls || searchFilters.strikes || searchFilters.location_filter) {
      addSuggestion(
        "clear-count-location",
        "Broaden count and location",
        "Count and zone filters are often the fastest way to over-narrow a search.",
        "Clear count/location",
        {
          ...baseFilters,
          count: "",
          count_group: "",
          balls: "",
          strikes: "",
          location_filter: "",
        },
      );
    }

    if (searchFilters.description || searchFilters.events || searchFilters.base_state) {
      addSuggestion(
        "clear-outcomes",
        "Remove outcome context",
        "Pitch result, plate appearance result, and base-state filters can leave very small samples.",
        "Clear outcomes",
        {
          ...baseFilters,
          description: "",
          events: "",
          base_state: "",
        },
      );
    }

    return suggestions.slice(0, 5);
  }

  function bestPitcherNameMatch(pitcherName: string) {
    return resolvePitcher(pitchers, pitcherName);
  }

  function completePitcherName<T extends Pick<PitchFilters, "pitcher_id" | "pitcher_name">>(
    currentFilters: T,
  ) {
    const match =
      selectedPitcherForFilters(currentFilters) ??
      (!currentFilters.pitcher_id ? bestPitcherNameMatch(currentFilters.pitcher_name ?? "") : null);
    return match
      ? {
          ...currentFilters,
          pitcher_id: String(match.pitcher),
          pitcher_name: formatPersonName(match.player_name),
        }
      : currentFilters;
  }

  function pitcherIdQueryFilters<T extends Pick<PitchFilters, "pitcher_id" | "pitcher_name">>(
    currentFilters: T,
  ) {
    const match = selectedPitcherForFilters(currentFilters);
    return match
      ? {
          ...currentFilters,
          pitcher_id: String(match.pitcher),
          pitcher_name: "",
        }
      : currentFilters;
  }

  function datasetFreshness() {
    if (pitchers.length === 0) return null;
    const totalPitches = pitchers.reduce((sum, pitcher) => sum + pitcher.pitch_count, 0);
    const firstDate = pitchers
      .map((pitcher) => pitcher.first_game_date)
      .sort()[0];
    const lastDate = pitchers
      .map((pitcher) => pitcher.last_game_date)
      .sort()
      .at(-1);

    return `${countLabel(pitchers.length, "pitcher")} | ${countLabel(totalPitches, "pitch")} | ${firstDate} to ${lastDate}`;
  }

  function demoDataSummary() {
    const pitcherCount = cacheMetadata?.pitcher_count ?? pitchers.length;
    if (pitcherCount === 0) return null;
    const seasons = cacheMetadata?.seasons ?? [];
    const seasonRange = seasons.length
      ? `${seasons[0]}${seasons.length > 1 ? `-${seasons.at(-1)}` : ""}`
      : null;
    return seasonRange
      ? `${countLabel(pitcherCount, "pitcher")} | ${seasonRange}`
      : countLabel(pitcherCount, "pitcher");
  }

  function presetFilters(preset: ComparePreset, year = selectedPresetYear) {
    if (!year) return null;
    if (secondPitcher) {
      return compareFiltersWithSeasonYears(compareFilters, Number(year), Number(year),
        compareOptions.game_dates, otherOptions.game_dates);
    }
    return compareFiltersWithPreset(compareFilters, preset, compareOptions.game_dates, year);
  }

  function hasComparePresetRange(preset: ComparePreset) {
    return Boolean(presetFilters(preset));
  }

  function setComparePreset(preset: ComparePreset, year = selectedPresetYear) {
    const next = presetFilters(preset, year);
    if (!next) return;
    setCompareFilters(next);
    setCompareError(null);
  }

  function selectComparePresetSeason(year: string) {
    setPresetSeason(year);
    if (secondPitcher) setComparePreset("previous_current_season", year);
  }

  function parserSuffix(parser?: string) {
    if (parser === "cloudflare") return " | Cloudflare model";
    if (parser === "ollama") return " | Local model";
    if (parser === "rule_based") return " | Built-in parser";
    return "";
  }

  function skillNameLabel(skill: RelaySkillCall["skill"]) {
    if (skill === "search_pitches") return "Pitch Search";
    if (skill === "get_pitch_heatmap") return "Heatmap";
    if (skill === "compare_pitcher_periods") return "Compare";
    if (skill === "summarize_arsenal") return "Arsenal Summary";
    if (skill === "open_pitcher_profile") return "Pitcher Profile";
    return "Movement Summary";
  }

  function focusLabel(target: string) {
    const labels: Record<string, string> = {
      summary: "Summary",
      data_quality: "Data Quality",
      arsenal: "Arsenal Summary",
      heatmap: "Heatmap",
      strike_zone: "Strike Zone",
      movement: "Movement Chart",
      movement_diff: "Movement Comparison",
      location_delta: "Location Share Delta",
      table: "Pitch Table",
      comparison_table: "Pitch Type Changes Table",
      period_tables: "Period Tables",
      period_heatmaps: "Period Heatmaps",
      drilldown: "Drilldown",
      profile: "Pitcher Profile",
      trends: "Pitch Trends",
    };
    return labels[target] ?? target.replaceAll("_", " ");
  }

  function skillActionLabel(call: RelaySkillCall) {
    const focus = skillFocus(call.args);
    if (call.skill === "compare_pitcher_periods") {
      if (focus === "movement_diff" || focus === "movement") return "Compare Movement";
      if (focus === "location_delta") return "Compare Heatmap";
      if (focus === "heatmap" || focus === "period_heatmaps") return "Compare Heatmaps";
      if (focus === "comparison_table" || focus === "table") return "Compare Table";
      if (focus === "summary") return "Compare Summary";
      return "Apply & Compare";
    }

    if (call.skill === "open_pitcher_profile") return "Open Pitcher Profile";
    if (focus) return `Show ${focusLabel(focus)}`;
    if (call.skill === "get_pitch_heatmap") return "Show Heatmap";
    if (call.skill === "summarize_arsenal") return "Show Arsenal";
    if (call.skill === "summarize_movement") return "Show Movement";
    return "Apply & Search";
  }

  function skillArgLabel(name: string) {
    const labels: Record<string, string> = {
      b_pitcher_id: "Compare against",
      pitcher_name: "Pitcher",
      pitch_type: "Pitch Type",
      pitch_type_group: "Pitch Family",
      season: "Season",
      start_date: "From",
      end_date: "To",
      balls: "Balls",
      strikes: "Strikes",
      min_velocity: "Min Velo",
      max_velocity: "Max Velo",
      batter_hand: "Batter Side",
      description: "Pitch Result",
      events: "PA Result",
      base_state: "Base State",
      count_group: "Count Group",
      location_filter: "Pitch Location",
      mode: "Heatmap Mode",
      focus: "View",
      preset: "Preset",
      period_a_season: "Period 1 Season",
      period_b_season: "Period 2 Season",
      period_b_to_date: "Period 2 To Date",
    };
    return labels[name] ?? name.replaceAll("_", " ");
  }

  function skillArgDisplayValue(name: string, value: string | number | boolean | null | undefined) {
    if (value === null || value === undefined || value === "") return "-";
    const stringValue = String(value);
    if (name === "b_pitcher_id") {
      const match = pitchers.find(p => String(p.pitcher) === stringValue);
      return match ? formatPersonName(match.player_name) : stringValue;
    }
    if (name === "pitch_type") return formatPitchTypeWithCode(stringValue);
    if (name === "pitch_type_group") {
      const labels: Record<string, string> = {
        fastball: "Fastballs",
        breaking: "Breaking Balls",
        offspeed: "Offspeed",
      };
      return labels[stringValue] ?? stringValue;
    }
    if (name === "batter_hand") return stringValue === "L" ? "Left" : stringValue === "R" ? "Right" : stringValue;
    if (name === "description") return formatDescription(stringValue);
    if (name === "events") return formatEvent(stringValue);
    if (name === "base_state") {
      return stringValue === "bases_empty" ? "Bases Empty" : "Runners On";
    }
    if (name === "count_group") {
      const labels: Record<string, string> = {
        ahead: "Pitcher Ahead",
        behind: "Pitcher Behind",
        even: "Even Count",
        two_strikes: "Two Strikes",
        full_count: "Full Count",
      };
      return labels[stringValue] ?? stringValue;
    }
    if (name === "location_filter") {
      return stringValue === "zone" ? "In Zone" : "Out of Zone";
    }
    if (name === "mode") {
      return stringValue
        .split("_")
        .map((part) => part[0].toUpperCase() + part.slice(1))
        .join(" ");
    }
    if (name === "focus") return focusLabel(stringValue);
    if (name === "preset") {
      return stringValue
        .split("_")
        .map((part) => part[0].toUpperCase() + part.slice(1))
        .join(" ");
    }
    if (name === "period_b_to_date") return stringValue === "true" ? "Yes" : "No";
    return stringValue;
  }

  async function askRelay(question: string | StoredQuery) {
    const fromLibrary = typeof question !== "string";
    const query = (fromLibrary ? question.query : question).trim();
    if (!query || isParsingQuery) return;
    setAskQuery(query);
    setShowExamples(false);
    const navigationAtSubmit = navigationVersion.current;
    const focusOrigin = fromLibrary ? null : document.activeElement;

    setIsParsingQuery(true);
    setAskError(null);
    setAskNotice(null);
    try {
      // Older parses may have lost a date or resolved the wrong pitcher. Never restore consent from a saved parse.
      const parsedSkillCall = fromLibrary && question.version === 2 && question.args ? {
        skill: question.skill,
        args: question.args,
        warnings: question.warnings ?? [],
        parser: question.parser ?? "stored",
      } : await parseNaturalLanguageQuery(query, undefined, cloudflareEnabled && allowCloud);
      if (needsQueryClarification(parsedSkillCall)) return;
      setSkillCall(parsedSkillCall);
      if (navigationAtSubmit === navigationVersion.current) {
        await runQuestion(query, parsedSkillCall, fromLibrary, focusOrigin);
      } else {
        rememberRecentQuery(query, parsedSkillCall, "not_loaded");
        setAskNotice("Your question is ready. Open its result when you're ready.");
      }
    } catch (error) {
      setSkillCall(null);
      setAskError(error instanceof Error ? error.message : "Query parsing failed");
    } finally {
      setIsParsingQuery(false);
    }
  }

  function isExplorerSkill(skill: RelaySkillCall["skill"]) {
    return skill !== "compare_pitcher_periods" && skill !== "open_pitcher_profile";
  }

  function skillFocus(args: RelaySkillCall["args"]) {
    const focus = args.focus;
    return typeof focus === "string" && focus.trim() ? focus.trim() : "";
  }

  function storedQueryFromSkillCall(query: string, call: RelaySkillCall): StoredQuery {
    const view =
      call.skill === "compare_pitcher_periods"
        ? "compare"
        : call.skill === "open_pitcher_profile"
          ? "profile"
          : "explorer";
    return {
      id: crypto.randomUUID(),
      version: 2,
      query,
      skill: call.skill,
      args: call.args,
      warnings: call.warnings,
      parser: call.parser,
      target: skillFocus(call.args),
      view,
      created_at: new Date().toISOString(),
    };
  }

  function storeQueries(
    key: string,
    setter: React.Dispatch<React.SetStateAction<StoredQuery[]>>,
    query: StoredQuery,
  ) {
    setter((current) => {
      const next = [
        query,
        ...current.filter((storedQuery) => storedQuery.query.trim().toLowerCase() !== query.query.trim().toLowerCase()),
      ].slice(0, MAX_STORED_QUERIES);
      try {
        window.localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // Keep the question available during this session if storage is disabled.
      }
      return next;
    });
  }

  function needsQueryClarification(call: RelaySkillCall) {
    if (call.args.pitcher_name) return false;
    setSkillCall(null);
    setAskNotice(call.warnings.join(" ") || "Include one cached pitcher's full name.");
    return true;
  }

  function rememberRecentQuery(query: string, call: RelaySkillCall, outcome?: QueryOutcome) {
    storeQueries(
      RECENT_QUERIES_STORAGE_KEY,
      setRecentQueries,
      { ...storedQueryFromSkillCall(query, call), outcome },
    );
  }

  function saveCurrentQuery() {
    const query = askQuery.trim();
    if (!query || !skillCall) return;
    const outcome = recentQueries.find((item) => item.query === query)?.outcome;
    storeQueries(
      SAVED_QUERIES_STORAGE_KEY,
      setSavedQueries,
      { ...storedQueryFromSkillCall(query, skillCall), outcome },
    );
  }

  function removeSavedQuery(queryId: string) {
    setSavedQueries((current) => {
      const next = current.filter((query) => query.id !== queryId);
      try { window.localStorage.setItem(SAVED_QUERIES_STORAGE_KEY, JSON.stringify(next)); } catch { /* Session only. */ }
      return next;
    });
  }

  function triggerExplorerFocus(target: string) {
    setExplorerTab(explorerTabForTarget(target));
    setExplorerLocationPanel(explorerLocationPanelForTarget(target));
    setExplorerFocus(target ? { target, nonce: Date.now() } : null);
  }

  function selectExplorerTab(tab: ExplorerTab) {
    if (tab === explorerTab) return;
    setExplorerTab(tab);
    setExplorerLocationPanel(null);
    setExplorerFocus(null);
  }

  function triggerCompareFocus(target: string) {
    if (!target) return;
    const section = compareSectionForTarget(target);
    setComparePresentation(current => current.section === section ? current : { ...current, section });
    setCompareFocus({ target: section, nonce: Date.now() });
  }

  useEffect(() => {
    const pending = pendingAnswerFocus.current;
    if (!pending || activeView !== "home") return;
    pendingAnswerFocus.current = null;
    if (pending.navigation === navigationVersion.current && pending.origin === document.activeElement) {
      document.getElementById(`answer-heading-${pending.id}`)?.focus();
    }
  }, [activeView, homeAnswers]);

  function appendHomeAnswer(answer: Omit<HomeAnswer, "id" | "createdAt">, focusOrigin?: Element | null) {
    const id = crypto.randomUUID();
    if (focusOrigin && focusOrigin === document.activeElement) {
      pendingAnswerFocus.current = { id, origin: focusOrigin, navigation: navigationVersion.current };
    }
    setHomeAnswers(current => [{ ...answer, id, createdAt: Date.now() }, ...current]);
  }

  function removeHomeAnswer(answerId: string) {
    const index = homeAnswers.findIndex(answer => answer.id === answerId);
    const nextAnswer = homeAnswers[index + 1] ?? homeAnswers[index - 1];
    const nextFocus = nextAnswer ? `answer-heading-${nextAnswer.id}` : "ask-relay-question";
    document.getElementById(nextFocus)?.focus();
    homeMapRequests.current.get(answerId)?.abort();
    homeMapRequests.current.delete(answerId);
    clearHomeHeatmapRequest(answerId);
    setHomeAnswers((current) => current.filter((answer) => answer.id !== answerId));
    setCollapsedHomeAnswers((current) => {
      const next = { ...current };
      delete next[answerId];
      return next;
    });
  }

  function toggleHomeAnswer(answerId: string) {
    setCollapsedHomeAnswers((current) => ({
      ...current,
      [answerId]: !current[answerId],
    }));
  }

  function updateHomeAnswer(answerId: string, updater: (answer: HomeAnswer) => HomeAnswer) {
    setHomeAnswers((current) =>
      current.map((answer) => (answer.id === answerId ? updater(answer) : answer)),
    );
  }

  function clearHomeHeatmapRequest(id: string) {
    setHomeHeatmapRequests(current => {
      if (!current[id]) return current;
      const next = { ...current };
      delete next[id];
      return next;
    });
  }

  async function runHomeHeatmapRequest(id: string, mode: HeatmapMode, load: (signal: AbortSignal) => Promise<void>) {
    homeMapRequests.current.get(id)?.abort();
    const controller = new AbortController();
    homeMapRequests.current.set(id, controller);
    const { signal } = controller;
    setHomeHeatmapRequests(current => ({ ...current, [id]: { mode } }));
    try {
      await load(signal);
      if (!signal.aborted) clearHomeHeatmapRequest(id);
    } catch (error) {
      if (!signal.aborted) setHomeHeatmapRequests(current => ({
        ...current, [id]: { mode, error: error instanceof Error ? error.message : "Heatmap couldn't be loaded. Try again." },
      }));
    } finally {
      if (!signal.aborted) homeMapRequests.current.delete(id);
    }
  }

  async function updateHomeExplorerHeatmap(answer: HomeAnswer, mode: HeatmapMode) {
    const snapshot = answer.explorer;
    if (!snapshot) return;
    await runHomeHeatmapRequest(answer.id, mode, async signal => {
      const queryFilters = pitcherIdQueryFilters(snapshot.filters);
      const [heatmapResponse, quality] = await Promise.all([
        getPitchHeatmap(queryFilters, mode, signal),
        mode === "hard_contact" && !snapshot.dataQuality ? getPitchDataQuality(queryFilters, signal).catch(() => null) : snapshot.dataQuality,
      ]);
      if (signal.aborted) return;
      updateHomeAnswer(answer.id, (currentAnswer) =>
        currentAnswer.explorer
          ? {
              ...currentAnswer,
              explorer: {
                ...currentAnswer.explorer,
                heatmap: heatmapResponse,
                heatmapMode: mode,
                heatmapError: undefined,
                dataQuality: quality,
              },
            }
          : currentAnswer,
      );
    });
  }

  async function updateHomeCompareHeatmaps(answer: HomeAnswer, mode: HeatmapMode) {
    const snapshot = answer.compare;
    if (!snapshot) return;

    await runHomeHeatmapRequest(answer.id, mode, async signal => {
      const [periodA, periodB] = await Promise.all([
        getPitchHeatmap(comparePeriodPitchFilters(snapshot.filters, "a"), mode, signal),
        getPitchHeatmap(comparePeriodPitchFilters(snapshot.filters, "b"), mode, signal),
      ]);
      if (signal.aborted) return;
      updateHomeAnswer(answer.id, (currentAnswer) =>
        currentAnswer.compare
          ? {
              ...currentAnswer,
              compare: {
                ...currentAnswer.compare,
                heatmapA: periodA,
                heatmapB: periodB,
                heatmapMode: mode,
              },
            }
          : currentAnswer,
      );
    });
  }

  function resetExplorerResults() {
    pitchSearchRequest.current?.abort();
    arsenalPanel.reset();
    heatmapPanel.reset();
    setRequestedHeatmapMode(null);
    qualityPanel.reset();
    setResults([]);
    setResultCount(0);
    setTotalResultCount(0);
    setIsSearching(false);
    setHasCompletedPitchSearch(false);
    setSearchError(null);
    setFailedPitchSearch(null);
    setNoResultsDiagnostics([]);
    setNoResultsSuggestions([]);
  }

  async function findSearchRecovery(queryFilters: PitchFilters, pitcher: CachedPitcher, signal: AbortSignal) {
    const [filtered, scoped] = await Promise.allSettled([
      getPitchFilterOptions(queryFilters, signal),
      getPitchFilterOptions({ pitcher_id: String(pitcher.pitcher), team: queryFilters.team }, signal),
    ]);
    return {
      diagnostics: filtered.status === "fulfilled" ? buildNoResultsDiagnostics(queryFilters, filtered.value, pitcher) : [],
      suggestions: scoped.status === "fulfilled" ? buildNoResultsSuggestions(queryFilters, scoped.value, pitcher) : [],
    };
  }

  async function loadHomePitchAnswer(searchFilters: PitchFilters, mode: HeatmapMode, target: string): Promise<ExplorerAnswerSnapshot | null> {
    const filters = completePitcherName(searchFilters);
    const pitcher = selectedPitcherForFilters(filters);
    if (!pitcher) {
      setAskNotice("Choose a cached pitcher before searching.");
      return null;
    }
    homePitchSearchRequest.current?.abort();
    const { signal } = homePitchSearchRequest.current = new AbortController();
    const queryFilters = pitcherIdQueryFilters(filters);
    try {
      const response = await searchPitches(queryFilters, signal);
      if (signal.aborted) return null;
      const answer: ExplorerAnswerSnapshot = {
        filters, results: response.results, resultCount: response.count, totalResultCount: response.total_count,
        heatmap: null, heatmapMode: mode, dataQuality: null, noResultsDiagnostics: [], noResultsSuggestions: [],
      };
      if (response.total_count === 0) {
        const { diagnostics, suggestions } = await findSearchRecovery(queryFilters, pitcher, signal);
        answer.noResultsDiagnostics = diagnostics;
        answer.noResultsSuggestions = suggestions;
      } else {
        const showQuality = target === "data_quality" || target === "movement" || target === "table" || (target === "heatmap" && mode === "hard_contact");
        const [map, quality] = await Promise.allSettled([
          target === "heatmap" ? getPitchHeatmap(queryFilters, mode, signal) : null,
          showQuality ? getPitchDataQuality(queryFilters, signal) : null,
        ]);
        if (map.status === "fulfilled") answer.heatmap = map.value;
        else answer.heatmapError = map.reason instanceof Error ? map.reason.message : "Heatmap couldn't be loaded.";
        if (quality.status === "fulfilled") answer.dataQuality = quality.value;
        else if (target === "data_quality") answer.dataQualityError = quality.reason instanceof Error ? quality.reason.message : "Data quality couldn't be loaded.";
      }
      return signal.aborted ? null : answer;
    } catch (error) {
      if (!signal.aborted) setAskNotice(error instanceof Error ? error.message : "Pitches couldn't be loaded.");
      return null;
    }
  }

  async function runPitchSearch(searchFilters: PitchFilters, mode: HeatmapMode, { newScope = false } = {}): Promise<number | null> {
    const completedFilters = completePitcherName(searchFilters);
    const pitcher = selectedPitcherForFilters(completedFilters);
    if (!pitcher) {
      setSearchError("Choose a cached pitcher before searching.");
      setFailedPitchSearch(null);
      return null;
    }

    const preserveResult = !newScope && hasCompletedPitchSearch && appliedPitchFilters !== null;
    if (!preserveResult) {
      resetExplorerResults();
      setAppliedPitchFilters(completedFilters);
      setHeatmapMode(mode);
    }
    pitchSearchRequest.current?.abort();
    const controller = new AbortController();
    pitchSearchRequest.current = controller;
    const { signal } = controller;
    const queryFilters = pitcherIdQueryFilters(completedFilters);
    setFilters(completedFilters);
    setIsSearching(true);
    setSearchError(null);
    setFailedPitchSearch(null);

    const loadPanels = () => {
      void heatmapPanel.load(queryFilters, mode);
      void qualityPanel.load(queryFilters);
      void arsenalPanel.load(queryFilters);
    };
    // For reruns, keep the current panels until the main search accepts the new scope.
    if (!preserveResult) loadPanels();

    try {
      const response = await searchPitches(queryFilters, signal);
      if (signal.aborted) return null;
      setAppliedPitchFilters(completedFilters);
      setHeatmapMode(mode);
      setRequestedHeatmapMode(null);
      setResults(response.results);
      setResultCount(response.count);
      setTotalResultCount(response.total_count);
      setHasCompletedPitchSearch(true);
      setNoResultsDiagnostics([]);
      setNoResultsSuggestions([]);
      if (preserveResult) loadPanels();
      if (response.total_count === 0) {
        const { diagnostics, suggestions } = await findSearchRecovery(queryFilters, pitcher, signal);
        if (signal.aborted) return null;
        setNoResultsDiagnostics(diagnostics);
        setNoResultsSuggestions(suggestions);
      }
      return response.total_count;
    } catch (error) {
      if (!signal.aborted) {
        if (!preserveResult) {
          arsenalPanel.reset();
          heatmapPanel.reset();
          qualityPanel.reset();
        }
        setSearchError(error instanceof Error ? error.message : "Search failed");
        setFailedPitchSearch({ filters: completedFilters, mode });
      }
      return null;
    } finally {
      if (!signal.aborted) setIsSearching(false);
    }
  }

  function applyNoResultsSuggestion(suggestion: NoResultsSuggestion) {
    setAppliedQuestion(null);
    void runPitchSearch(suggestion.filters, heatmapMode);
  }

  function changeResearchBookmarks(items: ResearchBookmark[], notice: string) {
    try {
      writeResearchBookmarks(items);
      setResearchBookmarks(items.slice(0, 20));
      setBookmarkNotice(notice);
    } catch {
      setBookmarkNotice("This browser could not save the bookmark.");
    }
  }

  function researchBookmarkAction(title: string, detail: string) {
    const path = researchUrl(activeView).split("#")[0];
    const saved = researchBookmarks.some(item => item.path === path);
    return { saved, notice: bookmarkNotice, toggle: () => {
      const rest = researchBookmarks.filter(item => item.path !== path);
      changeResearchBookmarks(saved ? rest : [{ path, title, detail }, ...rest], saved ? "Bookmark removed." : "Research view bookmarked.");
    } };
  }

  function compareInputError(searchFilters: CompareFilters) {
    if (searchFilters.b_pitcher_id && !pitchers.some(p => String(p.pitcher) === searchFilters.b_pitcher_id)) {
      return "Choose a cached second pitcher.";
    }
    if (!selectedPitcherForFilters(searchFilters)) return "Choose a cached pitcher before comparing.";
    if (!searchFilters.a_start || !searchFilters.a_end || !searchFilters.b_start || !searchFilters.b_end) {
      return "Choose start and end dates for both periods.";
    }
    if (searchFilters.a_start > searchFilters.a_end || searchFilters.b_start > searchFilters.b_end) {
      return "Start dates must be on or before end dates.";
    }
    return null;
  }

  async function loadHomeCompareAnswer(filters: CompareFilters, target: string): Promise<CompareAnswerSnapshot | null> {
    const validationError = compareInputError(filters);
    if (validationError) {
      setAskNotice(validationError);
      return null;
    }
    const section = compareSectionForTarget(target);
    const includeHeatmaps = section === "location_delta" || section === "period_heatmaps";
    homeCompareSearchRequest.current?.abort();
    const { signal } = homeCompareSearchRequest.current = new AbortController();
    try {
      const comparison = await comparePitcher(pitcherIdQueryFilters(filters), "all", includeHeatmaps, signal);
      if (signal.aborted) return null;
      return {
        filters,
        comparison,
        heatmapA: comparison.chart_data?.heatmaps.period_a ?? null,
        heatmapB: comparison.chart_data?.heatmaps.period_b ?? null,
        heatmapMode: "all",
        visiblePitchTypes: collectPitchTypes(comparison),
      };
    } catch (error) {
      if (!signal.aborted) setAskNotice(error instanceof Error ? error.message : "Comparison couldn't be loaded.");
      return null;
    }
  }

  async function runCompareSearch(searchFilters: CompareFilters, mode = compareHeatmapMode, presentation = defaultComparePresentation): Promise<CompareAnswerSnapshot | null> {
    searchFilters = completePitcherName(searchFilters);
    setFailedCompareSearch(null);
    const validationError = compareInputError(searchFilters);
    if (validationError) {
      setCompareError(validationError);
      return null;
    }

    compareSearchRequest.current?.abort();
    const controller = new AbortController();
    compareSearchRequest.current = controller;
    const requestId = ++compareSearchRequestId.current;
    setCompareFilters(searchFilters);
    setPresetSeason(searchFilters.b_end.slice(0, 4));

    setIsComparing(true);
    setCompareError(null);

    try {
      const queryFilters = pitcherIdQueryFilters(searchFilters);
      const response = await comparePitcher(queryFilters, mode, true, controller.signal);
      if (requestId !== compareSearchRequestId.current) return null;
      const nextPitchTypes = collectPitchTypes(response);
      const displayed = presentation.pitchTypes === null ? nextPitchTypes : nextPitchTypes.filter(type => presentation.pitchTypes?.includes(type));
      const hasBoth = Boolean(response.period_a.metrics.pitch_count && response.period_b.metrics.pitch_count);
      const needsVisiblePitch = ["movement", "comparison_table", "period_tables"].includes(presentation.section);
      const section = !hasBoth || (!displayed.length && needsVisiblePitch) ? "summary" : presentation.section;
      const heatmapA = response.chart_data?.heatmaps?.period_a ?? null;
      const heatmapB = response.chart_data?.heatmaps?.period_b ?? null;
      compareMapRequest.current?.abort();
      setIsCompareHeatmapLoading(false);
      setCompareHeatmapError(null);
      setRequestedCompareHeatmapMode(null);
      resetDrilldown();
      setAppliedCompareFilters(searchFilters);
      setCompareHeatmapMode(mode);
      setComparePresentation({ section, pitchTypes: displayed.length === nextPitchTypes.length ? null : [...displayed].sort() });
      setCompareFocus(section === "summary" ? null : { target: section, nonce: Date.now() });
      setComparison(response);
      setCompareHeatmapA(heatmapA);
      setCompareHeatmapB(heatmapB);
      setAskNotice(null);
      return {
        filters: queryFilters,
        comparison: response,
        heatmapA,
        heatmapB,
        heatmapMode: mode,
        visiblePitchTypes: displayed,
      };
    } catch (error) {
      if (requestId !== compareSearchRequestId.current) return null;
      setFailedCompareSearch({ filters: searchFilters, mode, presentation });
      setCompareError(error instanceof TypeError ? "The comparison returned an unreadable result." : error instanceof Error ? error.message : "Comparison failed");
      return null;
    } finally {
      if (requestId === compareSearchRequestId.current) setIsComparing(false);
    }
  }

  async function applyParsedSkillCall(
    queryText: string,
    call: RelaySkillCall,
    options: { openFullPage?: boolean; focusOrigin?: Element | null } = {},
  ): Promise<QueryOutcome | undefined> {
    setAskNotice(null);
    setAskError(null);
    const focus = skillFocus(call.args);
    const answerOrigin = options.focusOrigin?.closest(".ask-relay-panel") ? options.focusOrigin : null;

    if (call.skill === "open_pitcher_profile") {
      const opened = openPitcherProfileFromContext({
        pitcherName: typeof call.args.pitcher_name === "string" ? call.args.pitcher_name : "",
        season: call.args.season ? String(call.args.season) : "",
        pitchType: call.args.pitch_type ? String(call.args.pitch_type) : "",
      });

      if (opened) {
        appendHomeAnswer({
          view: "profile",
          target: skillFocus(call.args) || "profile",
          query: queryText,
          profile: opened.profile,
        });
        return opened.loaded;
      }
      return "not_loaded";
    }

    if (call.skill === "compare_pitcher_periods") {
      const target = compareSectionForTarget(focus);
      const shouldFocusAnswer = Boolean(focus) && !options.openFullPage && target !== "comparison_table" && target !== "period_tables";
      navigateToView(shouldFocusAnswer ? "home" : "compare");
      const scopedFilters = completePitcherName({
        ...initialCompareFilters,
        ...skillArgsToCompareFilters(call.args),
      });
      if (!shouldFocusAnswer) {
        setAppliedQuestion({ view: "compare", query: queryText });
        invalidateComparison();
        setAppliedCompareFilters(null);
        setCompareFilters(scopedFilters);
      }
      const scopeId = compareSearchRequestId.current;
      const datasetSignal = cacheRequest.current?.signal;
      const stillCurrent = () => !datasetSignal?.aborted && (shouldFocusAnswer || scopeId === compareSearchRequestId.current);
      const finishComparison = async (filters: CompareFilters) => {
        if (!shouldFocusAnswer) setAppliedCompareFilters(filters);
        const snapshot = shouldFocusAnswer
          ? await loadHomeCompareAnswer(filters, focus)
          : await runCompareSearch(filters, "all", { ...defaultComparePresentation, section: target });
        const result = snapshot?.comparison;
        if (shouldFocusAnswer && snapshot) {
          appendHomeAnswer({ view: "compare", target: focus, query: queryText, compare: snapshot }, answerOrigin);
        }
        if (!result) return "not_loaded";
        if (!result.period_a.metrics.pitch_count || !result.period_b.metrics.pitch_count) return "no_matches";
      };
      const reportError = (message: string) => {
        if (!stillCurrent()) return;
        if (shouldFocusAnswer) setAskNotice(message);
        else setCompareError(message);
      };

      const preset = call.args.preset ? String(call.args.preset) : "";
      const periodASeason = Number(call.args.period_a_season);
      const periodBSeason = Number(call.args.period_b_season);
      const pitcher = selectedPitcherForFilters(scopedFilters);
      if (periodASeason && periodBSeason && pitcher) {
        try {
          const first = loadComparisonOptions(pitcher.pitcher, datasetSignal);
          const [options, other] = await Promise.all([
            first, scopedFilters.b_pitcher_id ? loadComparisonOptions(scopedFilters.b_pitcher_id, datasetSignal) : first,
          ]);
          if (!stillCurrent()) return "not_loaded";
          const seasonFilters = compareFiltersWithSeasonYears(
            scopedFilters,
            periodASeason,
            periodBSeason,
            options.game_dates,
            other.game_dates,
            preset === "previous_current_same_span" || Boolean(call.args.period_b_to_date),
          );
          if (seasonFilters) return await finishComparison(seasonFilters);
          reportError(periodASeason === periodBSeason
            ? `Both pitchers need cached games in ${periodASeason}. Choose another season.`
            : `Cached games are needed in both ${periodASeason} and ${periodBSeason}.`);
          return "no_matches";
        } catch (error) {
          reportError(
            error instanceof Error
              ? `Applied the compare scope, but could not load season dates: ${error.message}`
              : "Applied the compare scope, but could not load season dates.",
          );
        }
        return "not_loaded";
      }
      if (preset && pitcher) {
        try {
          const options = await loadComparisonOptions(pitcher.pitcher, datasetSignal);
          if (!stillCurrent()) return "not_loaded";
          const presetFilters = compareFiltersWithPreset(
            scopedFilters,
            preset as ComparePreset,
            options.game_dates,
            call.args.season ? String(call.args.season) : undefined,
          );
          if (presetFilters) return await finishComparison(presetFilters);
          reportError(
            `Applied the compare scope, but ${skillArgDisplayValue("preset", preset)} is not available for this cached pitcher.`,
          );
          return "needs_input";
        } catch (error) {
          reportError(
            error instanceof Error
              ? `Applied the compare scope, but could not load preset dates: ${error.message}`
              : "Applied the compare scope, but could not load preset dates.",
          );
        }
        return "not_loaded";
      }

      if (shouldFocusAnswer) {
        const message = preset ? "That preset needs cached game dates." : "Choose a cached pitcher and two date ranges to compare.";
        setAskNotice(message);
        return "needs_input";
      }
      setAskNotice(
        preset
          ? `Applied the compare scope. Use the ${skillArgDisplayValue("preset", preset)} preset to fill the periods.`
          : "Applied the compare scope. Choose the two periods to compare.",
      );
      triggerCompareFocus(focus);
      return "needs_input";
    }

    const explorerTarget = focus || (call.skill === "get_pitch_heatmap" ? "heatmap" : "");
    // The arsenal lives in Explorer and is computed over all matches, not the pitch sample.
    const shouldFocusAnswer = Boolean(explorerTarget) && explorerTarget !== "arsenal" && !options.openFullPage;
    const nextHeatmapMode = call.args.mode &&
      ["all", "whiffs", "hard_contact", "in_zone"].includes(String(call.args.mode))
        ? (String(call.args.mode) as HeatmapMode)
        : "all";
    const nextFilters: PitchFilters = {
      ...initialFilters,
      ...skillArgsToPitchFilters(call.args),
      pitcher_id: "",
    };

    if (shouldFocusAnswer) {
      navigateToView("home");
      const snapshot = await loadHomePitchAnswer(nextFilters, nextHeatmapMode, explorerTarget);
      if (!snapshot) return "not_loaded";
      appendHomeAnswer({ view: "explorer", target: explorerTarget, query: queryText, parser: call.parser, explorer: snapshot }, answerOrigin);
      if (snapshot.totalResultCount === 0) return "no_matches";
      if (snapshot.heatmapError || snapshot.dataQualityError) return "not_loaded";
      return;
    }

    navigateToView("explorer");
    setAppliedQuestion(null);
    setExplorerLocationPanel(explorerLocationPanelForTarget(explorerTarget));
    setExplorerTab(explorerTabForTarget(explorerTarget));
    const total = await runPitchSearch(nextFilters, nextHeatmapMode, { newScope: true });
    if (total === null) return "not_loaded";
    setAppliedQuestion({
      view: "explorer", query: queryText, parser: call.parser,
      fallback: call.parser === "rule_based" && call.warnings.length > 0,
    });
    triggerExplorerFocus(explorerTarget);
    if (total === 0) return "no_matches";
  }

  async function runQuestion(query: string, call: RelaySkillCall, openFullPage = false, focusOrigin?: Element | null) {
    const outcome = await applyParsedSkillCall(query, call, { openFullPage, focusOrigin });
    rememberRecentQuery(query, call, outcome);
  }

  async function applySkillCall() {
    if (!skillCall || isParsingQuery) return;
    setIsParsingQuery(true);
    try {
      await runQuestion(askQuery.trim(), skillCall, false, document.activeElement);
    } finally {
      setIsParsingQuery(false);
    }
  }

  function updateFilter(name: keyof PitchFilters, value: string) {
    if (name === "pitcher_name") {
      changeExplorerPitcher(value);
      return;
    }
    const [date, gameId = ""] = value.split("#");
    const [balls, strikes] = value.includes("-") ? value.split("-") : ["", ""];
    setFilters((currentFilters) => ({
      ...currentFilters,
      [name]: value,
      ...(name === "single_game" ? { single_game: date, game_pk: gameId, start_date: date, end_date: date } : {}),
      ...(name === "start_date" || name === "end_date" ? { single_game: "", game_pk: "" } : {}),
      ...(name === "season" && value ? { single_game: "", game_pk: "", start_date: "", end_date: "" } : {}),
      ...(name === "pitch_type" ? { pitch_type_group: "" } : {}),
      ...(name === "count"
        ? {
            count: balls && strikes ? value : "",
            balls, strikes,
            count_group: value.includes("-") ? "" : value,
          }
        : {}),
    }));
  }

  function changeExplorerPitcher(name: string, id = "") {
    setFilters(({ result_order, limit }) => ({
      ...initialFilters,
      result_order,
      limit,
      pitcher_name: name,
      pitcher_id: id,
    }));
  }

  function invalidateComparison() {
    ++compareSearchRequestId.current;
    compareSearchRequest.current?.abort();
    compareMapRequest.current?.abort();
    setIsCompareHeatmapLoading(false);
    resetDrilldown();
    setComparePresentation(defaultComparePresentation);
    setCompareFocus(null);
    setIsComparing(false);
    setComparison(null);
    setCompareError(null);
    setFailedCompareSearch(null);
    setCompareHeatmapA(null);
    setCompareHeatmapB(null);
    setCompareHeatmapError(null);
    setRequestedCompareHeatmapMode(null);
    setComparisonName("");
    setComparisonSaveNotice("");
  }

  function updateCompareFilter(name: keyof CompareFilters, value: string) {
    setCompareError(null);
    const [date, gameId = ""] = value.split("#");
    if (name === "pitcher_name" || name === "b_pitcher_id") setPresetSeason("");
    setCompareFilters((currentFilters) => ({
      ...currentFilters,
      [name]: value,
      ...(name === "b_pitcher_id" ? { b_game: "", b_game_pk: "", b_start: "", b_end: "" } : {}),
      ...(name === "pitcher_name"
        ? {
            pitcher_id: "",
            b_pitcher_id: "",
            pitch_type: "",
            batter_hand: "",
            a_game: "",
            a_game_pk: "",
            a_start: "",
            a_end: "",
            b_game: "",
            b_game_pk: "",
            b_start: "",
            b_end: "",
          }
        : {}),
      ...(name === "a_game" ? { a_game: date, a_game_pk: gameId, a_start: date, a_end: date } : {}),
      ...(name === "b_game" ? { b_game: date, b_game_pk: gameId, b_start: date, b_end: date } : {}),
      ...(name === "a_start" || name === "a_end" ? { a_game: "", a_game_pk: "" } : {}),
      ...(name === "b_start" || name === "b_end" ? { b_game: "", b_game_pk: "" } : {}),
    }));
  }

  function selectComparePitcher(pitcher: CachedPitcher) {
    setCompareError(null);
    setPresetSeason("");
    setCompareFilters((currentFilters) => ({
      ...currentFilters,
      pitcher_id: String(pitcher.pitcher),
      b_pitcher_id: "",
      pitcher_name: formatPersonName(pitcher.player_name),
      pitch_type: "",
      batter_hand: "",
      a_game: "",
      a_game_pk: "",
      a_start: "",
      a_end: "",
      b_game: "",
      b_game_pk: "",
      b_start: "",
      b_end: "",
    }));
  }

  function filterSelectOptions(name: keyof PitchFilters): {value: string; label: string}[] {
    if (name === "season") {
      return pitchOptions.seasons.map((season) => ({
        value: String(season),
        label: String(season),
      }));
    }
    if (name === "single_game") {
      return gameOptions(pitchOptions.game_dates, formatShortDate);
    }
    if (name === "pitch_type") {
      return pitchOptions.pitch_types.map((pitchType) => ({
        value: pitchType,
        label: formatPitchTypeWithCode(pitchType),
      }));
    }
    if (name === "count") {
      return [
        ...["ahead", "even", "behind", "two_strikes", "full_count"].map(value => ({
          value, label: filterDisplayValue("count_group", value, filters),
        })),
        ...[0, 1, 2, 3].map(n => ({ value: `${n}-`, label: countLabel(n, "ball") })),
        ...[0, 1, 2].map(n => ({ value: `-${n}`, label: countLabel(n, "strike") })),
        ...["0-0", "0-1", "0-2", "1-0", "1-1", "1-2", "2-0", "2-1", "2-2", "3-0", "3-1", "3-2"].map(
          count => ({ value: count, label: count })),
      ];
    }
    if (name === "batter_hand") {
      const batterHands = pitchOptions.batter_hands.length
        ? pitchOptions.batter_hands
        : ["L", "R"];
      return batterHands.map((hand) => ({
        value: hand,
        label: hand === "L" ? "Left" : hand === "R" ? "Right" : hand,
      }));
    }
    if (name === "base_state") {
      return [
        { value: "bases_empty", label: "Bases Empty" },
        { value: "runners_on", label: "Runners On" },
      ];
    }
    if (name === "location_filter") {
      return [
        { value: "zone", label: "In Zone" },
        { value: "out_of_zone", label: "Out of Zone" },
      ];
    }
    if (name === "result_order") {
      return [
        { value: "latest", label: "Latest Pitches" },
        { value: "oldest", label: "Oldest Pitches" },
        { value: "random", label: "Random Sample" },
      ];
    }
    if (name === "limit") {
      return ["100", "250", "500", "1000", "2500", "5000"].map((value) => ({
        value,
        label: value,
      }));
    }
    return [];
  }

  function isFilterDisabled(name: keyof PitchFilters) {
    if (name === "pitcher_name" || name === "result_order" || name === "limit") {
      return false;
    }
    return !selectedExplorerPitcher();
  }

  function datalistForFilter(name: keyof PitchFilters) {
    if (name === "description") return "pitch-descriptions";
    if (name === "events") return "pitch-events";
    return undefined;
  }

  function filterDisplayValue(name: keyof PitchFilters, value: string, scope: PitchFilters) {
    if (name === "team") return teamName(value, singlePitchSeason(scope));
    if (name === "batter_hand") {
      return value === "L" ? "Left" : value === "R" ? "Right" : value;
    }
    if (name === "base_state") {
      return value === "bases_empty" ? "Bases Empty" : "Runners On";
    }
    if (name === "count_group") {
      const labels: Record<string, string> = {
        ahead: "Pitcher Ahead",
        behind: "Pitcher Behind",
        even: "Even Count",
        two_strikes: "Two Strikes",
        full_count: "Full Count",
      };
      return labels[value] ?? value;
    }
    if (name === "location_filter") {
      return value === "zone" ? "In Zone" : "Out of Zone";
    }
    if (name === "description") return formatDescription(value);
    if (name === "events") return formatEvent(value);
    if (name === "single_game") return formatDate(value) + (scope.game_pk ? ` #${scope.game_pk}` : "");
    if (name === "pitcher_name") return formatPersonName(value);
    if (name === "pitch_type") return formatPitchTypeWithCode(value);
    if (name === "pitch_type_group") {
      const labels: Record<string, string> = {
        fastball: "Fastballs",
        breaking: "Breaking Balls",
        offspeed: "Offspeed",
      };
      return labels[value] ?? value;
    }
    if (name === "count") return value;
    if (name === "result_order") {
      return filterSelectOptions(name).find((option) => option.value === value)?.label ?? value;
    }
    return value;
  }

  function filterLabel(name: keyof PitchFilters) {
    if (name === "game_pk") return "Game ID";
    if (name === "balls") return "Balls";
    if (name === "strikes") return "Strikes";
    if (name === "team") return "Pitching team";
    if (name === "pitch_type_group") return "Pitch Family";
    if (name === "count_group") return "Count Group";
    return filterFields.find((field) => field.name === name)?.label ?? name;
  }

  function activePitchFilters(scope: PitchFilters) {
    return Object.entries(scope)
      .filter(
        (entry): entry is [keyof PitchFilters, string] => {
          const value = entry[1];
          if (typeof value !== "string") return false;
          return Boolean(value.trim()) &&
          value !== initialFilters[entry[0] as keyof PitchFilters] &&
          entry[0] !== "pitcher_id" &&
          !(entry[0] === "game_pk" && scope.single_game) &&
          !(scope.count && (entry[0] === "balls" || entry[0] === "strikes"));
        },
      )
      .map(([name, value]) => ({
        name,
        label: filterLabel(name),
        value: filterDisplayValue(name, value, scope),
      }));
  }

  function removePitchFilter(name: keyof PitchFilters) {
    updateFilter(name, String(initialFilters[name] ?? ""));
  }

  function clearPitchFilters() {
    setPendingRoute(current => current?.activeView === "explorer" ? null : current);
    resetExplorerResults();
    setFilters(initialFilters);
    setAppliedPitchFilters(null);
    setExplorerTab("overview");
    setExplorerLocationPanel(null);
    setExplorerFocus(null);
    setHeatmapMode("all");
    setAppliedQuestion(null);
  }

  function compareFieldLabel(name: keyof CompareFilters) {
    if (name === "b_pitcher_id") return "Second pitcher";
    if (name === "pitcher_name") return "Pitcher";
    if (name === "pitcher_id") return "Pitcher ID";
    if (name === "pitch_type") return "Pitch Types";
    if (name === "batter_hand") return "Batter Side";
    if (name === "a_game") return "Period 1 Game";
    if (name === "b_game") return "Period 2 Game";
    if (name === "a_game_pk") return "Period 1 Game ID";
    if (name === "b_game_pk") return "Period 2 Game ID";
    return compareFields.find((field) => field.name === name)?.label ?? name;
  }

  function activeCompareFilters() {
    return Object.entries(compareFilters)
      .filter(
        (entry): entry is [keyof CompareFilters, string] =>
          Boolean(entry[1]?.trim()) && entry[0] !== "pitcher_id" &&
          !(entry[0] === "a_game_pk" && compareFilters.a_game) &&
          !(entry[0] === "b_game_pk" && compareFilters.b_game),
      )
      .map(([name, value]) => ({
        name,
        label: compareFieldLabel(name),
        value:
          name === "b_pitcher_id" && secondPitcher ? formatPersonName(secondPitcher.player_name)
          : name === "batter_hand"
            ? value === "L"
              ? "Left"
              : value === "R"
                ? "Right"
                : value
            : name === "pitch_type"
              ? value
                  .split(",")
                  .map((pitchType) => formatPitchTypeWithCode(pitchType.trim()))
                  .join(", ")
            : name === "a_game" || name === "b_game"
              ? [formatDate(value), compareFilters[`${name}_pk`]].filter(Boolean).join(" #")
              : name === "a_start" || name === "a_end" || name === "b_start" || name === "b_end"
                ? formatDate(value)
              : value,
      }));
  }

  function removeCompareFilter(name: keyof CompareFilters) {
    updateCompareFilter(name, "");
  }

  function clearCompareFilters() {
    setPendingRoute(current => current?.activeView === "compare" ? null : current);
    setPresetSeason("");
    setCompareError(null);
    setCompareFilters(initialCompareFilters);
  }

  function discardCompareEdits() {
    if (!appliedCompareFilters) return;
    ++compareSearchRequestId.current;
    compareSearchRequest.current?.abort();
    setIsComparing(false);
    setFailedCompareSearch(null);
    setCompareFilters(appliedCompareFilters);
    setPresetSeason(appliedCompareFilters.b_end.slice(0, 4));
    setCompareError(null);
  }

  function updateProfilePitcher(value: string) {
    ++profileLoadRequestId.current;
    profileSummaryRequest.current?.abort();
    setIsProfileLoading(false);
    setProfilePitcherName(value);
    setProfilePitcherId("");
    setProfileSeason("");
    setProfilePitchType("");
    setProfileTotalPitchCount(0);
    setProfileSummary(null);
    setProfileSeasonSummaries({});
    setProfileLoadedSeasonCount(0);
    setProfileLoadingSeasonCount(0);
    setProfileError(null);
    setFailedProfileSeason(null);
  }

  function selectProfilePitcher(pitcher: CachedPitcher) {
    const season = latestProfileSeason(pitcher);
    setProfilePitcherId(String(pitcher.pitcher));
    setProfilePitcherName(formatPersonName(pitcher.player_name));
    setProfileSeason(season);
    setProfilePitchType("");
    setProfileTotalPitchCount(0);
    setProfileSummary(null);
    setProfileSeasonSummaries({});
    setProfileLoadedSeasonCount(0);
    setProfileLoadingSeasonCount(0);
    setProfileError(null);
    void loadPitcherProfileForPitcher(pitcher, season);
  }

  function completeProfilePitcher() {
    const match = resolvableProfilePitcher();
    if (!match) return null;

    setProfilePitcherId(String(match.pitcher));
    setProfilePitcherName(formatPersonName(match.player_name));
    setProfileSeason((currentSeason) =>
      profileSeasonOptions(match).includes(currentSeason) ? currentSeason : latestProfileSeason(match),
    );
    return match;
  }

  function resolveAndLoadProfilePitcher() {
    const pitcher = completeProfilePitcher();
    if (!pitcher) return;

    const pitcherId = String(pitcher.pitcher);
    const hasCachedProfile =
      profilePitcherId === pitcherId && Object.keys(profileSeasonSummaries).length > 0;

    if (!hasCachedProfile) {
      void loadPitcherProfileForPitcher(pitcher);
    }
  }

  async function updateProfileSeason(season: string, retry = false) {
    const nextSummary = profileSeasonSummaries[season] ?? null;
    const shouldKeepPitchType =
      Boolean(profilePitchType) &&
      Boolean(nextSummary?.arsenal.some((pitch) => pitch.pitch_type === profilePitchType));

    setProfileSeason(season);
    if (nextSummary && !shouldKeepPitchType) {
      setProfilePitchType("");
    }
    setProfileSummary(nextSummary);
    setProfileTotalPitchCount(nextSummary?.pitch_count ?? 0);
    setProfileError(null);
    setFailedProfileSeason(null);

    const pitcher = resolvableProfilePitcher();
    if (!pitcher) return;
    if (nextSummary) {
      ++profileLoadRequestId.current;
      profileSummaryRequest.current?.abort();
      setIsProfileLoading(false);
      setProfileLoadedSeasonCount(1);
      setProfileLoadingSeasonCount(0);
      return;
    }

    await fetchProfileSeason(pitcher, season, profilePitchType, !retry);
  }

  async function fetchProfileSeason(pitcher: CachedPitcher, season: string, requestedPitch: string, switchingSeason = false): Promise<QueryOutcome | undefined> {
    profileSummaryRequest.current?.abort();
    const controller = new AbortController();
    profileSummaryRequest.current = controller;
    const requestId = ++profileLoadRequestId.current;
    setIsProfileLoading(true);
    setProfileLoadingSeasonCount(1);
    setProfileLoadedSeasonCount(0);
    setProfileError(null);
    setFailedProfileSeason(null);

    try {
      const response = await getProfileSummary({
        pitcher_id: String(pitcher.pitcher),
        pitcher_name: "",
        season,
      }, controller.signal);
      if (profileLoadRequestId.current !== requestId) return "not_loaded";

      // A season switch may fall back to the new arsenal. A direct request must never change pitch silently.
      const match = splitPitchTypes(requestedPitch).find(code => response.arsenal.some(p => p.pitch_type === code));
      setProfilePitchType(match ?? (switchingSeason ? "" : requestedPitch));
      setProfileSeasonSummaries((current) => ({ ...current, [season]: response }));
      setProfileSummary(response);
      setProfileTotalPitchCount(response.pitch_count);
      setProfileLoadedSeasonCount(1);
      return response.pitch_count === 0 || (requestedPitch && !match) ? "no_matches" : undefined;
    } catch (error) {
      if (profileLoadRequestId.current !== requestId) return "not_loaded";
      setProfileError(error instanceof Error ? error.message : "Profile season failed to load");
      setFailedProfileSeason(season);
      return "not_loaded";
    } finally {
      if (profileLoadRequestId.current === requestId) {
        setIsProfileLoading(false);
        setProfileLoadingSeasonCount(0);
      }
    }
  }

  async function loadPitcherProfileForPitcher(
    pitcher: CachedPitcher,
    preferredSeason = profileSeason,
    requestedPitch = "",
  ): Promise<QueryOutcome | undefined> {
    const seasonOptions = profileSeasonOptions(pitcher);
    const activeSeason = preferredSeason || seasonOptions[0] || "";
    setProfilePitcherId(String(pitcher.pitcher));
    setProfilePitcherName(formatPersonName(pitcher.player_name));
    setProfileSeason(activeSeason);
    setFailedProfileSeason(null);
    setProfileTotalPitchCount(0);
    setProfileSummary(null);
    setProfileSeasonSummaries({});
    setProfileLoadedSeasonCount(0);
    if (!seasonOptions.includes(activeSeason)) {
      ++profileLoadRequestId.current;
      profileSummaryRequest.current?.abort();
      setIsProfileLoading(false);
      setProfileError(activeSeason
        ? `No cached games for ${formatPersonName(pitcher.player_name)} in ${activeSeason}. Choose another season.`
        : "Choose a season before loading a profile.");
      setProfileLoadingSeasonCount(0);
      return activeSeason ? "no_matches" : "needs_input";
    }

    return fetchProfileSeason(pitcher, activeSeason, requestedPitch);
  }

  function openProfileInExplorer() {
    const pitcher = completeProfilePitcher();
    if (!pitcher) {
      setProfileError("Choose a cached pitcher before opening Explorer.");
      return;
    }

    openPitchScopeInExplorer(pitcher, profileSeason, profilePitchType);
  }

  function openPitchScopeInExplorer(pitcher: CachedPitcher, season: string, pitchType = "", team = "") {
    const scope = {
      ...initialFilters,
      pitcher_id: String(pitcher.pitcher),
      pitcher_name: formatPersonName(pitcher.player_name),
      season,
      pitch_type: pitchType,
      team,
    };
    clearPitchFilters();
    navigateToView("explorer");
    void runPitchSearch(scope, "all", { newScope: true });
  }

  function openTeamSeason(scope: { team: string; season: string }) {
    setTeamScope(scope);
    navigateToView("teams");
  }

  function openProfileInCompare(pitchType: string, games: { date: string; gamePk: number | null }[]) {
    const pitcher = completeProfilePitcher();
    if (!pitcher) {
      setProfileError("Choose a cached pitcher before opening Compare.");
      return;
    }

    clearCompareFilters();
    invalidateComparison();
    setAppliedQuestion(null);
    const latest = games.at(-1);
    const previous = games.at(-2);
    const scope = {
      ...initialCompareFilters,
      pitcher_id: String(pitcher.pitcher),
      pitcher_name: formatPersonName(pitcher.player_name),
      pitch_type: pitchType,
      a_game: previous?.date ?? "", a_game_pk: String(previous?.gamePk ?? ""),
      a_start: previous?.date ?? "", a_end: previous?.date ?? "",
      b_game: latest?.date ?? "", b_game_pk: String(latest?.gamePk ?? ""),
      b_start: latest?.date ?? "", b_end: latest?.date ?? "",
    };
    setAppliedCompareFilters(previous && latest ? scope : null);
    setCompareFilters(scope);
    navigateToView("compare");
    if (previous && latest) void runCompareSearch(scope);
  }

  function openExplorerPitcherProfile() {
    const action = explorerProfileAction();
    if (!action) {
      setSearchError("Choose a cached pitcher before opening a profile.");
      return;
    }
    action.onOpen();
  }

  function profileAction(pitcher: CachedPitcher, season: string | undefined, pitchType: string) {
    const scope = {
      pitcherId: String(pitcher.pitcher),
      pitcherName: formatPersonName(pitcher.player_name),
      season: season || latestProfileSeason(pitcher),
      pitchType,
    };
    return {
      href: profileHref(scope),
      onOpen: () => openPitcherProfileFromContext({ pitcher, season: scope.season, pitchType, resetPresentation: true }),
    };
  }

  function explorerProfileAction() {
    const scope = appliedPitchFilters ?? filters;
    const pitcher = appliedPitchFilters ? selectedPitcherForFilters(scope) : resolvableExplorerPitcher();
    if (!pitcher) return null;
    const pitchTypes = splitPitchTypes(scope.pitch_type);
    return profileAction(pitcher, singlePitchSeason(scope), pitchTypes.length === 1 ? pitchTypes[0] : "");
  }

  function compareProfileAction(period?: "a" | "b") {
    const filters = period && appliedCompareFilters ? appliedCompareFilters : compareFilters;
    const followingSecond = period === "b" && resultSecondPitcher;
    const pitcher = followingSecond || (period ? resultFirstPitcher : resolvableComparePitcher());
    if (!pitcher) return null;
    const pitchType = filters.pitch_type && !filters.pitch_type.includes(",")
      ? filters.pitch_type
      : "";
    const date = period === "b" || (!period && !secondPitcher)
      ? filters.b_end || filters.a_end
      : filters.a_end;
    return profileAction(pitcher, date.slice(0, 4), pitchType);
  }

  function openComparePitcherProfile() {
    const action = compareProfileAction();
    if (action) action.onOpen();
    else setCompareError("Choose a cached pitcher before opening a profile.");
  }

  function openPitcherProfileFromContext({
    pitcher,
    pitcherName,
    season = "",
    pitchType = "",
    resetPresentation = false,
  }: {
    pitcher?: CachedPitcher | null;
    pitcherName?: string;
    season?: string;
    pitchType?: string;
    resetPresentation?: boolean;
  }) {
    const match = pitcher ?? (pitcherName ? bestPitcherNameMatch(pitcherName) : null);
    if (!match) {
      setAskNotice("Choose a cached pitcher before opening a profile.");
      navigateToView("profile");
      return null;
    }

    const activeSeason = season || latestProfileSeason(match);
    setProfilePitcherId(String(match.pitcher));
    setProfilePitcherName(formatPersonName(match.player_name));
    setProfileSeason(activeSeason);
    setProfilePitchType(pitchType);
    if (resetPresentation) {
      setProfileAnalysis("Shape");
      setProfileBucket("game");
    }
    setProfileTotalPitchCount(0);
    setProfileSummary(null);
    setProfileSeasonSummaries({});
    setProfileLoadedSeasonCount(0);
    setProfileLoadingSeasonCount(0);
    setProfileError(null);
    navigateToView("profile");
    return {
      profile: {
        pitcherId: String(match.pitcher),
        pitcherName: formatPersonName(match.player_name),
        season: activeSeason,
        pitchType,
      },
      loaded: loadPitcherProfileForPitcher(match, activeSeason, pitchType),
    };
  }

  function renderPitchFilterField(field: FilterField) {
    if (field.name === "pitcher_name") {
      return (
        <label className="filter-field" key={field.name}>
          <span>{field.label}</span>
          <PitcherCombobox
            formatDate={formatShortDate}
            formatPersonName={formatPersonName}
            id="explorer-pitcher-search"
            onBlur={() => {
              setFilters((currentFilters) => completePitcherName(currentFilters));
            }}
            onChange={(value) => updateFilter("pitcher_name", value)}
            onSelect={pitcher => changeExplorerPitcher(formatPersonName(pitcher.player_name), String(pitcher.pitcher))}
            pitchers={pitchers}
            value={filters.pitcher_name ?? ""}
          />
        </label>
      );
    }

    const selected = field.name === "single_game" ? gameValue(filters.single_game, filters.game_pk)
      : field.name === "count" ? countValue(filters)
      : field.name === "pitch_type" && filters.pitch_type_group ? filters.pitch_type_group
      : String(filters[field.name] ?? "");
    const options = field.type === "select" ? filterSelectOptions(field.name) : [];
    if (field.type === "select" && selected && !options.some(option => option.value === selected)) {
      const name = field.name === "pitch_type" && filters.pitch_type_group ? "pitch_type_group" : field.name;
      options.unshift({ value: selected, label: filterDisplayValue(name, name === "single_game" ? filters.single_game! : selected, filters) });
    }
    return (
      <label className="filter-field" key={field.name}>
        <span>{field.label}</span>
        {field.type === "select" ? (
          <select
            disabled={isFilterDisabled(field.name)}
            name={field.name}
            value={selected}
            onChange={(event) => updateFilter(field.name, event.target.value)}
          >
            <option value="">
              {isFilterDisabled(field.name)
                ? "Select a pitcher first"
                : "Any"}
            </option>
            {options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        ) : (
          <input
            list={datalistForFilter(field.name)}
            disabled={isFilterDisabled(field.name)}
            inputMode={field.type === "number" ? "numeric" : "text"}
            name={field.name}
            type={field.type}
            min={
              field.name === "end_date" ? filters.start_date || undefined
                : field.name === "max_velocity" ? filters.min_velocity || 0
                : field.name === "min_velocity" ? 0 : undefined
            }
            max={
              field.name === "start_date" ? filters.end_date || undefined
                : field.name === "min_velocity" ? filters.max_velocity || undefined : undefined
            }
            placeholder={
              field.name === "min_velocity" && pitchOptions.velocity.min !== null
                ? `>= ${pitchOptions.velocity.min.toFixed(1)}`
                : field.name === "max_velocity" && pitchOptions.velocity.max !== null
                  ? `<= ${pitchOptions.velocity.max.toFixed(1)}`
                  : undefined
            }
            step={
              field.name === "min_velocity" || field.name === "max_velocity"
                ? "0.1"
                : "1"
            }
            value={filters[field.name]}
            onChange={(event) => updateFilter(field.name, event.target.value)}
          />
        )}
      </label>
    );
  }

  function updatePitchSort(key: PitchSortKey) {
    setPitchSort((currentSort) => ({
      key,
      direction:
        currentSort.key === key && currentSort.direction === "asc" ? "desc" : "asc",
    }));
  }

  function renderSortableHeader(key: PitchSortKey, label: string) {
    const isActive = pitchSort.key === key;
    return (
      <th aria-sort={isActive ? (pitchSort.direction === "asc" ? "ascending" : "descending") : "none"}>
        <button
          aria-label={`Sort by ${label}`}
          className={isActive ? "table-sort-button is-active" : "table-sort-button"}
          onClick={() => updatePitchSort(key)}
          title={`Sort by ${label}`}
          type="button"
        >
          <span>{label}</span>
        </button>
      </th>
    );
  }

  function openIndexedPitcher(pitcher: CachedPitcher, view: "profile" | "explorer" | "compare") {
    if (view === "profile") { openPitcherProfileFromContext({ pitcher }); return; }
    if (view === "explorer") {
      openPitchScopeInExplorer(pitcher, latestProfileSeason(pitcher));
    } else {
      void applyParsedSkillCall(`Compare ${formatPersonName(pitcher.player_name)} seasons`, { skill: "compare_pitcher_periods", args: { pitcher_name: formatPersonName(pitcher.player_name), preset: "previous_current_season" }, warnings: [] }, { openFullPage: true });
    }
  }

  async function handleSearch(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAppliedQuestion(null);
    await runPitchSearch(filters, heatmapMode);
  }

  async function exportAllMatchingPitches() {
    if (!appliedPitchFilters) return;
    const exportFilters = pitcherIdQueryFilters(appliedPitchFilters);
    try {
      downloadBlob("relay-pitches.csv", await downloadPitchCsv(exportFilters));
    } catch (error) {
      setSearchError(error instanceof Error ? error.message : "Pitch export failed");
    }
  }

  async function updateHeatmapMode(mode: HeatmapMode) {
    if (!appliedPitchFilters) return;
    setRequestedHeatmapMode(mode);
    const result = await heatmapPanel.keepDataWhileLoading(pitcherIdQueryFilters(appliedPitchFilters), mode);
    if (!result) return;
    setHeatmapMode(result.mode);
    setRequestedHeatmapMode(null);
  }

  function comparePeriodPitchFilters(
    filters: CompareFilters,
    period: "a" | "b",
    pitchTypeOverride?: string,
  ): PitchFilters {
    const pitcher = selectedPitcherForFilters(filters);
    return {
      pitcher_id: period === "b" && filters.b_pitcher_id
        ? filters.b_pitcher_id : pitcher ? String(pitcher.pitcher) : filters.pitcher_id,
      pitcher_name: "",
      start_date: period === "a" ? filters.a_start : filters.b_start,
      end_date: period === "a" ? filters.a_end : filters.b_end,
      game_pk: period === "a" ? filters.a_game_pk : filters.b_game_pk,
      pitch_type: pitchTypeOverride ?? filters.pitch_type,
      batter_hand: filters.batter_hand,
      result_order: "latest",
      limit: "500",
    };
  }

  async function loadCompareHeatmaps(filters: CompareFilters, mode = requestedCompareHeatmapMode ?? compareHeatmapMode) {
    compareMapRequest.current?.abort();
    compareMapRequest.current = new AbortController();
    const { signal } = compareMapRequest.current;
    setIsCompareHeatmapLoading(true);
    setRequestedCompareHeatmapMode(mode);
    setCompareHeatmapError(null);
    try {
      const [periodA, periodB] = await Promise.all([
        getPitchHeatmap(comparePeriodPitchFilters(filters, "a"), mode, signal),
        getPitchHeatmap(comparePeriodPitchFilters(filters, "b"), mode, signal),
      ]);
      if (signal.aborted) return;
      setCompareHeatmapA(periodA);
      setCompareHeatmapB(periodB);
      setCompareHeatmapMode(mode);
      setRequestedCompareHeatmapMode(null);
    } catch (error) {
      if (signal.aborted) return;
      setCompareHeatmapError(error instanceof Error ? error.message : "Compare heatmaps failed");
    } finally {
      if (!signal.aborted) setIsCompareHeatmapLoading(false);
    }
  }

  async function updateCompareHeatmapMode(mode: HeatmapMode) {
    if (!comparison || !appliedCompareFilters) return;

    await loadCompareHeatmaps(appliedCompareFilters, mode);
  }

  function resetDrilldown(pitchType: string | null = null) {
    drilldownRequest.current?.abort();
    setIsDrilldownLoading(false);
    setDrilldownSamplesLoaded(false);
    setDrilldownError(null);
    setDrilldownA([]);
    setDrilldownB([]);
    setDrilldownPitchType(pitchType);
  }

  function selectPitchTypeDrilldown(pitchType: string) {
    resetDrilldown(drilldownPitchType === pitchType ? null : pitchType);
  }

  async function loadDrilldownSamples() {
    if (!appliedCompareFilters || !drilldownPitchType || drilldownSamplesLoaded || isDrilldownLoading) return;
    drilldownRequest.current?.abort();
    drilldownRequest.current = new AbortController();
    const { signal } = drilldownRequest.current;
    setIsDrilldownLoading(true);
    setDrilldownError(null);
    const limit = String(COMPARE_SAMPLE_LIMIT);
    try {
      const [periodA, periodB] = await Promise.all([
        searchPitches({
          ...comparePeriodPitchFilters(appliedCompareFilters, "a", drilldownPitchType),
          limit,
        }, signal),
        searchPitches({
          ...comparePeriodPitchFilters(appliedCompareFilters, "b", drilldownPitchType),
          limit,
        }, signal),
      ]);
      if (signal.aborted) return;
      setDrilldownA(periodA.results);
      setDrilldownB(periodB.results);
      setDrilldownSamplesLoaded(true);
    } catch (error) {
      if (signal.aborted) return;
      setDrilldownA([]);
      setDrilldownB([]);
      setDrilldownError(error instanceof Error ? error.message : "Pitch samples failed to load");
    } finally {
      if (!signal.aborted) setIsDrilldownLoading(false);
    }
  }

  async function handleCompare(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAppliedQuestion(null);
    setCompareFocus(null);
    await runCompareSearch(compareFilters);
  }

  function runComparisonFromControls(scope: CompareFilters, mode = compareHeatmapMode, presentation = defaultComparePresentation) {
    setAppliedQuestion(null);
    setCompareFocus(null);
    void runCompareSearch(scope, mode, presentation);
  }

  function swapComparison() {
    const first = resultFirstPitcher;
    if (!comparison || !first || !appliedCompareFilters) return;
    const swapped = swapComparePeriods(appliedCompareFilters);
    runComparisonFromControls(resultSecondPitcher ? {
      ...swapped,
      pitcher_id: String(resultSecondPitcher.pitcher),
      pitcher_name: formatPersonName(resultSecondPitcher.player_name),
      b_pitcher_id: String(first.pitcher),
    } : swapped);
  }

  const pitchTypes = useMemo(
    () => (comparison ? collectPitchTypes(comparison) : []),
    [comparison],
  );
  const visiblePitchTypes = useMemo(
    () => comparePresentation.pitchTypes === null ? pitchTypes : pitchTypes.filter(type => comparePresentation.pitchTypes?.includes(type)),
    [comparePresentation.pitchTypes, pitchTypes],
  );
  function updateComparePitchDisplay(update: string[] | ((current: string[]) => string[])) {
    setComparePresentation(current => {
      const displayed = typeof update === "function" ? update(current.pitchTypes ?? pitchTypes) : update;
      const hideSection = !displayed.length && ["movement", "comparison_table", "period_tables"].includes(current.section);
      return {
        section: hideSection ? "summary" : current.section,
        pitchTypes: displayed.length === pitchTypes.length ? null : [...displayed].sort(),
      };
    });
  }
  const topUsageDelta = useMemo(
    () =>
      comparison
        ? largestDeltaLabel(
            Object.fromEntries(
              Object.entries(comparison.deltas.pitch_usage).map(([pitchType, metric]) => [
                pitchType,
                metric.rate,
              ]),
            ),
            "rate",
          )
        : "-",
    [comparison],
  );
  const topVelocityDelta = useMemo(
    () =>
      comparison
        ? largestDeltaLabel(comparison.deltas.average_velocity, "number")
        : "-",
    [comparison],
  );
  const topSpinDelta = useMemo(
    () =>
      comparison
        ? largestDeltaLabel(comparison.deltas.average_spin_rate, "number")
        : "-",
    [comparison],
  );
  const freshness = useMemo(() => datasetFreshness(), [pitchers]);
  const dataSummary = useMemo(
    () => demoDataSummary(),
    [cacheMetadata?.pitcher_count, cacheMetadata?.seasons, pitchers],
  );
  const compareDateRange = useMemo(
    () => compareDateRangePitcher(),
    [compareFilters.pitcher_id, compareFilters.pitcher_name, pitchers],
  );
  const comparePitcherSelection = useMemo(
    () => resolvableComparePitcher(),
    [compareFilters.pitcher_id, compareFilters.pitcher_name, pitchers],
  );
  const canCompare =
    Boolean(comparePitcherSelection) &&
    Boolean(
      compareFilters.a_start &&
        compareFilters.a_end &&
        compareFilters.b_start &&
        compareFilters.b_end,
    );
  const sortedResults = useMemo(
    () => explorerTab !== "log" ? results :
      [...results].sort((a, b) => {
        const comparison = compareSortValues(
          pitchSortValue(a, pitchSort.key),
          pitchSortValue(b, pitchSort.key),
        );
        return pitchSort.direction === "asc" ? comparison : comparison * -1;
      }),
    [results, pitchSort, explorerTab],
  );
  const arsenalSummary = arsenalPanel.data?.arsenal ?? [];
  const activePitchFilterList = useMemo(
    () => activePitchFilters(filters),
    [filters, pitchOptions],
  );
  const activeCompareFilterList = useMemo(
    () => activeCompareFilters(),
    [compareFilters, secondPitcher],
  );
  const sampleQueries = useMemo<DemoQuery[]>(() => {
    if (!pitchers.length) return [];
    const sortedPitchers = [...pitchers].sort((a, b) => b.pitch_count - a.pitch_count);
    const findPitcher = (name: string) =>
      sortedPitchers.find((pitcher) => formatPersonName(pitcher.player_name).toLowerCase() === name.toLowerCase());
    const gausman = findPitcher("Kevin Gausman");
    const featured = gausman ?? sortedPitchers[0];
    const webb = findPitcher("Logan Webb") ?? sortedPitchers[3] ?? sortedPitchers[0];
    const multiSeasonPitcher = [findPitcher("Tarik Skubal"), ...sortedPitchers].find(p => p && profileSeasonOptions(p).length >= 2);
    const featuredName = formatPersonName(featured.player_name);
    const webbName = formatPersonName(webb.player_name);

    const examples = [
      {
        query: gausman ? "How does Gausman's splitter look?" : `Show ${featuredName}'s profile`,
        detail: "Pitcher Profile",
      },
      {
        query: `Show ${featuredName}'s ${latestProfileSeason(featured)} ${gausman ? "splitter " : ""}heatmap`,
        detail: "Locations",
      },
      {
        query: allowCloud
          ? `Which offerings did ${webbName} prefer with two strikes in ${latestProfileSeason(webb)}?`
          : `What does ${webbName} throw most in ${latestProfileSeason(webb)}?`,
        detail: "Pitch Mix",
      },
    ];
    if (multiSeasonPitcher) {
      const [latest, previous] = profileSeasonOptions(multiSeasonPitcher);
      const name = formatPersonName(multiSeasonPitcher.player_name);
      examples.push({
        query: `How did ${name} change?`,
        detail: `${previous} vs ${latest}`,
      });
    }
    return examples;
  }, [pitchers, allowCloud]);

  function openHomeAnswer(answer: HomeAnswer) {
    if (answer.view === "profile" && answer.profile) {
      const pitcher = pitchers.find((candidate) => String(candidate.pitcher) === answer.profile?.pitcherId);
      openPitcherProfileFromContext({
        pitcher,
        pitcherName: answer.profile.pitcherName,
        season: answer.profile.season,
        pitchType: answer.profile.pitchType,
      });
      return;
    }

    if (answer.view === "explorer" && answer.explorer) {
      const snapshot = answer.explorer;
      resetExplorerResults();
      setFilters(snapshot.filters);
      setAppliedPitchFilters(snapshot.filters);
      setResults(snapshot.results);
      setResultCount(snapshot.resultCount);
      setTotalResultCount(snapshot.totalResultCount);
      setHasCompletedPitchSearch(true);
      setHeatmapMode(snapshot.heatmapMode);
      if (snapshot.totalResultCount > 0) {
        const queryFilters = pitcherIdQueryFilters(snapshot.filters);
        void arsenalPanel.load(queryFilters);
        if (snapshot.heatmap) heatmapPanel.reset(snapshot.heatmap);
        else void heatmapPanel.load(queryFilters, snapshot.heatmapMode);
        if (snapshot.dataQuality) qualityPanel.reset(snapshot.dataQuality);
        else void qualityPanel.load(queryFilters);
      }
      setNoResultsDiagnostics(snapshot.noResultsDiagnostics);
      setNoResultsSuggestions(snapshot.noResultsSuggestions);
      setAppliedQuestion({ view: "explorer", query: answer.query, parser: answer.parser });
      triggerExplorerFocus(answer.target);
      navigateToView("explorer");
      return;
    }

    if (answer.view === "compare" && answer.compare) {
      invalidateComparison();
      const filters = completePitcherName(answer.compare.filters);
      setCompareFilters(filters);
      setAppliedCompareFilters(filters);
      setPresetSeason(filters.b_end.slice(0, 4));
      setComparison(answer.compare.comparison);
      setCompareHeatmapA(answer.compare.heatmapA);
      setCompareHeatmapB(answer.compare.heatmapB);
      setCompareHeatmapMode(answer.compare.heatmapMode);
      const allVisible = answer.compare.comparison && collectPitchTypes(answer.compare.comparison).length === answer.compare.visiblePitchTypes.length;
      const hasBothSamples = Boolean(answer.compare.comparison?.period_a.metrics.pitch_count && answer.compare.comparison?.period_b.metrics.pitch_count);
      const target = hasBothSamples ? compareSectionForTarget(answer.target) : "summary";
      setComparePresentation({ section: target, pitchTypes: allVisible ? null : [...answer.compare.visiblePitchTypes].sort() });
      setAppliedQuestion({ view: "compare", query: answer.query });
      triggerCompareFocus(target);
      navigateToView("compare");
      if (hasBothSamples && (!answer.compare.heatmapA || !answer.compare.heatmapB)) {
        void loadCompareHeatmaps(filters, answer.compare.heatmapMode);
      }
    }
  }

  function renderHomeExplorerAnswer(answer: HomeAnswer) {
    const snapshot = answer.explorer;
    if (!snapshot) return null;
    const sampleLabel = pitchSampleLabel(snapshot.resultCount, snapshot.totalResultCount, snapshot.filters.result_order);
    const qualityMetrics = snapshot.dataQuality?.metrics ?? [];

    if (snapshot.totalResultCount === 0) {
      return (
        <>
          <p className="focused-empty-notice" role="status">No pitches matched this question.</p>
          <NoResultsSuggestions suggestions={snapshot.noResultsSuggestions} onApply={(suggestion) => {
            setAppliedQuestion(null);
            triggerExplorerFocus(answer.target);
            navigateToView("explorer");
            void runPitchSearch(suggestion.filters, snapshot.heatmapMode, { newScope: true });
          }} />
          <NoResultsDiagnostics diagnostics={snapshot.noResultsDiagnostics} />
        </>
      );
    }

    if (answer.target === "heatmap") {
      const request = homeHeatmapRequests[answer.id];
      const error = request ? request.error : snapshot.heatmapError;
      return (
        <>
          {snapshot.heatmapMode === "hard_contact"
            ? contextualQualityNote(battedBallQualityMessage(qualityMetrics))
            : null}
          <PitchHeatmap
            heatmap={snapshot.heatmap}
            mode={snapshot.heatmapMode}
            requestedMode={request?.mode}
            isLoading={Boolean(request && !request.error)}
            error={error}
            onRetry={error ? () => void updateHomeExplorerHeatmap(answer, request?.mode ?? snapshot.heatmapMode) : undefined}
            onModeChange={(mode) => updateHomeExplorerHeatmap(answer, mode)}
            pitcherHand={snapshot.results.find((pitch) => pitch.p_throws)?.p_throws}
            collapsible={false}
          />
        </>
      );
    }

    if (answer.target === "strike_zone") {
      return <StrikeZoneChart pitches={snapshot.results} sampleLabel={sampleLabel} scope={snapshot.filters} embedded />;
    }

    if (answer.target === "movement") {
      return (
        <>
          {contextualQualityNote(armAngleQualityMessage(qualityMetrics))}
          <MovementChart pitches={snapshot.results} sampleLabel={sampleLabel} />
        </>
      );
    }

    if (answer.target === "data_quality") {
      return (
        <section className="chart-panel data-quality-panel">
          <div className="chart-heading">
            <div>
              <h3>Data Quality</h3>
              <p>
                {snapshot.dataQuality ? `Availability across all ${countLabel(snapshot.dataQuality.pitch_count, "matching pitch")} for these filters, independent of the display limit.` : "Tracking availability is unavailable for this search."}
              </p>
            </div>
          </div>
          <div className="data-quality-grid">
            {qualityMetrics.map((metric) => (
              <div className="data-quality-card" key={metric.key}>
                <span>{metric.label}</span>
                <strong>{formatQualityRate(metric.available_rate)}</strong>
                <small>
                  {metric.available_count} of {metric.denominator_count}{" "}
                  {metric.denominator === "balls_in_play" ? "balls in play" : "pitches"} available
                </small>
                <small>{formatQualityRate(metric.missing_rate)} missing</small>
              </div>
            ))}
          </div>
          {snapshot.dataQualityError && <p role="status">{snapshot.dataQualityError}</p>}
        </section>
      );
    }

    if (answer.target === "table") {
      return (
        <>
          {contextualQualityNote(battedBallQualityMessage(qualityMetrics))}
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Pitcher</th>
                  <th>Batter</th>
                  <th>Type</th>
                  <th>Velocity (mph)</th>
                  <th>Spin (rpm)</th>
                  <th>Count</th>
                  <th>Description</th>
                  <th>Events</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.results.slice(0, 50).map((pitch, index) => (
                  <tr key={`${answer.id}-${pitch.game_date}-${index}`}>
                    <td>{formatDate(pitch.game_date)}</td>
                    <td>{formatPersonName(pitch.player_name)}</td>
                    <td>{formatBatter(pitch)}</td>
                    <td>{formatPitchType(pitch.pitch_type)}</td>
                    <td>{formatNumber(pitch.release_speed)}</td>
                    <td>{formatNumber(pitch.release_spin_rate, 0)}</td>
                    <td>{pitch.balls ?? ""}-{pitch.strikes ?? ""}</td>
                    <td>{formatDescription(pitch.description)}</td>
                    <td>{formatEvent(pitch.events)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      );
    }

    return (
      <div className="results-header">
        <h3>Results</h3>
        <span>
          {snapshot.totalResultCount > snapshot.resultCount
            ? `Showing ${snapshot.resultCount} of ${countLabel(snapshot.totalResultCount, "pitch")}`
            : countLabel(snapshot.resultCount, "pitch")}
        </span>
      </div>
    );
  }

  function renderHomeCompareAnswer(answer: HomeAnswer) {
    const snapshot = answer.compare;
    const comparison = snapshot?.comparison;
    if (!snapshot || !comparison) {
      return (
        <div className="empty-state">
          <p>No comparison matched this query. Try removing or modifying some filters.</p>
        </div>
      );
    }
    const missingPeriods = [comparison.period_a, comparison.period_b]
      .filter(period => !period.metrics.pitch_count)
      .map(period => formatShortDateRange(period.start, period.end));
    if (missingPeriods.length) {
      return <p className="focused-empty-notice" role="status">No matching pitches for {missingPeriods.join(" or ")}. Open Compare to adjust the dates or filters.</p>;
    }
    const hasSnapshotHeatmaps = Boolean(snapshot.heatmapA && snapshot.heatmapB);
    const request = homeHeatmapRequests[answer.id];
    const isSnapshotHeatmapLoading = Boolean(request && !request.error);
    const firstPitcher = formatPersonName(pitchers.find(p => p.pitcher === comparison.pitcher_id)?.player_name)
      || searchFiltersPitcherName(snapshot.filters);
    const secondPitcher = snapshot.filters.b_pitcher_id
      ? formatPersonName(pitchers.find(p => String(p.pitcher) === snapshot.filters.b_pitcher_id)?.player_name)
      : "";
    const periodALabel = secondPitcher ? firstPitcher : "Period 1";
    const periodBLabel = secondPitcher || "Period 2";
    const retryMode = request?.mode ?? snapshot.heatmapMode;
    const requestHeatmaps = () => void updateHomeCompareHeatmaps(answer, retryMode);
    const loadHomeHeatmapsButton = (
      <button
        className="secondary-button"
        disabled={isSnapshotHeatmapLoading}
        onClick={requestHeatmaps}
        type="button"
      >
        {isSnapshotHeatmapLoading ? "Loading Heatmaps" : request?.error ? "Retry Heatmaps" : "Load Heatmaps"}
      </button>
    );

    if (answer.target === "movement" || answer.target === "movement_diff") {
      return (
        <CompareMovementChart
          comparison={comparison}
          embedded
          visiblePitchTypes={snapshot.visiblePitchTypes}
          periodALabel={`${periodALabel} (${formatShortDateRange(comparison.period_a.start, comparison.period_a.end)})`}
          periodBLabel={`${periodBLabel} (${formatShortDateRange(comparison.period_b.start, comparison.period_b.end)})`}
        />
      );
    }

    if (answer.target === "heatmap" || answer.target === "period_heatmaps") {
      if (!hasSnapshotHeatmaps) {
        return (
          <div className="empty-state bordered-empty">
            <p role="status">{request?.error || (isSnapshotHeatmapLoading ? "Loading comparison heatmaps..." : "Period heatmaps not loaded.")}</p>
            {loadHomeHeatmapsButton}
          </div>
        );
      }

      return (
        <PairedPitchHeatmaps
          first={{ heatmap: snapshot.heatmapA, title: `${periodALabel} Heatmap`, dates: formatShortDateRange(comparison.period_a.start, comparison.period_a.end), pitcherHand: comparison.period_a.metrics.pitcher_hand }}
          second={{ heatmap: snapshot.heatmapB, title: `${periodBLabel} Heatmap`, dates: formatShortDateRange(comparison.period_b.start, comparison.period_b.end), pitcherHand: comparison.period_b.metrics.pitcher_hand }}
          mode={snapshot.heatmapMode}
          requestedMode={request?.mode}
          isLoading={isSnapshotHeatmapLoading}
          error={request?.error}
          onRetry={requestHeatmaps}
          onModeChange={(mode) => updateHomeCompareHeatmaps(answer, mode)}
          scope={[
            !secondPitcher && firstPitcher,
            snapshot.filters.pitch_type ? snapshot.filters.pitch_type.split(",").map(formatPitchType).join(", ") : "All pitches",
            snapshot.filters.batter_hand === "L" ? "vs left-handed batters" : snapshot.filters.batter_hand === "R" ? "vs right-handed batters" : "All batters",
          ].filter(Boolean).join(" | ")}
        />
      );
    }

    if (answer.target === "location_delta") {
      return (
        <CompareDeltaHeatmap
          periodA={snapshot.heatmapA}
          periodB={snapshot.heatmapB}
          isLoading={isSnapshotHeatmapLoading}
          requestedMode={request?.mode}
          error={request?.error}
          onLoadHeatmaps={requestHeatmaps}
          periodALabel={periodALabel}
          periodBLabel={periodBLabel}
          periodAStart={comparison.period_a.start}
          periodAEnd={comparison.period_a.end}
          periodBStart={comparison.period_b.start}
          periodBEnd={comparison.period_b.end}
          pitcherHand={comparison.period_a.metrics.pitcher_hand === comparison.period_b.metrics.pitcher_hand ? comparison.pitcher_hand : null}
          pitchType={snapshot.filters.pitch_type}
          batterHand={snapshot.filters.batter_hand}
        />
      );
    }

    return (
      <div className="comparison-summary">
        <div className="metric-card">
          <span>Pitch Count</span>
          <strong>{formatDelta(comparison.deltas.pitch_count, "number")}</strong>
        </div>
        <div className="metric-card">
          <span>Strike Rate</span>
          <strong>{formatDelta(comparison.deltas.strike_rate, "rate")}</strong>
        </div>
        <div className="metric-card">
          <span>Whiffs / pitch</span>
          <strong>{formatDelta(comparison.deltas.whiff_rate, "rate")}</strong>
        </div>
        <div className="metric-card">
          <span>Zone Rate</span>
          <strong>{formatDelta(comparison.deltas.zone_rate, "rate")}</strong>
        </div>
      </div>
    );
  }

  function renderHomeAnswerContent(answer: HomeAnswer) {
    if (answer.view === "profile") {
      const profile = answer.profile;
      if (!profile) return null;
      return (
        <section className="profile-answer-card">
          <div>
            <span>Pitcher Profile</span>
            <strong>{profile.pitcherName}</strong>
            <p>
              {profile.season ? `${profile.season} season` : "Latest cached season"}
              {profile.pitchType ? ` | ${formatPitchTypeWithCode(profile.pitchType)}` : ""}
            </p>
          </div>
          <button className="secondary-button" onClick={() => openHomeAnswer(answer)} type="button">
            Open Pitcher Profile
          </button>
        </section>
      );
    }

    return answer.view === "compare"
      ? renderHomeCompareAnswer(answer)
      : renderHomeExplorerAnswer(answer);
  }

  function saveCurrentComparison() {
    const name = comparisonName.trim().slice(0, COMPARISON_NAME_LIMIT);
    if (!name || !comparison || !appliedCompareFilters) return;
    const next = [
      {
        id: crypto.randomUUID(),
        name,
        filters: appliedCompareFilters,
        heatmap_mode: compareHeatmapMode,
        presentation: comparePresentation,
        created_at: new Date().toISOString(),
      },
      ...savedComparisons,
    ];
    if (persistComparisons(next, "Comparison saved.")) setComparisonName("");
  }

  function persistComparisons(items: SavedComparison[], notice: string) {
    try {
      writeSavedComparisons(items);
      setSavedComparisons(items);
      setComparisonSaveNotice(notice);
      return true;
    } catch {
      setComparisonSaveNotice("Changes couldn't be saved in this browser.");
      return false;
    }
  }

  function storedQueryMeta(query: StoredQuery) {
    const target = query.target ? focusLabel(query.target) : skillNameLabel(query.skill);
    const viewLabel =
      query.view === "compare" ? "Compare" : query.view === "profile" ? "Pitcher Profile" : "Explorer";
    return viewLabel === target ? viewLabel : `${viewLabel} | ${target}`;
  }

  function renderStoredQueryGroup(title: string, queries: StoredQuery[], canRemove = false) {
    if (queries.length === 0) return null;

    return (
      <section className="query-library-group" aria-label={`${title} questions`}>
        <h4>{title} <small>{queries.length}</small></h4>
        <div className="query-library-list">
          {queries.map((query) => (
            <div className="query-library-item" key={query.id}>
              <button
                className="query-library-button"
                disabled={isParsingQuery}
                onClick={() => void askRelay(query)}
                type="button"
              >
                <strong>{query.query}</strong>
                <small>{storedQueryMeta(query)}</small>
                {query.outcome === "no_matches" ? <span className="query-library-outcome">No data matched</span> : null}
                {query.outcome === "needs_input" ? <span className="query-library-outcome">Needs input</span> : null}
                {query.outcome === "not_loaded" ? <span className="query-library-outcome">Result not loaded</span> : null}
              </button>
              {canRemove ? (
                <button
                  aria-label={`Remove saved query ${query.query}`}
                  className="query-library-remove"
                  onClick={() => removeSavedQuery(query.id)}
                  title="Remove saved query"
                  type="button"
                >
                  <Icon name="x" />
                </button>
              ) : null}
            </div>
          ))}
        </div>
      </section>
    );
  }

  function renderQueryExamples() {
    if (sampleQueries.length === 0) return null;
    return (
      <details className="query-example-disclosure" open={showExamples}
        onToggle={event => setShowExamples(event.currentTarget.open)}>
        <summary>Example questions</summary>
        <div className="query-examples" role="group" aria-label="Example questions">
          {sampleQueries.map((example) => (
            <button
              key={example.query}
              disabled={isParsingQuery || pitchers.length === 0}
              type="button"
              onClick={() => void askRelay(example.query)}
            >
              <small>{example.detail}</small>
              <strong>{example.query}</strong>
              <ArrowRight aria-hidden="true" size={16} className="demo-link-arrow" />
            </button>
          ))}
        </div>
      </details>
    );
  }

  const hasHomeLibrary = Boolean(savedQueries.length || recentQueries.length || researchBookmarks.length);
  const researchTerms = normalizePitcherQuery(researchFilter).split(" ").filter(Boolean);
  const matchesResearch = (parts: string[]) => {
    if (!researchTerms.length) return true;
    const text = normalizePitcherQuery(parts.join(" "));
    return researchTerms.every(term => text.includes(term));
  };
  const matchingBookmarks = researchBookmarks.filter(item => matchesResearch([item.title, item.detail]));
  const matchingSavedQueries = savedQueries.filter(item => matchesResearch([item.query, storedQueryMeta(item)]));
  const matchingRecentQueries = recentQueries.filter(item => matchesResearch([item.query, storedQueryMeta(item)]));
  const matchingResearchCount = matchingBookmarks.length + matchingSavedQueries.length + matchingRecentQueries.length;

  return (
    <div className="app-shell" id="workspace">
      <ResearchLink className="skip-link" href="#workspace-content" onOpen={() => {
        const content = document.getElementById("workspace-content");
        content?.focus({ preventScroll: true });
        content?.scrollIntoView({ block: "start", behavior: "instant" });
      }}>Skip to workspace</ResearchLink>
      <header className="app-header">
        <h1 className="workspace-brand">
          <span>Relay</span>
        </h1>
        <nav className="view-tabs" aria-label="Relay views">
          {([["home", "Home"], ["profile", "Pitcher Profile"], ["explorer", "Pitch Explorer"], ["compare", "Compare"], ["teams", "Teams"]] as const).map(([view, label]) => (
            <ResearchLink key={view} className={activeView === view ? "view-tab is-active" : "view-tab"}
              href={researchUrl(view).split("#")[0]} aria-current={activeView === view ? "page" : undefined}
              onOpen={() => navigateToView(view)}>{label}</ResearchLink>
          ))}
        </nav>
        <div className="header-actions">
          <ResearchLink
            className={activeView === "data" ? "demo-data-button is-active" : "demo-data-button"}
            href={researchUrl("data").split("#")[0]}
            aria-current={activeView === "data" ? "page" : undefined}
            onOpen={() => navigateToView("data")}
            title={freshness ? `Open demo data coverage: ${freshness}` : "Open demo data coverage"}
          >
            <Icon name="database" />
            <span>
              <strong>Data coverage</strong>
              <small>{dataSummary ?? "Coverage"}</small>
            </span>
          </ResearchLink>
          <button
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            className="icon-action-button theme-toggle"
            onClick={toggleTheme}
            title={theme === "dark" ? "Light mode" : "Dark mode"}
            type="button"
          >
            <Icon name={theme === "dark" ? "sun" : "moon"} />
          </button>
          <div role="status" className={`status-pill status-pill--${backendStatus}`}>
            <span className="status-dot" />
            <span>{statusText}</span>
            {backendStatus === "error" ? <button className="connection-retry" onClick={() => { setBackendStatus("checking"); setStatusText("Reconnecting..."); setConnectionAttempt((value) => value + 1); void refreshCacheData(); }} type="button">Retry</button> : null}
          </div>
        </div>
      </header>
      <main id="workspace-content" tabIndex={-1}>
      {pitcherError ? <div className="cache-status explorer-panel-status">
        <div role="status">
          <strong>{pitcherIndexReady ? "Showing last loaded pitcher index" : "Pitcher index unavailable"}</strong>
          <p>{pitcherError}</p>
        </div>
        <button className="secondary-button" type="button" disabled={isDataRefreshing} onClick={() => void refreshCacheData()}>
          {isDataRefreshing ? "Refreshing..." : "Retry pitcher index"}
        </button>
      </div> : null}
      {waitingForLinkedPitcher && !pitcherError ? <p className="route-pending-status" role="status">Loading the pitcher index for this link...</p> : null}
      <section className="home-section" hidden={activeView !== "home"} aria-labelledby="home-title">
        <div className="home-copy">
          <h2 id="home-title">Research desk</h2>
          <span>Statcast pitcher analytics</span>
        </div>
        <section className="ask-relay-panel" aria-label="Ask Relay">
          <form className="ask-relay-form" onSubmit={event => { event.preventDefault(); void askRelay(askQuery); }}>
            <label className="ask-relay-label" htmlFor="ask-relay-question">
              <MessageSquareText aria-hidden="true" size={20} />
              <span className="sr-only">What do you want to see?</span>
            </label>
            <input className="ask-relay-input" id="ask-relay-question"
              value={askQuery}
              maxLength={1000}
              readOnly={isParsingQuery}
              onChange={(event) => {
                setAskQuery(event.target.value);
                setSkillCall(null);
                setAskError(null);
                setAskNotice(null);
              }}
              placeholder="Ask a question"
              type="text"
            />
            <button className="search-button" disabled={!askQuery.trim()} aria-disabled={isParsingQuery || undefined} type="submit">
              {isParsingQuery ? "Working..." : "Ask Relay"}
              <ArrowRight aria-hidden="true" size={17} />
            </button>
          </form>
          {activeView === "home" && cloudflareEnabled && (
            <label className="ask-relay-cloud">
              <input type="checkbox" autoComplete="off" checked={allowCloud}
                onChange={event => setAllowCloud(event.currentTarget.checked)} />
              <span>Allow hosted AI. Relay may send your question to Cloudflare to interpret it.</span>
            </label>
          )}
          <span className="sr-only" role="status">{isParsingQuery ? "Working on your question." : ""}</span>
          {askError ? <div className="error-banner" role="alert">{askError}</div> : null}
          {askNotice ? <div className="inline-note" role="status">{askNotice}</div> : null}
          {skillCall?.warnings.length ? (
            <div className="query-warning-row" aria-live="polite">
              {skillCall.warnings.map((warning) => (
                <span key={warning}>{warning}</span>
              ))}
            </div>
          ) : null}
          {skillCall ? (
            <div className="skill-preview">
              <div className="skill-preview-heading">
                <div>
                  <span>Last question{parserSuffix(skillCall.parser)}</span>
                  <strong>{skillNameLabel(skillCall.skill)}</strong>
                </div>
                <div className="skill-preview-actions">
                  <button className="secondary-button" disabled={isParsingQuery} onClick={saveCurrentQuery} type="button">
                    Save Query
                  </button>
                  <button className="secondary-button" aria-disabled={isParsingQuery || undefined} onClick={applySkillCall} type="button">
                    {skillActionLabel(skillCall)}
                  </button>
                </div>
              </div>
              {Object.keys(skillCall.args).length > 0 ? (
                <div className="skill-args">
                  {Object.entries(skillCall.args).map(([name, value]) => (
                    <span className="skill-arg-chip" key={name}>
                      {skillArgLabel(name)}: {skillArgDisplayValue(name, value)}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="inline-note">No filters were confidently parsed.</p>
              )}
            </div>
          ) : null}
          <div className="home-query-tools">
            {renderQueryExamples()}
            {hasHomeLibrary ? <ResearchLink className="home-library-jump" href="#home-research-library" onOpen={() => {
              const library = document.getElementById("home-research-library");
              library?.focus({ preventScroll: true });
              library?.scrollIntoView({ block: "start" });
            }}>Saved &amp; recent</ResearchLink> : null}
          </div>
        </section>
        <span className="sr-only" role="status" hidden={activeView !== "home"}>{bookmarkNotice}</span>
        {homeAnswers.length > 0 ? (
          <section className="home-answer-stack" aria-label="Relay answers">
            {homeAnswers.map((answer) => {
              const isCollapsed = Boolean(collapsedHomeAnswers[answer.id]);
              return (
                <article className="home-answer-card" key={answer.id} aria-labelledby={`answer-heading-${answer.id}`}>
                  <header className="focused-answer-header">
                    <button
                      aria-label={isCollapsed ? "Expand answer" : "Collapse answer"}
                      aria-controls={`answer-${answer.id}`}
                      aria-expanded={!isCollapsed}
                      className="disclosure-button"
                      onClick={() => toggleHomeAnswer(answer.id)}
                      title={isCollapsed ? "Expand" : "Collapse"}
                      type="button"
                    >
                      <Icon name={isCollapsed ? "chevronRight" : "chevronDown"} />
                    </button>
                    <div className="focused-answer-summary">
                      <h3 id={`answer-heading-${answer.id}`} tabIndex={-1} aria-describedby={`answer-query-${answer.id}`}>{focusLabel(answer.target)}</h3>
                      <p id={`answer-query-${answer.id}`}>{answer.query}</p>
                    </div>
                    <div className="focused-answer-actions">
                      <button
                        className="secondary-button"
                        onClick={() => openHomeAnswer(answer)}
                        type="button"
                      >
                        Open Full {answer.view === "compare" ? "Compare" : answer.view === "profile" ? "Pitcher Profile" : "Explorer"}
                      </button>
                      <button
                        aria-label={`Remove ${focusLabel(answer.target)} answer`}
                        className="icon-action-button"
                        onClick={() => removeHomeAnswer(answer.id)}
                        title="Remove answer"
                        type="button"
                      >
                        <Icon name="x" />
                      </button>
                    </div>
                  </header>
                  <div className="home-answer-content" id={`answer-${answer.id}`} hidden={isCollapsed}>
                    <ResearchLoadBoundary scope="answer">
                      {!isCollapsed && <Suspense fallback={<p className="inline-note" role="status">Loading answer chart...</p>}>
                        {renderHomeAnswerContent(answer)}
                      </Suspense>}
                    </ResearchLoadBoundary>
                  </div>
                </article>
              );
            })}
          </section>
        ) : null}
        <div className={hasHomeLibrary ? "home-research-layout home-research-layout--with-library" : "home-research-layout"}>
          <PitcherIndex pitchers={pitchers} loading={isDataRefreshing} unavailable={Boolean(pitcherError) && !pitcherIndexReady} pins={pins} onTogglePin={togglePin} onOpen={openIndexedPitcher}
            seasonAction={(pitcher, season) => profileAction(pitcher, season, "")} />
          {hasHomeLibrary ? <div className="home-research-library" id="home-research-library" tabIndex={-1} role="group" aria-label="Saved and recent research">
            <div className="home-library-tools">
              <h3>Saved &amp; recent</h3>
              <label className="index-search">
                <span className="sr-only">Filter saved and recent research</span>
                <input type="search" value={researchFilter} placeholder="Filter research" onChange={event => setResearchFilter(event.target.value)} />
              </label>
              <p className="home-library-count" role="status">{matchingResearchCount ? countLabel(matchingResearchCount, "item") : "No matching research."}</p>
            </div>
            {matchingBookmarks.length > 0 ? (
              <section className="research-bookmarks" aria-labelledby="research-bookmarks-title">
                <h4 id="research-bookmarks-title">Bookmarked views <small>{matchingBookmarks.length}</small></h4>
                <ul>
                  {matchingBookmarks.map(item => (
                    <li key={item.path}>
                      <a href={item.path}><strong>{item.title}</strong><small>{item.detail}</small></a>
                      <button className="icon-action-button" type="button" aria-label={`Remove bookmark: ${item.title}`}
                        title="Remove bookmark" onClick={() => changeResearchBookmarks(
                          researchBookmarks.filter(bookmark => bookmark.path !== item.path), "Bookmark removed.",
                        )}><Icon name="x" /></button>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            {matchingSavedQueries.length > 0 || matchingRecentQueries.length > 0 ? (
              <section className="query-library" aria-label="Saved and recent questions">
                {renderStoredQueryGroup("Saved", matchingSavedQueries, true)}
                {renderStoredQueryGroup("Recent", matchingRecentQueries)}
              </section>
            ) : null}
          </div> : null}
        </div>
      </section>
      <datalist id="pitch-descriptions">
        <option value="whiffs" label="All whiffs" />
        {pitchOptions.descriptions.map((description) => (
          <option key={description} value={description} label={formatDescription(description)} />
        ))}
      </datalist>
      <datalist id="pitch-events">
        {pitchOptions.events.map((event) => (
          <option key={event} value={event} label={formatEvent(event)} />
        ))}
      </datalist>

      <ResearchLoadBoundary key={activeView} scope="view">
      {activeView === "data" ? <DataView
        cacheMetadata={cacheMetadata}
        metadataError={metadataError}
        coverageRevision={coverageRevision}
        coverageReturn={coverageReturn}
        onLeaveCoverage={scope => {
          window.history.replaceState({ ...window.history.state, coverageReturn: scope }, "");
        }}
        onOpenPitcherSeason={(pitcher, season) => profileAction(pitcher, season, "").onOpen()}
        onOpenTeamSeason={(team, season) => openTeamSeason({ team, season })}
        formatDate={formatDate}
        hidden={activeView !== "data"}
        isRefreshing={isDataRefreshing}
        onOpenPitcher={openIndexedPitcher}
        pins={pins}
        onTogglePin={togglePin}
        onRefresh={() => {
          void refreshCacheData();
          setCoverageRevision(value => value + 1);
        }}
        pitcherIndexUnavailable={Boolean(pitcherError) && !pitcherIndexReady}
        pitchers={pitchers}
      /> : null}

      {activeView === "teams" ? <TeamView
        scope={teamScope} onScopeChange={setTeamScope}
        shareHref={researchUrl("teams").split("#")[0]}
        makeBookmark={researchBookmarkAction}
        onOpenPitcher={(id, team, season, view) => {
          const pitcher = pitchers.find(candidate => candidate.pitcher === id);
          if (!pitcher) return;
          if (view === "profile") profileAction(pitcher, season, "").onOpen();
          else openPitchScopeInExplorer(pitcher, season, "", team);
        }}
        pitchersReady={pitchers.length > 0}
      /> : null}

      {activeView === "profile" ? <PitcherProfileView
        hidden={activeView !== "profile"}
        context={{
          pitchers,
          pins,
          profilePitcherId,
          profilePitcherName,
          profileSeason,
          profilePitchType,
          profileAnalysis,
          bookmark: profileSummary && profilePitcherId && profileSeason ? researchBookmarkAction(
            `${profilePitcherName} | ${profileSeason}`,
            ["Pitcher Profile", profilePitchType ? formatPitchType(profilePitchType) : "", profileAnalysis].filter(Boolean).join(" / "),
          ) : undefined,
          setProfileAnalysis,
          profileBucket,
          setProfileBucket,
          setProfilePitchType,
          profileSeasonOptions,
          updateProfileSeason,
          selectProfilePitcher,
          updateProfilePitcher,
          completeProfilePitcher,
          resolveAndLoadProfilePitcher,
          selectedProfilePitcher,
          isProfileLoading,
          profileLoadedSeasonCount,
          profileLoadingSeasonCount,
          profileError,
          waitingForLinkedPitcher,
          retryProfileSeason: failedProfileSeason ? () => void updateProfileSeason(failedProfileSeason, true) : undefined,
          profileSummary,
          profileTotalPitchCount,
          formatDate,
          formatShortDate,
          formatPersonName,
          formatNumber,
          formatRate,
          formatBreak,
          averageNumbers,
          openProfileInExplorer,
          openProfileClubInExplorer: (pitcher: CachedPitcher, season: string, team: string) => openPitchScopeInExplorer(pitcher, season, "", team),
          openProfileInCompare,
          openTeamSeason,
          shareHref: researchUrl("profile").split("#")[0],
        }}
      /> : null}

      {activeView === "explorer" ? <PitchExplorerView
        hidden={activeView !== "explorer"}
        context={{
          API_URL,
          pitchers,
          pins,
          openLatest: (pitcher: CachedPitcher) => openIndexedPitcher(pitcher, "explorer"),
          pitchOptionsError,
          filters,
          appliedFilters: appliedPitchFilters,
          appliedPitchRestrictions: appliedPitchFilters
            ? activePitchFilters(appliedPitchFilters).filter(({ name }) =>
                ["game_pk", "count", "count_group", "balls", "strikes", "min_velocity", "max_velocity", "description", "events", "base_state", "location_filter"].includes(name))
            : [],
          explorerTab,
          bookmark: appliedPitchFilters && totalResultCount > 0 ? researchBookmarkAction(
            [appliedPitchFilters.pitcher_name || "Pitch Explorer", appliedPitchFilters.season].filter(Boolean).join(" | "),
            [
              "Pitch Explorer", explorerTab === "locations" && explorerLocationPanel ? focusLabel(explorerLocationPanel) : explorerTab === "log" ? "Pitch log" : explorerTab,
              appliedPitchFilters.pitch_type ? formatPitchType(String(appliedPitchFilters.pitch_type)) : "",
              appliedPitchFilters.team ? teamName(appliedPitchFilters.team, appliedPitchFilters.season) : "",
            ].filter(Boolean).join(" / "),
          ) : undefined,
          selectExplorerTab,
          explorerLocationPanel,
          selectExplorerLocationPanel: (panel: ExplorerLocationPanel) => triggerExplorerFocus(panel),
          openTeamSeason,
          appliedPitcher: appliedPitchFilters ? selectedPitcherForFilters(appliedPitchFilters) : undefined,
          hasUnappliedChanges: Boolean(appliedPitchFilters && !samePitchFilters(filters, appliedPitchFilters)),
          hasCompletedPitchSearch,
          discardPitchEdits: () => {
            pitchSearchRequest.current?.abort();
            setIsSearching(false);
            if (appliedPitchFilters) setFilters(appliedPitchFilters);
            setSearchError(null);
            setFailedPitchSearch(null);
          },
          retryPitchSearch: failedPitchSearch ? () => void runPitchSearch(failedPitchSearch.filters, failedPitchSearch.mode) : undefined,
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
          explorerProfileLink: appliedPitchFilters ? explorerProfileAction() : null,
          handleSearch,
          searchError,
          totalResultCount,
          resultCount,
          results,
          downloadCsv,
          exportAllMatchingPitches,
          formatBatter,
          describePlateLocation,
          formatBattedBall,
          formatNumber,
          arsenalSummary,
          formatRate,
          heatmap: heatmapPanel.data,
          heatmapMode,
          requestedHeatmapMode,
          isHeatmapLoading: heatmapPanel.loading,
          heatmapError: heatmapPanel.error,
          arsenalStatus: arsenalPanel,
          qualityStatus: qualityPanel,
          retryArsenal: () => {
            if (appliedPitchFilters) void arsenalPanel.load(pitcherIdQueryFilters(appliedPitchFilters));
          },
          retryQuality: () => {
            if (appliedPitchFilters) void qualityPanel.load(pitcherIdQueryFilters(appliedPitchFilters));
          },
          updateHeatmapMode,
          renderSortableHeader,
          sortedResults,
          formatValue,
          formatBreak,
          formatDescription,
          formatEvent,
          dataQualityMetrics: qualityPanel.data?.metrics ?? [],
          dataQualityPitchCount: qualityPanel.data?.pitch_count ?? 0,
          noResultsDiagnostics,
          noResultsSuggestions,
          applyNoResultsSuggestion,
          shareHref: researchUrl("explorer").split("#")[0],
          explorerFocus,
          lastAppliedQuery: appliedQuestion?.view === "explorer" ? appliedQuestion.query : "",
          querySource: appliedQuestion?.parser === "cloudflare" || appliedQuestion?.fallback
            ? parserSuffix(appliedQuestion.parser) : "",
        }}
      /> : null}

      {activeView === "compare" ? <CompareView
        hidden={activeView !== "compare"}
        context={{
          API_URL,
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
          setPresetSeason: selectComparePresetSeason,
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
          retryCompareSearch: compareError && failedCompareSearch ? () => void runCompareSearch(failedCompareSearch.filters, failedCompareSearch.mode, failedCompareSearch.presentation) : undefined,
          comparison,
          searchFiltersPitcherName,
          comparisonName,
          setComparisonName,
          saveCurrentComparison,
          comparisonSaveNotice,
          removeSavedComparison: (id: string) => persistComparisons(
            savedComparisons.filter(item => item.id !== id), "Comparison removed.",
          ),
          openSavedComparison: (saved: SavedComparison) => runComparisonFromControls(saved.filters, saved.heatmap_mode, saved.presentation),
          swapComparison,
          clearComparisonScope: () => runComparisonFromControls({ ...resultCompareFilters, pitch_type: "", batter_hand: "" }),
          downloadCsv,
          visiblePitchTypes,
          savedComparisons,
          setCompareFilters,
          setComparePitchTypes: updateComparePitchDisplay,
          pitchTypes,
          comparePitchTypes: visiblePitchTypes,
          compareSection: comparePresentation.section,
          selectCompareSection: triggerCompareFocus,
          topUsageDelta,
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
          formatDateRange,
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
          shareHref: researchUrl("compare").split("#")[0],
          bookmark: comparison && appliedCompareFilters ? researchBookmarkAction(
            [resultFirstPitcher, resultSecondPitcher].filter(Boolean).map(pitcher => formatPersonName(pitcher?.player_name)).join(" vs ") || "Pitcher Compare",
            ["Compare", formatShortDateRange(appliedCompareFilters.a_start, appliedCompareFilters.a_end),
              formatShortDateRange(appliedCompareFilters.b_start, appliedCompareFilters.b_end), focusLabel(comparePresentation.section)].join(" / "),
          ) : undefined,
          compareFocus,
          lastAppliedQuery: appliedQuestion?.view === "compare" ? appliedQuestion.query : "",
          focusedResultTarget: ""
        }}
      /> : null}
      </ResearchLoadBoundary>
      <Methodology />
      </main>
      <footer className="workspace-footer"><span>Relay / Statcast analytics</span><span>{dataSummary ?? "Curated demo dataset"}</span></footer>
    </div>
  );
}

export default App;

