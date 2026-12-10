import { formatDateDisplay } from "@/lib/format-date";
import { todayPerth } from "@/lib/perth-date";

export function toIsoDate(v: unknown): string | null {
  if (!v) return null;
  if (typeof v === "string") {
    const day = v.slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
  }
  const t = v as { toDate?: () => Date };
  if (typeof t.toDate === "function") {
    return t.toDate().toISOString().slice(0, 10);
  }
  try {
    const d = new Date(String(v));
    return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
  } catch {
    return null;
  }
}

export function toIsoDateTime(v: unknown): string | null {
  if (!v) return null;
  if (typeof v === "string") return v;
  const t = v as { toDate?: () => Date };
  if (typeof t.toDate === "function") return t.toDate().toISOString();
  try {
    const d = new Date(String(v));
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  } catch {
    return null;
  }
}

export function toTime(v: unknown): number {
  const iso = toIsoDateTime(v);
  if (!iso) return 0;
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? 0 : t;
}

export function isValidYyyyMmDd(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s);
}

export function isInDateRange(dateStr: string | null, from: string, to: string): boolean {
  if (!dateStr || !isValidYyyyMmDd(dateStr)) return false;
  return dateStr >= from && dateStr <= to;
}

export function defaultReportDateRange(): { from: string; to: string } {
  const to = todayPerth();
  const end = new Date(`${to}T12:00:00`);
  end.setDate(end.getDate() - 90);
  const from = end.toISOString().slice(0, 10);
  return { from, to };
}

export function formatReportPeriod(from: string, to: string): string {
  return `${formatDateDisplay(from)} – ${formatDateDisplay(to)}`;
}

export function daysSinceIso(iso: string | null): number | null {
  if (!iso) return null;
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return null;
  return Math.floor((Date.now() - then) / (24 * 60 * 60 * 1000));
}

export function mdEscape(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\n/g, " ");
}

export function mdTableRow(cells: (string | number | null | undefined)[]): string {
  return `| ${cells.map((c) => mdEscape(c == null || c === "" ? "—" : String(c))).join(" | ")} |`;
}
