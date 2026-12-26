import type { CachedPitcher } from "./api";

export function displayPitcherName(name: string | null | undefined) {
  if (!name) return "";
  const [last, first, ...other] = name.split(",").map(part => part.trim());
  return first && !other.length ? first + " " + last : name;
}

export function normalizePitcherQuery(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/['\u2019.]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function matchesPitcherName(value: string, normalized: string) {
  const name = normalizePitcherQuery(value);
  if (!normalized) return true;
  const tokens = name.split(" ");
  return normalized.split(" ").every(term => tokens.some(token => token.startsWith(term)));
}

export function matchingPitchers(pitchers: readonly CachedPitcher[], value: string) {
  const query = normalizePitcherQuery(value);
  return pitchers.filter(pitcher => matchesPitcherName(pitcher.player_name, query));
}

export function exactPitcherMatch(pitcher: CachedPitcher, value: string) {
  const query = normalizePitcherQuery(value);
  return !!query && (
    normalizePitcherQuery(pitcher.player_name) === query ||
    normalizePitcherQuery(displayPitcherName(pitcher.player_name)) === query
  );
}

export function resolvePitcher(pitchers: readonly CachedPitcher[], value: string) {
  const query = normalizePitcherQuery(value);
  if (query.length < 2) return null;
  const exact = pitchers.filter(pitcher => exactPitcherMatch(pitcher, query));
  const candidates = exact.length ? exact : matchingPitchers(pitchers, query);
  return candidates.length === 1 ? candidates[0] : null;
}
