import { describe, expect, it } from "vitest";
import {
  blockSegments, buildSlotTimestamp, computeBlockHeightPx, computeDragSelection, doneBlocks, formatVarianceBadge, groupTasksByDay, matchHourInput, matchMinuteInput, monthGrid, shiftDate, weekDays, yToSlotIndex,
} from "./calendar-rules";

describe("doneBlocks", () => {
  const base = { id: "t1", title: "Write abstracts", scheduledStart: null, actualMinutes: 0, sessions: [] };

  it("makes one block per real timer session, at its real start time", () => {
    const blocks = doneBlocks({
      ...base,
      actualMinutes: 75,
      sessions: [
        { startedAt: "2026-11-18T09:00:00.000Z", endedAt: "2026-11-18T09:45:00.000Z" },
        { startedAt: "2026-11-18T13:00:00.000Z", endedAt: "2026-11-18T13:30:00.000Z" },
      ],
    });
    expect(blocks).toEqual([
      { id: "t1", title: "Write abstracts", start: new Date("2026-11-18T09:00:00.000Z"), minutes: 45 },
      { id: "t1", title: "Write abstracts", start: new Date("2026-11-18T13:00:00.000Z"), minutes: 30 },
    ]);
  });

  it("falls back to the scheduled slot sized by actual minutes when there are no sessions", () => {
    expect(doneBlocks({ ...base, scheduledStart: "2026-11-18T14:00:00.000Z", actualMinutes: 190 })).toEqual([
      { id: "t1", title: "Write abstracts", start: new Date("2026-11-18T14:00:00.000Z"), minutes: 190 },
    ]);
  });

  it("shows nothing when there are no sessions and no scheduled slot", () => {
    expect(doneBlocks({ ...base, actualMinutes: 30 })).toEqual([]);
  });

  it("shows nothing when no time was spent", () => {
    expect(doneBlocks({ ...base, scheduledStart: "2026-11-18T14:00:00.000Z", actualMinutes: 0 })).toEqual([]);
  });

  it("prefers real sessions over the scheduled slot", () => {
    const blocks = doneBlocks({
      ...base,
      scheduledStart: "2026-11-18T14:00:00.000Z",
      actualMinutes: 20,
      sessions: [{ startedAt: "2026-11-18T09:00:00.000Z", endedAt: "2026-11-18T09:20:00.000Z" }],
    });
    expect(blocks).toHaveLength(1);
    expect(blocks[0].start).toEqual(new Date("2026-11-18T09:00:00.000Z"));
  });
});

describe("computeBlockHeightPx", () => {
  it("scales height proportionally to estimated minutes", () => {
    expect(computeBlockHeightPx(60, 60)).toBe(60);
    expect(computeBlockHeightPx(30, 60)).toBe(30);
    expect(computeBlockHeightPx(90, 80)).toBe(120);
  });

  it("defaults to 64px per hour", () => {
    expect(computeBlockHeightPx(60)).toBe(64);
  });

  it("falls back to 30 minutes when the estimate is null", () => {
    expect(computeBlockHeightPx(null, 60)).toBe(30);
  });

  it("falls back to 30 minutes when the estimate is 0", () => {
    expect(computeBlockHeightPx(0, 60)).toBe(30);
  });

  it("never goes below the readable minimum height", () => {
    expect(computeBlockHeightPx(15, 64)).toBe(24);
    expect(computeBlockHeightPx(5, 40)).toBe(24);
  });
});

describe("blockSegments", () => {
  // Local-time dates, like the calendar itself.
  const at = (d: number, h: number, m = 0) => new Date(2026, 10, d, h, m);

  it("returns one segment when the block stays within its day", () => {
    expect(blockSegments(at(18, 9, 30), 60)).toEqual([{ day: "2026-11-18", topMinutes: 570, minutes: 60 }]);
  });

  it("cuts at midnight and continues on the next day", () => {
    expect(blockSegments(at(18, 23), 180)).toEqual([
      { day: "2026-11-18", topMinutes: 1380, minutes: 60 },
      { day: "2026-11-19", topMinutes: 0, minutes: 120 },
    ]);
  });

  it("spans more than two days", () => {
    expect(blockSegments(at(18, 22), 24 * 60 + 180)).toEqual([
      { day: "2026-11-18", topMinutes: 1320, minutes: 120 },
      { day: "2026-11-19", topMinutes: 0, minutes: 1440 },
      { day: "2026-11-20", topMinutes: 0, minutes: 60 },
    ]);
  });

  it("makes no empty segment when the block ends exactly at midnight", () => {
    expect(blockSegments(at(18, 23), 60)).toEqual([{ day: "2026-11-18", topMinutes: 1380, minutes: 60 }]);
  });

  it("uses the 30 minute default for a missing estimate", () => {
    expect(blockSegments(at(18, 23, 45), null)).toEqual([
      { day: "2026-11-18", topMinutes: 1425, minutes: 15 },
      { day: "2026-11-19", topMinutes: 0, minutes: 15 },
    ]);
  });

  it("keeps a 0-minute block as a single 0-minute segment", () => {
    expect(blockSegments(at(18, 23, 30), 0)).toEqual([{ day: "2026-11-18", topMinutes: 1410, minutes: 0 }]);
  });
});

