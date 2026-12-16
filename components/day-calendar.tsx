"use client";

import { DndContext, pointerWithin, useDraggable, useDroppable, useSensor, useSensors, type CollisionDetection, type DragEndEvent } from "@dnd-kit/core";
import { GripVertical, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Receipt } from "@/app/receipts";
import { reorderTasks, scheduleTask, unscheduleTask } from "@/app/actions/tasks";
import { useDashboard } from "@/components/dashboard-provider";
import { ReorderLine, taskDropId, useReorderLine } from "@/components/draggable-task";
import { QuickCreateTaskDialog } from "@/components/quick-create-task-dialog";
import { TimeWheelPicker } from "@/components/time-wheel-picker";
import { moveProject } from "@/lib/project-rules";
import { SmartMouseSensor, SmartTouchSensor } from "@/components/dnd-sensors";
import { Button } from "@/components/ui/button";
import {
  buildSlotTimestamp, computeBlockHeightPx, computeDragSelection, continuedSegments, doneBlocks, formatVarianceBadge, projectTint,
  SLOT_MINUTES, SLOTS_PER_HOUR, yToSlotIndex,
} from "@/lib/calendar-rules";

type CalendarTask = {
  id: string;
  title: string;
  projectId: string | null;
  estimatedMinutes: number | null;
  actualMinutes: number;
  scheduledStart: string | null; // ISO; rendered in the browser's timezone
};

const FIRST_HOUR = 0;
const LAST_HOUR = 24; // whole day; the last slot is 11:45 PM
const PX_PER_HOUR = 96; // 24px per 15-minute slot, matching MIN_BLOCK_HEIGHT_PX
const SLOT_HEIGHT_PX = PX_PER_HOUR / SLOTS_PER_HOUR;
const SLOTS = Array.from({ length: (LAST_HOUR - FIRST_HOUR) * SLOTS_PER_HOUR }, (_, i) => ({
  hour: FIRST_HOUR + Math.floor(i / SLOTS_PER_HOUR),
  minute: (i % SLOTS_PER_HOUR) * SLOT_MINUTES,
}));

function defaultPickTime() {
  const now = new Date();
  const totalMinutes = Math.ceil((now.getHours() * 60 + now.getMinutes()) / SLOT_MINUTES) * SLOT_MINUTES;
  const clamped = Math.min(totalMinutes, 23 * 60 + 45);
  return { hour: Math.floor(clamped / 60), minute: clamped % 60 };
}

// Reordering rows ("task:<id>") follow the pointer; time slots follow the dragged box's top edge, so where you grab it doesn't matter.
const topEdgeCollision: CollisionDetection = (args) => {
  const isRow = (c: { id: string | number }) => String(c.id).startsWith("task:");
  const rows = pointerWithin({ ...args, droppableContainers: args.droppableContainers.filter(isRow) });
  if (rows.length) return rows;
  const top = args.collisionRect.top;
  return args.droppableContainers
    .filter((c) => !isRow(c) && (({ top: t, bottom: b }) => t <= top && top < b)(args.droppableRects.get(c.id) ?? { top: 0, bottom: 0 }))
    .map((c) => ({ id: c.id }));
};

const slotId =(hour: number, minute: number) => `${hour}:${minute}`;
const timeLabel = (h: number, m: number) => new Date(2000, 0, 1, h, m).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

