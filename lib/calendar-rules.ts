const DEFAULT_ESTIMATE_MINUTES = 30;

const MIN_BLOCK_HEIGHT_PX = 24; // one line of text, so short tasks stay readable

export function computeBlockHeightPx(estimatedMinutes: number | null, pixelsPerHour = 64): number {
  const minutes = estimatedMinutes || DEFAULT_ESTIMATE_MINUTES;
  return Math.max((minutes / 60) * pixelsPerHour, MIN_BLOCK_HEIGHT_PX);
}

/** Splits a block at each local midnight so the part past the day's end shows at the top of the next day. */
export function blockSegments(start: Date, estimatedMinutes: number | null): { day: string; topMinutes: number; minutes: number }[] {
  if (estimatedMinutes === 0) {
    return [{ day: toDayStr(start), topMinutes: start.getHours() * 60 + start.getMinutes(), minutes: 0 }];
  }
  let remaining = estimatedMinutes ?? DEFAULT_ESTIMATE_MINUTES;
  let cursor = start;
  const segments = [];
  while (remaining > 0) {
    const nextMidnight = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + 1);
    const minutes = Math.min(remaining, Math.round((+nextMidnight - +cursor) / 60_000));
    segments.push({ day: toDayStr(cursor), topMinutes: cursor.getHours() * 60 + cursor.getMinutes(), minutes });
    remaining -= minutes;
    cursor = nextMidnight;
  }
  return segments;
}

// Project colors are validated #rrggbb, so appending two hex digits makes them semi-transparent. No project: undefined (default block color).
export function projectTint(color: string | undefined): { backgroundColor: string; borderColor: string } | undefined {
  return color ? { backgroundColor: `${color}33`, borderColor: `${color}80` } : undefined;
}

export function formatVarianceBadge(estimatedMinutes: number | null, actualMinutes: number): string {
  return `Est: ${estimatedMinutes ?? "--"}${estimatedMinutes === null ? "" : "m"} | Actual: ${actualMinutes}m`;
}

// Local time on purpose: the user picks "2pm" on their own clock.
export function buildSlotTimestamp(dayDateStr: string, hour: number, minute: number): Date {
  const [y, m, d] = dayDateStr.split("-").map(Number);
  const date = new Date(y, m - 1, d, hour, minute, 0, 0);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dayDateStr) || Number.isNaN(date.getTime())) {
    throw new Error(`Invalid day: ${dayDateStr}`);
  }
  return date;
}

// Days are local "YYYY-MM-DD" strings, matching buildSlotTimestamp.
export function toDayStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** blockSegments plus whether each piece joins the previous/next day's piece (for drawing it without that edge). */
export function continuedSegments(start: Date, estimatedMinutes: number | null) {
  const segs = blockSegments(start, estimatedMinutes);
  return segs.map((seg, i) => ({ seg, fromPrev: i > 0, toNext: i < segs.length - 1 }));
}

const parseDay =(day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return { y, m: m - 1, d };
};

/** The Sunday-to-Saturday week containing `day`. */
export function weekDays(day: string): string[] {
  const { y, m, d } = parseDay(day);
  const sunday = d - new Date(y, m, d).getDay();
  return Array.from({ length: 7 }, (_, i) => toDayStr(new Date(y, m, sunday + i)));
}

/** Whole Sunday-to-Saturday weeks covering the month of `day`, including neighbouring-month days. */
export function monthGrid(day: string): string[] {
  const { y, m } = parseDay(day);
  const first = new Date(y, m, 1);
  const last = new Date(y, m + 1, 0);
  const start = 1 - first.getDay();
  const end = last.getDate() + (6 - last.getDay());
  return Array.from({ length: end - start + 1 }, (_, i) => toDayStr(new Date(y, m, start + i)));
}

