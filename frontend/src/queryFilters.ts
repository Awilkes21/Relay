import type { CompareFilters, PitchFilters, PitchFilterOptions, RelaySkillCall } from "./api";
import { countLabel } from "./text";

export function gameValue(date?: string, gameId?: string | number | null) {
  return date && gameId ? `${date}#${gameId}` : date || "";
}

export function gameOptions(games: PitchFilterOptions["game_dates"], formatDate: (date: string) => string) {
  const dates = new Set<string>();
  const duplicates = new Set<string>();
  for (const game of games) {
    if (dates.has(game.game_date)) duplicates.add(game.game_date);
    dates.add(game.game_date);
  }
  return games.map(game => ({
    value: gameValue(game.game_date, game.game_pk),
    label: [
      formatDate(game.game_date),
      duplicates.has(game.game_date) && game.game_pk ? `Game #${game.game_pk}` : null,
      game.opponent_team ? `vs ${game.opponent_team}` :
        game.away_team && game.home_team ? `${game.away_team} at ${game.home_team}` : null,
      countLabel(game.pitch_count, "pitch"),
    ].filter(Boolean).join(" - "),
  }));
}

export function countValue(filters: PitchFilters) {
  if (filters.count) return filters.count;
  if (filters.balls) return `${filters.balls}-`;
  if (filters.strikes) return `-${filters.strikes}`;
  return filters.count_group || "";
}

export function samePitchFilters<T extends PitchFilters | CompareFilters>(left: T, right: T) {
  const keys = new Set([...Object.keys(left), ...Object.keys(right)] as Array<keyof T>);
  return [...keys].every(key => (left[key]?.toString() ?? "") === (right[key]?.toString() ?? ""));
}

export function singlePitchSeason({ season, single_game, start_date, end_date }: PitchFilters): string {
  if (season) return season;
  if (single_game) return single_game.slice(0, 4);
  const startYear = start_date?.slice(0, 4);
  return startYear && startYear === end_date?.slice(0, 4) ? startYear : "";
}

export function skillArgsToPitchFilters(args: RelaySkillCall["args"]): PitchFilters {
  const nextFilters: PitchFilters = {};
  [
    "pitcher_name",
    "pitch_type",
    "pitch_type_group",
    "season",
    "start_date",
    "end_date",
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

export function skillArgsToCompareFilters(args: RelaySkillCall["args"]): Partial<CompareFilters> {
  const nextFilters: Partial<CompareFilters> = {};
  ["pitcher_name", "b_pitcher_id", "pitch_type", "batter_hand"].forEach((key) => {
    const value = args[key];
    if (value !== null && value !== undefined && value !== "") {
      nextFilters[key as keyof CompareFilters] = String(value);
    }
  });
  return nextFilters;
}
