"use client";

import { useEffect, useRef, useState } from "react";
import { createTask } from "@/app/actions/tasks";
import { useDashboard } from "@/components/dashboard-provider";
import { Button } from "@/components/ui/button";
import { buildSlotTimestamp } from "@/lib/calendar-rules";
import { fromDatetimeLocal, toDatetimeLocal } from "@/lib/deadline";
import { buildOptimisticTask, type TaskSchedule } from "@/lib/optimistic-rules";

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const formatTime = (d: Date) => d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

export function QuickCreateTaskDialog({
  day,
  startHour,
  startMinute,
  initialMinutes,
  onClose,
}: {
  day: string;
  startHour: number;
  startMinute: number;
  initialMinutes: number;
  onClose: () => void;
}) {
  const { state, run } = useDashboard();
  const [title, setTitle] = useState("");
  const [completionType, setCompletionType] = useState<"tick" | "proof">("proof");
  const [minutes, setMinutes] = useState(String(initialMinutes));
  const [projectId, setProjectId] = useState<string>("");
  const [deadline, setDeadline] = useState<string | null>(null);
  const [repeatMode, setRepeatMode] = useState<"weekdays" | "every">("weekdays");
  const [repeatWeekdays, setRepeatWeekdays] = useState<number[] | null>(null);
  const [repeatEvery, setRepeatEvery] = useState<string>("");
  const [repeatUnit, setRepeatUnit] = useState<"day" | "week" | "month">("week");
  const [repeatUntil, setRepeatUntil] = useState<string | null>(null);
  const titleRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    titleRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const parsedMinutes = Number.isInteger(Number(minutes)) && Number(minutes) > 0 ? Number(minutes) : initialMinutes;
  const start = buildSlotTimestamp(day, startHour, startMinute);
  const end = new Date(start.getTime() + parsedMinutes * 60_000);
  const hasRepeat = Boolean(repeatWeekdays?.length || (repeatEvery !== "" && Number(repeatEvery) > 0));
  const fieldClass = "h-9 rounded-md border bg-background px-2 text-base";

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) return;

    const everyNum = repeatMode === "every" && repeatEvery !== "" ? Number(repeatEvery) : null;
    const validEvery = everyNum !== null && Number.isInteger(everyNum) && everyNum > 0 ? everyNum : null;
    const schedule: TaskSchedule = {
      deadline,
      repeatEvery: validEvery,
      repeatWeekdays: repeatMode === "weekdays" && repeatWeekdays?.length ? repeatWeekdays : null,
      repeatUnit: validEvery ? repeatUnit : null,
      repeatUntil: hasRepeat ? repeatUntil : null,
    };

    const id = crypto.randomUUID();
    const scheduledStart = start.toISOString();
    const task = {
      ...buildOptimisticTask(id, trimmed, completionType, deadline),
      projectId: projectId || null,
      estimatedMinutes: parsedMinutes,
      status: "scheduled" as const,
      scheduledStart,
      ...schedule,
    };

    run({ type: "task/upsert", task }, () =>
      createTask({
        id,
        title: trimmed,
        completionType,
        estimatedMinutes: parsedMinutes,
        projectId: projectId || null,
        scheduledStart,
        schedule,
      }),
    );
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-30 flex items-end justify-center bg-black/40 sm:items-center sm:p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <form
        role="dialog"
        aria-label="Create scheduled task"
        onSubmit={submit}
        className="flex max-h-[90vh] w-full flex-col gap-3 overflow-y-auto rounded-t-xl border bg-background p-4 shadow-xl sm:max-w-md sm:rounded-xl"
      >
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-medium text-muted-foreground">
            {formatTime(start)} – {formatTime(end)} · {parsedMinutes}m
          </p>
          <Button
            type="button"
            variant={completionType === "tick" ? "default" : "outline"}
            aria-pressed={completionType === "tick"}
            aria-label={`Completion type: ${completionType}. Click to switch.`}
            onClick={() => setCompletionType(completionType === "proof" ? "tick" : "proof")}
            className="h-8 px-3 text-xs"
          >
            {completionType === "proof" ? "Proof" : "Tick"}
          </Button>
        </div>

        <div className="flex gap-2">
          <input
            ref={titleRef}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Task name"
            aria-label="Task title"
            maxLength={200}
            required
            className="h-10 min-w-0 flex-1 rounded-md border bg-background px-3 text-base font-medium"
          />
          <label className="flex shrink-0 items-center gap-1 text-sm text-muted-foreground">
            <input
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
              type="number"
              inputMode="numeric"
              min={1}
              aria-label="Estimated minutes"
              className="h-10 w-16 rounded-md border bg-background px-2 text-base text-foreground"
            />
            m
          </label>
        </div>

        <select
          value={projectId}
          aria-label="Project folder"
          onChange={(e) => setProjectId(e.target.value)}
          className={fieldClass}
        >
          <option value="">No project</option>
          {state.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <label className="flex items-center gap-2 text-sm">
            Deadline
            <input
              type="datetime-local"
              value={toDatetimeLocal(deadline)}
              onChange={(e) => setDeadline(fromDatetimeLocal(e.target.value))}
              className={fieldClass}
            />
          </label>

          <div className="flex flex-wrap items-center gap-2 text-sm">
            Repeat
            <div role="group" aria-label="Repeat type" className="flex overflow-hidden rounded-md border">
              {([["weekdays", "Days of week"], ["every", "Every N"]] as const).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={repeatMode === mode}
                  onClick={() => {
                    setRepeatMode(mode);
                    if (mode === "weekdays") setRepeatEvery("");
                    else setRepeatWeekdays(null);
                  }}
                  className={`h-8 px-3 ${repeatMode === mode ? "bg-primary text-primary-foreground" : ""}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {repeatMode === "weekdays" ? (
          <div className="flex flex-wrap items-center gap-1 text-sm">
            {DAY_NAMES.map((name, n) => {
              const on = repeatWeekdays?.includes(n) ?? false;
              return (
                <button
                  key={name}
                  type="button"
                  aria-pressed={on}
                  aria-label={name}
                  onClick={() => {
                    const next = on ? (repeatWeekdays ?? []).filter((d) => d !== n) : [...(repeatWeekdays ?? []), n].sort();
                    setRepeatWeekdays(next.length ? next : null);
                  }}
                  className={`h-8 w-8 rounded-full border text-xs ${on ? "bg-primary text-primary-foreground" : ""}`}
                >
                  {name[0]}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            Every
            <input
              type="number"
              min={1}
              value={repeatEvery}
              onChange={(e) => setRepeatEvery(e.target.value)}
              placeholder="–"
              aria-label="Repeat interval"
              className="h-9 w-16 rounded-md border bg-background px-2 text-base"
            />
            <select
              value={repeatUnit}
              aria-label="Repeat unit"
              onChange={(e) => setRepeatUnit(e.target.value as "day" | "week" | "month")}
              className={fieldClass}
            >
              <option value="day">days</option>
              <option value="week">weeks</option>
              <option value="month">months</option>
            </select>
          </div>
        )}

        {hasRepeat && (
          <label className="flex items-center gap-2 text-sm">
            Repeat until
            <input
              type="date"
              value={repeatUntil?.slice(0, 10) ?? ""}
              onChange={(e) => setRepeatUntil(e.target.value ? `${e.target.value}T23:59:59.999Z` : null)}
              className={fieldClass}
            />
          </label>
        )}

        <div className="flex gap-2 pt-1">
          <Button type="button" variant="outline" onClick={onClose} className="h-10 flex-1">Cancel</Button>
          <Button type="submit" disabled={!title.trim()} className="h-10 flex-1">Add</Button>
        </div>
      </form>
    </div>
  );
}
