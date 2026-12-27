const API_URL = import.meta.env.VITE_API_URL ?? (import.meta.env.PROD ? "" : "http://localhost:8000");

export type HealthResponse = {
  status: string;
};

export async function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return requestJson("/health", "Backend health", { signal });
}

export type PitchFilters = {
  pitcher_id?: string;
  pitcher_name?: string;
  team?: string;
  season?: string;
  single_game?: string;
  game_pk?: string;
  start_date?: string;
  end_date?: string;
  pitch_type?: string | string[];
  pitch_type_group?: string;
  count?: string;
  balls?: string;
  strikes?: string;
  min_velocity?: string;
  max_velocity?: string;
  batter_hand?: string;
  description?: string;
  events?: string;
  base_state?: string;
  count_group?: string;
  location_filter?: string;
  result_order?: string;
  limit?: string;
};

export type PitchResult = {
  game_date: string | null;
  game_pk?: number | null;
  player_name: string | null;
  pitcher: number | null;
  batter: number | null;
  batter_name: string | null;
  p_throws: string | null;
  stand: string | null;
  pitch_type: string | null;
  release_speed: number | null;
  release_spin_rate: number | null;
  release_pos_x: number | null;
  release_pos_z: number | null;
  arm_angle: number | null;
  pfx_x: number | null;
  pfx_z: number | null;
  plate_x: number | null;
  plate_z: number | null;
  launch_speed: number | null;
  launch_angle: number | null;
  bb_type: string | null;
  hit_distance_sc: number | null;
  estimated_ba_using_speedangle: number | null;
  estimated_woba_using_speedangle: number | null;
  woba_value: number | null;
  balls: number | null;
  strikes: number | null;
  description: string | null;
  events: string | null;
  on_1b: number | null;
  on_2b: number | null;
  on_3b: number | null;
};

export type CachedPitcher = {
  seasons?: number[];
  pitcher: number;
  player_name: string;
  pitch_count: number;
  first_game_date: string;
  last_game_date: string;
};

export type CachedPitchersResponse = {
  count: number;
  results: CachedPitcher[];
};

export type TeamCoverage = {
  team: string;
  season: number;
  pitch_count: number;
  pitcher_count: number;
  game_count: number;
};

export type TeamMetrics = {
  pitch_count: number;
  game_count: number;
  zone_rate: number | null;
  strike_rate: number | null;
  whiff_rate: number | null;
};

export type TeamProfile = {
  team: string;
  season: number;
  summary: TeamMetrics & { pitcher_count: number; first_game_date: string; last_game_date: string };
  pitchers: (TeamMetrics & { pitcher: number; player_name: string })[];
  arsenal: (TeamMetrics & { pitch_type: string; velocity: number | null; spin: number | null })[];
  months: (TeamMetrics & { month: string })[];
};

export type DataQualityMetric = {
  key: string;
  label: string;
  fields: string[];
  denominator: "all_pitches" | "balls_in_play" | string;
  denominator_count: number;
  available_count: number;
  missing_count: number;
  missing_rate: number | null;
  available_rate: number | null;
  missing_fields: string[];
};

export type CacheMetadataResponse = {
  path: string;
  file_size_bytes: number;
  pitch_count: number;
  pitcher_count: number;
  first_game_date: string | null;
  last_game_date: string | null;
  seasons: number[];
  pitch_types: string[];
  data_quality: {
    pitch_count: number;
    metrics: DataQualityMetric[];
  };
  source?: "manifest" | "manifest+duckdb" | "duckdb" | string;
  manifest?: {
    path: string;
    generated_at: string | null;
    date_range: {
      start: string;
      end: string;
    } | null;
  };
};

export type PitchDataQualityResponse = {
  pitch_count: number;
  metrics: DataQualityMetric[];
};

export type PitchFilterOptions = {
  seasons: number[];
  game_dates: Array<{
    game_date: string;
    game_pk?: number | null;
    away_team: string | null;
    home_team: string | null;
    opponent_team: string | null;
    pitch_count: number;
  }>;
  pitch_types: string[];
  batter_hands: string[];
  descriptions: string[];
  events: string[];
  velocity: {
    min: number | null;
    max: number | null;
  };
};

