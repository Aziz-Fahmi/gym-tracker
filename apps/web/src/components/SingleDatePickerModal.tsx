import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { CaretLeft, CaretRight } from "@phosphor-icons/react";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

// Single-day picker in the same month-grid style as RangeCalendar, for the
// one place that needs "just pick a date" rather than a range (editing a
// logged workout's date) — a plain `<input type="date">` would pop the
// browser's own native picker, which looks nothing like the rest of the app.
// Tapping a day applies it immediately and closes — the page's own floating
// Save button is the one place changes get committed, so a second "Save" in
// here would just be a confusing extra step.
export function SingleDatePickerModal({
  initialDate,
  onCancel,
  onConfirm,
}: {
  initialDate: Date;
  onCancel: () => void;
  onConfirm: (date: Date) => void;
}) {
  const [cursor, setCursor] = useState(() => ({ y: initialDate.getFullYear(), m: initialDate.getMonth() }));
  const [selectedDate, setSelectedDate] = useState(initialDate);
  const [timeStr, setTimeStr] = useState(
    () => `${String(initialDate.getHours()).padStart(2, "0")}:${String(initialDate.getMinutes()).padStart(2, "0")}`
  );
  const today = new Date();

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const first = new Date(cursor.y, cursor.m, 1);
  const off = (first.getDay() + 6) % 7;
  const daysInMonth = new Date(cursor.y, cursor.m + 1, 0).getDate();

  const cells: { date: Date; outOfMonth: boolean }[] = [];
  for (let i = off; i > 0; i--) cells.push({ date: new Date(cursor.y, cursor.m, 1 - i), outOfMonth: true });
  for (let i = 1; i <= daysInMonth; i++) cells.push({ date: new Date(cursor.y, cursor.m, i), outOfMonth: false });
  for (let i = 1; cells.length % 7 !== 0; i++) cells.push({ date: new Date(cursor.y, cursor.m + 1, i), outOfMonth: true });

  // Picking a day no longer confirms immediately — time is editable on the
  // same screen now, so there's a real "Done" step instead of one tap doing
  // both at once.
  function pick(date: Date) {
    setSelectedDate(date);
  }

  function handleDone() {
    const [h, m] = timeStr.split(":").map((n) => Number(n) || 0);
    const merged = new Date(selectedDate);
    merged.setHours(h, m, 0, 0);
    onConfirm(merged);
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center p-4 animate-gt-fade" style={{ background: "rgba(0,0,0,.7)" }} onClick={onCancel}>
      <div
        className="w-full max-w-lg mx-auto max-h-[85vh] overflow-y-auto rounded-[28px] p-5 flex flex-col gap-4 animate-gt-modal"
        style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-md)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <span className="text-lg font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          Edit workout date
        </span>

        <div className="flex flex-col gap-2.5 p-3 rounded-2xl" style={{ background: "var(--color-neutral-900)" }}>
          <div
            className="flex items-center gap-1 pb-2"
            style={{ background: "linear-gradient(90deg, transparent, var(--neon) 30%, var(--neon) 70%, transparent) bottom / 100% 2px no-repeat" }}
          >
            <button
              onClick={() => setCursor((c) => (c.m === 0 ? { y: c.y - 1, m: 11 } : { y: c.y, m: c.m - 1 }))}
              aria-label="Previous month"
              className="w-9 h-9 flex items-center justify-center"
            >
              <CaretLeft size={16} />
            </button>
            <span className="flex-1 text-center text-sm font-bold tracking-[0.14em]">
              {MONTHS[cursor.m].toUpperCase()} {cursor.y}
            </span>
            <button
              onClick={() => setCursor((c) => (c.m === 11 ? { y: c.y + 1, m: 0 } : { y: c.y, m: c.m + 1 }))}
              aria-label="Next month"
              className="w-9 h-9 flex items-center justify-center"
            >
              <CaretRight size={16} />
            </button>
          </div>

          <div className="grid grid-cols-7 text-center text-xs font-bold">
            {["MO", "TU", "WE", "TH", "FR", "SA", "SU"].map((d) => (
              <span key={d}>{d}</span>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-y-1">
            {cells.map((c, i) => {
              const isSelected = !c.outOfMonth && sameDay(c.date, selectedDate);
              const isToday = sameDay(c.date, today);
              return (
                <button
                  key={i}
                  onClick={() => !c.outOfMonth && pick(c.date)}
                  disabled={c.outOfMonth}
                  className="relative h-10 flex items-center justify-center"
                >
                  <span
                    className="relative w-[34px] h-[34px] rounded-full flex items-center justify-center text-sm"
                    style={{
                      fontWeight: isSelected || isToday ? 700 : 500,
                      // Both the "today" and "selected" states paint a solid
                      // bright accent/neon circle — `var(--color-text)` is
                      // meant to read against the page background, not
                      // against that, and came out white-on-near-white here.
                      color: isToday || isSelected ? "#0a0a0a" : c.outOfMonth ? "var(--color-neutral-700)" : "var(--color-text)",
                      background: isSelected ? "var(--color-accent)" : isToday ? "var(--neon)" : "transparent",
                      boxShadow: isSelected ? "0 0 0 2px var(--color-accent)" : undefined,
                      transition: "background .2s, box-shadow .2s",
                    }}
                  >
                    {c.date.getDate()}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 px-1">
          <span className="text-sm font-medium">Time</span>
          <input
            type="time"
            value={timeStr}
            onChange={(e) => setTimeStr(e.target.value)}
            className="h-10 px-3 rounded-xl text-sm outline-none"
            style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-neutral-900)", color: "var(--color-text)" }}
          />
        </div>

        <div className="flex gap-2">
          <button onClick={onCancel} className="flex-1 h-11 rounded-full text-sm" style={{ border: "1px solid var(--color-divider)" }}>
            Cancel
          </button>
          <button onClick={handleDone} className="btn-primary flex-[1.4] h-11 text-sm">
            Done
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
