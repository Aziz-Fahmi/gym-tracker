import { useEffect, useRef, useState } from "react";
import { Minus, Plus, Check, Trophy } from "@phosphor-icons/react";
import { SetLogDto } from "../api";
import { toDisplayWeight, toStoredWeight, WeightUnit } from "../lib/units";
import { SetType, SetTypeSheet } from "./SetTypeSheet";
import { NumberWheelPicker } from "./NumberWheelPicker";
import { SwipeToDelete } from "./SwipeToDelete";
import { RIR_COLOR } from "../lib/powerSplitDisplay";
import type { RirStatus } from "@gym-tracker/shared";
import { MIN_PS_COLUMN_FR, PsColumnFr, setPsColumnPair, usePsColumnFr } from "../lib/psColumnWidths";

// One set row — label/warmup chip, weight stepper, reps stepper, done check —
// ported from the design handoff's set row (Gym Tracker App.dc.html
// ~L374-400). Weight/reps are always-editable number inputs with +/- steppers
// (not a tap-to-reveal edit chip), since that's the new design's pattern.
export function SetRow({
  set,
  weightUnit,
  equipment,
  onToggleDone,
  onSelectType,
  onFieldChange,
  onDelete,
  readOnly = false,
  planned = null,
  resizable = false,
}: {
  set: SetLogDto & { label: string };
  weightUnit: WeightUnit;
  // Dumbbells are bought/loaded in small fixed increments (e.g. a gym's rack
  // goes up by 1-2kg), not plate pairs — the default 1.25kg "plate" step
  // doesn't match how a dumbbell set actually moves, so the +/- buttons use a
  // flat 1kg step for this equipment type instead.
  equipment?: string | null;
  onToggleDone: () => void;
  onSelectType: (type: SetType) => void;
  onFieldChange: (data: Partial<Pick<SetLogDto, "weight" | "reps">>) => void;
  onDelete: () => void;
  readOnly?: boolean;
  // Power Split main-lift sets only — the block's planned %TM and RPE/RIR
  // target for this specific set, read-only. Undefined/null for every other
  // exercise (accessories, custom routines, freeform) — no column shown.
  planned?: { percent: number | null; rpeLabel: string | null; rpeStatus: RirStatus | null } | null;
  // Temporary: render the manual column-width drag handles on this row.
  // Only passed true for the first set of each exercise so there's one set
  // of handles per exercise, not one per row.
  resizable?: boolean;
}) {
  const [kg, setKg] = useState(String(toDisplayWeight(set.weight, weightUnit)));
  const [reps, setReps] = useState(String(set.reps));
  const [typeSheetOpen, setTypeSheetOpen] = useState(false);
  const [wheelField, setWheelField] = useState<"weight" | "reps" | null>(null);
  const fr = usePsColumnFr();
  const weightBoxRef = useRef<HTMLDivElement>(null);
  const repsBoxRef = useRef<HTMLDivElement>(null);
  const tmBoxRef = useRef<HTMLDivElement>(null);
  const rpeBoxRef = useRef<HTMLDivElement>(null);

  function startColumnDrag(
    e: React.PointerEvent,
    leftKey: keyof PsColumnFr,
    rightKey: keyof PsColumnFr,
    leftEl: HTMLDivElement | null,
    rightEl: HTMLDivElement | null,
  ) {
    if (!leftEl || !rightEl) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const leftPx0 = leftEl.getBoundingClientRect().width;
    const rightPx0 = rightEl.getBoundingClientRect().width;
    const frSum = fr[leftKey] + fr[rightKey];
    const pxPerFr = (leftPx0 + rightPx0) / frSum;
    const startFrLeft = fr[leftKey];
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const onMove = (ev: PointerEvent) => {
      const deltaFr = (ev.clientX - startX) / pxPerFr;
      const newLeft = Math.min(Math.max(startFrLeft + deltaFr, MIN_PS_COLUMN_FR), frSum - MIN_PS_COLUMN_FR);
      setPsColumnPair(leftKey, rightKey, newLeft, frSum - newLeft);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  function ColumnHandle({
    leftKey,
    rightKey,
    leftEl,
    rightEl,
  }: {
    leftKey: keyof PsColumnFr;
    rightKey: keyof PsColumnFr;
    leftEl: HTMLDivElement | null;
    rightEl: HTMLDivElement | null;
  }) {
    return (
      <div
        onPointerDown={(e) => startColumnDrag(e, leftKey, rightKey, leftEl, rightEl)}
        className="absolute -right-2.5 top-1/2 -translate-y-1/2 w-5 h-8 flex items-center justify-center z-10"
        style={{ touchAction: "none", cursor: "col-resize" }}
      >
        <div className="w-1 h-6 rounded-full" style={{ background: "var(--color-accent)" }} />
      </div>
    );
  }

  // Re-sync local text state whenever the underlying set data actually
  // changes (e.g. after a reload) — but not on every keystroke, since these
  // are locally-controlled while typing.
  useEffect(() => setKg(String(toDisplayWeight(set.weight, weightUnit))), [set.weight, weightUnit]);
  useEffect(() => setReps(String(set.reps)), [set.reps]);

  const isDumbbell = equipment?.toLowerCase() === "dumbbell";
  const weightStep = weightUnit === "kg" ? (isDumbbell ? 1 : 1.25) : 5;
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
    onFieldChange({ reps: value });
  }

  const row = (
    <div
      className="grid items-center gap-1 p-1.5 rounded-2xl transition-colors duration-300"
      style={{
        gridTemplateColumns: planned
          ? `32px minmax(0,${fr.weight}fr) minmax(0,${fr.reps}fr) minmax(0,${fr.tm}fr) minmax(0,${fr.rpe}fr) 44px`
          : `32px minmax(0,${fr.weight}fr) minmax(0,${fr.reps}fr) 44px`,
        background: set.isDone ? "color-mix(in srgb, var(--neon) 10%, transparent)" : "transparent",
      }}
    >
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
          onClose={() => setTypeSheetOpen(false)}
        />
      )}

      <div ref={weightBoxRef} className="relative flex items-center h-12 rounded-xl" style={{ background: "var(--color-neutral-900)" }}>
        {resizable && <ColumnHandle leftKey="weight" rightKey="reps" leftEl={weightBoxRef.current} rightEl={repsBoxRef.current} />}
        {!readOnly && (
          <button onClick={() => stepWeight(-1)} aria-label="Less weight" className="w-5 h-full flex items-center justify-center shrink-0" style={{ color: "var(--color-neutral-400)" }}>
            <Minus size={12} />
          </button>
        )}
        <button
          type="button"
          disabled={readOnly}
          onClick={() => setWheelField("weight")}
          aria-label="Set weight"
          className="flex-1 min-w-0 flex flex-col items-center"
        >
          <span className="w-full min-w-0 text-center text-[16px] font-semibold truncate" style={{ fontFamily: "var(--font-display)", color: "var(--color-text)" }}>
            {kg}
          </span>
          <span className="text-[9px] tracking-[0.08em] uppercase" style={{ color: "var(--color-neutral-600)" }}>
            {weightUnit}
          </span>
        </button>
        {!readOnly && (
          <button onClick={() => stepWeight(1)} aria-label="More weight" className="w-5 h-full flex items-center justify-center shrink-0" style={{ color: "var(--color-neutral-400)" }}>
            <Plus size={12} />
          </button>
        )}
      </div>

      <div ref={repsBoxRef} className="relative flex items-center h-12 rounded-xl" style={{ background: "var(--color-neutral-900)" }}>
        {resizable && planned && <ColumnHandle leftKey="reps" rightKey="tm" leftEl={repsBoxRef.current} rightEl={tmBoxRef.current} />}
        {!readOnly && (
          <button onClick={() => commitReps(Math.max(0, Number(reps) - 1))} aria-label="Fewer reps" className="w-5 h-full flex items-center justify-center shrink-0" style={{ color: "var(--color-neutral-400)" }}>
            <Minus size={12} />
          </button>
        )}
        <button
          type="button"
          disabled={readOnly}
          onClick={() => setWheelField("reps")}
          aria-label="Set reps"
          className="flex-1 min-w-0 flex flex-col items-center"
        >
          <span className="w-full min-w-0 text-center text-[16px] font-semibold truncate" style={{ fontFamily: "var(--font-display)", color: "var(--color-text)" }}>
            {reps}
          </span>
          <span className="text-[9px] tracking-[0.08em] uppercase" style={{ color: "var(--color-neutral-600)" }}>
            reps
          </span>
        </button>
        {!readOnly && (
          <button onClick={() => commitReps(Number(reps) + 1)} aria-label="More reps" className="w-5 h-full flex items-center justify-center shrink-0" style={{ color: "var(--color-neutral-400)" }}>
            <Plus size={12} />
          </button>
        )}
      </div>

      {planned && (
        <div ref={tmBoxRef} className="relative flex items-center justify-center h-12 rounded-xl" style={{ background: "var(--color-neutral-900)" }}>
          {resizable && <ColumnHandle leftKey="tm" rightKey="rpe" leftEl={tmBoxRef.current} rightEl={rpeBoxRef.current} />}
          <span className="text-[16px] font-semibold truncate" style={{ fontFamily: "var(--font-display)", color: "var(--color-neutral-400)" }}>
            {planned.percent != null ? `${Math.round(planned.percent)}%` : "—"}
          </span>
        </div>
      )}

      {planned && (
        <div
          ref={rpeBoxRef}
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
      {readOnly ? row : <SwipeToDelete onDelete={onDelete}>{row}</SwipeToDelete>}

      {wheelField === "weight" && (
        <NumberWheelPicker
          title="Set weight"
          unitLabel={weightUnit}
          min={0}
          max={weightUnit === "kg" ? 500 : 1100}
          step={weightUnit === "kg" ? 0.5 : 1}
          major={weightUnit === "kg" ? 10 : 20}
          mid={weightUnit === "kg" ? 2 : 5}
          tickGap={4}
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
