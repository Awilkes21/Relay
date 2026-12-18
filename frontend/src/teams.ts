import { normalizePitcherQuery } from "./pitcherNames";

const names: Record<string, string> = {
  ATH: "Athletics", OAK: "Oakland Athletics", ATL: "Atlanta Braves", AZ: "Arizona Diamondbacks",
  BAL: "Baltimore Orioles", BOS: "Boston Red Sox", CHC: "Chicago Cubs", CIN: "Cincinnati Reds",
  CLE: "Cleveland Guardians", COL: "Colorado Rockies", CWS: "Chicago White Sox", DET: "Detroit Tigers",
  HOU: "Houston Astros", KC: "Kansas City Royals", LAA: "Los Angeles Angels", LAD: "Los Angeles Dodgers",
  MIA: "Miami Marlins", MIL: "Milwaukee Brewers", MIN: "Minnesota Twins", NYM: "New York Mets",
  NYY: "New York Yankees", PHI: "Philadelphia Phillies", PIT: "Pittsburgh Pirates", SD: "San Diego Padres",
  SEA: "Seattle Mariners", SF: "San Francisco Giants", STL: "St. Louis Cardinals", TB: "Tampa Bay Rays",
  TEX: "Texas Rangers", TOR: "Toronto Blue Jays", WSH: "Washington Nationals",
};

export function teamName(code: string, season?: string | number) {
  if (code === "CLE" && season && Number(season) <= 2021) return "Cleveland (2021)";
  return names[code] ?? code;
}

const searchAliases: Record<string, string> = {
  AZ: "ARI Dbacks D-backs", CWS: "CHW", KC: "KCR", SD: "SDP", SF: "SFG", TB: "TBR", WSH: "WAS Nats",
};

export function matchesTeamSearch(code: string, season: string | number, query: string) {
  if (!query) return true;
  const name = normalizePitcherQuery(teamName(code, season));
  const aliases = normalizePitcherQuery(searchAliases[code] ?? "").split(" ");
  const words = name.split(" ");
  return query.split(" ").every(term =>
    code.toLowerCase() === term || aliases.includes(term) || words.some(word => word.startsWith(term)),
  );
}
