import type { CompareFilters, HeatmapMode, PitchFilters } from "./api";

export type ActiveView = "home" | "data" | "profile" | "explorer" | "compare" | "teams";
export type TeamScope = { team: string; season: string };
export type ProfileScope = { pitcherId: string; pitcherName: string; season: string; pitchType: string };
export type ProfileAnalysis = "Shape" | "Outcomes" | "Tracking";
export type ExplorerTab = "overview" | "locations" | "movement" | "log";
export type ExplorerLocationPanel = "heatmap" | "strike_zone";

export function explorerLocationPanelForTarget(target: string | null): ExplorerLocationPanel | null {
  return target === "heatmap" || target === "strike_zone" ? target : null;
}
export type CompareSection = "summary" | "movement" | "location_delta" | "period_heatmaps" | "comparison_table" | "period_tables";
export type ComparePresentation = { section: CompareSection; pitchTypes: string[] | null };
export const defaultComparePresentation: ComparePresentation = { section: "summary", pitchTypes: null };

export function compareSectionForTarget(target: string | null): CompareSection {
  switch (target) {
    case "movement_diff": case "movement": return "movement";
    case "heatmap": case "period_heatmaps": return "period_heatmaps";
    case "table": case "comparison_table": return "comparison_table";
    case "location_delta": case "period_tables": return target;
    default: return "summary";
  }
}

export function readComparePitchDisplay(values: unknown): string[] | null {
  if (!Array.isArray(values) || !values.every(code => typeof code === "string" && /^[A-Z0-9]{1,6}$/.test(code))) return null;
  return [...new Set<string>(values)].slice(0, 40).sort();
}

