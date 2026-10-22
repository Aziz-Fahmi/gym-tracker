import { useMemo, useState } from "react";
import { CaretLeft, CaretRight } from "@phosphor-icons/react";

const WEEKDAY_LABELS = ["M", "T", "W", "T", "F", "S", "S"];

export function dateKey(iso: string): string {
  return new Date(iso).toISOString().slice(0, 10);
}

// JS's `Date.getDay()` is Sunday-first (0-6) — shift it to Monday-first (0-6,
// Mon=0) so the grid/week-start convention matches ISO 8601 / most non-US
// calendars, per explicit request.
function mondayFirstWeekday(date: Date): number {
  return (date.getDay() + 6) % 7;
}

export function WorkoutCalendar({
  dates,
  selectedDate,
  onSelectDate,
}: {
  dates: string[];
  selectedDate: string | null;
  onSelectDate: (key: string | null) => void;
}) {
  const [cursor, setCursor] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });

  const workoutDates = useMemo(() => new Set(dates.map((d) => dateKey(d))), [dates]);

  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const firstWeekday = mondayFirstWeekday(new Date(year, month, 1));
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const today = new Date();
  const isCurrentMonth = today.getFullYear() === year && today.getMonth() === month;

  const cells: Array<{ day: number; key: string } | null> = [];
  for (let i = 0; i < firstWeekday; i++) cells.push(null);
  for (let day = 1; day <= daysInMonth; day++) {
    const key = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    cells.push({ day, key });
  }

  return (
    <div className="rounded-2xl p-3" style={{ background: "var(--color-neutral-900)" }}>
      <div className="flex items-center justify-between mb-2">
        <button
          onClick={() => setCursor(new Date(year, month - 1, 1))}
          className="w-9 h-9 flex items-center justify-center rounded-full"
          style={{ color: "var(--color-text)" }}
          aria-label="Previous month"
        >
          <CaretLeft size={16} />
        </button>
        <span className="text-sm font-bold tracking-[0.14em]">{cursor.toLocaleString(undefined, { month: "long", year: "numeric" }).toUpperCase()}</span>
        <button
          onClick={() => setCursor(new Date(year, month + 1, 1))}
          className="w-9 h-9 flex items-center justify-center rounded-full"
          style={{ color: "var(--color-text)" }}
          aria-label="Next month"
        >
          <CaretRight size={16} />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-0.5 text-center mb-1">
        {WEEKDAY_LABELS.map((w, i) => (
          <div key={i} className="text-[10px] font-bold">
            {w}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-0.5 text-center">
        {cells.map((cell, i) => {
          if (!cell) return <div key={i} />;
          const hasWorkout = workoutDates.has(cell.key);
          const isToday = isCurrentMonth && cell.day === today.getDate();
          const isSelected = selectedDate === cell.key;
          return (
            <button key={cell.key} onClick={() => hasWorkout && onSelectDate(isSelected ? null : cell.key)} className="aspect-square flex items-center justify-center">
              <span
                className="w-[34px] h-[34px] rounded-full flex items-center justify-center text-sm"
                style={{
                  fontWeight: hasWorkout ? 600 : 400,
                  color: isSelected ? "#0a0a0a" : hasWorkout ? "var(--color-text)" : "var(--color-neutral-600)",
                  background: isSelected ? "var(--neon)" : "transparent",
                  boxShadow: isToday && !isSelected ? "inset 0 0 0 1.5px var(--color-accent)" : undefined,
                }}
              >
                {cell.day}
              </span>
            </button>
          );
        })}
      </div>

      {selectedDate && (
        <div className="mt-2 pt-2 flex items-center justify-between text-xs" style={{ borderTop: "1px solid var(--color-neutral-800)" }}>
          <span style={{ color: "var(--color-neutral-400)" }}>
            Showing {new Date(selectedDate).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}
          </span>
          <button onClick={() => onSelectDate(null)} className="font-semibold" style={{ color: "var(--color-accent)" }}>
            Clear
          </button>
        </div>
      )}
    </div>
  );
}