// Scheduling lives only here; the week and month views are read-only. `day` comes from CalendarTab.
export function DayCalendar({ day, receipts }: { day: string; receipts: Receipt[] }) {
  const { state, run } = useDashboard();
  const tasks: CalendarTask[] = state.tasks;
  const [picking, setPicking] = useState<CalendarTask | null>(null);
  const [pickTime, setPickTime] = useState<{ hour: number; minute: number }>(defaultPickTime);
  const [dragSelection, setDragSelection] = useState<{ anchorSlot: number; currentSlot: number } | null>(null);
  const [creating, setCreating] = useState<{ startHour: number; startMinute: number; estimatedMinutes: number } | null>(null);
  const timelineRef = useRef<HTMLDivElement>(null);
  const gestureRef = useRef<{
    pointerId: number;
    pointerType: string;
    startX: number;
    startY: number;
    anchorSlot: number;
    active: boolean;
    timerId: ReturnType<typeof setTimeout> | null;
  } | null>(null);

  // Small mouse threshold so button clicks still work; touch needs a long-press so swipes still scroll.
  const sensors = useSensors(
    useSensor(SmartMouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(SmartTouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  );

  function schedule(taskId: string, hour: number, minute: number) {
    const start = buildSlotTimestamp(day, hour, minute);
    run({ type: "task/schedule", id: taskId, start: start.toISOString() }, () => scheduleTask(taskId, start));
  }

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over) return;
    const activeId = String(active.id);
    if (String(over.id).startsWith("task:")) {
      // Dropped on a "To schedule" row: reorder (only unscheduled rows move there; a block dropped on a row does nothing).
      if (!unscheduled.some((t) => t.id === activeId)) return;
      const ids = moveProject(tasks.map((t) => t.id), activeId, String(over.id).slice("task:".length));
      run({ type: "task/reorder", ids }, () => reorderTasks(ids));
      return;
    }
    const [hour, minute] = String(over.id).split(":").map(Number);
    schedule(activeId, hour, minute);
  }

  const startOf = (t: CalendarTask) => new Date(t.scheduledStart!);
  // One block per task per day it covers: a block running past midnight continues at the top of the next day.
  const todays = tasks.flatMap((t) =>
    t.scheduledStart ? continuedSegments(startOf(t), t.estimatedMinutes).filter(({ seg }) => seg.day === day).map((s) => ({ task: t, ...s })) : [],
  );
  const unscheduled = tasks.filter((t) => !t.scheduledStart && t.estimatedMinutes);
  const noEstimate = tasks.filter((t) => !t.scheduledStart && !t.estimatedMinutes).length;
  // Finished work: server receipts (real timer sessions) plus tasks completed this session, which have no sessions yet.
  const sessionDone = state.completedTasks.filter((t) => !receipts.some((r) => r.id === t.id)).map((t) => ({ ...t, sessions: [] }));
  const dones = [...receipts, ...sessionDone]
    .flatMap(doneBlocks)
    .flatMap((b) => continuedSegments(b.start, b.minutes).filter(({ seg }) => seg.day === day).map((s) => ({ block: b, ...s })));
  const hasElsewhere = tasks.some((t) => t.scheduledStart) && todays.length === 0;
  const activeSelection = dragSelection ? computeDragSelection(dragSelection.anchorSlot, dragSelection.currentSlot) : null;

  useEffect(() => {
    if (!picking && !dragSelection) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (picking) setPicking(null);
      if (dragSelection) clearGesture();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [picking, dragSelection]);

  function slotFromClientY(clientY: number) {
    const rect = timelineRef.current?.getBoundingClientRect();
    return rect ? yToSlotIndex(clientY - rect.top, PX_PER_HOUR) : 0;
  }

  function clearGesture() {
    if (gestureRef.current?.timerId) clearTimeout(gestureRef.current.timerId);
    gestureRef.current = null;
    setDragSelection(null);
  }

  function onTimelinePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if ((e.target as HTMLElement).closest("[data-calendar-block], button")) return;
    const anchorSlot = slotFromClientY(e.clientY);
    if (e.pointerType === "touch") {
      const timerId = setTimeout(() => {
        if (!gestureRef.current) return;
        gestureRef.current.active = true;
        setDragSelection({ anchorSlot, currentSlot: anchorSlot });
      }, 250);
      gestureRef.current = { pointerId: e.pointerId, pointerType: e.pointerType, startX: e.clientX, startY: e.clientY, anchorSlot, active: false, timerId };
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    gestureRef.current = { pointerId: e.pointerId, pointerType: e.pointerType, startX: e.clientX, startY: e.clientY, anchorSlot, active: true, timerId: null };
    setDragSelection({ anchorSlot, currentSlot: anchorSlot });
  }

  function onTimelinePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const g = gestureRef.current;
    if (!g || g.pointerId !== e.pointerId) return;
    if (!g.active) {
      if (Math.hypot(e.clientX - g.startX, e.clientY - g.startY) > 8) clearGesture();
      return;
    }
    const currentSlot = slotFromClientY(e.clientY);
    setDragSelection((prev) => (prev && prev.currentSlot === currentSlot ? prev : { anchorSlot: g.anchorSlot, currentSlot }));
  }

  function onTimelinePointerUp(e: React.PointerEvent<HTMLDivElement>) {
    const g = gestureRef.current;
    if (!g || g.pointerId !== e.pointerId) return;
    const wasActive = g.active;
    const anchorSlot = g.anchorSlot;
    const moved = Math.hypot(e.clientX - g.startX, e.clientY - g.startY);
    clearGesture();
    if (!wasActive && (g.pointerType !== "touch" || moved > 8)) return;
    const endSlot = wasActive ? slotFromClientY(e.clientY) : anchorSlot;
    const sel = computeDragSelection(anchorSlot, endSlot);
    setCreating({ startHour: sel.startHour, startMinute: sel.startMinute, estimatedMinutes: sel.estimatedMinutes });
  }

  return (
    <DndContext sensors={sensors} collisionDetection={topEdgeCollision} onDragEnd={onDragEnd}>
      <section className="flex flex-col gap-4">
        <div>
          <h2 className="mb-2 font-medium">To schedule</h2>
          <ul className="flex flex-col gap-2">
            {unscheduled.map((t) => (
              <UnscheduledRow
                key={t.id}
                task={t}
                ids={unscheduled.map((u) => u.id)}
                onPick={() => { setPickTime(defaultPickTime()); setPicking(t); }}
              />
            ))}
            {unscheduled.length === 0 && <p className="text-sm text-muted-foreground">No unscheduled tasks with an estimate.</p>}
          </ul>
          {noEstimate > 0 && <p className="mt-2 text-sm text-muted-foreground">{noEstimate} task(s) need an estimate before they can be scheduled.</p>}
        </div>

        <div
          ref={timelineRef}
          onPointerDown={onTimelinePointerDown}
          onPointerMove={onTimelinePointerMove}
          onPointerUp={onTimelinePointerUp}
          onPointerCancel={clearGesture}
          className={`relative select-none ${dragSelection ? "touch-none" : ""}`}
          style={{ height: SLOTS.length * SLOT_HEIGHT_PX }}
        >
          {SLOTS.map(({ hour, minute }) => <Slot key={slotId(hour, minute)} hour={hour} minute={minute} />)}
          {activeSelection && (
            <div
              aria-hidden
              style={{
                top: activeSelection.startSlot * SLOT_HEIGHT_PX,
                height: activeSelection.slotCount * SLOT_HEIGHT_PX,
              }}
              className="pointer-events-none absolute left-16 right-0 z-20 flex items-center rounded-md border-2 border-primary bg-primary/20 px-2 text-xs font-medium text-primary"
            >
              {timeLabel(activeSelection.startHour, activeSelection.startMinute)} · {activeSelection.estimatedMinutes}m
            </div>
          )}
          {todays.map(({ task: t, seg, fromPrev, toNext }) => (
            <Block
              key={t.id}
              task={t}
              fromPrev={fromPrev}
              toNext={toNext}
              top={((seg.topMinutes - FIRST_HOUR * 60) / 60) * PX_PER_HOUR}
              minutes={seg.minutes}
              color={state.projects.find((p) => p.id === t.projectId)?.color}
              onUnschedule={() => run({ type: "task/unschedule", id: t.id }, () => unscheduleTask(t.id))}
            />
          ))}
          {dones.map(({ block, seg, fromPrev, toNext }, i) => (
            <DoneBlock
              key={`${block.id}-${i}`}
              block={block}
              top={((seg.topMinutes - FIRST_HOUR * 60) / 60) * PX_PER_HOUR}
              minutes={seg.minutes}
              fromPrev={fromPrev}
              toNext={toNext}
            />
          ))}
        </div>
        {hasElsewhere && <p className="text-sm text-muted-foreground">Nothing scheduled for this day; other days have blocks.</p>}
      </section>

      {picking && (
        <div role="dialog" aria-label={`Schedule ${picking.title}`} className="fixed inset-x-0 bottom-0 z-20 flex flex-col gap-3 rounded-t-xl border-t bg-background p-4 shadow-lg">
          <p className="font-medium">Schedule “{picking.title}”</p>
          <TimeWheelPicker
            hour={pickTime.hour}
            minute={pickTime.minute}
            onChange={(hour, minute) => setPickTime({ hour, minute })}
          />
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setPicking(null)} className="h-10 flex-1">Cancel</Button>
            <Button
              onClick={() => {
                schedule(picking.id, pickTime.hour, pickTime.minute);
                setPicking(null);
              }}
              className="h-10 flex-1"
            >
              Schedule
            </Button>
          </div>
        </div>
      )}

      {creating && (
        <QuickCreateTaskDialog
          day={day}
          startHour={creating.startHour}
          startMinute={creating.startMinute}
          initialMinutes={creating.estimatedMinutes}
          onClose={() => setCreating(null)}
        />
      )}
    </DndContext>
  );
}