describe("formatVarianceBadge", () => {
  it("formats estimate and actual minutes", () => {
    expect(formatVarianceBadge(45, 50)).toBe("Est: 45m | Actual: 50m");
  });

  it("does not editorialize when actual is under or over the estimate", () => {
    expect(formatVarianceBadge(60, 20)).toBe("Est: 60m | Actual: 20m");
    expect(formatVarianceBadge(20, 60)).toBe("Est: 20m | Actual: 60m");
  });

  it("shows a placeholder when there is no estimate", () => {
    expect(formatVarianceBadge(null, 15)).toBe("Est: -- | Actual: 15m");
  });

  it("shows 0m when nothing has been logged yet", () => {
    expect(formatVarianceBadge(30, 0)).toBe("Est: 30m | Actual: 0m");
  });
});

describe("buildSlotTimestamp", () => {
  it("builds a local-time Date for the given day, hour and minute", () => {
    const d = buildSlotTimestamp("2026-03-09", 14, 30);
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(2);
    expect(d.getDate()).toBe(9);
    expect(d.getHours()).toBe(14);
    expect(d.getMinutes()).toBe(30);
    expect(d.getSeconds()).toBe(0);
  });

  it("supports the top of the hour", () => {
    const d = buildSlotTimestamp("2026-12-31", 6, 0);
    expect(d.getDate()).toBe(31);
    expect(d.getHours()).toBe(6);
    expect(d.getMinutes()).toBe(0);
  });

  it("throws on a malformed day string", () => {
    expect(() => buildSlotTimestamp("not-a-date", 9, 0)).toThrow();
  });
});

describe("weekDays", () => {
  it("returns the Sunday-to-Saturday week containing the day", () => {
    expect(weekDays("2026-11-17")).toEqual([
      "2026-11-15", "2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20", "2026-11-21",
    ]);
  });

  it("starts on the day itself when it is a Sunday", () => {
    expect(weekDays("2026-11-15")[0]).toBe("2026-11-15");
  });

  it("crosses month and year boundaries", () => {
    expect(weekDays("2026-12-31")).toEqual([
      "2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02",
    ]);
  });
});

describe("monthGrid", () => {
  it("covers whole Sunday-to-Saturday weeks including neighbouring months", () => {
    const grid = monthGrid("2026-11-17");
    expect(grid).toHaveLength(35);
    expect(grid[0]).toBe("2026-11-01");
    expect(grid[34]).toBe("2026-12-05");
  });

  it("uses only 4 rows when the month fits exactly", () => {
    const grid = monthGrid("2026-02-10"); // Feb 2026 runs Sunday to Saturday
    expect(grid).toHaveLength(28);
    expect(grid[0]).toBe("2026-02-01");
    expect(grid[27]).toBe("2026-02-28");
  });

  it("uses 6 rows when the month spans six weeks", () => {
    const grid = monthGrid("2026-08-15");
    expect(grid).toHaveLength(42);
    expect(grid[0]).toBe("2026-07-26");
    expect(grid[41]).toBe("2026-09-05");
  });
});

describe("shiftDate", () => {
  it("moves by days and weeks", () => {
    expect(shiftDate("2026-02-28", "day", 1)).toBe("2026-03-01");
    expect(shiftDate("2026-03-02", "week", -1)).toBe("2026-02-23");
  });

  it("moves by months across a year boundary", () => {
    expect(shiftDate("2026-12-15", "month", 1)).toBe("2027-01-15");
    expect(shiftDate("2026-01-15", "month", -1)).toBe("2025-12-15");
  });

  it("clamps to the last day of a shorter month", () => {
    expect(shiftDate("2026-01-31", "month", 1)).toBe("2026-02-28");
    expect(shiftDate("2024-01-31", "month", 1)).toBe("2024-02-29");
    expect(shiftDate("2026-03-31", "month", -1)).toBe("2026-02-28");
  });
});

