import { dateKey } from "./WorkoutCalendar";

const WEEKDAY_LABELS = ["M", "T", "W", "T", "F", "S", "S"];

// Compact Monday-Sunday view of the current week — used as the Calendar
// section's collapsed peek, so there's something useful to glance at instead
// of nothing, without paying for the full month grid every time.
export function CurrentWeekStrip({ dates }: { dates: string[] }) {
  const workoutDates = new Set(dates.map((d) => dateKey(d)));
  const today = new Date();
  const mondayOffset = (today.getDay() + 6) % 7;
  const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - mondayOffset);

  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
    return { day: d.getDate(), key: dateKey(d.toISOString()), isToday: dateKey(d.toISOString()) === dateKey(today.toISOString()) };
  });

  return (
    <div className="grid grid-cols-7 gap-0.5">
      {days.map((d, i) => {
        const hasWorkout = workoutDates.has(d.key);
        return (
          <div key={d.key} className="flex flex-col items-center gap-1">
            <span className="text-[10px]" style={{ color: "var(--color-neutral-600)" }}>
              {WEEKDAY_LABELS[i]}
            </span>
            <span
              className="w-[34px] h-[34px] rounded-full flex items-center justify-center text-sm"
              style={{
                fontWeight: hasWorkout ? 700 : 400,
                color: hasWorkout ? "var(--color-text)" : "var(--color-neutral-600)",
                boxShadow: d.isToday ? "inset 0 0 0 1.5px var(--color-accent)" : undefined,
              }}
            >
              {d.day}
            </span>
            <span className="w-[5px] h-[5px] rounded-full" style={{ background: hasWorkout ? "var(--color-accent)" : "transparent" }} />
          </div>
        );
      })}
    </div>
  );
}