function Slot({ hour, minute }: { hour: number; minute: number }) {
  const { setNodeRef, isOver } = useDroppable({ id: slotId(hour, minute) });
  const borderClass = minute === 0 ? "" : minute === 30 ? "border-dashed" : "border-dotted border-border/50";
  return (
    <div
      ref={setNodeRef}
      style={{ height: SLOT_HEIGHT_PX }}
      className={`flex border-t text-xs text-muted-foreground hover:bg-primary/5 ${borderClass} ${isOver ? "bg-primary/10" : ""}`}
    >
      <span className="w-16 shrink-0 pt-0.5">{minute === 0 ? timeLabel(hour, 0) : ""}</span>
    </div>
  );
}

// Whole card is the drag source; the grip icon is just a hint that it can be dragged.
function useDragProps(id: string) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id });
  return {
    ref: setNodeRef,
    ...attributes,
    ...listeners,
    style: { transform: transform ? `translate(${transform.x}px, ${transform.y}px)` : undefined, zIndex: isDragging ? 30 : undefined },
  };
}

const GripHint = () => <GripVertical className="size-4 shrink-0 text-muted-foreground" aria-hidden />;

function UnscheduledRow({ task, ids, onPick }: { task: CalendarTask; ids: string[]; onPick: () => void }) {
  const drag = useDragProps(task.id);
  const { setNodeRef: setDropRef, isOver } = useDroppable({ id: taskDropId(task.id) });
  const line = useReorderLine(task.id, ids, isOver);
  return (
    <li
      {...drag}
      ref={(node) => { drag.ref(node); setDropRef(node); }}
      className="relative flex select-none items-center gap-2 rounded-lg border bg-background p-2 md:cursor-grab [-webkit-touch-callout:none]"
    >
      <ReorderLine side={line} />
      <GripHint />
      <div className="min-w-0 flex-1">
        <p className="truncate">{task.title}</p>
        <p className="text-xs text-muted-foreground">{formatVarianceBadge(task.estimatedMinutes, task.actualMinutes)}</p>
      </div>
      <Button onClick={onPick} className="h-10">Schedule</Button>
    </li>
  );
}

