"use client";

import { useEffect, useRef, useState } from "react";
import { matchHourInput, matchMinuteInput } from "@/lib/calendar-rules";

const ITEM_HEIGHT = 40;
const HOURS = Array.from({ length: 24 }, (_, h) => ({
  value: h,
  label: new Date(2000, 0, 1, h).toLocaleTimeString([], { hour: "numeric" }),
}));
const MINUTES = [0, 15, 30, 45].map((m) => ({
  value: m,
  label: `:${String(m).padStart(2, "0")}`,
}));

function WheelColumn({
  label,
  placeholder,
  items,
  value,
  matchInput,
  onChange,
}: {
  label: string;
  placeholder: string;
  items: { value: number; label: string }[];
  value: number;
  matchInput: (query: string) => number | null;
  onChange: (next: number) => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const syncingRef = useRef(false);
  const typeBufferRef = useRef<{ text: string; timer: ReturnType<typeof setTimeout> | null }>({ text: "", timer: null });
  const [query, setQuery] = useState("");

  function scrollToValue(next: number, smooth = false) {
    const el = listRef.current;
    if (!el) return;
    const index = Math.max(0, items.findIndex((i) => i.value === next));
    const targetTop = index * ITEM_HEIGHT;
    if (smooth) {
      el.scrollTo({ top: targetTop, behavior: "smooth" });
      return;
    }
    if (Math.abs(el.scrollTop - targetTop) > 1) {
      syncingRef.current = true;
      el.scrollTop = targetTop;
      requestAnimationFrame(() => { syncingRef.current = false; });
    }
  }

  useEffect(() => {
    scrollToValue(value);
  });

  function jumpTo(next: number) {
    scrollToValue(next, true);
    if (next !== value) onChange(next);
  }

  function handleScroll() {
    if (syncingRef.current) return;
    const el = listRef.current;
    if (!el) return;
    const index = Math.max(0, Math.min(items.length - 1, Math.round(el.scrollTop / ITEM_HEIGHT)));
    const next = items[index].value;
    if (next !== value) onChange(next);
  }

  function handleListKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const idx = items.findIndex((i) => i.value === value);
      const nextIdx = Math.max(0, Math.min(items.length - 1, idx + (e.key === "ArrowDown" ? 1 : -1)));
      jumpTo(items[nextIdx].value);
      return;
    }
    if (/^[a-z0-9]$/i.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      if (typeBufferRef.current.timer) clearTimeout(typeBufferRef.current.timer);
      const nextText = typeBufferRef.current.text + e.key;
      const matched = matchInput(nextText) ?? matchInput(e.key);
      typeBufferRef.current.text = matchInput(nextText) !== null ? nextText : e.key;
      typeBufferRef.current.timer = setTimeout(() => { typeBufferRef.current.text = ""; }, 1000);
      if (matched !== null) jumpTo(matched);
    }
  }

  return (
    <div className="flex flex-1 flex-col gap-1">
      <input
        type="text"
        value={query}
        onChange={(e) => {
          const next = e.target.value;
          setQuery(next);
          const matched = matchInput(next);
          if (matched !== null) jumpTo(matched);
        }}
        onBlur={() => setQuery("")}
        placeholder={placeholder}
        aria-label={`Jump to ${label.toLowerCase()}`}
        className="h-8 w-full rounded-md border bg-background px-2 text-center text-sm"
      />
      <div className="relative">
        {/* Center selection band */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-1 top-20 h-10 rounded-md border bg-primary/10"
        />
        <div
          ref={listRef}
          tabIndex={0}
          role="listbox"
          aria-label={label}
          onScroll={handleScroll}
          onKeyDown={handleListKeyDown}
          className="relative h-[200px] snap-y snap-mandatory overflow-y-auto overscroll-contain rounded-md focus:outline-none focus:ring-2 focus:ring-primary/40 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          <div className="h-20 shrink-0" aria-hidden />
          {items.map((item) => {
            const selected = item.value === value;
            return (
              <button
                key={item.value}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => jumpTo(item.value)}
                className={`flex h-10 w-full snap-center items-center justify-center text-base transition-colors ${selected ? "font-semibold text-foreground" : "text-muted-foreground"}`}
              >
                {item.label}
              </button>
            );
          })}
          <div className="h-20 shrink-0" aria-hidden />
        </div>
      </div>
    </div>
  );
}

/** Two-column Hour + Minute scroll-wheel picker with type-to-jump for 15-minute Day calendar scheduling. */
export function TimeWheelPicker({
  hour,
  minute,
  onChange,
}: {
  hour: number;
  minute: number;
  onChange: (hour: number, minute: number) => void;
}) {
  return (
    <div className="flex items-center gap-2 rounded-lg border bg-background px-2 py-2">
      <WheelColumn
        label="Hour"
        placeholder="Type hr (e.g. 2p, 14)"
        items={HOURS}
        value={hour}
        matchInput={matchHourInput}
        onChange={(h) => onChange(h, minute)}
      />
      <span className="pt-8 text-lg font-medium text-muted-foreground" aria-hidden>:</span>
      <WheelColumn
        label="Minute"
        placeholder="Type min (0, 15, 30, 45)"
        items={MINUTES}
        value={minute}
        matchInput={matchMinuteInput}
        onChange={(m) => onChange(hour, m)}
      />
    </div>
  );
}
