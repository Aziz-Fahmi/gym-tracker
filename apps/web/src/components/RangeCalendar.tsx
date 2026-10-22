import { memo, useState } from "react";
import { CaretDown, CaretLeft, CaretRight } from "@phosphor-icons/react";
import { useT } from "../i18n/I18nContext";

export function dayKey(d: Date): number {
  return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
}

export function fromKey(k: number): Date {
  return new Date(Math.floor(k / 10000), Math.floor((k % 10000) / 100) - 1, k % 100);
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatRangeLabel(start: number | null, end: number | null, monthShort?: (monthIndex: number) => string): string {
  if (start == null) return "";
  const shortMonth = monthShort ?? ((m: number) => SHORT_MONTHS[m]);
  const sd = (k: number) => `${shortMonth(fromKey(k).getMonth())} ${fromKey(k).getDate()}`;
  return end != null ? `${sd(start)} – ${sd(end)}` : sd(start);
}

/**
 * Full month calendar with tap-a-day-then-another-day range selection —
 * ported 1:1 from the design handoff's Home-filter calendar (Gym Tracker
 * App.dc.html ~L1171-1184): a highlighted "band" connects the two ends,
 * trimmed to the cell's center at each end so it reads as one continuous
 * pill rather than a block per day.
 */
export const RangeCalendar = memo(function RangeCalendar({
  workoutDates,
  start,
  end,
  onChange,
}: {
  workoutDates: Set<number>;
  start: number | null;
  end: number | null;
  onChange: (start: number | null, end: number | null) => void;
}) {
  const { tRaw } = useT();
  const today = new Date();
  const [cursor, setCursor] = useState(() => ({ y: today.getFullYear(), m: today.getMonth() }));
  // Three drill levels — day (the usual grid), month (pick a month within a
  // year), year (pick a year) — so jumping back a year or three doesn't mean
  // tapping the single-month arrow dozens of times. Tapping the header title
  // always drills OUT a level (day -> month -> year); picking a cell in
  // month/year view drills back IN.
  const [view, setView] = useState<"day" | "month" | "year">("day");

  function pick(k: number) {
    if (start == null || end != null) {
      onChange(k, null);
    } else if (k === start) {
      onChange(null, null);
    } else {
      onChange(Math.min(start, k), Math.max(start, k));
    }
  }

  const first = new Date(cursor.y, cursor.m, 1);
  const off = (first.getDay() + 6) % 7;
  const daysInMonth = new Date(cursor.y, cursor.m + 1, 0).getDate();

  function cell(date: Date, outOfMonth: boolean) {
    const k = dayKey(date);
    const hasWorkout = workoutDates.has(k);
    const isEnd = start === k || end === k;
    const inRange = start != null && end != null && k > start && k < end;
    const isToday = sameDay(date, today);
    // Only trim the band to the cell's center once a *completed* range
    // exists — ported from the design's isA/isB (`hB != null && k === hA/hB`)
    // so a single selected day doesn't get a half-band with nothing to meet.
    const isRangeStart = end != null && k === start;
    const isRangeEnd = end != null && k === end;
    return { date, k, hasWorkout, isEnd, inRange, isToday, outOfMonth, isRangeStart, isRangeEnd };
  }

  const cells: ReturnType<typeof cell>[] = [];
  for (let i = off; i > 0; i--) cells.push(cell(new Date(cursor.y, cursor.m, 1 - i), true));
  for (let i = 1; i <= daysInMonth; i++) cells.push(cell(new Date(cursor.y, cursor.m, i), false));
  for (let i = 1; cells.length % 7 !== 0; i++) cells.push(cell(new Date(cursor.y, cursor.m + 1, i), true));

  const hint = start == null ? tRaw("calendar.hintStart") : end == null ? tRaw("calendar.hintEnd") : tRaw("calendar.hintRestart");

  return (
    <div className="flex flex-col gap-2.5 p-3 rounded-2xl" style={{ background: "var(--color-neutral-900)" }}>
      <div
        className="flex items-center gap-1 pb-2"
        style={{ background: "linear-gradient(90deg, transparent, var(--neon) 30%, var(--neon) 70%, transparent) bottom / 100% 2px no-repeat" }}
      >
        <button
          onClick={() => {
            if (view === "day") setCursor((c) => (c.m === 0 ? { y: c.y - 1, m: 11 } : { y: c.y, m: c.m - 1 }));
            else if (view === "month") setCursor((c) => ({ ...c, y: c.y - 1 }));
            else setCursor((c) => ({ ...c, y: c.y - 12 }));
          }}
          aria-label={tRaw("calendar.previousMonth")}
          className="w-9 h-9 flex items-center justify-center"
        >
          <CaretLeft size={16} />
        </button>
        <button
          onClick={() => setView((v) => (v === "day" ? "month" : v === "month" ? "year" : "day"))}
          className="flex-1 text-center text-sm font-bold tracking-[0.14em] flex items-center justify-center gap-1"
        >
          {view === "day" && `${tRaw(`calendar.months_${cursor.m + 1}`).toUpperCase()} ${cursor.y}`}
          {view === "month" && cursor.y}
          {view === "year" && `${cursor.y - 5} – ${cursor.y + 6}`}
          <CaretDown size={11} weight="bold" style={{ transform: view !== "day" ? "rotate(180deg)" : undefined, transition: "transform .2s" }} />
        </button>
        <button
          onClick={() => {
            if (view === "day") setCursor((c) => (c.m === 11 ? { y: c.y + 1, m: 0 } : { y: c.y, m: c.m + 1 }));
            else if (view === "month") setCursor((c) => ({ ...c, y: c.y + 1 }));
            else setCursor((c) => ({ ...c, y: c.y + 12 }));
          }}
          aria-label={tRaw("calendar.nextMonth")}
          className="w-9 h-9 flex items-center justify-center"
        >
          <CaretRight size={16} />
        </button>
      </div>

      {view === "year" && (
        <div className="grid grid-cols-3 gap-2 py-1">
          {Array.from({ length: 12 }, (_, i) => cursor.y - 5 + i).map((y) => (
            <button
              key={y}
              onClick={() => {
                setCursor((c) => ({ ...c, y }));
                setView("month");
              }}
              className="h-11 rounded-xl text-sm font-semibold"
              style={{
                background: y === today.getFullYear() ? "var(--neon)" : "var(--color-neutral-800)",
                color: y === today.getFullYear() ? "#0a0a0a" : "var(--color-text)",
              }}
            >
              {y}
            </button>
          ))}
        </div>
      )}

      {view === "month" && (
        <div className="grid grid-cols-3 gap-2 py-1">
          {Array.from({ length: 12 }, (_, m) => m).map((m) => (
            <button
              key={m}
              onClick={() => {
                setCursor((c) => ({ ...c, m }));
                setView("day");
              }}
              className="h-11 rounded-xl text-sm font-semibold"
              style={{
                background: m === today.getMonth() && cursor.y === today.getFullYear() ? "var(--neon)" : "var(--color-neutral-800)",
                color: m === today.getMonth() && cursor.y === today.getFullYear() ? "#0a0a0a" : "var(--color-text)",
              }}
            >
              {tRaw(`calendar.monthsShort_${m + 1}`)}
            </button>
          ))}
        </div>
      )}

      {view === "day" && (
      <div className="grid grid-cols-7 text-center text-xs font-bold">
        {[1, 2, 3, 4, 5, 6, 7].map((d) => (
          <span key={d}>{tRaw(`calendar.weekday_${d}`)}</span>
        ))}
      </div>
      )}

      {view === "day" && (
      <div className="grid grid-cols-7 gap-y-1">
        {cells.map((c) => {
          // Only an actual two-day+ range gets a band — `c.isEnd` alone is
          // also true for a lone, no-end-yet start day, which used to fill
          // the whole untrimmed cell width behind the circle (a visible
          // square "box" around what should just be a plain round marker).
          const bandOn = (c.inRange || c.isRangeStart || c.isRangeEnd) && !c.outOfMonth;
          return (
            <button
              key={c.k}
              onClick={() => !c.outOfMonth && pick(c.k)}
              disabled={c.outOfMonth}
              className="relative h-10 flex items-center justify-center"
            >
              <span
                className="absolute top-[3px] bottom-[3px]"
                style={{
                  left: c.isRangeStart ? "50%" : 0,
                  right: c.isRangeEnd ? "50%" : 0,
                  // Round only the TRUE outer edge of the whole range (the cut
                  // side stays square) — rounding every corner uniformly made
                  // the trimmed side curve while the connecting side (which
                  // must stay flush with the next day's segment) stayed
                  // square, reading as lopsided/asymmetric.
                  borderRadius: c.isRangeStart ? "17px 0 0 17px" : c.isRangeEnd ? "0 17px 17px 0" : 0,
                  // `--color-accent` (not the always-yellow `--neon`) so this
                  // correctly becomes a muted olive wash in light mode instead
                  // of leaking bright dark-mode yellow onto a white calendar.
                  background: bandOn ? "color-mix(in oklab, var(--color-accent) 30%, transparent)" : "transparent",
                  transition: "background .25s ease-out",
                }}
              />
              <span
                className="relative w-[34px] h-[34px] rounded-full flex items-center justify-center text-sm"
                style={{
                  fontWeight: c.hasWorkout || c.isToday ? 700 : 500,
                  color: c.isToday ? "#0a0a0a" : c.outOfMonth ? "var(--color-neutral-700)" : c.hasWorkout || c.inRange || c.isEnd ? "var(--color-text)" : "var(--color-neutral-400)",
                  background: c.isToday ? "var(--neon)" : c.isEnd ? "color-mix(in oklab, var(--color-accent) 35%, transparent)" : "transparent",
                  boxShadow: c.isEnd ? "0 0 0 2px var(--color-accent)" : c.hasWorkout && !c.isToday && !c.outOfMonth ? "inset 0 0 0 1.5px var(--color-accent)" : undefined,
                  transition: "background .2s, box-shadow .2s",
                }}
              >
                {c.date.getDate()}
              </span>
            </button>
          );
        })}
      </div>
      )}

      {view === "day" && (
      <>
      <div className="flex gap-3.5 justify-center text-[11px]" style={{ color: "var(--color-neutral-400)" }}>
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full" style={{ boxShadow: "inset 0 0 0 1.5px var(--color-accent)" }} />
          {tRaw("calendar.workout")}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full" style={{ background: "var(--neon)" }} />
          {tRaw("calendar.today")}
        </span>
      </div>
      <div className="text-center text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
        {hint}
      </div>
      </>
      )}
    </div>
  );
});
