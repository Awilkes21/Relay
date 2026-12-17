import type { HeatmapMode, SavedComparison } from "./api";
import { compareSectionForTarget, initialCompareFilters, readComparePitchDisplay } from "./routes";

const KEY = "relay.savedComparisons";
export const COMPARISON_NAME_LIMIT = 80;

export function readSavedComparisons(): SavedComparison[] {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? "[]");
    if (!Array.isArray(stored)) return [];
    return stored.flatMap((entry) => {
      if (!entry || typeof entry.id !== "string" || typeof entry.name !== "string" ||
          !entry.name.trim() || !entry.filters || typeof entry.filters !== "object") return [];
      const filters = { ...initialCompareFilters };
      for (const key of Object.keys(filters) as Array<keyof typeof filters>) {
        if (typeof entry.filters[key] === "string") filters[key] = entry.filters[key];
      }
      if (!(filters.pitcher_id || filters.pitcher_name) ||
          ![filters.a_start, filters.a_end, filters.b_start, filters.b_end].every(date => /^\d{4}-\d{2}-\d{2}$/.test(date))) return [];
      const mode: HeatmapMode = entry.heatmap_mode === "whiffs" || entry.heatmap_mode === "hard_contact" ||
        entry.heatmap_mode === "in_zone" ? entry.heatmap_mode : "all";
      return [{
        id: entry.id,
        name: entry.name.trim().slice(0, COMPARISON_NAME_LIMIT),
        filters,
        heatmap_mode: mode,
        presentation: entry.presentation && typeof entry.presentation === "object" ? {
          section: compareSectionForTarget(typeof entry.presentation.section === "string" ? entry.presentation.section : null),
          pitchTypes: readComparePitchDisplay(entry.presentation.pitchTypes),
        } : undefined,
        created_at: typeof entry.created_at === "string" ? entry.created_at : "",
      }];
    });
  } catch {
    return [];
  }
}

export function writeSavedComparisons(items: SavedComparison[]) {
  window.localStorage.setItem(KEY, JSON.stringify(items));
}
