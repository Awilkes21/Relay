import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  API_URL,
  type CachedPitcher,
  type CacheMetadataResponse,
  type CompareFilters,
  type HeatmapMode,
  type DataQualityMetric,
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
  getPitchSummary,
  getProfileSummary,
  parseNaturalLanguageQuery,
  searchPitches,
  type PitchSummaryResponse,
  type ProfileSummaryResponse,
} from "./api";
const PitchExplorerView = lazy(() => import("./views/PitchExplorerView"));
const CompareView = lazy(() => import("./views/CompareView"));
const PitcherProfileView = lazy(() => import("./views/PitcherProfileView"));
const DataView = lazy(() => import("./views/DataView"));
const MovementChart = lazy(() => import("./components/MovementChart"));
const PitchHeatmap = lazy(() => import("./components/PitchHeatmap"));
const StrikeZoneChart = lazy(() => import("./components/StrikeZoneChart"));
const CompareMovementChart = lazy(() => import("./components/CompareMovementChart"));
const CompareDeltaHeatmap = lazy(() => import("./components/CompareDeltaHeatmap"));
import Icon from "./components/Icon";
import PitcherCombobox from "./components/PitcherCombobox";
import PitcherIndex, { usePitcherPins } from "./components/PitcherIndex";
import Methodology from "./components/Methodology";
import { formatPitchType, formatPitchTypeWithCode } from "./pitchTypes";
import { countLabel } from "./text";
import "./App.css";
import "./workspace.css";

type BackendStatus = "checking" | "connected" | "error";
type ActiveView = "home" | "data" | "profile" | "explorer" | "compare";
type ThemeMode = "light" | "dark";
type ProfileAnalysis = "Shape" | "Outcomes" | "Tracking";
type ComparePreset =
  | "last30_previous30"
  | "month_month"
  | "latest_month_previous_month"
  | "previous_current_ytd"
  | "previous_current_season"
  | "previous_current_same_span"
  | "season_first_second";
