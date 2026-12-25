import type { CompareFilters, PitchFilters, RelaySkillCall } from "./api";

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
