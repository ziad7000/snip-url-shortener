const numberFmt = new Intl.NumberFormat("en-US");
const absoluteDateFmt = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const shortDateFmt = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
});

export function formatNumber(n: number): string {
  return numberFmt.format(n);
}

export function formatAbsoluteDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return absoluteDateFmt.format(date);
}

export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return shortDateFmt.format(date);
}

export function formatRelativeDate(iso: string, nowMs: number = Date.now()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const diffSec = Math.round((nowMs - date.getTime()) / 1000);
  if (Math.abs(diffSec) < 45) return "just now";
  const mins = Math.round(diffSec / 60);
  if (Math.abs(mins) < 60) {
    return mins > 0 ? `${mins}m ago` : `in ${Math.abs(mins)}m`;
  }
  const hours = Math.round(mins / 60);
  if (Math.abs(hours) < 24) {
    return hours > 0 ? `${hours}h ago` : `in ${Math.abs(hours)}h`;
  }
  const days = Math.round(hours / 24);
  if (Math.abs(days) < 30) {
    return days > 0 ? `${days}d ago` : `in ${Math.abs(days)}d`;
  }
  return shortDateFmt.format(date);
}

export function splitUrlDisplay(rawUrl: string): { host: string; rest: string } {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.host.replace(/^www\./, "");
    const rest = `${parsed.pathname === "/" ? "" : parsed.pathname}${parsed.search}${parsed.hash}`;
    return { host, rest };
  } catch {
    return { host: rawUrl, rest: "" };
  }
}

export function splitShortUrl(shortUrl: string): { origin: string; code: string } {
  try {
    const parsed = new URL(shortUrl);
    const code = parsed.pathname.replace(/^\//, "");
    return { origin: `${parsed.host}/`, code };
  } catch {
    const idx = shortUrl.lastIndexOf("/");
    if (idx === -1) return { origin: "", code: shortUrl };
    return { origin: shortUrl.slice(0, idx + 1), code: shortUrl.slice(idx + 1) };
  }
}
