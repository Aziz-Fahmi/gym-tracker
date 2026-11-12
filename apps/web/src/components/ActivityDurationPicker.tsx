import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, GearSix, Keyboard } from "@phosphor-icons/react";
import { getRouletteMaxOverride, setRouletteMaxOverride } from "../lib/rouletteThresholds";
import { RouletteThresholdSheet } from "./RouletteThresholdSheet";
import { isInvalidNumberKey } from "../lib/inputLimits";

const THRESHOLD_ID = "activity-duration-minutes";
const MIN_MINUTES = 0;
const DEFAULT_MAX_MINUTES = 240; // 4 hours — plenty for any logged activity
const STEP_MINUTES = 1;
const MAJOR_MINUTES = 10; // a labeled tick every 10 minutes
const MID_MINUTES = 5;
const TICK_GAP = 12; // px between tick centers — matches WeightPicker/RestDurationPicker's ruler spacing

// Past 60 minutes, the picked value is shown (and logged) as hours + minutes
// rather than a raw minute count — picking 90 on the dial reads "1h 30m".
export function formatHoursMinutes(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (h === 0) return `${m} min`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

/**
 * Same full-screen scrollable-ruler design as WeightPicker/RestDurationPicker,
 * reused here for picking how long a logged activity took — minute
 * granularity, formatted as hours+minutes once past 60.
 */
export function ActivityDurationPicker({
  initialMinutes,
  onDone,
  onCancel,
}: {
  initialMinutes: number;
  onDone: (minutes: number) => void;
  onCancel: () => void;
}) {
  const [customMax, setCustomMax] = useState<number | null>(() => getRouletteMaxOverride(THRESHOLD_ID));
  const [editingThreshold, setEditingThreshold] = useState(false);
  const maxMinutes = customMax ?? DEFAULT_MAX_MINUTES;
  const count = Math.round((maxMinutes - MIN_MINUTES) / STEP_MINUTES) + 1;
  const ticks = Array.from({ length: count }, (_, i) => MIN_MINUTES + i * STEP_MINUTES);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(() => Math.max(0, Math.min(count - 1, Math.round((initialMinutes - MIN_MINUTES) / STEP_MINUTES))));
  // Typing "1h 30m" directly instead of scrubbing the ruler to find it.
  const [manualMode, setManualMode] = useState(false);
  const [manualHours, setManualHours] = useState(() => String(Math.floor(initialMinutes / 60)));
  const [manualMinutesInput, setManualMinutesInput] = useState(() => String(initialMinutes % 60));

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollLeft = index * TICK_GAP;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const clamped = Math.min(index, count - 1);
    if (clamped !== index) setIndex(clamped);
    el.scrollLeft = clamped * TICK_GAP;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [maxMinutes]);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  function handleScroll() {
    const el = scrollerRef.current;
    if (!el) return;
    const i = Math.max(0, Math.min(count - 1, Math.round(el.scrollLeft / TICK_GAP)));
    setIndex(i);
  }

  function handleSaveThreshold(value: number) {
    setRouletteMaxOverride(THRESHOLD_ID, value);
    setCustomMax(value);
    setEditingThreshold(false);
  }

  const value = ticks[index];

  function toggleManualMode() {
    if (!manualMode) {
      setManualHours(String(Math.floor(value / 60)));
      setManualMinutesInput(String(value % 60));
    }
    setManualMode((m) => !m);
  }

  function manualValue(): number {
    const h = Number(manualHours) || 0;
    const m = Number(manualMinutesInput) || 0;
    const total = Math.round(h * 60 + m);
    return Math.min(maxMinutes, Math.max(MIN_MINUTES, total));
  }

  return createPortal(
    <div className="fixed inset-0 z-50" style={{ background: "var(--color-bg)" }}>
      <div className="h-full flex flex-col p-5 animate-gt-page" style={{ color: "var(--color-text)" }}>
        <div className="flex items-center justify-between">
          <button
            onClick={onCancel}
            aria-label="Back"
            className="w-11 h-11 rounded-full flex items-center justify-center"
            style={{ background: "var(--color-surface)", color: "var(--color-text)" }}
          >
            <ArrowLeft size={18} />
          </button>
          <div className="flex items-center gap-2">
            <button
              onClick={toggleManualMode}
              aria-label={manualMode ? "Use ruler" : "Type value manually"}
              className="w-11 h-11 rounded-full flex items-center justify-center"
              style={{ background: "var(--color-surface)", color: manualMode ? "var(--color-accent)" : "var(--color-text)" }}
            >
              <Keyboard size={18} />
            </button>
            <button
              onClick={() => setEditingThreshold(true)}
              aria-label="Edit roulette max"
              className="w-11 h-11 rounded-full flex items-center justify-center"
              style={{ background: "var(--color-surface)", color: "var(--color-text)" }}
            >
              <GearSix size={18} />
            </button>
          </div>
        </div>
        {editingThreshold && (
          <RouletteThresholdSheet
            title="Activity duration"
            unitLabel="min"
            currentMax={maxMinutes}
            defaultMax={DEFAULT_MAX_MINUTES}
            floor={MIN_MINUTES}
            onSave={handleSaveThreshold}
            onClose={() => setEditingThreshold(false)}
          />
        )}

        <div className="flex flex-col items-center gap-2 text-center mt-4">
          <div className="text-[28px] font-semibold leading-tight" style={{ fontFamily: "var(--font-display)" }}>
            Duration
          </div>
        </div>

        <div className="flex-1 flex flex-col justify-center gap-5">
          {manualMode ? (
            <div className="flex items-baseline justify-center gap-1.5" style={{ color: "var(--color-accent)" }}>
              <input
                autoFocus
                type="number"
                inputMode="numeric"
                value={manualHours}
                onChange={(e) => setManualHours(e.target.value)}
                onKeyDown={(e) => {
                  if (isInvalidNumberKey(e)) e.preventDefault();
                }}
                onBlur={() => {
                  const clamped = manualValue();
                  setManualHours(String(Math.floor(clamped / 60)));
                  setManualMinutesInput(String(clamped % 60));
                }}
                className="gt-manual-number w-16 text-[44px] font-bold leading-none text-right bg-transparent"
                style={{
                  fontFamily: "var(--font-display)",
                  border: "none",
                  borderBottom: manualHours === "" ? "2px solid var(--color-neutral-700)" : "none",
                }}
              />
              <span className="text-xl font-semibold">h</span>
              <input
                type="number"
                inputMode="numeric"
                value={manualMinutesInput}
                onChange={(e) => setManualMinutesInput(e.target.value)}
                onKeyDown={(e) => {
                  if (isInvalidNumberKey(e)) e.preventDefault();
                }}
                onBlur={() => {
                  const clamped = manualValue();
                  setManualHours(String(Math.floor(clamped / 60)));
                  setManualMinutesInput(String(clamped % 60));
                }}
                className="gt-manual-number w-16 text-[44px] font-bold leading-none text-right bg-transparent"
                style={{
                  fontFamily: "var(--font-display)",
                  border: "none",
                  borderBottom: manualMinutesInput === "" ? "2px solid var(--color-neutral-700)" : "none",
                }}
              />
              <span className="text-xl font-semibold">m</span>
            </div>
          ) : (
            <>
              <div className="flex items-baseline justify-center gap-2" style={{ color: "var(--color-accent)" }}>
                <span className="text-[44px] font-bold leading-none" style={{ fontFamily: "var(--font-display)" }}>
                  {formatHoursMinutes(value)}
                </span>
              </div>

              <div className="relative -mx-5">
                <div
                  ref={scrollerRef}
                  onScroll={handleScroll}
                  className="gt-no-scrollbar flex items-start overflow-x-auto overflow-y-hidden"
                  style={{
                    height: 96,
                    padding: `0 calc(50% - ${TICK_GAP / 2}px)`,
                    scrollSnapType: "x mandatory",
                    WebkitMaskImage: "linear-gradient(90deg, transparent, #000 20%, #000 80%, transparent)",
                    maskImage: "linear-gradient(90deg, transparent, #000 20%, #000 80%, transparent)",
                  }}
                >
                  {ticks.map((t, i) => {
                    const isMajor = t % MAJOR_MINUTES === 0;
                    const isMid = !isMajor && t % MID_MINUTES === 0;
                    return (
                      <div key={i} className="relative flex-none flex justify-center" style={{ width: TICK_GAP, height: 96, scrollSnapAlign: "center" }}>
                        <div
                          style={{
                            width: isMajor ? 2 : isMid ? 1.5 : 1,
                            height: isMajor ? 46 : isMid ? 32 : 20,
                            background: isMajor ? "var(--color-neutral-200)" : isMid ? "var(--color-neutral-500)" : "var(--color-neutral-700)",
                            borderRadius: 1,
                          }}
                        />
                        {isMajor && (
                          <span className="absolute text-xs whitespace-nowrap" style={{ top: 58, color: "var(--color-neutral-500)" }}>
                            {formatHoursMinutes(t)}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
                <div
                  className="absolute pointer-events-none"
                  style={{
                    left: "50%",
                    top: -8,
                    width: 3,
                    height: 80,
                    marginLeft: -1.5,
                    borderRadius: 2,
                    background: "var(--color-accent)",
                    boxShadow: "0 0 12px var(--color-accent)",
                  }}
                />
              </div>
            </>
          )}
        </div>

        <button onClick={() => onDone(manualMode ? manualValue() : value)} className="btn-primary h-[60px] text-base">
          Save
        </button>
      </div>
    </div>,
    document.body
  );
}
