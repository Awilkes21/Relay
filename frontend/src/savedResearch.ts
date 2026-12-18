export type ResearchBookmark = { path: string; title: string; detail: string };

const KEY = "relay.researchBookmarks";
const MAX_SAVED = 20;

export function readResearchBookmarks(): ResearchBookmark[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    if (!Array.isArray(stored)) return [];
    return stored.filter((item): item is ResearchBookmark => {
      if (!item || typeof item.path !== "string" || typeof item.title !== "string" || typeof item.detail !== "string") return false;
      try {
        const url = new URL(item.path, window.location.origin);
        return url.origin === window.location.origin && url.pathname === window.location.pathname &&
          ["profile", "explorer", "compare", "teams"].includes(url.searchParams.get("view") ?? "") && item.title.length <= 180;
      } catch { return false; }
    }).slice(0, MAX_SAVED);
  } catch { return []; }
}

export function writeResearchBookmarks(items: ResearchBookmark[]) {
  localStorage.setItem(KEY, JSON.stringify(items.slice(0, MAX_SAVED)));
}