/** Month moves keep the day-of-month, clamped to the target month's length (Jan 31 + 1 month = Feb 28). */
export function shiftDate(day: string, unit: "day" | "week" | "month", delta: number): string {
  const { y, m, d } = parseDay(day);
  if (unit === "month") {
    const lastDay = new Date(y, m + delta + 1, 0).getDate();
    return toDayStr(new Date(y, m + delta, Math.min(d, lastDay)));
  }
  return toDayStr(new Date(y, m, d + (unit === "week" ? 7 : 1) * delta));
}

/** Scheduled tasks grouped by local day, each day sorted by start time. Unscheduled tasks are skipped. */
export function groupTasksByDay<T extends { scheduledStart: string | null }>(tasks: T[]): Map<string, T[]> {
  const byDay = new Map<string, T[]>();
  const scheduled = tasks.filter((t) => t.scheduledStart).sort((a, b) => +new Date(a.scheduledStart!) - +new Date(b.scheduledStart!));
  for (const t of scheduled) {
    const key = toDayStr(new Date(t.scheduledStart!));
    byDay.set(key, [...(byDay.get(key) ?? []), t]);
  }
  return byDay;
}

type DoneBlock = { id: string; title: string; start: Date; minutes: number };

// What actually happened on the calendar: one block per timer session (real clock times). Work logged without the
// timer has no clock time, so it falls back to the scheduled slot sized by actual minutes; with neither, no block.
export function doneBlocks(r: {
  id: string; title: string; scheduledStart: string | null; actualMinutes: number;
  sessions: { startedAt: string; endedAt: string }[];
}): DoneBlock[] {
  if (r.sessions.length) {
    return r.sessions.map((s) => ({
      id: r.id, title: r.title, start: new Date(s.startedAt), minutes: Math.round((+new Date(s.endedAt) - +new Date(s.startedAt)) / 60_000),
    }));
  }
  if (r.scheduledStart && r.actualMinutes > 0) return [{ id: r.id, title: r.title, start: new Date(r.scheduledStart), minutes: r.actualMinutes }];
  return [];
}

export const SLOT_MINUTES = 15;
export const SLOTS_PER_HOUR = 60 / SLOT_MINUTES;
export const SLOTS_PER_DAY = 24 * SLOTS_PER_HOUR;

const clampSlot = (slot: number) => Math.max(0, Math.min(SLOTS_PER_DAY - 1, slot));

export function yToSlotIndex(offsetY: number, pxPerHour: number): number {
  const slotPx = pxPerHour / SLOTS_PER_HOUR;
  return clampSlot(Math.floor(offsetY / slotPx));
}

export function computeDragSelection(anchorSlot: number, currentSlot: number) {
  const a = clampSlot(anchorSlot);
  const b = clampSlot(currentSlot);
  const startSlot = Math.min(a, b);
  const endSlot = Math.max(a, b);
  const slotCount = endSlot - startSlot + 1;
  return {
    startSlot,
    slotCount,
    startHour: Math.floor(startSlot / SLOTS_PER_HOUR),
    startMinute: (startSlot % SLOTS_PER_HOUR) * SLOT_MINUTES,
    estimatedMinutes: slotCount * SLOT_MINUTES,
  };
}

export function matchHourInput(raw: string): number | null {
  const s = raw.trim().toLowerCase();
  const match = s.match(/^(\d{1,2})\s*(am?|pm?)?$/);
  if (!match) return null;
  const num = Number(match[1]);
  const meridiem = match[2];
  if (meridiem) {
    if (num < 1 || num > 12) return null;
    if (meridiem.startsWith("a")) return num === 12 ? 0 : num;
    return num === 12 ? 12 : num + 12;
  }
  return num >= 0 && num <= 23 ? num : null;
}

export function matchMinuteInput(raw: string): number | null {
  const s = raw.trim();
  if (!/^\d{1,2}$/.test(s)) return null;
  if (s === "0" || s === "00") return 0;
  if (s === "1" || s === "15") return 15;
  if (s === "3" || s === "30") return 30;
  if (s === "4" || s === "45") return 45;
  const num = Number(s);
  if (num < 0 || num > 59) return null;
  return (Math.round(num / SLOT_MINUTES) * SLOT_MINUTES) % 60;
}
