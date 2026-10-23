import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft } from "@phosphor-icons/react";

function defaultFormat(v: number, step: number): string {
  if (step >= 1) return String(Math.round(v));
  const r = Math.round(v * 10) / 10;
  return r % 1 === 0 ? String(r) : r.toFixed(1);
}

/**
 * Generic version of WeightPicker's scrollable ruler — same ported-from-
 * design-handoff ruler (Gym Tracker App.dc.html ~L792-807), but parametrized
 * on scale/unit instead of hardcoded to bodyweight, so any numeric field in
 * the app (set weight, reps, rest seconds, etc.) can offer the same
 * roulette-style entry instead of each one hand-rolling its own.
 */
export function NumberWheelPicker({
  min,
  max,
  step,
  major,
  mid = 0,
  initialValue,
  unitLabel,
  title,
  subtitle,
  format,
  tickGap = 12,
  doneLabel = "Save",
  onDone,
  onCancel,
}: {
  min: number;
  max: number;
  step: number;
  major: number;
  mid?: number;
  initialValue: number;
  unitLabel?: string;
  title: string;
  subtitle?: string;
  format?: (v: number) => string;
  // Px between tick centers — smaller covers more value range per swipe
  // (faster to reach a far value like 100kg), larger gives finer per-tick
  // control. Defaults to WeightPicker's bodyweight-ruler spacing.
  tickGap?: number;
  // "Save" by default — WeightChart's add-weight flow uses "Next" since
  // tapping it doesn't persist anything yet, just moves to the photo step.
  doneLabel?: string;
  onDone: (value: number) => void;
  onCancel: () => void;
}) {
  const fmt = format ?? ((v: number) => defaultFormat(v, step));
  const count = Math.round((max - min) / step) + 1;
  const ticks = Array.from({ length: count }, (_, i) => min + i * step);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(() => Math.max(0, Math.min(count - 1, Math.round((initialValue - min) / step))));

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollLeft = index * tickGap;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Same body-scroll lock as WeightPicker — this is a full-screen overlay and
  // the page behind it can otherwise still scroll underneath on mobile.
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
    const i = Math.max(0, Math.min(count - 1, Math.round(el.scrollLeft / tickGap)));
    setIndex(i);
  }

  const value = ticks[index];

  return createPortal(
    <div className="fixed inset-0 z-50" style={{ background: "var(--color-bg)" }}>
      <div className="h-full flex flex-col p-5 animate-gt-page" style={{ color: "var(--color-text)" }}>
        <button
          onClick={onCancel}
          aria-label="Back"
          className="w-11 h-11 rounded-full flex items-center justify-center"
          style={{ background: "var(--color-surface)", color: "var(--color-text)" }}
        >
          <ArrowLeft size={18} />
        </button>

        <div className="flex flex-col items-center gap-2 text-center mt-4">
          <div className="text-[28px] font-semibold leading-tight" style={{ fontFamily: "var(--font-display)" }}>
            {title}
          </div>
          {subtitle && (
            <div className="text-sm leading-snug max-w-[290px] text-balance" style={{ color: "var(--color-neutral-400)" }}>
              {subtitle}
            </div>
          )}
        </div>

        <div className="flex-1 flex flex-col justify-center gap-5">
          <div className="flex items-baseline justify-center gap-2" style={{ color: "var(--color-accent)" }}>
            <span className="text-[56px] font-bold leading-none" style={{ fontFamily: "var(--font-display)" }}>
              {fmt(value)}
            </span>
            {unitLabel && (
              <span className="text-2xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
                {unitLabel}
              </span>
            )}
          </div>

          <div className="relative -mx-5">
            <div
              ref={scrollerRef}
              onScroll={handleScroll}
              className="gt-no-scrollbar flex items-start overflow-x-auto overflow-y-hidden"
              style={{
                height: 96,
                padding: `0 calc(50% - ${tickGap / 2}px)`,
                scrollSnapType: "x mandatory",
                WebkitMaskImage: "linear-gradient(90deg, transparent, #000 20%, #000 80%, transparent)",
                maskImage: "linear-gradient(90deg, transparent, #000 20%, #000 80%, transparent)",
              }}
            >
              {ticks.map((t, i) => {
                const isMajor = i % Math.round(major / step) === 0;
                const isMid = !isMajor && mid > 0 && i % Math.round(mid / step) === 0;
                return (
                  <div key={i} className="relative flex-none flex justify-center" style={{ width: tickGap, height: 96, scrollSnapAlign: "center" }}>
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
                        {fmt(t)}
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
        </div>

        <button onClick={() => onDone(value)} className="btn-primary h-[60px] text-base">
          {doneLabel}
        </button>
      </div>
    </div>,
    document.body
  );
}
