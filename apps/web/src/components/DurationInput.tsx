import { useEffect, useState } from "react";
import { Minus, Plus } from "@phosphor-icons/react";

// Hours + minutes stepper for setting/editing a target duration — mirrors the
// weight/reps stepper pills used elsewhere (RoutineSetRow, SetRow) instead of
// a plain number input, so choosing a target time feels like the rest of the
// app and supports hours without a separate unit toggle.
export function DurationInput({
  valueSec,
  onChange,
  compact,
}: {
  valueSec: number | null;
  onChange: (sec: number | null) => void;
  compact?: boolean;
}) {
  const hours = valueSec != null ? Math.floor(valueSec / 3600) : 0;
  const minutes = valueSec != null ? Math.floor((valueSec % 3600) / 60) : 0;
  const boxH = compact ? "h-9" : "h-11";

  // The text fields keep their own local string while being typed instead of
  // reading straight from `valueSec` on every keystroke — `onChange` here
  // round-trips through the caller's async save (see SessionActivityCard's
  // onUpdateDuration), so a controlled value tied directly to that prop would
  // revert mid-keystroke while waiting on the server, dropping digits typed
  // in quick succession. Only committed (and the prop re-synced) on blur; the
  // +/- stepper buttons still commit instantly since they don't go through
  // free typing at all.
  const [hoursText, setHoursText] = useState(String(hours));
  const [minutesText, setMinutesText] = useState(String(minutes));
  useEffect(() => setHoursText(String(hours)), [hours]);
  useEffect(() => setMinutesText(String(minutes)), [minutes]);

  function commit(h: number, m: number) {
    const clampedH = Math.max(0, Math.min(23, Math.round(h)));
    const clampedM = Math.max(0, Math.min(59, Math.round(m)));
    const total = clampedH * 3600 + clampedM * 60;
    onChange(total > 0 ? total : null);
  }

  return (
    <div className="flex items-center gap-2">
      <div className={`flex items-center ${boxH} rounded-xl`} style={{ background: "var(--color-neutral-900)" }}>
        <button
          type="button"
          onClick={() => commit(hours - 1, minutes)}
          aria-label="Fewer hours"
          className="w-7 h-full flex items-center justify-center shrink-0"
          style={{ color: "var(--color-neutral-400)" }}
        >
          <Minus size={12} />
        </button>
        <div className="w-9 flex flex-col items-center px-0.5">
          <input
            value={hoursText}
            onChange={(e) => setHoursText(e.target.value.replace(/\D/g, "").slice(0, 2))}
            onBlur={() => commit(Number(hoursText) || 0, minutes)}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            inputMode="numeric"
            className="w-full border-0 bg-transparent text-center outline-none text-[15px] font-semibold"
            style={{ fontFamily: "var(--font-display)", color: "var(--color-text)" }}
          />
          <span className="text-[8px] tracking-[0.08em] uppercase" style={{ color: "var(--color-neutral-600)" }}>
            hrs
          </span>
        </div>
        <button
          type="button"
          onClick={() => commit(hours + 1, minutes)}
          aria-label="More hours"
          className="w-7 h-full flex items-center justify-center shrink-0"
          style={{ color: "var(--color-neutral-400)" }}
        >
          <Plus size={12} />
        </button>
      </div>
      <div className={`flex items-center ${boxH} rounded-xl`} style={{ background: "var(--color-neutral-900)" }}>
        <button
          type="button"
          onClick={() => commit(hours, minutes - 5)}
          aria-label="Fewer minutes"
          className="w-7 h-full flex items-center justify-center shrink-0"
          style={{ color: "var(--color-neutral-400)" }}
        >
          <Minus size={12} />
        </button>
        <div className="w-9 flex flex-col items-center px-0.5">
          <input
            value={minutesText}
            onChange={(e) => setMinutesText(e.target.value.replace(/\D/g, "").slice(0, 2))}
            onBlur={() => commit(hours, Number(minutesText) || 0)}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            inputMode="numeric"
            className="w-full border-0 bg-transparent text-center outline-none text-[15px] font-semibold"
            style={{ fontFamily: "var(--font-display)", color: "var(--color-text)" }}
          />
          <span className="text-[8px] tracking-[0.08em] uppercase" style={{ color: "var(--color-neutral-600)" }}>
            min
          </span>
        </div>
        <button
          type="button"
          onClick={() => commit(hours, minutes + 5)}
          aria-label="More minutes"
          className="w-7 h-full flex items-center justify-center shrink-0"
          style={{ color: "var(--color-neutral-400)" }}
        >
          <Plus size={12} />
        </button>
      </div>
    </div>
  );
}

export function formatDurationShort(sec: number | null | undefined): string {
  if (!sec) return "";
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`;
  return `${m}m`;
}