function Block({ task, top, minutes, fromPrev, toNext, color, onUnschedule }: { task: CalendarTask; top: number; minutes: number; fromPrev: boolean; toNext: boolean; color: string | undefined; onUnschedule: () => void }) {
  const drag = useDragProps(task.id);
  // A piece that joins the previous/next day's piece loses that edge's border and rounding.
  const edges = `${fromPrev ? "border-t-0 rounded-t-none" : ""} ${toNext ? "border-b-0 rounded-b-none" : ""}`;
  return (
    <div
      data-calendar-block
      {...drag}
      style={{ ...drag.style, ...projectTint(color), top, height: computeBlockHeightPx(minutes, PX_PER_HOUR) }}
      className={`absolute left-16 right-0 z-10 select-none rounded-md border bg-primary/15 text-sm md:cursor-grab [-webkit-touch-callout:none] ${edges}`}
    >
      <div className={`flex h-full items-start gap-1 overflow-hidden rounded-md px-2 py-0.5 pr-10 ${edges}`}>
        <GripHint />
        <div className="min-w-0 flex-1">
          <p className="truncate leading-tight">{task.title}</p>
          <p className="truncate text-xs text-muted-foreground">{formatVarianceBadge(task.estimatedMinutes, task.actualMinutes)}</p>
        </div>
      </div>
      {/* Centered on the block and outside its clipping wrapper, so it stays clickable even on 15-minute blocks. */}
      <button
        onClick={onUnschedule}
        aria-label={`Unschedule ${task.title}`}
        className="absolute right-1 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-md bg-background/80 hover:bg-background"
      >
        <X className="size-4" />
      </button>
    </div>
  );
}

// What actually happened: not draggable. Full width is fine since the past can't be scheduled into.
function DoneBlock({ block, top, minutes, fromPrev, toNext }: {
  block: { title: string; minutes: number };
  top: number;
  minutes: number;
  fromPrev: boolean;
  toNext: boolean;
}) {
  const edges = `${fromPrev ? "border-t-0 rounded-t-none" : ""} ${toNext ? "border-b-0 rounded-b-none" : ""}`;
  return (
    <div
      data-calendar-block
      style={{ top, height: Math.max((minutes / 60) * PX_PER_HOUR, 16) }}
      className={`absolute left-16 right-0 overflow-hidden rounded-md border border-emerald-500/40 bg-emerald-500/20 px-2 py-1 text-sm ${edges}`}
    >
      <p className="truncate leading-tight">{block.title}</p>
      <p className="truncate text-xs text-muted-foreground">Done: {block.minutes}m</p>
    </div>
  );
}
