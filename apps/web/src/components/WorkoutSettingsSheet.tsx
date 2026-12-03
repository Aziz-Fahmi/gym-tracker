import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ChartInfoButton } from "./ChartInfo";
import { RestDurationPicker } from "./RestDurationPicker";
import { NumberWheelPicker } from "./NumberWheelPicker";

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
  const isCustomWeight = !WEIGHT_INCREMENT_PRESETS.includes(draft.weightIncrementKg);
  const [showRestPicker, setShowRestPicker] = useState(false);
  const [showWeightPicker, setShowWeightPicker] = useState(false);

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
          <span className="text-sm font-medium flex items-center gap-1">
            Default rest timer
            <ChartInfoButton title="Default rest timer" description="This is the rest time used for every exercise in this workout that does not have its own rest time set yet." />
          </span>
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
            <button
              onClick={() => setShowRestPicker(true)}
              className="flex-1 h-10 rounded-xl text-sm font-semibold transition-colors"
              style={{
                border: `1.5px solid ${isCustomRest ? "var(--neon)" : "var(--color-neutral-800)"}`,
                background: isCustomRest ? "color-mix(in oklab, var(--neon) 16%, var(--color-neutral-900))" : "var(--color-neutral-900)",
                color: isCustomRest ? "var(--color-accent)" : "var(--color-text)",
              }}
            >
              Custom
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium flex items-center gap-1">
            Weight increment
            <ChartInfoButton
              title="Weight increment"
              description="This is how much the weight changes each time you tap plus or minus on a set. Match it to the smallest plate your gym has."
            />
          </span>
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
            <button
              onClick={() => setShowWeightPicker(true)}
              className="flex-1 h-10 rounded-xl text-sm font-semibold transition-colors"
              style={{
                border: `1.5px solid ${isCustomWeight ? "var(--neon)" : "var(--color-neutral-800)"}`,
                background: isCustomWeight ? "color-mix(in oklab, var(--neon) 16%, var(--color-neutral-900))" : "var(--color-neutral-900)",
                color: isCustomWeight ? "var(--color-accent)" : "var(--color-text)",
              }}
            >
              Custom
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between py-1">
            <span className="text-sm font-medium flex items-center gap-1">
              Allow supersets
              <ChartInfoButton title="Allow supersets" description="Turn this off to hide the option to group exercises together as a superset." />
            </span>
            <Switch on={draft.allowSupersets} onClick={() => update({ allowSupersets: !draft.allowSupersets })} label="Toggle supersets" />
          </div>
          <div className="flex items-center justify-between py-1">
            <span className="text-sm font-medium flex items-center gap-1">
              Auto-start rest
              <ChartInfoButton title="Auto-start rest" description="Starts the rest timer the moment you check off a set." />
            </span>
            <Switch on={draft.autoStartRest} onClick={() => update({ autoStartRest: !draft.autoStartRest })} label="Toggle auto-start rest" />
          </div>
          <div className="flex items-center justify-between py-1">
            <span className="text-sm font-medium flex items-center gap-1">
              Overload suggestions
              <ChartInfoButton title="Overload suggestions" description="Suggests a heavier weight or an extra rep once you are ready for one." />
            </span>
            <Switch on={draft.showOverloadHints} onClick={() => update({ showOverloadHints: !draft.showOverloadHints })} label="Toggle overload suggestions" />
          </div>
          <div className="flex items-center justify-between py-1">
            <span className="text-sm font-medium flex items-center gap-1">
              Warm-up & cooldown tips
              <ChartInfoButton title="Warm-up & cooldown tips" description="Suggests light cardio and a few moves at the start and end of every workout." />
            </span>
            <Switch on={draft.suggestWarmupCooldown} onClick={() => update({ suggestWarmupCooldown: !draft.suggestWarmupCooldown })} label="Toggle warm-up and cooldown tips" />
          </div>
        </div>

        <button onClick={onClose} className="btn-primary w-full h-11 text-sm mt-1">
          Done
        </button>
      </div>

      {/* Both pickers portal their own DOM straight to document.body, but React
          still bubbles their click events through the JSX tree they're
          declared in, not the DOM tree — without stopping it here, tapping
          anything inside the picker (including Save) would bubble up to this
          sheet's own backdrop onClick and close the whole sheet behind it. */}
      {showRestPicker && (
        <div onClick={(e) => e.stopPropagation()}>
          <RestDurationPicker
            title="Default rest timer"
            initialSeconds={draft.defaultRestSeconds}
            onDone={(seconds) => {
              update({ defaultRestSeconds: seconds });
              setShowRestPicker(false);
            }}
            onCancel={() => setShowRestPicker(false)}
          />
        </div>
      )}
      {showWeightPicker && (
        <div onClick={(e) => e.stopPropagation()}>
          <NumberWheelPicker
            title="Weight increment"
            unitLabel="kg"
            min={0.25}
            max={10}
            step={0.25}
            major={1}
            initialValue={draft.weightIncrementKg}
            format={(v) => (Math.round(v * 100) / 100).toString()}
            onDone={(v) => {
              update({ weightIncrementKg: v });
              setShowWeightPicker(false);
            }}
            onCancel={() => setShowWeightPicker(false)}
          />
        </div>
      )}
    </div>,
    document.body
  );
}