export type PitchSearchResponse = {
  count: number;
  total_count: number;
  results: PitchResult[];
};

export type PitchArsenalSummary = {
  pitch_type: string;
  count: number;
  velocity: number | null;
  spin: number | null;
  ivb: number | null;
  hb: number | null;
  strikes: number;
  whiffs: number;
  located_count: number;
  zone_count: number;
  balls_in_play: number;
  contacted_count: number;
  hard_contact_count: number;
  average_exit_velocity: number | null;
  max_exit_velocity: number | null;
};

export type PitchSummaryResponse = {
  pitch_count: number;
  arsenal: PitchArsenalSummary[];
};

export type ProfileSummaryMetrics = {
  strike_rate: number | null;
  whiff_rate: number | null;
  zone_rate: number | null;
};

export type ProfileArsenalPitch = {
  pitch_type: string;
  count: number;
  velocity: number | null;
  spin: number | null;
  ivb: number | null;
  hb: number | null;
  strikes: number;
  whiffs: number;
  located_count: number;
  zone_count: number;
};

export type ProfileBucketRow = {
  bucket: string;
  game_pk?: number | null;
  pitch_type: string;
  count: number;
  velocity: number | null;
  spin: number | null;
  ivb: number | null;
  hb: number | null;
  arm_angle: number | null;
  strikes: number;
  whiffs: number;
  located_count: number;
  zone_count: number;
  balls_in_play: number;
  contacted_count: number;
  hard_contact_count: number;
  average_exit_velocity: number | null;
  max_exit_velocity: number | null;
};

export type ProfileSummaryResponse = {
  pitch_count: number;
  metrics: ProfileSummaryMetrics;
  arsenal: ProfileArsenalPitch[];
  clubs?: { team: string; pitch_count: number }[];
  bucketed: {
    game: ProfileBucketRow[];
    month: ProfileBucketRow[];
  };
};

export type HeatmapMode = "all" | "whiffs" | "hard_contact" | "in_zone";

export type PitchHeatmapCell = {
  x_bin: number;
  z_bin: number;
  x_start: number;
  x_end: number;
  z_start: number;
  z_end: number;
  count: number;
  share: number;
  density: number;
  average_velocity: number | null;
  velocity_count?: number;
  average_exit_velocity: number | null;
  exit_velocity_count?: number;
  max_exit_velocity: number | null;
  top_pitch_type: string | null;
  top_pitch_count: number | null;
  top_pitch_share: number;
  pitch_type_counts?: Record<string, number>;
};

export type PitchHeatmapResponse = {
  mode: HeatmapMode;
  x_bins: number;
  z_bins: number;
  domain: {
    x_min: number;
    x_max: number;
    z_min: number;
    z_max: number;
  };
  total_count: number;
  max_count: number;
  cells: PitchHeatmapCell[];
};

export type CompareFilters = {
  pitcher_id: string;
  b_pitcher_id?: string;
  pitcher_name: string;
  pitch_type: string;
  batter_hand: string;
  a_game: string;
  a_game_pk?: string;
  a_start: string;
  a_end: string;
  b_game: string;
  b_game_pk?: string;
  b_start: string;
  b_end: string;
};

export type PitchUsageMetric = {
  count: number;
  rate: number | null;
};

export type PeriodMetrics = {
  pitch_count: number;
  pitch_usage: Record<string, PitchUsageMetric>;
  average_velocity: Record<string, number>;
  average_spin_rate: Record<string, number>;
  average_induced_vertical_break: Record<string, number>;
  average_horizontal_break: Record<string, number>;
  movement_samples?: Record<string, { horizontal: number; vertical: number }>;
  average_arm_angle: Record<string, number>;
  strike_rate_by_pitch_type: Record<string, number | null>;
  whiff_rate_by_pitch_type: Record<string, number | null>;
  zone_rate_by_pitch_type: Record<string, number | null>;
  arm_angle: number | null;
  strike_rate: number | null;
  whiff_rate: number | null;
  zone_rate: number | null;
  pitcher_hand: string | null;
};

