const WEEKDAY_LABELS = ["M", "T", "W", "T", "F", "S", "S"];

// A *local* calendar-day key — deliberately not `dateKey()` from
// WorkoutCalendar (which slices a UTC ISO string). This strip builds its
// week grid out of local-midnight Date objects; round-tripping those through
// `.toISOString()` shifts them into the previous UTC day for any positive
// UTC offset (e.g. Germany, UTC+2), which was landing "today" one cell too
// far forward — the 24th highlighted as today when it was still the 23rd.
function localDayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Compact Monday-Sunday view of the current week — used as the Calendar
// section's collapsed peek, so there's something useful to glance at instead
// of nothing, without paying for the full month grid every time.
export function CurrentWeekStrip({ dates }: { dates: string[] }) {
  const workoutDates = new Set(dates.map((d) => localDayKey(new Date(d))));
  const today = new Date();
  const todayKey = localDayKey(today);
  const mondayOffset = (today.getDay() + 6) % 7;
  const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - mondayOffset);

  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
    const key = localDayKey(d);
    return { day: d.getDate(), key, isToday: key === todayKey };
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
