export interface LocalRecentLink {
  code: string;
  short_url: string;
  target_url: string;
  created_at: string;
}

const STORAGE_KEY = "snip_recent_links_v1";
const MAX_ITEMS = 10;

export function readRecentLinks(): LocalRecentLink[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is LocalRecentLink =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as LocalRecentLink).code === "string" &&
        typeof (item as LocalRecentLink).short_url === "string" &&
        typeof (item as LocalRecentLink).target_url === "string" &&
        typeof (item as LocalRecentLink).created_at === "string",
    );
  } catch {
    return [];
  }
}

export function saveRecentLink(item: LocalRecentLink): LocalRecentLink[] {
  const existing = readRecentLinks().filter((entry) => entry.code !== item.code);
  const next = [item, ...existing].slice(0, MAX_ITEMS);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore quota errors
  }
  return next;
}

export function clearRecentLinks(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}