export type CompareDelta = {
  pitch_count: number;
  pitch_usage: Record<string, PitchUsageMetric>;
  average_velocity: Record<string, number | null>;
  average_spin_rate: Record<string, number | null>;
  average_induced_vertical_break: Record<string, number | null>;
  average_horizontal_break: Record<string, number | null>;
  average_arm_angle: Record<string, number | null>;
  strike_rate_by_pitch_type: Record<string, number | null>;
  whiff_rate_by_pitch_type: Record<string, number | null>;
  zone_rate_by_pitch_type: Record<string, number | null>;
  arm_angle: number | null;
  strike_rate: number | null;
  whiff_rate: number | null;
  zone_rate: number | null;
};

export type PitcherCompareResponse = {
  pitcher_id: number;
  pitcher_hand: string | null;
  filters: {
    pitch_type: string | null;
    batter_hand: string | null;
  };
  period_a: {
    start: string;
    end: string;
    metrics: PeriodMetrics;
  };
  period_b: {
    pitcher_id?: number;
    start: string;
    end: string;
    metrics: PeriodMetrics;
  };
  deltas: CompareDelta;
  chart_data?: {
    heatmap_mode: HeatmapMode;
    heatmaps: {
      period_a: PitchHeatmapResponse;
      period_b: PitchHeatmapResponse;
    };
  };
};

export type SavedComparison = {
  id: string;
  name: string;
  filters: CompareFilters;
  heatmap_mode: HeatmapMode;
  presentation?: import("./routes").ComparePresentation;
  created_at: string;
};

export type RelaySkill =
  | "search_pitches"
  | "get_pitch_heatmap"
  | "compare_pitcher_periods"
  | "summarize_arsenal"
  | "summarize_movement"
  | "open_pitcher_profile";

export type RelaySkillCall = {
  skill: RelaySkill;
  args: Record<string, string | number | boolean | null | undefined>;
  warnings: string[];
  parser?: string;
};

function rethrowCancellation(error: unknown, signal?: AbortSignal | null): void {
  signal?.throwIfAborted();
  if (error && typeof error === "object" && "name" in error && error.name === "AbortError") throw error;
}

const validationMessages: Record<string, string> = {
  "min_velocity must be less than or equal to max_velocity": "Minimum velocity must not exceed maximum velocity.",
  "a_start must be before or equal to a_end": "Period A must start on or before its end date.",
  "b_start must be before or equal to b_end": "Period B must start on or before its end date.",
  "pitcher_id or pitcher_name is required": "Select a pitcher first.",
  "pitcher_id or pitcher_name is required for profile pitches": "Select a pitcher first.",
  "pitcher_id or pitcher_name is required for profile summary": "Select a pitcher first.",
  "season is required for profile pitches": "Select a season first.",
  "season is required for profile summary": "Select a season first.",
};

async function responseError(response: Response, fallback: string, signal?: AbortSignal | null) {
  // Only recognized client errors are safe to show; server details can contain SQL and paths.
  if (response.status !== 404 && response.status !== 422) return fallback;
  try {
    const body: unknown = await response.json();
    if (body && typeof body === "object" && "detail" in body && typeof body.detail === "string") {
      if (response.status === 404 && body.detail.startsWith("Statcast parquet file not found:")) {
        return "The Statcast cache is unavailable. Try again once the dataset is available.";
      }
      if (response.status === 422 && Object.hasOwn(validationMessages, body.detail)) {
        return validationMessages[body.detail];
      }
    }
  } catch (error) {
    rethrowCancellation(error, signal);
  }

  return fallback;
}

function friendlyApiError(action: string, status: number) {
  if (status === 404) return `${action} was not found in the demo data.`;
  if (status === 400 || status === 422) return `${action} could not be completed. Check your inputs and try again.`;
  if (status === 408 || status === 425 || status === 429) {
    return `${action} is taking longer than expected. Try again in a moment.`;
  }
  if (status >= 500) return `${action} is temporarily unavailable. Try again in a moment.`;
  return `${action} could not be completed.`;
}

