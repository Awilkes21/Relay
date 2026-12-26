import type { CompareFilters } from "./api";

export const COMPARE_SAMPLE_LIMIT = 25;

export type ComparePreset =
  | "last30_previous30"
  | "month_month"
  | "latest_month_previous_month"
  | "previous_current_ytd"
  | "previous_current_season"
  | "previous_current_same_span"
  | "season_first_second";

type Games = ReadonlyArray<{ game_date: string }>;
export function swapComparePeriods(filters: CompareFilters): CompareFilters {
  return {
    ...filters,
    a_game: filters.b_game,
    a_game_pk: filters.b_game_pk,
    a_start: filters.b_start,
    a_end: filters.b_end,
    b_game: filters.a_game,
    b_game_pk: filters.a_game_pk,
    b_start: filters.a_start,
    b_end: filters.a_end,
  };
}

const DAY = 86_400_000;
const shift = (iso: string, days: number) =>
  new Date(Date.parse(iso) + days * DAY).toISOString().slice(0, 10);

function datesOf(games: Games) {
  return [...new Set(games.map(game => game.game_date).filter(Boolean))].sort();
}

export function availableSeasons(games: Games) {
  return [...new Set(datesOf(games).map(date => date.slice(0, 4)))].reverse();
}

function range(base: CompareFilters, a: string[], b: string[]): CompareFilters | null {
  if (!a.length || !b.length) return null;
  return { ...base, a_game: "", b_game: "", a_game_pk: "", b_game_pk: "",
    a_start: a[0], a_end: a.at(-1)!, b_start: b[0], b_end: b.at(-1)! };
}

export function compareFiltersWithSeasonYears(base: CompareFilters, first: number,
  second: number, games: Games, other: Games = games, sameSpan = false) {
  const a = datesOf(games).filter(d => d.startsWith(first + "-"));
  const b = datesOf(other).filter(d => d.startsWith(second + "-"));
  const result = range(base, a, b);
  if (result && sameSpan) {
    const days = Math.min(Date.parse(result.a_end) - Date.parse(result.a_start),
      Date.parse(result.b_end) - Date.parse(result.b_start)) / DAY;
    result.a_end = shift(result.a_start, days);
    result.b_end = shift(result.b_start, days);
  }
  return result;
}

export function compareFiltersWithPreset(base: CompareFilters, preset: ComparePreset,
  games: Games, season?: string): CompareFilters | null {
  const years = availableSeasons(games);
  const dates = datesOf(games).filter(day => day.startsWith((season || years[0]) + "-"));
  if (!dates.length) return null;
  const start = dates[0];
  const end = dates.at(-1)!;
  // Date-only ISO strings are UTC, so DST cannot shift a period boundary.
  const days = (Date.parse(end) - Date.parse(start)) / DAY + 1;
  switch (preset) {
    case "season_first_second": {
      if (days < 2) return null;
      const split = Math.floor(days / 2);
      return range(base, [start, shift(start, split - 1)], [shift(start, split), end]);
    }
    case "last30_previous30": {
      if (days < 60 || !dates.some(day => day >= shift(end, -59) && day < shift(end, -29))) return null;
      return range(base, [shift(end, -59), shift(end, -30)], [shift(end, -29), end]);
    }
    case "latest_month_previous_month":
    case "month_month": {
      const months = [...new Set(dates.map(day => day.slice(0, 7)))];
      if (months.length < 2) return null;
      const i = preset === "month_month" ? 0 : months.length - 2;
      return range(base, dates.filter(d => d.startsWith(months[i])), dates.filter(d => d.startsWith(months[i + 1])));
    }
    case "previous_current_ytd":
    case "previous_current_same_span":
    case "previous_current_season": {
      const i = years.indexOf(season || years[0]);
      if (i < 0 || !years[i + 1]) return null;
      return compareFiltersWithSeasonYears(base, Number(years[i + 1]), Number(years[i]), games, games,
        preset !== "previous_current_season");
    }
    default: return null;
  }
}