type DateRange = {
  start: Date;
  end: Date;
};
type QueryFocusTarget = {
  target: string;
  nonce: number;
};
type NoResultsDiagnostic = {
  label: string;
  status: "ok" | "warning" | "fail" | "unknown";
  detail: string;
};
type NoResultsSuggestion = {
  id: string;
  label: string;
  detail: string;
  actionLabel: string;
  filters: PitchFilters;
};
type ExplorerAnswerSnapshot = {
  filters: PitchFilters;
  results: PitchResult[];
  resultCount: number;
  totalResultCount: number;
  pitchSummary: PitchSummaryResponse | null;
  heatmap: PitchHeatmapResponse | null;
  heatmapMode: HeatmapMode;
  dataQualityMetrics: DataQualityMetric[];
  dataQualityPitchCount: number;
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
  createdAt: number;
  explorer?: ExplorerAnswerSnapshot;
  compare?: CompareAnswerSnapshot;
  profile?: ProfileAnswerSnapshot;
};
type StoredQuery = {
  id: string;
  query: string;
  skill: RelaySkillCall["skill"];
  args?: RelaySkillCall["args"];
  warnings?: string[];
  parser?: string;
  target: string;
  view: "explorer" | "compare" | "profile";
  created_at: string;
};
type DemoQuery = {
  label: string;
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

const DAY_MS = 24 * 60 * 60 * 1000;

const initialFilters: PitchFilters = {
  pitcher_id: "",
  pitcher_name: "",
  season: "",
  single_game: "",
  start_date: "",
  end_date: "",
  pitch_type: "",
  pitch_type_group: "",
  count: "",
  balls: "",
  strikes: "",
  min_velocity: "",
  max_velocity: "",
  batter_hand: "",
  description: "",
  events: "",
  base_state: "",
  count_group: "",
  location_filter: "",
  result_order: "latest",
  limit: "500",
};

const filterFields = [
  { name: "pitcher_name", label: "Pitcher", type: "text" },
  { name: "season", label: "Season", type: "select" },
  { name: "single_game", label: "Game", type: "select" },
  { name: "start_date", label: "From", type: "date" },
  { name: "end_date", label: "To", type: "date" },
  { name: "pitch_type", label: "Pitch Type", type: "select" },
  { name: "min_velocity", label: "Min Velo", type: "number" },
  { name: "max_velocity", label: "Max Velo", type: "number" },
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

const initialCompareFilters: CompareFilters = {
  pitcher_id: "",
  pitcher_name: "",
  pitch_type: "",
  batter_hand: "",
  a_game: "",
  a_start: "",
  a_end: "",
  b_game: "",
  b_start: "",
  b_end: "",
};

type RouteState = {
  activeView: ActiveView;
  pitchFilters: PitchFilters;
  compareFilters: CompareFilters;
  profilePitcherId: string;
  profilePitcherName: string;
  profileSeason: string;
  profilePitchType: string;
  profileAnalysis: ProfileAnalysis;
  profileBucket: "game" | "month";
  heatmapMode: HeatmapMode;
  compareHeatmapMode: HeatmapMode;
  hasPitchFilters: boolean;
  hasCompareFilters: boolean;
  hasProfilePitcher: boolean;
};

const RECENT_QUERIES_STORAGE_KEY = "relay.recentQueries";
const SAVED_QUERIES_STORAGE_KEY = "relay.savedQueries";
const MAX_STORED_QUERIES = 8;

const pitchUrlFields = Object.keys(initialFilters) as Array<keyof PitchFilters>;
const compareUrlFields = Object.keys(initialCompareFilters) as Array<keyof CompareFilters>;

function validActiveView(value: string | null): ActiveView {
  return value === "data" || value === "profile" || value === "explorer" || value === "compare" || value === "home" ? value : "home";
}

function validHeatmapMode(value: string | null): HeatmapMode {
  return value === "whiffs" || value === "hard_contact" || value === "in_zone" ? value : "all";
}

function pitchFiltersFromParams(params: URLSearchParams) {
  const nextFilters: PitchFilters = { ...initialFilters };
  let hasFilters = false;

  pitchUrlFields.forEach((field) => {
    const value = params.get(field);
    if (value !== null) {
      nextFilters[field] = value;
      hasFilters = true;
    }
  });

  if (nextFilters.count && (!nextFilters.balls || !nextFilters.strikes)) {
    const [balls, strikes] = nextFilters.count.split("-");
    nextFilters.balls = balls ?? "";
    nextFilters.strikes = strikes ?? "";
  }

  return { filters: nextFilters, hasFilters };
}

function compareFiltersFromParams(params: URLSearchParams) {
  const nextFilters: CompareFilters = { ...initialCompareFilters };
  let hasFilters = false;

  compareUrlFields.forEach((field) => {
    const value = params.get(field);
    if (value !== null) {
      nextFilters[field] = value;
      hasFilters = true;
    }
  });

  return { filters: nextFilters, hasFilters };
}

function readRouteState(): RouteState {
  const params = new URLSearchParams(window.location.search);
  const activeView = validActiveView(params.get("view"));
  const pitchRoute = pitchFiltersFromParams(params);
  const compareRoute = compareFiltersFromParams(params);

  return {
    activeView,
    pitchFilters: pitchRoute.filters,
    compareFilters: compareRoute.filters,
    profilePitcherId: params.get("pitcher_id") ?? "",
    profilePitcherName: params.get("pitcher_name") ?? "",
    profileSeason: params.get("season") ?? "",
    profilePitchType: params.get("pitch_type") ?? "",
    profileAnalysis: params.get("analysis") === "Outcomes" ? "Outcomes" : params.get("analysis") === "Tracking" ? "Tracking" : "Shape",
    profileBucket: params.get("bucket") === "month" ? "month" : "game",
    heatmapMode: validHeatmapMode(params.get("mode")),
    compareHeatmapMode: validHeatmapMode(params.get("mode")),
    hasPitchFilters: pitchRoute.hasFilters,
    hasCompareFilters: compareRoute.hasFilters,
    hasProfilePitcher: Boolean(params.get("pitcher_id") || params.get("pitcher_name")),
  };
}

function appendFilterParams<T extends Record<string, string | string[] | undefined>>(
  params: URLSearchParams,
  filters: T,
  initialValues: T,
) {
  Object.entries(filters).forEach(([key, value]) => {
    const serializedValue = Array.isArray(value) ? value.filter(Boolean).join(",") : value?.trim();
    const initialValue = initialValues[key]?.toString() ?? "";
    if (serializedValue && serializedValue !== initialValue) {
      params.set(key, serializedValue);
    }
  });
}

function routeUrl(
  activeView: ActiveView,
  pitchFilters: PitchFilters,
  compareFilters: CompareFilters,
  profilePitcherId: string,
  profilePitcherName: string,
  profileSeason: string,
  profilePitchType: string,
  heatmapMode: HeatmapMode,
  compareHeatmapMode: HeatmapMode,
  profileAnalysis: ProfileAnalysis,
  profileBucket: "game" | "month",
) {
  const params = new URLSearchParams();
  if (activeView !== "home") params.set("view", activeView);

  if (activeView === "explorer") {
    appendFilterParams(params, pitchFilters, initialFilters);
    if (heatmapMode !== "all") params.set("mode", heatmapMode);
  }

  if (activeView === "compare") {
    appendFilterParams(params, compareFilters, initialCompareFilters);
    if (compareHeatmapMode !== "all") params.set("mode", compareHeatmapMode);
  }

  if (activeView === "profile") {
    if (profilePitcherId.trim()) params.set("pitcher_id", profilePitcherId.trim());
    if (profilePitcherName.trim()) params.set("pitcher_name", profilePitcherName.trim());
    if (profileSeason.trim()) params.set("season", profileSeason.trim());
    if (profilePitchType.trim()) params.set("pitch_type", profilePitchType.trim());
    if (profileAnalysis !== "Shape") params.set("analysis", profileAnalysis);
    if (profileBucket !== "game") params.set("bucket", profileBucket);
  }

  const query = params.toString();
  return `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`;
}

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

function formatDate(value: string | null | undefined) {
  if (!value) return "";
  const date = dateFromIso(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

function formatShortDate(value: string | null | undefined) {
  if (!value) return "";
  const date = dateFromIso(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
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
    const monthDay = new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
    });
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

function dataQualityMetric(metrics: DataQualityMetric[], key: string) {
  return metrics.find((metric) => metric.key === key);
}

function armAngleQualityMessage(metrics: DataQualityMetric[]) {
  const armAngle = dataQualityMetric(metrics, "arm_angle");
  if (!armAngle || armAngle.denominator_count === 0 || armAngle.missing_count === 0) return null;
  if ((armAngle.available_rate ?? 1) >= 0.95 && armAngle.missing_count < 10) return null;

  return `Arm angle is available for ${armAngle.available_count} of ${countLabel(
    armAngle.denominator_count,
    "matching pitch",
  )}; arm-slot references may be incomplete.`;
}

function battedBallQualityMessage(metrics: DataQualityMetric[]) {
  const battedBall = dataQualityMetric(metrics, "batted_ball");
  if (!battedBall) return null;
  if (battedBall.denominator_count === 0) {
    return "No balls in play matched these filters, so batted-ball metrics are unavailable.";
  }
  if ((battedBall.available_rate ?? 1) >= 0.9 && battedBall.denominator_count >= 20) return null;

  return `Batted-ball metrics are based on ${battedBall.available_count} of ${countLabel(
    battedBall.denominator_count,
    "ball in play",
    "balls in play",
  )} for these filters.`;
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
  breaking: ["SL", "CU", "KC", "ST", "SV"],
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
  if (!value) return "";
  const parts = value.split(",").map((part) => part.trim()).filter(Boolean);
  return parts.length === 2 ? `${parts[1]} ${parts[0]}` : value;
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

function isoDate(date: Date) {
  return date.toISOString().slice(0, 10);
}

function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function inclusiveDayCount(start: Date, end: Date) {
  return Math.floor((end.getTime() - start.getTime()) / DAY_MS) + 1;
}

function monthKey(date: Date) {
  return `${date.getFullYear()}-${date.getMonth()}`;
}

function endOfMonth(date: Date) {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0);
}

function startOfNextMonth(date: Date) {
  return new Date(date.getFullYear(), date.getMonth() + 1, 1);
}

function compareDateAsc(a: Date, b: Date) {
  return a.getTime() - b.getTime();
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
  const [theme, setTheme] = useState<ThemeMode>(() =>
    window.localStorage.getItem("relay.theme") === "dark" ? "dark" : "light",
  );
  const [filters, setFilters] = useState<PitchFilters>(initialRoute.pitchFilters);
  const [results, setResults] = useState<PitchResult[]>([]);
  const [resultCount, setResultCount] = useState(0);
  const [totalResultCount, setTotalResultCount] = useState(0);
  const [pitchSummary, setPitchSummary] = useState<PitchSummaryResponse | null>(null);
  const [heatmap, setHeatmap] = useState<PitchHeatmapResponse | null>(null);
  const [heatmapMode, setHeatmapMode] = useState<HeatmapMode>(initialRoute.heatmapMode);
  const [resultDataQualityMetrics, setResultDataQualityMetrics] = useState<DataQualityMetric[]>([]);
  const [dataQualityPitchCount, setDataQualityPitchCount] = useState(0);
  const [noResultsDiagnostics, setNoResultsDiagnostics] = useState<NoResultsDiagnostic[]>([]);
  const [noResultsSuggestions, setNoResultsSuggestions] = useState<NoResultsSuggestion[]>([]);
  const [lastPitchSearchFilters, setLastPitchSearchFilters] = useState<PitchFilters | null>(null);
  const [isHeatmapLoading, setIsHeatmapLoading] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [pitchSort, setPitchSort] = useState<{
    key: PitchSortKey;
    direction: SortDirection;
  }>({ key: "game_date", direction: "desc" });
  const [pitchers, setPitchers] = useState<CachedPitcher[]>([]);
  const [pitcherError, setPitcherError] = useState<string | null>(null);
  const [cacheMetadata, setCacheMetadata] = useState<CacheMetadataResponse | null>(null);
  const [isDataRefreshing, setIsDataRefreshing] = useState(false);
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
  const [pitchOptions, setPitchOptions] = useState<PitchFilterOptions>(emptyPitchOptions);
  const [compareOptions, setCompareOptions] = useState<PitchFilterOptions>(emptyPitchOptions);
  const [pitchOptionsError, setPitchOptionsError] = useState<string | null>(null);
  const [compareFilters, setCompareFilters] = useState<CompareFilters>(
    initialRoute.compareFilters,
  );
  const [comparison, setComparison] = useState<PitcherCompareResponse | null>(
    null,
  );
  const [isComparing, setIsComparing] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [comparePitchTypes, setComparePitchTypes] = useState<string[]>([]);
  const [compareHeatmapA, setCompareHeatmapA] = useState<PitchHeatmapResponse | null>(null);
  const [compareHeatmapB, setCompareHeatmapB] = useState<PitchHeatmapResponse | null>(null);
  const [compareHeatmapMode, setCompareHeatmapMode] = useState<HeatmapMode>(initialRoute.compareHeatmapMode);
  const [isCompareHeatmapLoading, setIsCompareHeatmapLoading] = useState(false);
  const [drilldownPitchType, setDrilldownPitchType] = useState<string | null>(null);
  const [drilldownA, setDrilldownA] = useState<PitchResult[]>([]);
  const [drilldownB, setDrilldownB] = useState<PitchResult[]>([]);
  const [isDrilldownLoading, setIsDrilldownLoading] = useState(false);
  const [savedComparisons, setSavedComparisons] = useState<SavedComparison[]>([]);
  const [recentQueries, setRecentQueries] = useState<StoredQuery[]>([]);
  const [savedQueries, setSavedQueries] = useState<StoredQuery[]>([]);
  const [comparisonName, setComparisonName] = useState("");
  const [askQuery, setAskQuery] = useState("");
  const [skillCall, setSkillCall] = useState<RelaySkillCall | null>(null);
  const [isParsingQuery, setIsParsingQuery] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const [askNotice, setAskNotice] = useState<string | null>(null);
  const [lastAppliedQuery, setLastAppliedQuery] = useState("");
  const [explorerFocus, setExplorerFocus] = useState<QueryFocusTarget | null>(null);
  const [compareFocus, setCompareFocus] = useState<QueryFocusTarget | null>(null);
  const [homeAnswers, setHomeAnswers] = useState<HomeAnswer[]>([]);
  const [collapsedHomeAnswers, setCollapsedHomeAnswers] = useState<Record<string, boolean>>({});
  const [homeHeatmapLoading, setHomeHeatmapLoading] = useState<Record<string, boolean>>({});
  const [didAutoRunRoute, setDidAutoRunRoute] = useState(false);
  const [shareNotice, setShareNotice] = useState("");
  const profileLoadRequestId = useRef(0);
  const pitchSearchRequestId = useRef(0);
  const compareSearchRequestId = useRef(0);
  const previousView = useRef(activeView);
  const restoringHistory = useRef(false);
  const [pendingRoute, setPendingRoute] = useState<RouteState | null>(null);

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
    document.documentElement.dataset.theme = theme;
    window.localStorage.setItem("relay.theme", theme);

    const timeoutId = window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent("relay-theme-change"));
    }, 160);

    return () => window.clearTimeout(timeoutId);
  }, [theme]);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem("relay.savedComparisons");
      const parsed: unknown = stored ? JSON.parse(stored) : [];
      setSavedComparisons(Array.isArray(parsed) ? parsed.filter((item) => item && typeof item.id === "string" && typeof item.name === "string" && item.filters && typeof item.filters === "object") : []);
    } catch {
      setSavedComparisons([]);
    }
    setRecentQueries(readStoredQueries(RECENT_QUERIES_STORAGE_KEY));
    setSavedQueries(readStoredQueries(SAVED_QUERIES_STORAGE_KEY));
  }, []);

  useEffect(() => {
    const nextUrl = routeUrl(
      activeView,
      filters,
      compareFilters,
      profilePitcherId,
      profilePitcherName,
      profileSeason,
      profilePitchType,
      heatmapMode,
      compareHeatmapMode,
      profileAnalysis,
      profileBucket,
    );
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextUrl !== currentUrl) {
      if (previousView.current !== activeView && !restoringHistory.current) {
        window.history.pushState(null, "", nextUrl);
      } else {
        window.history.replaceState(null, "", nextUrl);
      }
    }
    previousView.current = activeView;
    restoringHistory.current = false;
  }, [activeView, filters, compareFilters, profilePitcherId, profilePitcherName, profileSeason, profilePitchType, heatmapMode, compareHeatmapMode, profileAnalysis, profileBucket]);

  useEffect(() => {
    function applyRouteFromHistory() {
      const route = readRouteState();
      restoringHistory.current = true;
      setPendingRoute(route);
      setActiveView(route.activeView);
      setHeatmapMode(route.heatmapMode);
      setCompareHeatmapMode(route.compareHeatmapMode);

      if (route.activeView === "explorer") {
        setFilters(route.pitchFilters);
        setResults([]);
        setResultCount(0);
        setTotalResultCount(0);
        setPitchSummary(null);
        setHeatmap(null);
        setResultDataQualityMetrics([]);
        setDataQualityPitchCount(0);
        setNoResultsDiagnostics([]);
        setNoResultsSuggestions([]);
        setLastPitchSearchFilters(null);
        setSearchError(null);
      }

      if (route.activeView === "compare") {
        setCompareFilters(route.compareFilters);
        setComparison(null);
        setComparePitchTypes([]);
        setCompareHeatmapA(null);
        setCompareHeatmapB(null);
        setCompareError(null);
        setDrilldownPitchType(null);
        setDrilldownA([]);
        setDrilldownB([]);
      }

      if (route.activeView === "profile") {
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
      }
    }

    window.addEventListener("popstate", applyRouteFromHistory);
    return () => window.removeEventListener("popstate", applyRouteFromHistory);
  }, []);

  useEffect(() => {
    if (!pendingRoute || pitchers.length === 0) return;
    setPendingRoute(null);
    setLastAppliedQuery("");
    setExplorerFocus(null);
    setCompareFocus(null);
    if (pendingRoute.activeView === "profile") {
      const pitcher = pitchers.find((candidate) => matchesPitcherInput(candidate, pendingRoute.profilePitcherId, pendingRoute.profilePitcherName));
      if (pitcher) void loadPitcherProfileForPitcher(pitcher, pendingRoute.profileSeason);
    } else if (pendingRoute.activeView === "explorer" && pendingRoute.hasPitchFilters) {
      void runPitchSearch(pendingRoute.pitchFilters, pendingRoute.heatmapMode);
    } else if (pendingRoute.activeView === "compare" && pendingRoute.hasCompareFilters) {
      void runCompareSearch(pendingRoute.compareFilters);
    }
  }, [pendingRoute, pitchers]);

  useEffect(() => {
    function clearSelection(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setDrilldownPitchType(null);
        setDrilldownA([]);
        setDrilldownB([]);
      }
    }

    window.addEventListener("keydown", clearSelection);
    return () => window.removeEventListener("keydown", clearSelection);
  }, []);

  async function refreshCacheData() {
    setIsDataRefreshing(true);
    const [pitcherResult, metadataResult] = await Promise.allSettled([
      getPitchers(),
      getCacheMetadata(),
    ]);

    if (pitcherResult.status === "fulfilled") {
      setPitchers(pitcherResult.value.results);
      setPitcherError(null);
    } else {
      setPitchers([]);
      setPitcherError(pitcherResult.reason instanceof Error ? pitcherResult.reason.message : "Cached pitchers failed to load");
    }

    if (metadataResult.status === "fulfilled") {
      setCacheMetadata(metadataResult.value);
    } else {
      setCacheMetadata(null);
    }

    setIsDataRefreshing(false);
  }

  useEffect(() => {
    void refreshCacheData();
  }, []);

  useEffect(() => {
    if (didAutoRunRoute) return;
    if (initialRoute.activeView === "home") {
      setDidAutoRunRoute(true);
      return;
    }
    if (initialRoute.activeView === "data") {
      setDidAutoRunRoute(true);
      return;
    }
    if (pitchers.length === 0) return;

    if (initialRoute.activeView === "explorer") {
      setDidAutoRunRoute(true);
      if (initialRoute.hasPitchFilters && resolvableExplorerPitcher()) {
        void runPitchSearch(filters, heatmapMode);
      }
      return;
    }

    if (initialRoute.activeView === "profile") {
      setDidAutoRunRoute(true);
      if (initialRoute.hasProfilePitcher && resolvableProfilePitcher()) {
        void loadPitcherProfile();
      }
      return;
    }

    if (initialRoute.activeView === "compare") {
      setDidAutoRunRoute(true);
      if (
        initialRoute.hasCompareFilters &&
        resolvableComparePitcher() &&
        compareFilters.a_start &&
        compareFilters.a_end &&
        compareFilters.b_start &&
        compareFilters.b_end
      ) {
        void runCompareSearch(compareFilters);
      }
    }
  }, [compareFilters, didAutoRunRoute, filters, heatmapMode, initialRoute, pitchers, profilePitcherId, profilePitcherName, profileSeason, profilePitchType]);

  useEffect(() => {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => {
      const pitcher = resolvableExplorerPitcher();
      getPitchFilterOptions({
        pitcher_id: pitcher ? String(pitcher.pitcher) : filters.pitcher_id,
        pitcher_name: pitcher ? "" : filters.pitcher_name,
        season: filters.season,
        start_date: filters.start_date,
        end_date: filters.end_date,
        pitch_type: filters.pitch_type,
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
    filters.pitcher_id,
    filters.pitcher_name,
    filters.season,
    filters.start_date,
    filters.end_date,
    filters.pitch_type,
    filters.balls,
    filters.strikes,
    filters.batter_hand,
    filters.description,
    filters.events,
    filters.base_state,
    filters.location_filter,
  ]);

  useEffect(() => {
    const pitcher = resolvableComparePitcher();
    if (!pitcher) {
      setCompareOptions(emptyPitchOptions);
      return;
    }

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => {
      getPitchFilterOptions({
        pitcher_id: String(pitcher.pitcher),
        pitcher_name: "",
      }, controller.signal)
        .then((options) => { if (!controller.signal.aborted) setCompareOptions(options); })
        .catch(() => { if (!controller.signal.aborted) setCompareOptions(emptyPitchOptions); });
    }, 250);

    return () => { controller.abort(); window.clearTimeout(timeoutId); };
  }, [compareFilters.pitcher_id, compareFilters.pitcher_name, pitchers]);

  function matchesPitcherInput(
    pitcher: CachedPitcher,
    pitcherId: string | undefined,
    pitcherName: string | undefined,
  ) {
    const normalizedPitcherId = pitcherId?.trim() ?? "";
    const normalizedPitcherName = pitcherName?.trim().toLowerCase() ?? "";
    const displayName = formatPersonName(pitcher.player_name).toLowerCase();
    return (
      String(pitcher.pitcher) === normalizedPitcherId ||
      (normalizedPitcherName.length > 0 &&
        (pitcher.player_name.toLowerCase() === normalizedPitcherName ||
          displayName === normalizedPitcherName))
    );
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
    return selectedExplorerPitcher() ?? bestPitcherNameMatch(filters.pitcher_name ?? "");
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
    return selectedComparePitcher() ?? bestPitcherNameMatch(compareFilters.pitcher_name);
  }

  function resolvableComparePitcher() {
    return selectedComparePitcher() ?? bestPitcherNameMatch(compareFilters.pitcher_name);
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
    return selectedProfilePitcher() ?? bestPitcherNameMatch(profilePitcherName);
  }

  function profileSeasonOptions(pitcher = resolvableProfilePitcher()) {
    if (!pitcher) return [];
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

    if (searchFilters.single_game || searchFilters.start_date || searchFilters.end_date) {
      addSuggestion(
        "clear-date",
        "Broaden the dates",
        "The selected game or date range may be eliminating the matching pitches.",
        "Clear date filters",
        {
          ...baseFilters,
          single_game: "",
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

  function compareCachedDates() {
    return Array.from(
      new Set(compareOptions.game_dates.map((game) => game.game_date).filter(Boolean)),
    )
      .map(dateFromIso)
      .sort(compareDateAsc);
  }

  function compareSeasonRanges() {
    const bySeason = new Map<number, Date[]>();
    compareCachedDates().forEach((date) => {
      const season = date.getFullYear();
      bySeason.set(season, [...(bySeason.get(season) ?? []), date]);
    });

    return Array.from(bySeason.entries())
      .map(([season, dates]) => {
        const sortedDates = dates.sort(compareDateAsc);
        return {
          season,
          start: sortedDates[0],
          end: sortedDates.at(-1)!,
          gameCount: sortedDates.length,
        };
      })
      .sort((a, b) => a.season - b.season);
  }

  function latestTwoSeasonRanges() {
    const ranges = compareSeasonRanges();
    if (ranges.length < 2) return null;
    return {
      previous: ranges.at(-2)!,
      current: ranges.at(-1)!,
    };
  }

  function compareMonthRanges() {
    const byMonth = new Map<string, Date[]>();
    compareCachedDates().forEach((date) => {
      byMonth.set(monthKey(date), [...(byMonth.get(monthKey(date)) ?? []), date]);
    });

    return Array.from(byMonth.entries())
      .map(([key, dates]) => {
        const sortedDates = dates.sort(compareDateAsc);
        return {
          key,
          start: sortedDates[0],
          end: sortedDates.at(-1)!,
          gameCount: sortedDates.length,
        };
      })
      .sort((a, b) => a.start.getTime() - b.start.getTime());
  }

  function dateRangesFromGameDates(gameDates: Array<{ game_date: string }>) {
    const dates = Array.from(new Set(gameDates.map((game) => game.game_date).filter(Boolean)))
      .map(dateFromIso)
      .sort(compareDateAsc);

    const bySeason = new Map<number, Date[]>();
    const byMonth = new Map<string, Date[]>();
    dates.forEach((date) => {
      bySeason.set(date.getFullYear(), [...(bySeason.get(date.getFullYear()) ?? []), date]);
      byMonth.set(monthKey(date), [...(byMonth.get(monthKey(date)) ?? []), date]);
    });

    const seasons = Array.from(bySeason.entries())
      .map(([season, seasonDates]) => {
        const sortedDates = seasonDates.sort(compareDateAsc);
        return {
          season,
          start: sortedDates[0],
          end: sortedDates.at(-1)!,
          gameCount: sortedDates.length,
        };
      })
      .sort((a, b) => a.season - b.season);

    const months = Array.from(byMonth.entries())
      .map(([key, monthDates]) => {
        const sortedDates = monthDates.sort(compareDateAsc);
        return {
          key,
          start: sortedDates[0],
          end: sortedDates.at(-1)!,
          gameCount: sortedDates.length,
        };
      })
      .sort((a, b) => a.start.getTime() - b.start.getTime());

    return { dates, seasons, months };
  }

  function compareFiltersWithPreset(
    baseFilters: CompareFilters,
    preset: ComparePreset,
    gameDates: Array<{ game_date: string }>,
  ) {
    const { dates, seasons, months } = dateRangesFromGameDates(gameDates);
    if (dates.length < 2) return null;

    const first = dates[0];
    const last = dates.at(-1)!;
    const days = inclusiveDayCount(first, last);
    let periodA: DateRange;
    let periodB: DateRange;

    if (preset === "season_first_second") {
      const periodADays = Math.floor(days / 2);
      const aEnd = addDays(first, periodADays - 1);
      periodA = { start: first, end: aEnd };
      periodB = { start: addDays(aEnd, 1), end: last };
    } else if (preset === "last30_previous30") {
      if (days < 60) return null;
      const bStart = addDays(last, -29);
      const aEnd = addDays(bStart, -1);
      periodA = { start: addDays(aEnd, -29), end: aEnd };
      periodB = { start: bStart, end: last };
    } else if (preset === "month_month") {
      if (months.length < 2) return null;
      periodA = months[0];
      periodB = months[1];
    } else if (preset === "latest_month_previous_month") {
      if (months.length < 2) return null;
      periodA = months.at(-2)!;
      periodB = months.at(-1)!;
    } else {
      if (seasons.length < 2) return null;
      const previous = seasons.at(-2)!;
      const current = seasons.at(-1)!;
      if (preset === "previous_current_same_span" || preset === "previous_current_ytd") {
        const currentDays = inclusiveDayCount(current.start, current.end);
        const previousEnd = addDays(previous.start, currentDays - 1);
        periodA = {
          start: previous.start,
          end: previousEnd > previous.end ? previous.end : previousEnd,
        };
        periodB = current;
      } else {
        periodA = previous;
        periodB = current;
      }
    }

    return {
      ...baseFilters,
      a_game: "",
      b_game: "",
      a_start: isoDate(periodA.start),
      a_end: isoDate(periodA.end),
      b_start: isoDate(periodB.start),
      b_end: isoDate(periodB.end),
    };
  }

  function compareFiltersWithSeasonYears(
    baseFilters: CompareFilters,
    periodASeason: number,
    periodBSeason: number,
    gameDates: Array<{ game_date: string }>,
  ) {
    const { seasons } = dateRangesFromGameDates(gameDates);
    const periodA = seasons.find((season) => season.season === periodASeason);
    const periodB = seasons.find((season) => season.season === periodBSeason);
    if (!periodA || !periodB) return null;

    return {
      ...baseFilters,
      a_game: "",
      b_game: "",
      a_start: isoDate(periodA.start),
      a_end: isoDate(periodA.end),
      b_start: isoDate(periodB.start),
      b_end: isoDate(periodB.end),
    };
  }

  function comparePresetError(preset: ComparePreset) {
    if (preset === "season_first_second") {
      return "This pitcher needs at least two cached dates for a first-half vs second-half comparison.";
    }
    if (preset === "month_month" || preset === "latest_month_previous_month") {
      return "This pitcher needs cached data in at least two calendar months for this preset.";
    }
    if (
      preset === "previous_current_season" ||
      preset === "previous_current_same_span" ||
      preset === "previous_current_ytd"
    ) {
      return "This pitcher needs cached data in at least two seasons for this preset.";
    }
    return "This pitcher needs at least 60 cached dates for this 30-day preset.";
  }

  function applyComparePresetRange(periodA: DateRange, periodB: DateRange) {
    setCompareFilters((current) => ({
      ...current,
      a_start: isoDate(periodA.start),
      a_end: isoDate(periodA.end),
      b_start: isoDate(periodB.start),
      b_end: isoDate(periodB.end),
    }));
  }

  function bestPitcherNameMatch(pitcherName: string) {
    const query = pitcherName.trim().toLowerCase();
    if (!query) return null;

    const rankedMatches = [
      pitchers.filter((pitcher) => formatPersonName(pitcher.player_name).toLowerCase() === query),
      pitchers.filter((pitcher) =>
        formatPersonName(pitcher.player_name)
          .toLowerCase()
          .split(/\s+/)
          .some((token) => token === query),
      ),
      pitchers.filter((pitcher) =>
        formatPersonName(pitcher.player_name)
          .toLowerCase()
          .split(/\s+/)
          .some((token) => token.startsWith(query)),
      ),
      pitchers.filter((pitcher) => formatPersonName(pitcher.player_name).toLowerCase().includes(query)),
    ];

    for (const matches of rankedMatches) {
      const uniqueMatches = Array.from(
        new Map(matches.map((pitcher) => [pitcher.player_name, pitcher])).values(),
      );
      if (uniqueMatches.length === 1) {
        return uniqueMatches[0];
      }
    }

    return null;
  }

  function completePitcherName<T extends Pick<PitchFilters, "pitcher_id" | "pitcher_name">>(
    currentFilters: T,
  ) {
    const match =
      selectedPitcherForFilters(currentFilters) ??
      bestPitcherNameMatch(currentFilters.pitcher_name ?? "");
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

  function hasComparePresetRange(preset: ComparePreset, pitcher = compareDateRangePitcher()) {
    if (!pitcher) return false;
    const first = dateFromIso(pitcher.first_game_date);
    const last = dateFromIso(pitcher.last_game_date);
    const days = inclusiveDayCount(
      first,
      last,
    );
    if (preset === "season_first_second") return days >= 2;
    if (preset === "month_month") return monthKey(first) !== monthKey(last);
    if (preset === "latest_month_previous_month") return compareMonthRanges().length >= 2;
    if (preset === "previous_current_season") return latestTwoSeasonRanges() !== null;
    if (preset === "previous_current_same_span" || preset === "previous_current_ytd") {
      const ranges = latestTwoSeasonRanges();
      if (!ranges) return false;
      return ranges.previous.gameCount > 0 && ranges.current.gameCount > 0;
    }
    return days >= 60;
  }

  function setComparePreset(preset: ComparePreset) {
    const pitcher = compareDateRangePitcher();
    if (!pitcher) {
      setCompareError("Enter a cached pitcher before using a preset.");
      return;
    }
    if (!hasComparePresetRange(preset, pitcher)) {
      setCompareError(comparePresetError(preset));
      return;
    }

    setCompareError(null);
    const first = dateFromIso(pitcher.first_game_date);
    const last = dateFromIso(pitcher.last_game_date);
    const days = inclusiveDayCount(first, last);

    if (preset === "season_first_second") {
      const periodADays = Math.floor(days / 2);
      const aEnd = addDays(first, periodADays - 1);
      const bStart = addDays(aEnd, 1);
      applyComparePresetRange({ start: first, end: aEnd }, { start: bStart, end: last });
    } else if (preset === "last30_previous30") {
      const bStart = addDays(last, -29);
      const aEnd = addDays(bStart, -1);
      const aStart = addDays(aEnd, -29);
      applyComparePresetRange({ start: aStart, end: aEnd }, { start: bStart, end: last });
    } else if (preset === "month_month") {
      const aEnd = endOfMonth(first);
      const bStart = startOfNextMonth(first);
      const bEnd = endOfMonth(bStart) > last ? last : endOfMonth(bStart);
      applyComparePresetRange({ start: first, end: aEnd }, { start: bStart, end: bEnd });
    } else if (preset === "latest_month_previous_month") {
      const months = compareMonthRanges();
      const previous = months.at(-2)!;
      const current = months.at(-1)!;
      applyComparePresetRange(previous, current);
    } else if (preset === "previous_current_season") {
      const ranges = latestTwoSeasonRanges()!;
      applyComparePresetRange(ranges.previous, ranges.current);
    } else {
      const ranges = latestTwoSeasonRanges()!;
      const currentDays = inclusiveDayCount(ranges.current.start, ranges.current.end);
      const previousEnd = addDays(ranges.previous.start, currentDays - 1);
      applyComparePresetRange(
        { start: ranges.previous.start, end: previousEnd > ranges.previous.end ? ranges.previous.end : previousEnd },
        ranges.current,
      );
    }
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
      movement_diff: "Movement Diff",
      location_delta: "Delta Heatmap",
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
      pitcher_name: "Pitcher",
      pitch_type: "Pitch Type",
      pitch_type_group: "Pitch Family",
      season: "Season",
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

  function skillArgsToPitchFilters(args: RelaySkillCall["args"]): PitchFilters {
    const nextFilters: PitchFilters = {};
    [
      "pitcher_name",
      "pitch_type",
      "pitch_type_group",
      "season",
      "min_velocity",
      "max_velocity",
      "batter_hand",
      "description",
      "events",
      "base_state",
      "count_group",
      "location_filter",
    ].forEach((key) => {
      const value = args[key];
      if (value !== null && value !== undefined && value !== "") {
        nextFilters[key as keyof PitchFilters] = String(value);
      }
    });

    if (args.balls !== null && args.balls !== undefined) nextFilters.balls = String(args.balls);
    if (args.strikes !== null && args.strikes !== undefined) nextFilters.strikes = String(args.strikes);
    if (nextFilters.balls && nextFilters.strikes) {
      nextFilters.count = `${nextFilters.balls}-${nextFilters.strikes}`;
    }

    return nextFilters;
  }

  function skillArgsToCompareFilters(args: RelaySkillCall["args"]): Partial<CompareFilters> {
    const nextFilters: Partial<CompareFilters> = {};
    ["pitcher_name", "pitch_type", "batter_hand"].forEach((key) => {
      const value = args[key];
      if (value !== null && value !== undefined && value !== "") {
        nextFilters[key as keyof CompareFilters] = String(value);
      }
    });
    return nextFilters;
  }

  async function handleAskRelay(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = askQuery.trim();
    if (!query) return;

    setIsParsingQuery(true);
    setAskError(null);
    setAskNotice(null);
    try {
      const parsedSkillCall = await parseNaturalLanguageQuery(query);
      setSkillCall(parsedSkillCall);
      rememberRecentQuery(query, parsedSkillCall);
      await applyParsedSkillCall(query, parsedSkillCall);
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
      window.localStorage.setItem(key, JSON.stringify(next));
      return next;
    });
  }

  function rememberRecentQuery(query: string, call: RelaySkillCall) {
    storeQueries(
      RECENT_QUERIES_STORAGE_KEY,
      setRecentQueries,
      storedQueryFromSkillCall(query, call),
    );
  }

  function saveCurrentQuery() {
    const query = askQuery.trim();
    if (!query || !skillCall) return;
    storeQueries(
      SAVED_QUERIES_STORAGE_KEY,
      setSavedQueries,
      storedQueryFromSkillCall(query, skillCall),
    );
  }

  function removeSavedQuery(queryId: string) {
    setSavedQueries((current) => {
      const next = current.filter((query) => query.id !== queryId);
      window.localStorage.setItem(SAVED_QUERIES_STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }

  async function openStoredQuery(query: StoredQuery) {
    const queryText = query.query.trim();
    if (!queryText) return;

    setAskQuery(queryText);
    setAskError(null);
    setAskNotice(null);

    let nextSkillCall: RelaySkillCall | null = null;
    if (query.args) {
      nextSkillCall = {
        skill: query.skill,
        args: query.args,
        warnings: query.warnings ?? [],
        parser: query.parser ?? "stored",
      };
    } else {
      setIsParsingQuery(true);
      try {
        nextSkillCall = await parseNaturalLanguageQuery(queryText);
        rememberRecentQuery(queryText, nextSkillCall);
      } catch (error) {
        setSkillCall(null);
        setActiveView("home");
        setAskError(error instanceof Error ? error.message : "Query parsing failed");
      } finally {
        setIsParsingQuery(false);
      }
    }

    if (!nextSkillCall) return;

    setSkillCall(nextSkillCall);
    await applyParsedSkillCall(queryText, nextSkillCall, { openFullPage: true });
  }

  function triggerExplorerFocus(target: string) {
    if (target) {
      setExplorerFocus({ target, nonce: Date.now() });
    }
  }

  function triggerCompareFocus(target: string) {
    if (target) {
      setCompareFocus({ target, nonce: Date.now() });
    }
  }

  function appendHomeAnswer(answer: Omit<HomeAnswer, "id" | "createdAt">) {
    setHomeAnswers((current) => [
      ...current,
      {
        ...answer,
        id: crypto.randomUUID(),
        createdAt: Date.now(),
      },
    ]);
  }

  function removeHomeAnswer(answerId: string) {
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

  async function updateHomeExplorerHeatmap(answer: HomeAnswer, mode: HeatmapMode) {
    if (!answer.explorer) return;

    setHomeHeatmapLoading((current) => ({ ...current, [answer.id]: true }));
    try {
      const heatmapResponse = await getPitchHeatmap(answer.explorer.filters, mode);
      updateHomeAnswer(answer.id, (currentAnswer) =>
        currentAnswer.explorer
          ? {
              ...currentAnswer,
              explorer: {
                ...currentAnswer.explorer,
                heatmap: heatmapResponse,
                heatmapMode: mode,
              },
            }
          : currentAnswer,
      );
    } catch (error) {
      setAskNotice(error instanceof Error ? error.message : "Heatmap failed");
    } finally {
      setHomeHeatmapLoading((current) => ({ ...current, [answer.id]: false }));
    }
  }

  async function updateHomeCompareHeatmaps(answer: HomeAnswer, mode: HeatmapMode) {
    const snapshot = answer.compare;
    if (!snapshot) return;

    setHomeHeatmapLoading((current) => ({ ...current, [answer.id]: true }));
    try {
      const [periodA, periodB] = await Promise.all([
        getPitchHeatmap(comparePeriodPitchFilters(snapshot.filters, "a"), mode),
        getPitchHeatmap(comparePeriodPitchFilters(snapshot.filters, "b"), mode),
      ]);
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
    } catch (error) {
      setAskNotice(error instanceof Error ? error.message : "Compare heatmaps failed");
    } finally {
      setHomeHeatmapLoading((current) => ({ ...current, [answer.id]: false }));
    }
  }

  async function runPitchSearch(searchFilters: PitchFilters, mode: HeatmapMode): Promise<ExplorerAnswerSnapshot | null> {
    const requestId = ++pitchSearchRequestId.current;
    const completedFilters = completePitcherName(searchFilters);
    const pitcher = selectedPitcherForFilters(completedFilters);
    if (!pitcher) {
      setFilters(completedFilters);
      setSearchError("Choose a cached pitcher before searching.");
      setIsSearching(false);
      setIsHeatmapLoading(false);
      setNoResultsDiagnostics([]);
      setNoResultsSuggestions([]);
      return null;
    }

    setFilters(completedFilters);
    setIsSearching(true);
    setIsHeatmapLoading(true);
    setSearchError(null);
    setNoResultsDiagnostics([]);
    setNoResultsSuggestions([]);

    try {
      const queryFilters = pitcherIdQueryFilters(completedFilters);
      const [response, heatmapResponse, dataQualityResponse, summaryResponse] = await Promise.all([
        searchPitches(queryFilters),
        getPitchHeatmap(queryFilters, mode),
        getPitchDataQuality(queryFilters),
        getPitchSummary(queryFilters),
      ]);
      if (requestId !== pitchSearchRequestId.current) return null;
      setResults(response.results);
      setResultCount(response.count);
      setTotalResultCount(response.total_count);
      setPitchSummary(summaryResponse);
      setHeatmap(heatmapResponse);
      setResultDataQualityMetrics(dataQualityResponse.metrics);
      setDataQualityPitchCount(dataQualityResponse.pitch_count);
      setLastPitchSearchFilters(queryFilters);
      const [diagnostics, suggestions]: [NoResultsDiagnostic[], NoResultsSuggestion[]] =
        response.total_count === 0
          ? await Promise.all([
              getPitchFilterOptions(queryFilters),
              getPitchFilterOptions({
                pitcher_id: String(pitcher.pitcher),
                pitcher_name: "",
              }),
            ]).then(([diagnosticOptions, scopedOptions]) => [
              buildNoResultsDiagnostics(queryFilters, diagnosticOptions, pitcher),
              buildNoResultsSuggestions(queryFilters, scopedOptions, pitcher),
            ])
          : [[], []];
      if (requestId !== pitchSearchRequestId.current) return null;
      setNoResultsDiagnostics(diagnostics);
      setNoResultsSuggestions(suggestions);
      setAskNotice(null);
      return {
        filters: queryFilters,
        results: response.results,
        resultCount: response.count,
        totalResultCount: response.total_count,
        pitchSummary: summaryResponse,
        heatmap: heatmapResponse,
        heatmapMode: mode,
        dataQualityMetrics: dataQualityResponse.metrics,
        dataQualityPitchCount: dataQualityResponse.pitch_count,
        noResultsDiagnostics: diagnostics,
        noResultsSuggestions: suggestions,
      };
    } catch (error) {
      if (requestId !== pitchSearchRequestId.current) return null;
      setResults([]);
      setResultCount(0);
      setTotalResultCount(0);
      setPitchSummary(null);
      setHeatmap(null);
      setResultDataQualityMetrics([]);
      setDataQualityPitchCount(0);
      setNoResultsDiagnostics([]);
      setNoResultsSuggestions([]);
      setLastPitchSearchFilters(null);
      if (requestId !== pitchSearchRequestId.current) return null;
      setSearchError(error instanceof Error ? error.message : "Search failed");
      return null;
    } finally {
      if (requestId === pitchSearchRequestId.current) {
        setIsSearching(false);
        setIsHeatmapLoading(false);
      }
    }
  }

  function applyNoResultsSuggestion(suggestion: NoResultsSuggestion) {
    void runPitchSearch(suggestion.filters, heatmapMode);
  }

  async function copyCurrentUrl() {
    const url = new URL(routeUrl(activeView, filters, compareFilters, profilePitcherId, profilePitcherName, profileSeason, profilePitchType, heatmapMode, compareHeatmapMode, profileAnalysis, profileBucket), window.location.origin).href;
    try {
      await navigator.clipboard.writeText(url);
      setShareNotice("Link copied");
    } catch {
      setShareNotice("Copy failed");
    }
    window.setTimeout(() => setShareNotice(""), 1800);
  }

  async function runCompareSearch(searchFilters: CompareFilters): Promise<CompareAnswerSnapshot | null> {
    const requestId = ++compareSearchRequestId.current;
      setCompareFilters(searchFilters);

    if (!selectedPitcherForFilters(searchFilters)) {
      setIsComparing(false);
      setCompareError("Choose a cached pitcher before comparing.");
      return null;
    }

    if (!searchFilters.a_start || !searchFilters.a_end || !searchFilters.b_start || !searchFilters.b_end) {
      setIsComparing(false);
      setCompareError("Choose start and end dates for both periods.");
      return null;
    }

    setIsComparing(true);
    setCompareError(null);

    try {
      const queryFilters = pitcherIdQueryFilters(searchFilters);
      const response = await comparePitcher(queryFilters, compareHeatmapMode, true);
      if (requestId !== compareSearchRequestId.current) return null;
      const nextPitchTypes = collectPitchTypes(response);
      setComparison(response);
      setComparePitchTypes(nextPitchTypes);
      setCompareHeatmapA(response.chart_data?.heatmaps.period_a ?? null);
      setCompareHeatmapB(response.chart_data?.heatmaps.period_b ?? null);
      setDrilldownPitchType(null);
      setDrilldownA([]);
      setDrilldownB([]);
      setAskNotice(null);
      return {
        filters: queryFilters,
        comparison: response,
        heatmapA: response.chart_data?.heatmaps.period_a ?? null,
        heatmapB: response.chart_data?.heatmaps.period_b ?? null,
        heatmapMode: compareHeatmapMode,
        visiblePitchTypes: nextPitchTypes,
      };
    } catch (error) {
      if (requestId !== compareSearchRequestId.current) return null;
      setComparison(null);
      setCompareHeatmapA(null);
      setCompareHeatmapB(null);
      if (requestId !== compareSearchRequestId.current) return null;
      setCompareError(error instanceof Error ? error.message : "Comparison failed");
      return null;
    } finally {
      if (requestId === compareSearchRequestId.current) setIsComparing(false);
    }
  }

  async function applyParsedSkillCall(
    queryText: string,
    call: RelaySkillCall,
    options: { openFullPage?: boolean } = {},
  ) {
    setAskNotice(null);
    setAskError(null);
    const focus = skillFocus(call.args);
    setLastAppliedQuery(queryText);

    if (call.skill === "open_pitcher_profile") {
      const profile = openPitcherProfileFromContext({
        pitcherName: typeof call.args.pitcher_name === "string" ? call.args.pitcher_name : "",
        season: call.args.season ? String(call.args.season) : "",
        pitchType: call.args.pitch_type ? String(call.args.pitch_type) : "",
        appliedQuery: queryText,
      });

      if (profile) {
        appendHomeAnswer({
          view: "profile",
          target: skillFocus(call.args) || "profile",
          query: queryText,
          profile,
        });
      }
      return;
    }

    if (call.skill === "compare_pitcher_periods") {
      const shouldFocusAnswer = Boolean(focus) && !options.openFullPage;
      setActiveView(shouldFocusAnswer ? "home" : "compare");
      const scopedFilters = completePitcherName({
        ...initialCompareFilters,
        ...skillArgsToCompareFilters(call.args),
      });
      setCompareFilters(scopedFilters);
      setComparison(null);
      setComparePitchTypes([]);
      setCompareHeatmapA(null);
      setCompareHeatmapB(null);
      setDrilldownPitchType(null);
      setDrilldownA([]);
      setDrilldownB([]);
      setCompareError(null);

      const preset = call.args.preset ? String(call.args.preset) : "";
      const periodASeason = Number(call.args.period_a_season);
      const periodBSeason = Number(call.args.period_b_season);
      const pitcher = selectedPitcherForFilters(scopedFilters);
      if (periodASeason && periodBSeason && pitcher && preset !== "previous_current_same_span") {
        try {
          const options = await getPitchFilterOptions({
            pitcher_id: String(pitcher.pitcher),
            pitcher_name: "",
          });
          const seasonFilters = compareFiltersWithSeasonYears(
            scopedFilters,
            periodASeason,
            periodBSeason,
            options.game_dates,
          );
          if (seasonFilters) {
            const snapshot = await runCompareSearch(seasonFilters);
            if (shouldFocusAnswer && snapshot) {
              appendHomeAnswer({ view: "compare", target: focus, query: queryText, compare: snapshot });
            } else {
              triggerCompareFocus(focus || "summary");
            }
            return;
          }
          setAskNotice(
            `Applied the compare scope, but cached data was not available for ${periodASeason} and ${periodBSeason}.`,
          );
        } catch (error) {
          setAskNotice(
            error instanceof Error
              ? `Applied the compare scope, but could not load season dates: ${error.message}`
              : "Applied the compare scope, but could not load season dates.",
          );
        }
        return;
      }
      if (preset && pitcher) {
        try {
          const options = await getPitchFilterOptions({
            pitcher_id: String(pitcher.pitcher),
            pitcher_name: "",
          });
          const presetFilters = compareFiltersWithPreset(
            scopedFilters,
            preset as ComparePreset,
            options.game_dates,
          );
          if (presetFilters) {
            const snapshot = await runCompareSearch(presetFilters);
            if (shouldFocusAnswer && snapshot) {
              appendHomeAnswer({ view: "compare", target: focus, query: queryText, compare: snapshot });
            } else {
              triggerCompareFocus(focus || "summary");
            }
            return;
          }
          setAskNotice(
            `Applied the compare scope, but ${skillArgDisplayValue("preset", preset)} is not available for this cached pitcher.`,
          );
        } catch (error) {
          setAskNotice(
            error instanceof Error
              ? `Applied the compare scope, but could not load preset dates: ${error.message}`
              : "Applied the compare scope, but could not load preset dates.",
          );
        }
        return;
      }

      setAskNotice(
        preset
          ? `Applied the compare scope. Use the ${skillArgDisplayValue("preset", preset)} preset to fill the periods.`
          : "Applied the compare scope. Choose the two periods to compare.",
      );
      triggerCompareFocus(focus);
      return;
    }

    const explorerTarget = focus || (call.skill === "get_pitch_heatmap" ? "heatmap" : "");
    const shouldFocusAnswer = Boolean(explorerTarget) && !options.openFullPage;
    const nextHeatmapMode = call.args.mode &&
      ["all", "whiffs", "hard_contact", "in_zone"].includes(String(call.args.mode))
        ? (String(call.args.mode) as HeatmapMode)
        : heatmapMode;
    const nextFilters: PitchFilters = {
      ...initialFilters,
      ...skillArgsToPitchFilters(call.args),
      pitcher_id: "",
    };

    setActiveView(shouldFocusAnswer ? "home" : "explorer");
    setFilters(nextFilters);
    setResults([]);
    setResultCount(0);
    setTotalResultCount(0);
    setPitchSummary(null);
    setHeatmap(null);
    setLastPitchSearchFilters(null);
    setNoResultsDiagnostics([]);
    setNoResultsSuggestions([]);
    setHeatmapMode(nextHeatmapMode);

    setSearchError(null);
    const snapshot = await runPitchSearch(nextFilters, nextHeatmapMode);
    if (shouldFocusAnswer && snapshot) {
      appendHomeAnswer({ view: "explorer", target: explorerTarget, query: queryText, explorer: snapshot });
    } else {
      triggerExplorerFocus(explorerTarget);
    }
  }

  async function applySkillCall() {
    if (!skillCall) return;
    await applyParsedSkillCall(askQuery.trim(), skillCall);
  }

  function updateFilter(name: keyof PitchFilters, value: string) {
    const [balls, strikes] = value.split("-");
    setFilters((currentFilters) => ({
      ...currentFilters,
      [name]: value,
      ...(name === "pitcher_name"
        ? {
            pitcher_id: "",
            season: "",
            single_game: "",
            start_date: "",
            end_date: "",
            pitch_type: "",
            pitch_type_group: "",
            count: "",
            balls: "",
            strikes: "",
            min_velocity: "",
            max_velocity: "",
            batter_hand: "",
            description: "",
            events: "",
            base_state: "",
            count_group: "",
            location_filter: "",
          }
        : {}),
      ...(name === "single_game" ? { start_date: value, end_date: value } : {}),
      ...(name === "start_date" || name === "end_date" ? { single_game: "" } : {}),
      ...(name === "count"
        ? {
            balls: value ? balls : "",
            strikes: value ? strikes : "",
            count_group: "",
          }
        : {}),
    }));
  }

  function selectExplorerPitcher(pitcher: CachedPitcher) {
    setFilters((currentFilters) => ({
      ...currentFilters,
      pitcher_id: String(pitcher.pitcher),
      pitcher_name: formatPersonName(pitcher.player_name),
      season: "",
      single_game: "",
      start_date: "",
      end_date: "",
      pitch_type: "",
      pitch_type_group: "",
      count: "",
      balls: "",
      strikes: "",
      min_velocity: "",
      max_velocity: "",
      batter_hand: "",
      description: "",
      events: "",
      base_state: "",
      count_group: "",
      location_filter: "",
    }));
  }

  function updateCompareFilter(name: keyof CompareFilters, value: string) {
    setCompareFilters((currentFilters) => ({
      ...currentFilters,
      [name]: value,
      ...(name === "pitcher_name"
        ? {
            pitcher_id: "",
            pitch_type: "",
            batter_hand: "",
            a_game: "",
            a_start: "",
            a_end: "",
            b_game: "",
            b_start: "",
            b_end: "",
          }
        : {}),
      ...(name === "a_game" ? { a_start: value, a_end: value } : {}),
      ...(name === "b_game" ? { b_start: value, b_end: value } : {}),
      ...(name === "a_start" || name === "a_end" ? { a_game: "" } : {}),
      ...(name === "b_start" || name === "b_end" ? { b_game: "" } : {}),
    }));
  }

  function selectComparePitcher(pitcher: CachedPitcher) {
    setCompareFilters((currentFilters) => ({
      ...currentFilters,
      pitcher_id: String(pitcher.pitcher),
      pitcher_name: formatPersonName(pitcher.player_name),
      pitch_type: "",
      batter_hand: "",
      a_game: "",
      a_start: "",
      a_end: "",
      b_game: "",
      b_start: "",
      b_end: "",
    }));
  }

  function filterSelectOptions(name: keyof PitchFilters) {
    if (name === "season") {
      return pitchOptions.seasons.map((season) => ({
        value: String(season),
        label: String(season),
      }));
    }
    if (name === "single_game") {
      return pitchOptions.game_dates.map((game) => ({
        value: game.game_date,
        label: [
          formatShortDate(game.game_date),
          game.opponent_team
            ? `vs ${game.opponent_team}`
            : game.away_team && game.home_team
              ? `${game.away_team} at ${game.home_team}`
              : null,
          countLabel(game.pitch_count, "pitch"),
        ]
          .filter(Boolean)
          .join(" - "),
      }));
    }
    if (name === "pitch_type") {
      return pitchOptions.pitch_types.map((pitchType) => ({
        value: pitchType,
        label: formatPitchTypeWithCode(pitchType),
      }));
    }
    if (name === "count") {
      return ["0-0", "0-1", "0-2", "1-0", "1-1", "1-2", "2-0", "2-1", "2-2", "3-0", "3-1", "3-2"].map(
        (count) => ({ value: count, label: count }),
      );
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

  function filterDisplayValue(name: keyof PitchFilters, value: string) {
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
    if (name === "single_game") return formatDate(value);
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
    if (name === "pitch_type_group") return "Pitch Family";
    if (name === "count_group") return "Count Group";
    return filterFields.find((field) => field.name === name)?.label ?? name;
  }

  function activePitchFilters() {
    return Object.entries(filters)
      .filter(
        (entry): entry is [keyof PitchFilters, string] => {
          const value = entry[1];
          if (typeof value !== "string") return false;
          return Boolean(value.trim()) &&
          value !== initialFilters[entry[0] as keyof PitchFilters] &&
          entry[0] !== "pitcher_id" &&
          entry[0] !== "balls" &&
          entry[0] !== "strikes";
        },
      )
      .map(([name, value]) => ({
        name,
        label: filterLabel(name),
        value: filterDisplayValue(name, value),
      }));
  }

  function removePitchFilter(name: keyof PitchFilters) {
    setFilters((currentFilters) => ({
      ...currentFilters,
      [name]: "",
      ...(name === "single_game" ? { start_date: "", end_date: "" } : {}),
      ...(name === "count" ? { balls: "", strikes: "" } : {}),
    }));
  }

  function clearPitchFilters() {
    ++pitchSearchRequestId.current;
    setIsSearching(false);
    setIsHeatmapLoading(false);
    setFilters(initialFilters);
    setResults([]);
    setResultCount(0);
    setTotalResultCount(0);
    setPitchSummary(null);
    setHeatmap(null);
    setResultDataQualityMetrics([]);
    setDataQualityPitchCount(0);
    setNoResultsDiagnostics([]);
    setNoResultsSuggestions([]);
    setLastPitchSearchFilters(null);
    setSearchError(null);
  }

  function compareFieldLabel(name: keyof CompareFilters) {
    if (name === "pitcher_name") return "Pitcher";
    if (name === "pitcher_id") return "Pitcher ID";
    if (name === "pitch_type") return "Pitch Types";
    if (name === "batter_hand") return "Batter Side";
    if (name === "a_game") return "Period 1 Game";
    if (name === "b_game") return "Period 2 Game";
    return compareFields.find((field) => field.name === name)?.label ?? name;
  }

  function activeCompareFilters() {
    return Object.entries(compareFilters)
      .filter(
        (entry): entry is [keyof CompareFilters, string] =>
          Boolean(entry[1]?.trim()) && entry[0] !== "pitcher_id",
      )
      .map(([name, value]) => ({
        name,
        label: compareFieldLabel(name),
        value:
          name === "batter_hand"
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
              ? formatDate(value)
              : name === "a_start" || name === "a_end" || name === "b_start" || name === "b_end"
                ? formatDate(value)
              : value,
      }));
  }

  function removeCompareFilter(name: keyof CompareFilters) {
    setCompareFilters((currentFilters) => ({
      ...currentFilters,
      [name]: "",
      ...(name === "a_game" ? { a_start: "", a_end: "" } : {}),
      ...(name === "b_game" ? { b_start: "", b_end: "" } : {}),
    }));
  }

  function clearCompareFilters() {
    ++compareSearchRequestId.current;
    setIsComparing(false);
    setCompareFilters(initialCompareFilters);
    setComparison(null);
    setCompareError(null);
    setComparePitchTypes([]);
    setCompareHeatmapA(null);
    setCompareHeatmapB(null);
    setDrilldownPitchType(null);
    setDrilldownA([]);
    setDrilldownB([]);
  }

  function updateProfilePitcher(value: string) {
    ++profileLoadRequestId.current;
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

  async function updateProfileSeason(season: string) {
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

    if (nextSummary) return;

    const pitcher = resolvableProfilePitcher();
    if (!pitcher) return;

    const requestId = profileLoadRequestId.current + 1;
    profileLoadRequestId.current = requestId;
    setIsProfileLoading(true);
    setProfileLoadingSeasonCount(1);
    setProfileLoadedSeasonCount(0);

    try {
      const response = await getProfileSummary({
        pitcher_id: String(pitcher.pitcher),
        pitcher_name: "",
        season,
      });
      if (profileLoadRequestId.current !== requestId) return;

      setProfileSeasonSummaries((current) => ({ ...current, [season]: response }));
      setProfileSummary(response);
      setProfileTotalPitchCount(response.pitch_count);
      setProfileLoadedSeasonCount(1);
    } catch (error) {
      if (profileLoadRequestId.current !== requestId) return;
      setProfileError(error instanceof Error ? error.message : "Profile season failed to load");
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
  ) {
    const seasonOptions = profileSeasonOptions(pitcher);
    const activeSeason = seasonOptions.includes(preferredSeason)
      ? preferredSeason
      : seasonOptions[0] ?? "";

    if (!activeSeason) {
      setProfileError("Choose a season before loading a profile.");
      setProfileTotalPitchCount(0);
      setProfileSummary(null);
      setProfileSeasonSummaries({});
      setProfileLoadedSeasonCount(0);
      setProfileLoadingSeasonCount(0);
      return;
    }

    const requestId = profileLoadRequestId.current + 1;
    profileLoadRequestId.current = requestId;

    setProfilePitcherId(String(pitcher.pitcher));
    setProfilePitcherName(formatPersonName(pitcher.player_name));
    setProfileSeason(activeSeason);
    setProfileTotalPitchCount(0);
    setProfileSummary(null);
    setProfileSeasonSummaries({});
    setProfileLoadedSeasonCount(0);
    setProfileLoadingSeasonCount(1);
    setIsProfileLoading(true);
    setProfileError(null);

    try {
      const activeResponse = await getProfileSummary({
        pitcher_id: String(pitcher.pitcher),
        pitcher_name: "",
        season: activeSeason,
      });
      if (profileLoadRequestId.current !== requestId) return;

      setProfileSeasonSummaries({ [activeSeason]: activeResponse });
      setProfileSummary(activeResponse);
      setProfileTotalPitchCount(activeResponse.pitch_count);
      setProfileSeason(activeSeason);
      setProfileLoadedSeasonCount(1);

    } catch (error) {
      if (profileLoadRequestId.current !== requestId) return;
      setProfileTotalPitchCount(0);
      setProfileSummary(null);
      setProfileSeasonSummaries({});
      setProfileLoadedSeasonCount(0);
      setProfileLoadingSeasonCount(0);
      setProfileError(error instanceof Error ? error.message : "Profile failed to load");
    } finally {
      if (profileLoadRequestId.current === requestId) {
        setIsProfileLoading(false);
        setProfileLoadingSeasonCount(0);
      }
    }
  }

  async function loadPitcherProfile() {
    const pitcher = completeProfilePitcher();
    if (!pitcher) {
      setProfileError("Choose a cached pitcher before loading a profile.");
      setProfileTotalPitchCount(0);
      setProfileSummary(null);
      setProfileSeasonSummaries({});
      setProfileLoadedSeasonCount(0);
      setProfileLoadingSeasonCount(0);
      return;
    }

    await loadPitcherProfileForPitcher(pitcher);
  }

  function openProfileInExplorer() {
    const pitcher = completeProfilePitcher();
    if (!pitcher) {
      setProfileError("Choose a cached pitcher before opening Explorer.");
      return;
    }

    clearPitchFilters();
    setFilters({
      ...initialFilters,
      pitcher_id: String(pitcher.pitcher),
      pitcher_name: formatPersonName(pitcher.player_name),
    });
    setActiveView("explorer");
  }

  function openProfileInCompare() {
    const pitcher = completeProfilePitcher();
    if (!pitcher) {
      setProfileError("Choose a cached pitcher before opening Compare.");
      return;
    }

    clearCompareFilters();
    setCompareFilters({
      ...initialCompareFilters,
      pitcher_id: String(pitcher.pitcher),
      pitcher_name: formatPersonName(pitcher.player_name),
    });
    setActiveView("compare");
  }

  function openExplorerPitcherProfile() {
    const pitcher = resolvableExplorerPitcher();
    if (!pitcher) {
      setSearchError("Choose a cached pitcher before opening a profile.");
      return;
    }
    const pitchType = typeof filters.pitch_type === "string" && !filters.pitch_type.includes(",")
      ? filters.pitch_type
      : "";
    openPitcherProfileFromContext({
      pitcher,
      season: filters.season ?? "",
      pitchType,
    });
  }

  function openComparePitcherProfile() {
    const pitcher = resolvableComparePitcher();
    if (!pitcher) {
      setCompareError("Choose a cached pitcher before opening a profile.");
      return;
    }
    const pitchType = compareFilters.pitch_type && !compareFilters.pitch_type.includes(",")
      ? compareFilters.pitch_type
      : "";
    const season = compareFilters.b_end
      ? compareFilters.b_end.slice(0, 4)
      : compareFilters.a_end
        ? compareFilters.a_end.slice(0, 4)
        : "";
    openPitcherProfileFromContext({
      pitcher,
      season,
      pitchType,
    });
  }

  function openPitcherProfileFromContext({
    pitcher,
    pitcherName,
    season = "",
    pitchType = "",
    appliedQuery = "",
  }: {
    pitcher?: CachedPitcher | null;
    pitcherName?: string;
    season?: string;
    pitchType?: string;
    appliedQuery?: string;
  }) {
    const match = pitcher ?? (pitcherName ? bestPitcherNameMatch(pitcherName) : null);
    if (!match) {
      setAskNotice("Choose a cached pitcher before opening a profile.");
      setActiveView("profile");
      return null;
    }

    const seasonOptions = profileSeasonOptions(match);
    const activeSeason = seasonOptions.includes(season) ? season : latestProfileSeason(match);
    setProfilePitcherId(String(match.pitcher));
    setProfilePitcherName(formatPersonName(match.player_name));
    setProfileSeason(activeSeason);
    setProfilePitchType(pitchType);
    setProfileTotalPitchCount(0);
    setProfileSummary(null);
    setProfileSeasonSummaries({});
    setProfileLoadedSeasonCount(0);
    setProfileLoadingSeasonCount(0);
    setProfileError(null);
    setLastAppliedQuery(appliedQuery);
    setActiveView("profile");
    void loadPitcherProfileForPitcher(match, activeSeason);

    return {
      pitcherId: String(match.pitcher),
      pitcherName: formatPersonName(match.player_name),
      season: activeSeason,
      pitchType,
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
            onSelect={selectExplorerPitcher}
            pitchers={pitchers}
            value={filters.pitcher_name ?? ""}
          />
        </label>
      );
    }

    return (
      <label className="filter-field" key={field.name}>
        <span>{field.label}</span>
        {field.type === "select" ? (
          <select
            disabled={isFilterDisabled(field.name)}
            name={field.name}
            value={filters[field.name]}
            onChange={(event) => updateFilter(field.name, event.target.value)}
          >
            <option value="">
              {isFilterDisabled(field.name)
                ? "Select a pitcher first"
                : "Any"}
            </option>
            {filterSelectOptions(field.name).map((option) => (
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
              field.name === "start_date" || field.name === "end_date"
                ? selectedExplorerPitcher()?.first_game_date
                : (field.name === "min_velocity" || field.name === "max_velocity") &&
                    pitchOptions.velocity.min !== null
                ? pitchOptions.velocity.min
                : undefined
            }
            max={
              field.name === "start_date" || field.name === "end_date"
                ? selectedExplorerPitcher()?.last_game_date
                : (field.name === "min_velocity" || field.name === "max_velocity") &&
                    pitchOptions.velocity.max !== null
                ? pitchOptions.velocity.max
                : undefined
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
      setActiveView("explorer");
      setLastAppliedQuery("");
      void runPitchSearch({ ...initialFilters, pitcher_id: String(pitcher.pitcher), pitcher_name: formatPersonName(pitcher.player_name), season: latestProfileSeason(pitcher) }, "all");
    } else {
      void applyParsedSkillCall(`Compare ${formatPersonName(pitcher.player_name)} seasons`, { skill: "compare_pitcher_periods", args: { pitcher_name: formatPersonName(pitcher.player_name), preset: "previous_current_season" }, warnings: [] }, { openFullPage: true });
    }
  }

  async function handleSearch(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runPitchSearch(filters, heatmapMode);
  }

  async function exportAllMatchingPitches() {
    const exportFilters = lastPitchSearchFilters ?? pitcherIdQueryFilters(completePitcherName(filters));
    try {
      downloadBlob("relay-pitches.csv", await downloadPitchCsv(exportFilters));
    } catch (error) {
      setSearchError(error instanceof Error ? error.message : "Pitch export failed");
    }
  }

  async function updateHeatmapMode(mode: HeatmapMode) {
    setHeatmapMode(mode);
    if (!lastPitchSearchFilters) return;

    setIsHeatmapLoading(true);
    setSearchError(null);
    try {
      setHeatmap(await getPitchHeatmap(lastPitchSearchFilters, mode));
    } catch (error) {
      setHeatmap(null);
      setSearchError(error instanceof Error ? error.message : "Heatmap failed");
    } finally {
      setIsHeatmapLoading(false);
    }
  }

  function comparePeriodPitchFilters(
    filters: CompareFilters,
    period: "a" | "b",
    pitchTypeOverride?: string,
  ): PitchFilters {
    const pitcher = selectedPitcherForFilters(filters);
    return {
      pitcher_id: pitcher ? String(pitcher.pitcher) : filters.pitcher_id,
      pitcher_name: "",
      start_date: period === "a" ? filters.a_start : filters.b_start,
      end_date: period === "a" ? filters.a_end : filters.b_end,
      pitch_type: pitchTypeOverride ?? filters.pitch_type,
      batter_hand: filters.batter_hand,
      result_order: "latest",
      limit: "500",
    };
  }

  async function loadCompareHeatmaps(filters: CompareFilters, mode = compareHeatmapMode) {
    setIsCompareHeatmapLoading(true);
    try {
      const [periodA, periodB] = await Promise.all([
        getPitchHeatmap(comparePeriodPitchFilters(filters, "a"), mode),
        getPitchHeatmap(comparePeriodPitchFilters(filters, "b"), mode),
      ]);
      setCompareHeatmapA(periodA);
      setCompareHeatmapB(periodB);
    } finally {
      setIsCompareHeatmapLoading(false);
    }
  }

  async function updateCompareHeatmapMode(mode: HeatmapMode) {
    setCompareHeatmapMode(mode);
    if (!comparison) return;

    try {
      await loadCompareHeatmaps(compareFilters, mode);
    } catch (error) {
      setCompareError(error instanceof Error ? error.message : "Compare heatmaps failed");
    }
  }

  async function loadPitchTypeDrilldown(pitchType: string) {
    if (drilldownPitchType === pitchType) {
      setDrilldownPitchType(null);
      setDrilldownA([]);
      setDrilldownB([]);
      return;
    }

    setDrilldownPitchType(pitchType);
    setIsDrilldownLoading(true);
    setCompareError(null);
    try {
      const [periodA, periodB] = await Promise.all([
        searchPitches({
          ...comparePeriodPitchFilters(compareFilters, "a", pitchType),
          limit: "5000",
        }),
        searchPitches({
          ...comparePeriodPitchFilters(compareFilters, "b", pitchType),
          limit: "5000",
        }),
      ]);
      setDrilldownA(periodA.results);
      setDrilldownB(periodB.results);
    } catch (error) {
      setDrilldownA([]);
      setDrilldownB([]);
      setCompareError(error instanceof Error ? error.message : "Pitch drilldown failed");
    } finally {
      setIsDrilldownLoading(false);
    }
  }

  async function handleCompare(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const searchFilters = completePitcherName(compareFilters);
    await runCompareSearch(searchFilters);
  }

  const pitchTypes = useMemo(
    () => (comparison ? collectPitchTypes(comparison) : []),
    [comparison],
  );
  const visiblePitchTypes = useMemo(
    () =>
      comparePitchTypes.length > 0
        ? pitchTypes.filter((pitchType) => comparePitchTypes.includes(pitchType))
        : pitchTypes,
    [comparePitchTypes, pitchTypes],
  );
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
    () =>
      [...results].sort((a, b) => {
        const comparison = compareSortValues(
          pitchSortValue(a, pitchSort.key),
          pitchSortValue(b, pitchSort.key),
        );
        return pitchSort.direction === "asc" ? comparison : comparison * -1;
      }),
    [results, pitchSort],
  );
  const arsenalSummary = pitchSummary?.arsenal ?? [];
  const activePitchFilterList = useMemo(
    () => activePitchFilters(),
    [filters, pitchOptions],
  );
  const activeCompareFilterList = useMemo(
    () => activeCompareFilters(),
    [compareFilters],
  );
  const sampleQueries = useMemo<DemoQuery[]>(() => {
    if (pitchers.length === 0) {
      return [
        {
          label: "Start with a cached pitcher",
          query: "Kevin Gausman profile",
          detail: "Load a pitcher profile once demo data is available.",
        },
      ];
    }

    const sortedPitchers = [...pitchers].sort((a, b) => b.pitch_count - a.pitch_count);
    const findPitcher = (name: string) =>
      sortedPitchers.find((pitcher) => formatPersonName(pitcher.player_name).toLowerCase() === name.toLowerCase());
    const gausman = findPitcher("Kevin Gausman") ?? sortedPitchers[0];
    const cease = findPitcher("Dylan Cease") ?? sortedPitchers[1] ?? sortedPitchers[0];
    const skubal = findPitcher("Tarik Skubal") ?? sortedPitchers[2] ?? sortedPitchers[0];
    const webb = findPitcher("Logan Webb") ?? sortedPitchers[3] ?? sortedPitchers[0];
    const multiSeasonPitcher =
      (skubal.first_game_date.slice(0, 4) !== skubal.last_game_date.slice(0, 4) ? skubal : null) ??
      sortedPitchers.find(
        (pitcher) =>
          dateFromIso(pitcher.first_game_date).getFullYear() !==
          dateFromIso(pitcher.last_game_date).getFullYear(),
      ) ?? sortedPitchers[0];

    return [
      {
        label: "Pitcher Profile",
        query: `show ${formatPersonName(gausman.player_name)} ${latestProfileSeason(gausman)} splitter profile`,
        detail: "Kevin Gausman / Splitter",
      },
      {
        label: "Pitch Search",
        query: `${formatPersonName(cease.player_name)} curveballs`,
        detail: "Dylan Cease / Curveballs",
      },
      {
        label: "Pitch Mix",
        query: `${formatPersonName(webb.player_name)} pitch mix ${latestProfileSeason(webb)}`,
        detail: "Logan Webb / Arsenal usage",
      },
      {
        label: "Season Compare",
        query: `compare ${formatPersonName(multiSeasonPitcher.player_name)} previous season vs current season same span`,
        detail: "Tarik Skubal / Season changes",
      },
    ];
  }, [cacheMetadata?.pitch_types, pitchers]);

  function openHomeAnswer(answer: HomeAnswer) {
    if (answer.view === "profile" && answer.profile) {
      const pitcher = pitchers.find((candidate) => String(candidate.pitcher) === answer.profile?.pitcherId);
      openPitcherProfileFromContext({
        pitcher,
        pitcherName: answer.profile.pitcherName,
        season: answer.profile.season,
        pitchType: answer.profile.pitchType,
        appliedQuery: answer.query,
      });
      return;
    }

    if (answer.view === "explorer" && answer.explorer) {
      setFilters(answer.explorer.filters);
      setResults(answer.explorer.results);
      setResultCount(answer.explorer.resultCount);
      setTotalResultCount(answer.explorer.totalResultCount);
      setPitchSummary(answer.explorer.pitchSummary);
      setHeatmap(answer.explorer.heatmap);
      setHeatmapMode(answer.explorer.heatmapMode);
      setResultDataQualityMetrics(answer.explorer.dataQualityMetrics);
      setDataQualityPitchCount(answer.explorer.dataQualityPitchCount);
      setNoResultsDiagnostics(answer.explorer.noResultsDiagnostics);
      setNoResultsSuggestions(answer.explorer.noResultsSuggestions ?? []);
      setLastPitchSearchFilters(answer.explorer.filters);
      setLastAppliedQuery(answer.query);
      setExplorerFocus({ target: answer.target, nonce: Date.now() });
      setActiveView("explorer");
      return;
    }

    if (answer.view === "compare" && answer.compare) {
      setCompareFilters(answer.compare.filters);
      setComparison(answer.compare.comparison);
      setCompareHeatmapA(answer.compare.heatmapA);
      setCompareHeatmapB(answer.compare.heatmapB);
      setCompareHeatmapMode(answer.compare.heatmapMode);
      setComparePitchTypes(answer.compare.visiblePitchTypes);
      setLastAppliedQuery(answer.query);
      setCompareFocus({ target: answer.target, nonce: Date.now() });
      setActiveView("compare");
    }
  }

  function renderHomeExplorerAnswer(answer: HomeAnswer) {
    const snapshot = answer.explorer;
    if (!snapshot) return null;

    const emptyFocusedNotice = (
      <div className="focused-empty-notice">
        No pitches matched this query. Try removing or modifying some filters.
      </div>
    );
    const diagnostics = <NoResultsDiagnostics diagnostics={snapshot.noResultsDiagnostics} />;

    if (snapshot.results.length === 0) {
      if (answer.target === "heatmap") {
        return (
          <>
            {emptyFocusedNotice}
            {diagnostics}
            {snapshot.heatmapMode === "hard_contact"
              ? contextualQualityNote(battedBallQualityMessage(snapshot.dataQualityMetrics))
              : null}
            <PitchHeatmap
              heatmap={snapshot.heatmap}
              mode={snapshot.heatmapMode}
              isLoading={Boolean(homeHeatmapLoading[answer.id])}
              onModeChange={(mode) => updateHomeExplorerHeatmap(answer, mode)}
              collapsible={false}
            />
          </>
        );
      }

      if (answer.target === "strike_zone") {
        return (
          <>
            {emptyFocusedNotice}
            {diagnostics}
            <StrikeZoneChart pitches={snapshot.results} />
          </>
        );
      }

      if (answer.target === "movement") {
        return (
          <>
            {emptyFocusedNotice}
            {diagnostics}
            {contextualQualityNote(armAngleQualityMessage(snapshot.dataQualityMetrics))}
            <MovementChart pitches={snapshot.results} />
          </>
        );
      }

      if (answer.target === "table") {
        return (
          <>
            {emptyFocusedNotice}
            {diagnostics}
            {contextualQualityNote(battedBallQualityMessage(snapshot.dataQualityMetrics))}
            <div className="table-wrap">
              <div className="empty-state">
                <p>No pitch rows to show.</p>
              </div>
            </div>
          </>
        );
      }

      return (
        <>
          <div className="empty-state">
            <p>No pitches matched this query. Try removing or modifying some filters.</p>
          </div>
          {diagnostics}
        </>
      );
    }

    if (answer.target === "heatmap") {
      return (
        <>
          {snapshot.heatmapMode === "hard_contact"
            ? contextualQualityNote(battedBallQualityMessage(snapshot.dataQualityMetrics))
            : null}
          <PitchHeatmap
            heatmap={snapshot.heatmap}
            mode={snapshot.heatmapMode}
            isLoading={Boolean(homeHeatmapLoading[answer.id])}
            onModeChange={(mode) => updateHomeExplorerHeatmap(answer, mode)}
            pitcherHand={snapshot.results.find((pitch) => pitch.p_throws)?.p_throws}
            collapsible={false}
          />
        </>
      );
    }

    if (answer.target === "strike_zone") {
      return <StrikeZoneChart pitches={snapshot.results} />;
    }

    if (answer.target === "movement") {
      return (
        <>
          {contextualQualityNote(armAngleQualityMessage(snapshot.dataQualityMetrics))}
          <MovementChart pitches={snapshot.results} />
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
                Availability across all {countLabel(snapshot.dataQualityPitchCount, "matching pitch")} for these filters,
                independent of the display limit.
              </p>
            </div>
          </div>
          <div className="data-quality-grid">
            {snapshot.dataQualityMetrics.map((metric) => (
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
        </section>
      );
    }

    if (answer.target === "table") {
      return (
        <>
          {contextualQualityNote(battedBallQualityMessage(snapshot.dataQualityMetrics))}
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
    const hasSnapshotHeatmaps = Boolean(snapshot.heatmapA && snapshot.heatmapB);
    const isSnapshotHeatmapLoading = Boolean(homeHeatmapLoading[answer.id]);
    const loadHomeHeatmapsButton = (
      <button
        className="secondary-button"
        disabled={isSnapshotHeatmapLoading}
        onClick={() => updateHomeCompareHeatmaps(answer, snapshot.heatmapMode)}
        type="button"
      >
        {isSnapshotHeatmapLoading ? "Loading Heatmaps" : "Load Heatmaps"}
      </button>
    );

    if (answer.target === "movement" || answer.target === "movement_diff") {
      return (
        <CompareMovementChart
          comparison={comparison}
          visiblePitchTypes={snapshot.visiblePitchTypes}
          periodALabel={`Period 1 (${formatShortDateRange(comparison.period_a.start, comparison.period_a.end)})`}
          periodBLabel={`Period 2 (${formatShortDateRange(comparison.period_b.start, comparison.period_b.end)})`}
        />
      );
    }

    if (answer.target === "heatmap" || answer.target === "period_heatmaps") {
      if (!hasSnapshotHeatmaps) {
        return (
          <div className="empty-state bordered-empty">
            <p>Comparison heatmaps are loaded on demand.</p>
            {loadHomeHeatmapsButton}
          </div>
        );
      }

      return (
        <div className="comparison-panels">
          <PitchHeatmap
            collapsible={false}
            heatmap={snapshot.heatmapA}
            mode={snapshot.heatmapMode}
            isLoading={isSnapshotHeatmapLoading}
            onModeChange={(mode) => updateHomeCompareHeatmaps(answer, mode)}
            pitcherHand={comparison.pitcher_hand}
            subtitle={formatDateRange(comparison.period_a.start, comparison.period_a.end)}
            title="Period 1 Heatmap"
          />
          <PitchHeatmap
            collapsible={false}
            heatmap={snapshot.heatmapB}
            mode={snapshot.heatmapMode}
            isLoading={isSnapshotHeatmapLoading}
            onModeChange={(mode) => updateHomeCompareHeatmaps(answer, mode)}
            pitcherHand={comparison.pitcher_hand}
            subtitle={formatDateRange(comparison.period_b.start, comparison.period_b.end)}
            title="Period 2 Heatmap"
          />
        </div>
      );
    }

    if (answer.target === "location_delta") {
      if (!hasSnapshotHeatmaps) {
        return (
          <div className="empty-state bordered-empty">
            <p>Location share deltas are loaded on demand.</p>
            {loadHomeHeatmapsButton}
          </div>
        );
      }

      return (
        <CompareDeltaHeatmap
          periodA={snapshot.heatmapA}
          periodB={snapshot.heatmapB}
          isLoading={isSnapshotHeatmapLoading}
          periodAStart={comparison.period_a.start}
          periodAEnd={comparison.period_a.end}
          periodBStart={comparison.period_b.start}
          periodBEnd={comparison.period_b.end}
          pitcherHand={comparison.pitcher_hand}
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
    if (!comparisonName.trim()) return;
    const next = [
      {
        id: crypto.randomUUID(),
        name: comparisonName.trim(),
        filters: compareFilters,
        created_at: new Date().toISOString(),
      },
      ...savedComparisons,
    ];
    setSavedComparisons(next);
    window.localStorage.setItem("relay.savedComparisons", JSON.stringify(next));
    setComparisonName("");
  }

  function storedQueryMeta(query: StoredQuery) {
    const target = query.target ? focusLabel(query.target) : skillNameLabel(query.skill);
    const viewLabel =
      query.view === "compare" ? "Compare" : query.view === "profile" ? "Pitcher Profile" : "Explorer";
    return `${viewLabel} | ${target}`;
  }

  function renderStoredQueryGroup(title: string, queries: StoredQuery[], canRemove = false) {
    if (queries.length === 0) return null;

    return (
      <div className="query-library-group">
        <span>{title}</span>
        <div className="query-library-list">
          {queries.map((query) => (
            <div className="query-library-item" key={query.id}>
              <button
                className="query-library-button"
                onClick={() => void openStoredQuery(query)}
                type="button"
              >
                <strong>{query.query}</strong>
                <small>{storedQueryMeta(query)}</small>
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
      </div>
    );
  }

  return (
    <main className="app-shell" id="workspace">
      <a className="skip-link" href="#workspace-content">Skip to workspace</a>
      <header className="app-header">
        <div className="workspace-brand">
          <img src="/favicon.svg" alt="" width="32" height="32" />
          <div><h1>Relay<span className="brand-rule" aria-hidden="true">/</span></h1><p>Baseball research</p></div>
        </div>
        <div className="header-actions">
          <button
            className={activeView === "data" ? "demo-data-button is-active" : "demo-data-button"}
            onClick={() => setActiveView("data")}
            title={freshness ? `Open demo data coverage: ${freshness}` : "Open demo data coverage"}
            type="button"
          >
            <Icon name="database" />
            <span>
              <strong>Demo Data</strong>
              <small>{dataSummary ?? "Coverage"}</small>
            </span>
          </button>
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

      <nav className="view-tabs" aria-label="Relay views">
        <button
          className={activeView === "home" ? "view-tab is-active" : "view-tab"}
          aria-current={activeView === "home" ? "page" : undefined}
          onClick={() => setActiveView("home")}
          type="button"
        >
          Home
        </button>
        <button
          className={activeView === "profile" ? "view-tab is-active" : "view-tab"}
          aria-current={activeView === "profile" ? "page" : undefined}
          onClick={() => {
            setActiveView("profile");
          }}
          type="button"
        >
          Pitcher Profile
        </button>
        <button
          className={activeView === "explorer" ? "view-tab is-active" : "view-tab"}
          aria-current={activeView === "explorer" ? "page" : undefined}
          onClick={() => {
            setActiveView("explorer");
          }}
          type="button"
        >
          Pitch Explorer
        </button>
        <button
          className={activeView === "compare" ? "view-tab is-active" : "view-tab"}
          aria-current={activeView === "compare" ? "page" : undefined}
          onClick={() => {
            setActiveView("compare");
          }}
          type="button"
        >
          Compare
        </button>
      </nav>
      <div id="workspace-content" tabIndex={-1} />
      <Suspense fallback={<div className="route-loading" role="status">Opening workspace...</div>}>
      <section className="home-section" hidden={activeView !== "home"} aria-labelledby="home-title">
        <div className="home-copy">
          <h2 id="home-title">Research desk</h2>
          <p>Pitchers, pitch characteristics, and changes over time.</p>
        </div>
        <section className="ask-relay-panel" aria-label="Ask Relay">
          <form className="ask-relay-form" onSubmit={handleAskRelay}>
            <label className="ask-relay-field">
              <span>What do you want to see?</span>
              <input
                value={askQuery}
                onChange={(event) => setAskQuery(event.target.value)}
                placeholder="Skenes fastballs over 97 as a heatmap"
                type="text"
              />
            </label>
            <button className="search-button" disabled={isParsingQuery || !askQuery.trim()} type="submit">
              {isParsingQuery ? "Working..." : "Ask Relay"}
            </button>
          </form>
          <div className="query-examples" aria-label="Guided demo questions">
            <span>Explore the dataset</span>
            {sampleQueries.map((example) => (
              <button
                key={example.label}
                disabled={isParsingQuery || pitchers.length === 0}
                type="button"
                onClick={() => void openStoredQuery({ id: example.label, query: example.query, skill: "search_pitches", target: "", view: "explorer", created_at: "" })}
              >
                <strong>{example.label}</strong>
                <small>{example.detail}</small>
                <span aria-hidden="true" className="demo-link-arrow">&rarr;</span>
              </button>
            ))}
          </div>
          {savedQueries.length > 0 || recentQueries.length > 0 ? (
            <div className="query-library" aria-label="Saved and recent questions">
              {renderStoredQueryGroup("Saved", savedQueries, true)}
              {renderStoredQueryGroup("Recent", recentQueries)}
            </div>
          ) : null}
          {askError ? <div className="error-banner">{askError}</div> : null}
          {askNotice ? <div className="inline-note">{askNotice}</div> : null}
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
                  <span>Ready to Show</span>
                  <strong>{skillNameLabel(skillCall.skill)}</strong>
                </div>
                <div className="skill-preview-actions">
                  <button className="secondary-button" onClick={saveCurrentQuery} type="button">
                    Save Query
                  </button>
                  <button className="secondary-button" onClick={applySkillCall} type="button">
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
        </section>
        <PitcherIndex pitchers={pitchers} loading={isDataRefreshing} error={pitcherError} pins={pins} onTogglePin={togglePin} onOpen={openIndexedPitcher} />
        {homeAnswers.length > 0 ? (
          <section className="home-answer-stack" aria-label="Relay answers">
            {homeAnswers.map((answer) => {
              const isCollapsed = Boolean(collapsedHomeAnswers[answer.id]);
              return (
                <article className="home-answer-card" key={answer.id}>
                  <header className="focused-answer-header">
                    <button
                      aria-label={isCollapsed ? "Expand answer" : "Collapse answer"}
                      className="disclosure-button"
                      onClick={() => toggleHomeAnswer(answer.id)}
                      title={isCollapsed ? "Expand" : "Collapse"}
                      type="button"
                    >
                      <Icon name={isCollapsed ? "chevronRight" : "chevronDown"} />
                    </button>
                    <div>
                      <span>Showing</span>
                      <strong>{focusLabel(answer.target)}</strong>
                    </div>
                    <p>
                      <span>You asked:</span> {answer.query}
                    </p>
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
                        className="secondary-button compact-action-button"
                        onClick={() => removeHomeAnswer(answer.id)}
                        title="Remove answer"
                        type="button"
                      >
                        Remove
                      </button>
                    </div>
                  </header>
                  <div className="home-answer-content" hidden={isCollapsed}>
                    {renderHomeAnswerContent(answer)}
                  </div>
                </article>
              );
            })}
          </section>
        ) : null}
      </section>
      <datalist id="pitch-descriptions">
        {pitchOptions.descriptions.map((description) => (
          <option key={description} value={description} label={formatDescription(description)} />
        ))}
      </datalist>
      <datalist id="pitch-events">
        {pitchOptions.events.map((event) => (
          <option key={event} value={event} label={formatEvent(event)} />
        ))}
      </datalist>

      {activeView === "data" ? <DataView
        cacheMetadata={cacheMetadata}
        formatDate={formatDate}
        hidden={activeView !== "data"}
        isRefreshing={isDataRefreshing}
        onOpenPitcher={openIndexedPitcher}
        pins={pins}
        onTogglePin={togglePin}
        onRefresh={() => {
          void refreshCacheData();
        }}
        pitcherError={pitcherError}
        pitchers={pitchers}
      /> : null}

      {activeView === "profile" ? <PitcherProfileView
        hidden={activeView !== "profile"}
        context={{
          pitcherError,
          pitchers,
          profilePitcherName,
          profileSeason,
          profilePitchType,
          profileAnalysis,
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
          resolvableProfilePitcher,
          isProfileLoading,
          profileLoadedSeasonCount,
          profileLoadingSeasonCount,
          profileError,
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
          openProfileInCompare,
          copyCurrentUrl,
          shareNotice,
        }}
      /> : null}

      {activeView === "explorer" ? <PitchExplorerView
        hidden={activeView !== "explorer"}
        context={{
          API_URL,
          pitcherError,
          pitchOptionsError,
          filters,
          selectedExplorerPitcher,
          formatDate,
          formatPersonName,
          resolvableExplorerPitcher,
          renderPitchFilterField,
          pitchField,
          activePitchFilterList,
          removePitchFilter,
          isSearching,
          clearPitchFilters,
          openExplorerPitcherProfile,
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
          heatmap,
          heatmapMode,
          isHeatmapLoading,
          updateHeatmapMode,
          renderSortableHeader,
          sortedResults,
          formatValue,
          formatBreak,
          formatDescription,
          formatEvent,
          dataQualityMetrics: resultDataQualityMetrics,
          dataQualityPitchCount,
          noResultsDiagnostics,
          noResultsSuggestions,
          applyNoResultsSuggestion,
          copyCurrentUrl,
          shareNotice,
          explorerFocus,
          lastAppliedQuery: activeView === "explorer" ? lastAppliedQuery : "",
          focusedResultTarget: ""
        }}
      /> : null}

      {activeView === "compare" ? <CompareView
        hidden={activeView !== "compare"}
        context={{
          API_URL,
          handleCompare,
          pitcherError,
          pitchers,
          compareDateRange,
          formatDate,
          formatPersonName,
          compareFilters,
          completePitcherName,
          updateCompareFilter,
          selectComparePitcher,
          compareOptions,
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
          compareError,
          comparison,
          searchFiltersPitcherName,
          comparisonName,
          setComparisonName,
          saveCurrentComparison,
          downloadCsv,
          visiblePitchTypes,
          savedComparisons,
          setCompareFilters,
          runCompareSearch,
          setComparePitchTypes,
          pitchTypes,
          comparePitchTypes,
          topUsageDelta,
          formatDelta,
          formatDeltaWithUnit,
          compareHeatmapA,
          compareHeatmapB,
          compareHeatmapMode,
          isCompareHeatmapLoading,
          loadCompareHeatmaps,
          updateCompareHeatmapMode,
          formatDateRange,
          formatRate,
          formatNumber,
          formatNumberWithUnit,
          drilldownPitchType,
          loadPitchTypeDrilldown,
          isDrilldownLoading,
          drilldownA,
          drilldownB,
          setDrilldownPitchType,
          setDrilldownA,
          setDrilldownB,
          formatBatter,
          formatDescription,
          formatEvent,
          copyCurrentUrl,
          shareNotice,
          compareFocus,
          lastAppliedQuery: activeView === "compare" ? lastAppliedQuery : "",
          focusedResultTarget: ""
        }}
      /> : null}
      </Suspense>
      <Methodology />
      <footer className="workspace-footer"><span>Relay / Statcast analytics</span><span>{dataSummary ?? "Curated demo dataset"}</span></footer>
    </main>
  );
}

export default App;

