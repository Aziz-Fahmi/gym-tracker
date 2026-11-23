import { useEffect, useState } from "react";
import { Minus, Plus, Check, Trophy, DotsSixVertical } from "@phosphor-icons/react";
import { SetLogDto } from "../api";
import { toDisplayWeight, toStoredWeight, WeightUnit } from "../lib/units";
import { SetType, SetTypeSheet } from "./SetTypeSheet";
import { NumberWheelPicker } from "./NumberWheelPicker";
import { SwipeToDelete } from "./SwipeToDelete";
import { RIR_COLOR } from "../lib/powerSplitDisplay";
import type { RirStatus } from "@gym-tracker/shared";

// Locked set-row column ratios (weight:reps:%TM:RPE), hand-tuned on-device
// and reported back — see commit history for the resize-then-lock tool this
// replaced.
// tm bumped 0.8 -> 1 — 0.8 was too tight for "100%" (the widest value this
// column ever renders) at text-[16px] on a narrow phone, silently clipping
// to "10" via the `truncate` class that used to be here (removed below;
// this column never needs to actually truncate, just fit its widest case).
const COL_FR = { weight: 1.7, reps: 1, tm: 1, rpe: 0.5 };

// One set row — label/warmup chip, weight stepper, reps stepper, done check —
// ported from the design handoff's set row (Gym Tracker App.dc.html
// ~L374-400). Weight/reps are always-editable number inputs with +/- steppers
// (not a tap-to-reveal edit chip), since that's the new design's pattern.
export function SetRow({
  set,
  weightUnit,
  equipment,
  weightIncrementKg = 1.25,
  onToggleDone,
  onSelectType,
  onFieldChange,
  onDelete,
  onMoveUp,
  onMoveDown,
  onDragPointerDown,
  rowRef,
  isDragging = false,
  readOnly = false,
  planned = null,
}: {
  set: SetLogDto & { label: string };
  weightUnit: WeightUnit;
  // Dumbbells are bought/loaded in small fixed increments (e.g. a gym's rack
  // goes up by 1-2kg), not plate pairs — the default 1.25kg "plate" step
  // doesn't match how a dumbbell set actually moves, so the +/- buttons use a
  // flat 1kg step for this equipment type instead.
  equipment?: string | null;
  // Barbell/plate-loaded step, in kg — the caller's WorkoutSettings value
  // (gym-specific smallest plate), defaulting to the old hardcoded 1.25kg.
  weightIncrementKg?: number;
  onToggleDone: () => void;
  onSelectType: (type: SetType) => void;
  onFieldChange: (data: Partial<Pick<SetLogDto, "weight" | "reps">>) => void;
  onDelete: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  // Grip-handle drag-to-reorder — present only when there's more than one
  // set on this entry (see ActiveSession's handleSetDragPointerDown). The
  // handle's own element is the drag surface; `rowRef` is how the parent's
  // rAF drag loop gets the DOM node it mutates `transform` on directly.
  onDragPointerDown?: (e: React.PointerEvent) => void;
  rowRef?: (el: HTMLElement | null) => void;
  isDragging?: boolean;
  readOnly?: boolean;
  // Power Split main-lift sets only — the block's planned %TM and RPE/RIR
  // target for this specific set, read-only. Undefined/null for every other
  // exercise (accessories, custom routines, freeform) — no column shown.
  // `plannedWeightKg` is the weight the plan's `percent` was computed for —
  // it's what lets the %TM column re-derive the *actual* percent live as the
  // logged weight is edited, instead of just freezing on the original target.
  planned?: { percent: number | null; plannedWeightKg: number | null; rpeLabel: string | null; rpeStatus: RirStatus | null } | null;
}) {
  const [kg, setKg] = useState(String(toDisplayWeight(set.weight, weightUnit)));
  const [reps, setReps] = useState(String(set.reps));
  const [typeSheetOpen, setTypeSheetOpen] = useState(false);
  const [wheelField, setWheelField] = useState<"weight" | "reps" | null>(null);

  // Re-sync local text state whenever the underlying set data actually
  // changes (e.g. after a reload) — but not on every keystroke, since these
  // are locally-controlled while typing.
  useEffect(() => setKg(String(toDisplayWeight(set.weight, weightUnit))), [set.weight, weightUnit]);
  useEffect(() => setReps(String(set.reps)), [set.reps]);

  const isDumbbell = equipment?.toLowerCase() === "dumbbell";
  const weightStep = weightUnit === "kg" ? (isDumbbell ? 1 : weightIncrementKg) : 5;
  // Resistance-loaded equipment realistically tops out well under 50 reps a
  // set — capping the wheel at 30 keeps it from scrolling forever past any
  // plausible value. Bodyweight/band/other/unset go the other way: high-rep
  // bodyweight work (e.g. air squats) can legitimately run past 50.
  const LOW_MAX_REPS_EQUIPMENT = new Set(["dumbbell", "barbell", "machine", "cable", "kettlebell"]);
  const repsMax = LOW_MAX_REPS_EQUIPMENT.has(equipment?.toLowerCase() ?? "") ? 30 : 100;

  function commitKg(value: number) {
    if (Number.isNaN(value)) return;
    onFieldChange({ weight: toStoredWeight(value, weightUnit) });
  }

  // Live %TM — recomputed from whatever weight is currently in the box, not
  // just the plan's original target. Both sides of the ratio are in the same
  // unit (stored kg), so no display-unit conversion is needed. E.g. a set
  // planned at 70kg/70% shown after bumping the weight to 80kg reads 80%.
  function livePercent(currentStoredWeight: number): number | null {
    if (!planned?.percent || !planned.plannedWeightKg) return planned?.percent ?? null;
    return (currentStoredWeight / planned.plannedWeightKg) * planned.percent;
  }

  // The +/- buttons step off the canonical stored weight (full precision),
  // not off the displayed `kg` string — that string is already rounded to
  // 1 decimal for display, so repeatedly adding the step to IT compounded a
  // rounding error tap over tap (50 -> 51.3 shown, next tap based off 51.3
  // -> 52.55 -> shown 52.6 -> ...), which read as "incrementing by ~1.3"
  // instead of a clean 1.25kg plate step every time.
  function stepWeight(direction: 1 | -1) {
    const deltaKg = weightUnit === "kg" ? weightStep : toStoredWeight(weightStep, "lbs") - toStoredWeight(0, "lbs");
    const nextKg = Math.round((set.weight + direction * deltaKg) * 100) / 100;
    setKg(String(toDisplayWeight(nextKg, weightUnit)));
    onFieldChange({ weight: nextKg });
  }

  function commitReps(value: number) {
    if (Number.isNaN(value)) return;
    // Mirrors stepWeight's optimistic local update — without this, the
    // +/- buttons visibly lagged behind a tap until the PATCH round-trip
    // landed and `set.reps` came back through props, where weight's own
    // steppers (which do setKg immediately) felt instant.
    setReps(String(value));
    onFieldChange({ reps: value });
  }

  const handleCol = onDragPointerDown ? "20px " : "";
  // Was 32px — wider than the "W"/"D"/two-digit-number label it holds ever
  // needs, and on a %TM+RPE row (5 columns instead of 3) that few extra px
  // was coming straight out of the already-tightest column (reps), which
  // read as visibly crushed next to weight. Narrowed so the freed space
  // flows to the fr-based columns instead, per COL_FR's ratios.
  const row = (
    <div
      className="grid items-center gap-1 p-1.5 rounded-2xl transition-colors duration-300"
      style={{
        gridTemplateColumns: planned
          ? `${handleCol}26px minmax(0,${COL_FR.weight}fr) minmax(0,${COL_FR.reps}fr) minmax(0,${COL_FR.tm}fr) minmax(0,${COL_FR.rpe}fr) 44px`
          : `${handleCol}26px minmax(0,${COL_FR.weight}fr) minmax(0,${COL_FR.reps}fr) 44px`,
        background: set.isDone ? "color-mix(in srgb, var(--neon) 10%, transparent)" : "transparent",
      }}
    >
      {onDragPointerDown && (
        <span
          onClick={(e) => e.stopPropagation()}
          onPointerDown={onDragPointerDown}
          aria-label="Drag to reorder set"
          className="h-12 flex items-center justify-center"
          style={{ color: "var(--color-neutral-600)", touchAction: "none" }}
        >
          <DotsSixVertical size={14} weight="bold" />
        </span>
      )}
      <button onClick={() => setTypeSheetOpen(true)} disabled={readOnly} className="h-12 flex flex-col items-center justify-center gap-0.5" aria-label="Select set type">
        <span
          className="text-[17px] font-bold"
          style={{ color: set.isWarmup ? "var(--color-accent)" : set.isDropset ? "var(--danger)" : "var(--color-text)" }}
        >
          {set.isWarmup ? "W" : set.isDropset ? "D" : set.label}
        </span>
        {set.isAmrap && (
          <span className="text-[9px]" style={{ color: "var(--color-accent)" }}>
            AMRAP
          </span>
        )}
      </button>
      {typeSheetOpen && (
        <SetTypeSheet
          onSelect={(type) => {
            onSelectType(type);
            setTypeSheetOpen(false);
          }}
          onRemove={() => {
            onDelete();
            setTypeSheetOpen(false);
          }}
          onMoveUp={
            onMoveUp &&
            (() => {
              onMoveUp();
              setTypeSheetOpen(false);
            })
          }
          onMoveDown={
            onMoveDown &&
            (() => {
              onMoveDown();
              setTypeSheetOpen(false);
            })
          }
          onClose={() => setTypeSheetOpen(false)}
        />
      )}

      <div className="relative h-12 rounded-xl" style={{ background: "var(--color-neutral-900)" }}>
        {!readOnly && (
          <button onClick={() => stepWeight(-1)} aria-label="Less weight" className="absolute left-0 top-0 bottom-0 w-5 flex items-center justify-center" style={{ color: "var(--color-neutral-400)" }}>
            <Minus size={12} />
          </button>
        )}
        {/* Absolutely positioned with explicit left/right insets (not a
            flex/grid-stretched middle item) — this exact value box kept
            rendering off-center despite both a flex-1 and a 1fr-grid version
            checking out correct on paper, so this sidesteps however the
            browser was actually resolving that width instead of trying to
            find a third way to express the same thing. */}
        <button
          type="button"
          disabled={readOnly}
          onClick={() => setWheelField("weight")}
          aria-label="Set weight"
          className="absolute top-0 bottom-0 flex flex-col items-center justify-center"
          style={{ left: readOnly ? 0 : 20, right: readOnly ? 0 : 20 }}
        >
          <span className="text-[16px] font-semibold" style={{ fontFamily: "var(--font-display)", color: "var(--color-text)" }}>
            {kg}
          </span>
          <span className="text-[9px] tracking-[0.08em] uppercase" style={{ color: "var(--color-neutral-600)" }}>
            {weightUnit}
          </span>
        </button>
        {!readOnly && (
          <button onClick={() => stepWeight(1)} aria-label="More weight" className="absolute right-0 top-0 bottom-0 w-5 flex items-center justify-center" style={{ color: "var(--color-neutral-400)" }}>
            <Plus size={12} />
          </button>
        )}
      </div>

      <div className="relative h-12 rounded-xl" style={{ background: "var(--color-neutral-900)" }}>
        {!readOnly && (
          <button onClick={() => commitReps(Math.max(0, Number(reps) - 1))} aria-label="Fewer reps" className="absolute left-0 top-0 bottom-0 w-5 flex items-center justify-center" style={{ color: "var(--color-neutral-400)" }}>
            <Minus size={12} />
          </button>
        )}
        <button
          type="button"
          disabled={readOnly}
          onClick={() => setWheelField("reps")}
          aria-label="Set reps"
          className="absolute top-0 bottom-0 flex flex-col items-center justify-center"
          style={{ left: readOnly ? 0 : 20, right: readOnly ? 0 : 20 }}
        >
          <span className="text-[16px] font-semibold" style={{ fontFamily: "var(--font-display)", color: "var(--color-text)" }}>
            {reps}
          </span>
          <span className="text-[9px] tracking-[0.08em] uppercase" style={{ color: "var(--color-neutral-600)" }}>
            reps
          </span>
        </button>
        {!readOnly && (
          <button onClick={() => commitReps(Number(reps) + 1)} aria-label="More reps" className="absolute right-0 top-0 bottom-0 w-5 flex items-center justify-center" style={{ color: "var(--color-neutral-400)" }}>
            <Plus size={12} />
          </button>
        )}
      </div>

      {planned && (
        <div className="flex items-center justify-center h-12 rounded-xl" style={{ background: "var(--color-neutral-900)" }}>
          <span className="text-[16px] font-semibold whitespace-nowrap" style={{ fontFamily: "var(--font-display)", color: "var(--color-neutral-400)" }}>
            {(() => {
              const pct = livePercent(toStoredWeight(Number(kg), weightUnit));
              return pct != null ? `${Math.round(pct)}%` : "—";
            })()}
          </span>
        </div>
      )}

      {planned && (
        <div
          className="flex items-center justify-center h-12 rounded-xl"
          style={{
            background: "var(--color-neutral-900)",
            boxShadow: planned.rpeStatus ? `inset 0 0 0 1px ${RIR_COLOR[planned.rpeStatus]}` : undefined,
          }}
        >
          <span
            className="text-[16px] font-semibold truncate"
            style={{
              fontFamily: "var(--font-display)",
              color: planned.rpeStatus ? RIR_COLOR[planned.rpeStatus] : "var(--color-neutral-400)",
            }}
          >
            {planned.rpeLabel ?? "—"}
          </span>
        </div>
      )}

      <div className="relative">
        <button
          key={set.isDone ? "done" : "undone"}
          onClick={onToggleDone}
          disabled={readOnly}
          aria-label="Mark set done"
          className={`w-11 h-11 rounded-2xl flex items-center justify-center transition-transform active:scale-90 ${set.isDone ? "animate-gt-pop" : ""}`}
          style={{
            border: set.isDone ? "none" : "1px solid var(--color-neutral-700)",
            background: set.isDone ? "var(--neon)" : "transparent",
            color: set.isDone ? "#0a0a0a" : "var(--color-neutral-600)",
          }}
        >
          <Check size={18} weight="bold" />
        </button>
        {set.prBadges?.length > 0 && (
          <span
            className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full flex items-center justify-center animate-gt-pop"
            style={{ background: "var(--neon)", border: "2px solid var(--color-bg)" }}
            title={`New ${set.prBadges.map((n) => `${n}RM`).join(" & ")} PR`}
          >
            <Trophy size={10} weight="fill" color="#0a0a0a" />
          </span>
        )}
      </div>
    </div>
  );

  return (
    <>
      <div id={`set-${set.id}`} ref={rowRef} style={{ transition: isDragging ? "none" : undefined }}>
        {readOnly ? row : <SwipeToDelete onDelete={onDelete} compact>{row}</SwipeToDelete>}
      </div>

      {wheelField === "weight" && (
        <NumberWheelPicker
          title="Set weight"
          unitLabel={weightUnit}
          min={0}
          max={weightUnit === "kg" ? 500 : 1100}
          step={weightUnit === "kg" ? 0.5 : 1}
          major={weightUnit === "kg" ? 10 : 20}
          mid={weightUnit === "kg" ? 2 : 5}
          // Was 4px — too tight to land precisely on a 0.5kg tick by touch,
          // especially since half-kg decimals sit between the labeled major
          // ticks with nothing to aim at but bare spacing.
          tickGap={9}
          initialValue={Number(kg) || toDisplayWeight(set.weight, weightUnit)}
          thresholdId={`weight-${weightUnit}`}
          onDone={(v) => {
            setKg(String(v));
            commitKg(v);
            setWheelField(null);
          }}
          onCancel={() => setWheelField(null)}
        />
      )}
      {wheelField === "reps" && (
        <NumberWheelPicker
          title="Reps"
          min={0}
          max={repsMax}
          thresholdId={LOW_MAX_REPS_EQUIPMENT.has(equipment?.toLowerCase() ?? "") ? "reps-low" : "reps-high"}
          step={1}
          major={5}
          initialValue={Number(reps) || set.reps}
          onDone={(v) => {
            setReps(String(v));
            commitReps(v);
            setWheelField(null);
          }}
          onCancel={() => setWheelField(null)}
        />
      )}
    </>
  );
}
