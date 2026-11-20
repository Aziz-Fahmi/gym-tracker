import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { isInvalidNumberKey } from "../lib/inputLimits";

const REST_PRESETS = [60, 90, 120, 180, 240];
// Common barbell plate increments (kg, per side pair) across different gyms
// — some only stock 2.5kg jumps, others go down to fractional micro-plates.
const WEIGHT_INCREMENT_PRESETS = [0.5, 1, 1.25, 2, 2.5, 5];

export interface WorkoutSettings {
  defaultRestSeconds: number;
  autoStartRest: boolean;
  showOverloadHints: boolean;
  allowSupersets: boolean;
  // Barbell/plate-loaded +/- step in SetRow, in kg — the smallest jump this
  // gym's plates actually allow. Dumbbell sets keep their own flat 1kg step
  // regardless (see SetRow's isDumbbell branch), since that's a different
  // equipment category with its own fixed increments.
  weightIncrementKg: number;
  // The activity Power Split's auto-seeded finisher card picks by default —
  // "Cycling, 10 min" until the lifter swaps it for something else and opts
  // to keep that choice (prompted in the finish-review screen). Not exposed
  // as a toggle in this sheet — it's set via that prompt, not edited here.
  psFinisherActivity: { id: string; name: string; icon: string | null; minutes: number } | null;
  // Shows a light-cardio-and-dynamic-warmup prompt at the start of every
  // workout, and a cardio-and-static-stretch one once every exercise is
  // done — on by default, with this as the one place to turn it off for
  // lifters who already have their own warm-up routine.
  suggestWarmupCooldown: boolean;
}

export const DEFAULT_WORKOUT_SETTINGS: WorkoutSettings = {
  defaultRestSeconds: 120,
  autoStartRest: true,
  showOverloadHints: true,
  allowSupersets: true,
  weightIncrementKg: 1.25,
  psFinisherActivity: null,
  suggestWarmupCooldown: true,
};

function Switch({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      className="relative w-[46px] h-[26px] rounded-full shrink-0 transition-colors"
      style={{ background: on ? "var(--neon)" : "var(--color-neutral-700)" }}
    >
      <span className="absolute top-[3px] w-5 h-5 rounded-full bg-white transition-all" style={{ left: on ? 23 : 3 }} />
    </button>
  );
}