describe("groupTasksByDay", () => {
  const at = (day: number, hour: number, minute = 0) => new Date(2026, 10, day, hour, minute).toISOString(); // local time

  it("groups by local day and sorts each day by start time", () => {
    const late = { id: "late", scheduledStart: at(17, 15) };
    const early = { id: "early", scheduledStart: at(17, 9, 30) };
    const next = { id: "next", scheduledStart: at(18, 8) };
    const grouped = groupTasksByDay([late, next, early]);
    expect(grouped.get("2026-11-17")).toEqual([early, late]);
    expect(grouped.get("2026-11-18")).toEqual([next]);
  });

  it("ignores unscheduled tasks", () => {
    const grouped = groupTasksByDay([{ id: "a", scheduledStart: null }]);
    expect(grouped.size).toBe(0);
  });
});

describe("computeDragSelection", () => {
  it("creates a 15-minute selection for a single tapped slot", () => {
    expect(computeDragSelection(8, 8)).toEqual({
      startSlot: 8,
      slotCount: 1,
      startHour: 2,
      startMinute: 0,
      estimatedMinutes: 15,
    });
  });

  it("computes duration for a downward drag", () => {
    expect(computeDragSelection(8, 10)).toEqual({
      startSlot: 8,
      slotCount: 3,
      startHour: 2,
      startMinute: 0,
      estimatedMinutes: 45,
    });
  });

  it("computes duration for an upward drag", () => {
    expect(computeDragSelection(10, 7)).toEqual({
      startSlot: 7,
      slotCount: 4,
      startHour: 1,
      startMinute: 45,
      estimatedMinutes: 60,
    });
  });

  it("clamps slot indices to the 0..95 day range", () => {
    expect(computeDragSelection(-3, 2)).toEqual({
      startSlot: 0,
      slotCount: 3,
      startHour: 0,
      startMinute: 0,
      estimatedMinutes: 45,
    });
    expect(computeDragSelection(94, 102)).toEqual({
      startSlot: 94,
      slotCount: 2,
      startHour: 23,
      startMinute: 30,
      estimatedMinutes: 30,
    });
  });
});

describe("yToSlotIndex", () => {
  it("maps timeline Y offsets to 15-minute slot indices", () => {
    expect(yToSlotIndex(0, 96)).toBe(0);
    expect(yToSlotIndex(23, 96)).toBe(0);
    expect(yToSlotIndex(24, 96)).toBe(1);
    expect(yToSlotIndex(96 * 2 + 30, 96)).toBe(9);
  });

  it("clamps out-of-range offsets to 0..95", () => {
    expect(yToSlotIndex(-50, 96)).toBe(0);
    expect(yToSlotIndex(96 * 30, 96)).toBe(95);
  });
});

describe("matchHourInput", () => {
  it("matches 24-hour numbers and 12-hour numbers with am/pm", () => {
    expect(matchHourInput("0")).toBe(0);
    expect(matchHourInput("9")).toBe(9);
    expect(matchHourInput("12")).toBe(12);
    expect(matchHourInput("14")).toBe(14);
    expect(matchHourInput("23")).toBe(23);
    expect(matchHourInput("2p")).toBe(14);
    expect(matchHourInput("2pm")).toBe(14);
    expect(matchHourInput("12a")).toBe(0);
    expect(matchHourInput("12p")).toBe(12);
    expect(matchHourInput("11a")).toBe(11);
  });

  it("returns null for empty or out-of-range input", () => {
    expect(matchHourInput("")).toBeNull();
    expect(matchHourInput("25")).toBeNull();
    expect(matchHourInput("abc")).toBeNull();
  });
});

describe("matchMinuteInput", () => {
  it("matches 15-minute prefixes and snaps two-digit minutes", () => {
    expect(matchMinuteInput("0")).toBe(0);
    expect(matchMinuteInput("00")).toBe(0);
    expect(matchMinuteInput("1")).toBe(15);
    expect(matchMinuteInput("15")).toBe(15);
    expect(matchMinuteInput("3")).toBe(30);
    expect(matchMinuteInput("30")).toBe(30);
    expect(matchMinuteInput("4")).toBe(45);
    expect(matchMinuteInput("45")).toBe(45);
    expect(matchMinuteInput("20")).toBe(15);
    expect(matchMinuteInput("55")).toBe(0);
  });

  it("returns null for non-numeric or out-of-range input", () => {
    expect(matchMinuteInput("")).toBeNull();
    expect(matchMinuteInput("60")).toBeNull();
    expect(matchMinuteInput("x")).toBeNull();
  });
});
