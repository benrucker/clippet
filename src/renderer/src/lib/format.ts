import type { Trim } from "@shared/types";

/** 1:23.45, for the transport readout. */
export function clock(t: number): string {
  // Rounded before it is split, so 59.999 reads 1:00.00 and not 0:60.00.
  const cs = Math.round(Math.max(0, t) * 100);
  const m = Math.floor(cs / 6000);
  return `${m}:${((cs % 6000) / 100).toFixed(2).padStart(5, "0")}`;
}

/** 0:20 → 0:32, for the part of a recording a clip holds. */
export const rangeText = (part: Trim): string => `${shortTime(part.start)} → ${shortTime(part.end)}`;

/** 1:23, for badges and rulers. */
export function shortTime(t: number): string {
  const s = Math.max(0, Math.round(t));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = h ? String(m).padStart(2, "0") : String(m);
  return `${h ? h + ":" : ""}${mm}:${String(sec).padStart(2, "0")}`;
}

export function fileSize(bytes: number): string {
  if (bytes >= 1 << 30) return `${(bytes / (1 << 30)).toFixed(1)} GB`;
  return `${Math.max(1, Math.round(bytes / (1 << 20)))} MB`;
}

const DAY = 86_400_000;
const dateFmt = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });
const sameYearFmt = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

export function relativeDate(ms: number, now = Date.now()): string {
  const d = new Date(ms);
  const startOfToday = new Date(now).setHours(0, 0, 0, 0);
  const days = Math.ceil((startOfToday - ms) / DAY);
  if (days <= 0) return `Today, ${timeFmt.format(d)}`;
  if (days === 1) return `Yesterday, ${timeFmt.format(d)}`;
  if (days < 7) return `${days} days ago`;
  if (d.getFullYear() === new Date(now).getFullYear()) return sameYearFmt.format(d);
  return dateFmt.format(d);
}

export const plural = (n: number, word: string): string => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;

export function baseName(path: string): string {
  const file = path.slice(Math.max(path.lastIndexOf("\\"), path.lastIndexOf("/")) + 1);
  const dot = file.lastIndexOf(".");
  return dot > 0 ? file.slice(0, dot) : file;
}