async function request<T>(
  path: string,
  action: string,
  options: RequestInit,
  readBody: (response: Response) => Promise<T>,
): Promise<T> {
  let response: Response;
  try {
    options.signal?.throwIfAborted();
    response = await fetch(`${API_URL}${path}`, options);
    options.signal?.throwIfAborted();
  } catch (error) {
    rethrowCancellation(error, options.signal);
    throw new Error(`${action} could not connect to Relay. Check your connection and try again.`);
  }

  if (!response.ok) {
    const message = await responseError(response, friendlyApiError(action, response.status), options.signal);
    options.signal?.throwIfAborted();
    throw new Error(message);
  }

  try {
    const body = await readBody(response);
    options.signal?.throwIfAborted();
    return body;
  } catch (error) {
    rethrowCancellation(error, options.signal);
    throw new Error(`${action} returned an unreadable response. Try again in a moment.`);
  }
}

function requestJson<T>(path: string, action: string, options: RequestInit = {}): Promise<T> {
  return request(path, action, options, async (response) => {
    const body: unknown = await response.json();
    // All JSON endpoints return objects, never null, arrays, or scalar JSON values.
    if (body === null || typeof body !== "object" || Array.isArray(body)) {
      throw new Error("Expected a JSON object");
    }
    return body as T;
  });
}

export async function getPitchers(signal?: AbortSignal): Promise<CachedPitchersResponse> {
  return requestJson("/pitchers", "Cached pitchers", { signal });
}

export function getTeamCoverage(signal?: AbortSignal) {
  return requestJson<{ results: TeamCoverage[]; missing_fields: string[] }>("/teams", "Team coverage", { signal });
}

export function getTeamProfile(team: string, season: string, signal?: AbortSignal) {
  const params = new URLSearchParams({ season });
  return requestJson<TeamProfile>("/teams/" + encodeURIComponent(team) + "?" + params, "Team profile", { signal });
}

export async function getCacheMetadata(signal?: AbortSignal): Promise<CacheMetadataResponse> {
  return requestJson("/cache/metadata", "Demo data coverage", { signal });
}

export async function getPitchFilterOptions(
  filters: PitchFilters = {},
  signal?: AbortSignal,
): Promise<PitchFilterOptions> {
  const params = new URLSearchParams();

  Object.entries(filters).forEach(([key, value]) => {
    const trimmedValue = Array.isArray(value) ? value.filter(Boolean).join(",") : value?.trim();
    if (
      trimmedValue &&
      key !== "single_game" &&
      key !== "count" &&
      key !== "min_velocity" &&
      key !== "max_velocity" &&
      key !== "result_order" &&
      key !== "limit"
    ) {
      params.set(key, trimmedValue);
    }
  });

  const queryString = params.toString();
  return requestJson(
    `/pitch-options${queryString ? `?${queryString}` : ""}`,
    "Pitch filters",
    { signal },
  );
}

export async function searchPitches(filters: PitchFilters, signal?: AbortSignal): Promise<PitchSearchResponse> {
  const params = new URLSearchParams();

  Object.entries(filters).forEach(([key, value]) => {
    const trimmedValue = Array.isArray(value) ? value.filter(Boolean).join(",") : value?.trim();
    if (trimmedValue && key !== "single_game" && key !== "count") {
      params.set(key, trimmedValue);
    }
  });

  const queryString = params.toString();
  return requestJson(
    `/pitches${queryString ? `?${queryString}` : ""}`,
    "Pitch search",
    { signal },
  );
}

export async function getPitchSummary(filters: PitchFilters, signal?: AbortSignal): Promise<PitchSummaryResponse> {
  const params = new URLSearchParams();

  Object.entries(filters).forEach(([key, value]) => {
    const trimmedValue = Array.isArray(value) ? value.filter(Boolean).join(",") : value?.trim();
    if (trimmedValue && key !== "single_game" && key !== "count" && key !== "result_order" && key !== "limit") {
      params.set(key, trimmedValue);
    }
  });

  const queryString = params.toString();
  return requestJson(
    `/pitches/summary${queryString ? `?${queryString}` : ""}`,
    "Pitch summary",
    { signal },
  );
}

export async function downloadPitchCsv(filters: PitchFilters, signal?: AbortSignal): Promise<Blob> {
  const params = new URLSearchParams();

  Object.entries(filters).forEach(([key, value]) => {
    const trimmedValue = Array.isArray(value) ? value.filter(Boolean).join(",") : value?.trim();
    if (trimmedValue && key !== "single_game" && key !== "count" && key !== "limit") {
      params.set(key, trimmedValue);
    }
  });

  const queryString = params.toString();
  return request(
    `/pitches/export${queryString ? `?${queryString}` : ""}`,
    "Pitch export",
    { signal },
    (response) => response.blob(),
  );
}

