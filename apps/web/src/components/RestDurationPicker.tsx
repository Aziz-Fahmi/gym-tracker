import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, GearSix, Keyboard } from "@phosphor-icons/react";
import { getRouletteMaxOverride, setRouletteMaxOverride } from "../lib/rouletteThresholds";
import { RouletteThresholdSheet } from "./RouletteThresholdSheet";
import { isInvalidNumberKey } from "../lib/inputLimits";

const THRESHOLD_ID = "rest-duration-seconds";
const MIN_SECONDS = 15;
const DEFAULT_MAX_SECONDS = 600;
const STEP_SECONDS = 15;
const MAJOR_SECONDS = 60; // one full minute gets a labeled tick
const MID_SECONDS = 30;
const TICK_GAP = 12; // px between tick centers — matches WeightPicker's ruler spacing

function formatMinSec(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/**
 * Same full-screen scrollable-ruler design as WeightPicker, reused here for
 * picking a rest duration (tapping the countdown on the live-workout rest
 * bar) instead of hand-typing minutes into a plain number field.
 */
export function RestDurationPicker({
  initialSeconds,
  title = "Rest duration",
  thresholdId = THRESHOLD_ID,
  onDone,
  onCancel,
}: {
  initialSeconds: number;
  // Lets a different roulette-timed-value field (e.g. a timed set's held
  // duration) reuse this exact picker with its own label and its own
  // per-device max-range override, instead of sharing "Rest duration"'s.
  title?: string;
  thresholdId?: string;
  onDone: (seconds: number) => void;
  onCancel: () => void;
}) {
  const [customMax, setCustomMax] = useState<number | null>(() => getRouletteMaxOverride(thresholdId));
  const [editingThreshold, setEditingThreshold] = useState(false);
  const maxSeconds = customMax ?? DEFAULT_MAX_SECONDS;
  const count = Math.round((maxSeconds - MIN_SECONDS) / STEP_SECONDS) + 1;
  const ticks = Array.from({ length: count }, (_, i) => MIN_SECONDS + i * STEP_SECONDS);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(() => Math.max(0, Math.min(count - 1, Math.round((initialSeconds - MIN_SECONDS) / STEP_SECONDS))));
  // Typing "3:30" directly is faster than scrubbing the ruler out there when
  // the user already knows exactly how long they want to rest.
  const [manualMode, setManualMode] = useState(false);
  const [manualMinutes, setManualMinutes] = useState(() => String(Math.floor(initialSeconds / 60)));
  const [manualSeconds, setManualSeconds] = useState(() => String(initialSeconds % 60));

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
  }, [maxSeconds]);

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
    setRouletteMaxOverride(thresholdId, value);
    setCustomMax(value);
    setEditingThreshold(false);
  }

  const value = ticks[index];

  function toggleManualMode() {
    if (!manualMode) {
      setManualMinutes(String(Math.floor(value / 60)));
      setManualSeconds(String(value % 60));
    }
    setManualMode((m) => !m);
  }

  function manualValue(): number {
    const m = Number(manualMinutes) || 0;
    const s = Number(manualSeconds) || 0;
    const total = Math.round(m * 60 + s);
    return Math.min(maxSeconds, Math.max(MIN_SECONDS, total));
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
            title={title}
            unitLabel="sec"
            currentMax={maxSeconds}
            defaultMax={DEFAULT_MAX_SECONDS}
            floor={MIN_SECONDS}
            onSave={handleSaveThreshold}
            onClose={() => setEditingThreshold(false)}
          />
        )}

        <div className="flex flex-col items-center gap-2 text-center mt-4">
          <div className="text-[28px] font-semibold leading-tight" style={{ fontFamily: "var(--font-display)" }}>
            {title}
          </div>
        </div>

        <div className="flex-1 flex flex-col justify-center gap-5">
          {manualMode ? (
            <div className="flex items-baseline justify-center gap-1.5" style={{ color: "var(--color-accent)" }}>
              <input
                autoFocus
                type="number"
                inputMode="numeric"
                value={manualMinutes}
                onChange={(e) => setManualMinutes(e.target.value)}
                onKeyDown={(e) => {
                  if (isInvalidNumberKey(e)) e.preventDefault();
                }}
                onBlur={() => {
                  const clamped = manualValue();
                  setManualMinutes(String(Math.floor(clamped / 60)));
                  setManualSeconds(String(clamped % 60));
                }}
                className="gt-manual-number w-16 text-[56px] font-bold leading-none text-right bg-transparent"
                style={{
                  fontFamily: "var(--font-display)",
                  border: "none",
                  borderBottom: manualMinutes === "" ? "2px solid var(--color-neutral-700)" : "none",
                }}
              />
              <span className="text-[56px] font-bold leading-none">:</span>
              <input
                type="number"
                inputMode="numeric"
                value={manualSeconds}
                onChange={(e) => setManualSeconds(e.target.value)}
                onKeyDown={(e) => {
                  if (isInvalidNumberKey(e)) e.preventDefault();
                }}
                onBlur={() => {
                  const clamped = manualValue();
                  setManualMinutes(String(Math.floor(clamped / 60)));
                  setManualSeconds(String(clamped % 60));
                }}
                className="gt-manual-number w-16 text-[56px] font-bold leading-none text-left bg-transparent"
                style={{
                  fontFamily: "var(--font-display)",
                  border: "none",
                  borderBottom: manualSeconds === "" ? "2px solid var(--color-neutral-700)" : "none",
                }}
              />
              <span className="text-2xl font-semibold self-end mb-2" style={{ fontFamily: "var(--font-display)" }}>
                min
              </span>
            </div>
          ) : (
            <>
              <div className="flex items-baseline justify-center gap-2" style={{ color: "var(--color-accent)" }}>
                <span className="text-[56px] font-bold leading-none" style={{ fontFamily: "var(--font-display)" }}>
                  {formatMinSec(value)}
                </span>
                <span className="text-2xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
                  min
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
                    const isMajor = t % MAJOR_SECONDS === 0;
                    const isMid = !isMajor && t % MID_SECONDS === 0;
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
                            {formatMinSec(t)}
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