export function explorerTabForTarget(target: string): ExplorerTab {
  if (target === "heatmap" || target === "strike_zone") return "locations";
  if (target === "movement") return "movement";
  if (target === "table") return "log";
  return "overview";
}
export const initialFilters: PitchFilters = {
  pitcher_id: "",
  pitcher_name: "",
  team: "",
  season: "",
  single_game: "",
  game_pk: "",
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
export const initialCompareFilters: CompareFilters = {
  pitcher_id: "",
  b_pitcher_id: "",
  pitcher_name: "",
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
};

export type RouteState = {
  activeView: ActiveView;
  pitchFilters: PitchFilters;
  explorerTab: ExplorerTab;
  explorerLocationPanel: ExplorerLocationPanel | null;
  teamScope: TeamScope;
  compareFilters: CompareFilters;
  comparePresentation: ComparePresentation;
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

const pitchUrlFields = Object.keys(initialFilters) as Array<keyof PitchFilters>;
const compareUrlFields = Object.keys(initialCompareFilters) as Array<keyof CompareFilters>;

function appendTeamScope(params: URLSearchParams, scope: TeamScope) {
  if (scope.team) params.set("team", scope.team);
  if (scope.season) params.set("season", scope.season);
}

export function teamHref(scope: TeamScope) {
  const params = new URLSearchParams({ view: "teams" });
  appendTeamScope(params, scope);
  return `?${params}`;
}

function appendProfileScope(params: URLSearchParams, scope: ProfileScope) {
  for (const [key, value] of [["pitcher_id", scope.pitcherId], ["pitcher_name", scope.pitcherName], ["season", scope.season], ["pitch_type", scope.pitchType]]) {
    if (value.trim()) params.set(key, value.trim());
  }
}

export function profileHref(scope: ProfileScope) {
  const params = new URLSearchParams({ view: "profile" });
  appendProfileScope(params, scope);
  return `?${params}`;
}

function validActiveView(value: string | null): ActiveView {
  return value === "data" || value === "profile" || value === "explorer" || value === "compare" || value === "teams" || value === "home" ? value : "home";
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

  if (nextFilters.single_game && !nextFilters.start_date && !nextFilters.end_date) {
    nextFilters.start_date = nextFilters.end_date = nextFilters.single_game;
  }
  if (nextFilters.single_game && (nextFilters.single_game !== nextFilters.start_date || nextFilters.single_game !== nextFilters.end_date)) {
    nextFilters.single_game = "";
    nextFilters.game_pk = "";
  }
  if (nextFilters.count && /^[0-3]-[0-2]$/.test(nextFilters.count) && !nextFilters.balls && !nextFilters.strikes) {
    [nextFilters.balls, nextFilters.strikes] = nextFilters.count.split("-");
  }
  nextFilters.count = nextFilters.balls && nextFilters.strikes ? `${nextFilters.balls}-${nextFilters.strikes}` : "";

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

  for (const side of ["a", "b"] as const) {
    const game = nextFilters[`${side}_game`];
    if (!game) continue;
    const start = nextFilters[`${side}_start`];
    const end = nextFilters[`${side}_end`];
    if (!start && !end) {
      nextFilters[`${side}_start`] = nextFilters[`${side}_end`] = game;
    } else if (start !== game || end !== game) {
      nextFilters[`${side}_game`] = "";
      nextFilters[`${side}_game_pk`] = "";
    }
  }

  return { filters: nextFilters, hasFilters };
}

export function readRouteState(): RouteState {
  const params = new URLSearchParams(window.location.search);
  const activeView = validActiveView(params.get("view"));
  // A pitcher or season in one deep link isn't an applied search in other workspaces.
  const pitchRoute = pitchFiltersFromParams(activeView === "explorer" ? params : new URLSearchParams());
  const compareRoute = compareFiltersFromParams(activeView === "compare" ? params : new URLSearchParams());
  const profile = activeView === "profile" ? params : new URLSearchParams();
  const tab = params.get("tab");

  return {
    activeView,
    pitchFilters: pitchRoute.filters,
    explorerTab: tab === "locations" || tab === "movement" || tab === "log" ? tab : "overview",
    explorerLocationPanel: tab === "locations" ? explorerLocationPanelForTarget(params.get("panel")) : null,
    teamScope: activeView === "teams" ? { team: params.get("team") ?? "", season: params.get("season") ?? "" } : { team: "", season: "" },
    compareFilters: compareRoute.filters,
    comparePresentation: {
      section: compareSectionForTarget(params.get("section")),
      pitchTypes: params.get("show_pitches") === "none" ? [] : readComparePitchDisplay(params.get("show_pitches")?.split(",")),
    },
    profilePitcherId: profile.get("pitcher_id") ?? "",
    profilePitcherName: profile.get("pitcher_name") ?? "",
    profileSeason: profile.get("season") ?? "",
    profilePitchType: profile.get("pitch_type") ?? "",
    profileAnalysis: params.get("analysis") === "Outcomes" ? "Outcomes" : params.get("analysis") === "Tracking" ? "Tracking" : "Shape",
    profileBucket: params.get("bucket") === "month" ? "month" : "game",
    heatmapMode: validHeatmapMode(activeView === "explorer" ? params.get("mode") : null),
    compareHeatmapMode: validHeatmapMode(activeView === "compare" ? params.get("mode") : null),
    hasPitchFilters: pitchRoute.hasFilters,
    hasCompareFilters: compareRoute.hasFilters,
    hasProfilePitcher: Boolean(profile.get("pitcher_id") || profile.get("pitcher_name")),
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

export function explorerHref(filters: PitchFilters) {
  const params = new URLSearchParams({ view: "explorer" });
  appendFilterParams(params, filters, initialFilters);
  return `?${params}`;
}

export function routeUrl(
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
  explorerTab: ExplorerTab = "overview",
  teamScope?: TeamScope,
  comparePresentation = defaultComparePresentation,
  explorerLocationPanel: ExplorerLocationPanel | null = null,
) {
  const params = new URLSearchParams();
  if (activeView !== "home") params.set("view", activeView);

  if (activeView === "explorer") {
    appendFilterParams(params, pitchFilters, initialFilters);
    if (heatmapMode !== "all") params.set("mode", heatmapMode);
    if (explorerTab !== "overview") params.set("tab", explorerTab);
    if (explorerTab === "locations" && explorerLocationPanel) params.set("panel", explorerLocationPanel);
  }

  if (activeView === "compare") {
    appendFilterParams(params, compareFilters, initialCompareFilters);
    if (compareHeatmapMode !== "all") params.set("mode", compareHeatmapMode);
    if (comparePresentation.section !== "summary") params.set("section", comparePresentation.section);
    if (comparePresentation.pitchTypes !== null) {
      params.set("show_pitches", comparePresentation.pitchTypes.length ? comparePresentation.pitchTypes.join(",") : "none");
    }
  }

  if (activeView === "teams" && teamScope) {
    appendTeamScope(params, teamScope);
  }

  if (activeView === "profile") {
    appendProfileScope(params, { pitcherId: profilePitcherId, pitcherName: profilePitcherName, season: profileSeason, pitchType: profilePitchType });
    if (profileAnalysis !== "Shape") params.set("analysis", profileAnalysis);
    if (profileBucket !== "game") params.set("bucket", profileBucket);
  }

  const query = params.toString();
  return `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`;
}