export async function getProfilePitches(filters: PitchFilters, signal?: AbortSignal): Promise<PitchSearchResponse> {
  const params = new URLSearchParams();

  Object.entries(filters).forEach(([key, value]) => {
    const trimmedValue = Array.isArray(value) ? value.filter(Boolean).join(",") : value?.trim();
    if (trimmedValue && key !== "single_game" && key !== "count" && key !== "limit") {
      params.set(key, trimmedValue);
    }
  });

  const queryString = params.toString();
  return requestJson(
    `/pitches/profile${queryString ? `?${queryString}` : ""}`,
    "Profile pitches",
    { signal },
  );
}

export async function getProfileSummary(filters: PitchFilters, signal?: AbortSignal): Promise<ProfileSummaryResponse> {
  const params = new URLSearchParams();

  Object.entries(filters).forEach(([key, value]) => {
    const trimmedValue = Array.isArray(value) ? value.filter(Boolean).join(",") : value?.trim();
    if (trimmedValue && key !== "single_game" && key !== "count" && key !== "limit") {
      params.set(key, trimmedValue);
    }
  });

  const queryString = params.toString();
  return requestJson(
    `/pitches/profile/summary${queryString ? `?${queryString}` : ""}`,
    "Pitcher profile",
    { signal },
  );
}

export async function getPitchDataQuality(
  filters: PitchFilters,
  signal?: AbortSignal,
): Promise<PitchDataQualityResponse> {
  const params = new URLSearchParams();

  Object.entries(filters).forEach(([key, value]) => {
    const trimmedValue = Array.isArray(value) ? value.filter(Boolean).join(",") : value?.trim();
    if (
      trimmedValue &&
      key !== "single_game" &&
      key !== "count" &&
      key !== "result_order" &&
      key !== "limit"
    ) {
      params.set(key, trimmedValue);
    }
  });

  const queryString = params.toString();
  return requestJson(
    `/pitches/data-quality${queryString ? `?${queryString}` : ""}`,
    "Data quality",
    { signal },
  );
}

export async function getPitchHeatmap(
  filters: PitchFilters,
  mode: HeatmapMode = "all",
  signal?: AbortSignal,
): Promise<PitchHeatmapResponse> {
  const params = new URLSearchParams();
  params.set("mode", mode);

  Object.entries(filters).forEach(([key, value]) => {
    const trimmedValue = Array.isArray(value) ? value.filter(Boolean).join(",") : value?.trim();
    if (
      trimmedValue &&
      key !== "single_game" &&
      key !== "count" &&
      key !== "result_order" &&
      key !== "limit"
    ) {
      params.set(key, trimmedValue);
    }
  });

  const queryString = params.toString();
  return requestJson(
    `/pitches/heatmap${queryString ? `?${queryString}` : ""}`,
    "Pitch heatmap",
    { signal },
  );
}

export async function comparePitcher(
  filters: CompareFilters,
  heatmapMode: HeatmapMode = "all",
  includeHeatmaps = false,
  signal?: AbortSignal,
): Promise<PitcherCompareResponse> {
  const params = new URLSearchParams();

  Object.entries(filters).forEach(([key, value]) => {
    const trimmedValue = value?.trim();
    if (trimmedValue && key !== "a_game" && key !== "b_game") {
      params.set(key, trimmedValue);
    }
  });
  params.set("heatmap_mode", heatmapMode);
  params.set("include_heatmaps", includeHeatmaps ? "true" : "false");

  return requestJson(`/compare/pitcher?${params.toString()}`, "Comparison", { signal });
}

export function getQueryCapabilities(signal?: AbortSignal) {
  return requestJson<{ cloudflare_enabled: boolean }>("/query/capabilities", "Query capabilities", {
    cache: "no-store",
    signal,
  });
}

export async function parseNaturalLanguageQuery(
  query: string,
  signal?: AbortSignal,
  allowCloud = false,
): Promise<RelaySkillCall> {
  return requestJson("/query", "Ask Relay", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(allowCloud === true ? { query, allow_cloud: true } : { query }),
    signal,
  });
}

export { API_URL };