// This workout's settings only — not an account-wide preference, so it lives
// in the same portaled bottom-sheet shell as EquipmentFilterSheet rather
// than a Parameters page. Persistence (per
// session, surviving navigate-away-and-back) is the caller's job, same as
// restTimers/removedSlotExerciseIds already work in ActiveSession.
export function WorkoutSettingsSheet({
  settings,
  onChange,
  onClose,
}: {
  settings: WorkoutSettings;
  onChange: (next: WorkoutSettings) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(settings);
  const isCustomRest = !REST_PRESETS.includes(draft.defaultRestSeconds);
  const [customMinutes, setCustomMinutes] = useState(String(Math.floor(draft.defaultRestSeconds / 60)));
  const [customSeconds, setCustomSeconds] = useState(String(draft.defaultRestSeconds % 60).padStart(2, "0"));

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  function update(patch: Partial<WorkoutSettings>) {
    const next = { ...draft, ...patch };
    setDraft(next);
    onChange(next);
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end animate-gt-fade" style={{ background: "rgba(0,0,0,.6)" }} onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg mx-auto flex flex-col gap-4 p-4 pb-4 animate-gt-sheet max-h-[85vh] overflow-y-auto"
        style={{ background: "var(--color-surface)", borderRadius: "24px 24px 0 0" }}
      >
        <div className="w-9 h-1 rounded-full mx-auto shrink-0" style={{ background: "var(--color-neutral-700)" }} />
        <div className="text-base font-semibold text-center">Workout settings</div>

        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium">Default rest timer</span>
          <div className="flex gap-1.5">
            {REST_PRESETS.map((s) => (
              <button
                key={s}
                onClick={() => update({ defaultRestSeconds: s })}
                className="flex-1 h-10 rounded-xl text-sm font-semibold transition-colors"
                style={{
                  border: `1.5px solid ${draft.defaultRestSeconds === s ? "var(--neon)" : "var(--color-neutral-800)"}`,
                  background: draft.defaultRestSeconds === s ? "color-mix(in oklab, var(--neon) 16%, var(--color-neutral-900))" : "var(--color-neutral-900)",
                  color: draft.defaultRestSeconds === s ? "var(--color-accent)" : "var(--color-text)",
                }}
              >
                {s < 60 ? `${s}s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <input
              type="number"
              inputMode="numeric"
              min={0}
              value={customMinutes}
              onChange={(e) => setCustomMinutes(e.target.value)}
              onKeyDown={(e) => {
                if (isInvalidNumberKey(e)) e.preventDefault();
              }}
              className="w-14 h-9 rounded-xl text-sm text-center outline-none"
              style={{
                border: `1.5px solid ${isCustomRest ? "var(--neon)" : "var(--color-neutral-800)"}`,
                background: "var(--color-neutral-900)",
                color: "var(--color-text)",
              }}
            />
            <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
              min
            </span>
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={59}
              value={customSeconds}
              onChange={(e) => setCustomSeconds(e.target.value)}
              onKeyDown={(e) => {
                if (isInvalidNumberKey(e)) e.preventDefault();
              }}
              className="w-14 h-9 rounded-xl text-sm text-center outline-none"
              style={{
                border: `1.5px solid ${isCustomRest ? "var(--neon)" : "var(--color-neutral-800)"}`,
                background: "var(--color-neutral-900)",
                color: "var(--color-text)",
              }}
            />
            <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
              sec
            </span>
            <button
              onClick={() => {
                const total = Math.max(0, Number(customMinutes) || 0) * 60 + Math.max(0, Math.min(59, Number(customSeconds) || 0));
                if (total > 0) update({ defaultRestSeconds: total });
              }}
              className="flex-1 h-9 rounded-xl text-sm font-semibold"
              style={{ background: "var(--color-neutral-900)", color: "var(--color-accent)" }}
            >
              Use custom
            </button>
          </div>
          <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
            Applies to every exercise in this workout that hasn't had its own rest time set yet.
          </span>
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium">Weight increment</span>
          <div className="flex gap-1.5">
            {WEIGHT_INCREMENT_PRESETS.map((s) => (
              <button
                key={s}
                onClick={() => update({ weightIncrementKg: s })}
                className="flex-1 h-10 rounded-xl text-sm font-semibold transition-colors"
                style={{
                  border: `1.5px solid ${draft.weightIncrementKg === s ? "var(--neon)" : "var(--color-neutral-800)"}`,
                  background: draft.weightIncrementKg === s ? "color-mix(in oklab, var(--neon) 16%, var(--color-neutral-900))" : "var(--color-neutral-900)",
                  color: draft.weightIncrementKg === s ? "var(--color-accent)" : "var(--color-text)",
                }}
              >
                {s}
              </button>
            ))}
          </div>
          <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
            The +/- step for barbell/plate-loaded weights, in kg — match it to the smallest plate your gym actually has.
          </span>
        </div>

        <div className="flex items-center gap-3 py-1">
          <div className="flex-1 flex flex-col gap-0.5">
            <span className="text-sm font-medium">Allow supersets</span>
            <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
              Hides the "Superset with…" option on every exercise.
            </span>
          </div>
          <Switch on={draft.allowSupersets} onClick={() => update({ allowSupersets: !draft.allowSupersets })} label="Toggle supersets" />
        </div>

        <div className="flex items-center gap-3 py-1">
          <div className="flex-1 flex flex-col gap-0.5">
            <span className="text-sm font-medium">Auto-start rest</span>
            <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
              Starts the rest timer the moment you check off a set.
            </span>
          </div>
          <Switch on={draft.autoStartRest} onClick={() => update({ autoStartRest: !draft.autoStartRest })} label="Toggle auto-start rest" />
        </div>

        <div className="flex items-center gap-3 py-1">
          <div className="flex-1 flex flex-col gap-0.5">
            <span className="text-sm font-medium">Overload suggestions</span>
            <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
              Suggests a heavier weight or extra rep once you're ready for one.
            </span>
          </div>
          <Switch on={draft.showOverloadHints} onClick={() => update({ showOverloadHints: !draft.showOverloadHints })} label="Toggle overload suggestions" />
        </div>

        <div className="flex items-center gap-3 py-1">
          <div className="flex-1 flex flex-col gap-0.5">
            <span className="text-sm font-medium">Warm-up & cooldown tips</span>
            <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
              Suggests light cardio and a few moves at the start and end of every workout.
            </span>
          </div>
          <Switch on={draft.suggestWarmupCooldown} onClick={() => update({ suggestWarmupCooldown: !draft.suggestWarmupCooldown })} label="Toggle warm-up and cooldown tips" />
        </div>

        <button onClick={onClose} className="btn-primary w-full h-11 text-sm mt-1">
          Done
        </button>
      </div>
    </div>,
    document.body
  );
}
