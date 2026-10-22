import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Barbell, CaretRight, CheckCircle, Lightning } from "@phosphor-icons/react";
import { BackButton } from "../components/BackButton";
import { ChartInfoButton } from "../components/ChartInfo";
import { Nav } from "../components/Nav";
import { createPowerSplitBlock, listPowerSplitBlocks, PsBlockSummary } from "../api";

const MAIN_LIFTS = [
  { key: "bench" as const, label: "Bench" },
  { key: "squat" as const, label: "Squat" },
  { key: "deadlift" as const, label: "Deadlift" },
  { key: "ohp" as const, label: "OHP" },
];

interface PrefillMaxes {
  bench: number;
  squat: number;
  deadlift: number;
  ohp: number;
}

// Entry point for the 4-Day Powerlifting Split generator — reached from
// WorkoutHub's Plan Builder sheet. Lists existing splits (open one first)
// and lets the user start a new one. Unlike BlockBuilder (%TM periodized
// block), this is kg-only end to end: the engine's whole spec (plates,
// maxes, tables) is specified in kg, and plate math only makes sense in the
// unit it's physically loaded in.
export default function PowerSplitHub() {
  const navigate = useNavigate();
  const location = useLocation();
  const prefill = (location.state as { prefillMaxes?: PrefillMaxes } | null)?.prefillMaxes ?? null;

  const [blocks, setBlocks] = useState<PsBlockSummary[] | null>(null);
  const [showSetup, setShowSetup] = useState(false);

  useEffect(() => {
    listPowerSplitBlocks()
      .then(setBlocks)
      .catch(() => setBlocks([]));
  }, []);

  useEffect(() => {
    if (prefill) setShowSetup(true);
  }, [prefill]);

  const openBlock = blocks?.find((b) => !b.closedAt) ?? null;
  const closedBlocks = blocks?.filter((b) => b.closedAt) ?? [];

  return (
    <div className="min-h-screen px-4 pb-28 max-w-lg mx-auto flex flex-col gap-5 animate-gt-page" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <Nav />
      <div className="flex items-center gap-3 pt-3">
        <BackButton variant="plain" />
        <div className="flex-1 text-2xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          4-Day Powerlifting Split
        </div>
      </div>

      {blocks === null && (
        <p className="text-sm" style={{ color: "var(--color-neutral-500)" }}>
          Loading…
        </p>
      )}

      {blocks !== null && !showSetup && (
        <div className="flex flex-col gap-3">
          {openBlock && (
            <button
              onClick={() => navigate(`/workout/power-split/${openBlock.id}`)}
              className="flex items-center gap-3 p-4 rounded-2xl text-left"
              style={{ background: "var(--color-neutral-900)", border: "1.5px solid var(--neon)" }}
            >
              <span className="w-10 h-10 rounded-full flex items-center justify-center shrink-0" style={{ background: "color-mix(in oklab, var(--neon) 20%, transparent)", color: "var(--neon)" }}>
                <Lightning size={18} weight="duotone" />
              </span>
              <span className="flex-1 flex flex-col gap-0.5">
                <span className="text-sm font-semibold">Continue Block #{openBlock.blockNumber}</span>
                <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                  Bench {openBlock.maxes.benchHalf / 2} · Squat {openBlock.maxes.squatHalf / 2} · Deadlift {openBlock.maxes.deadliftHalf / 2} · OHP {openBlock.maxes.ohpHalf / 2} kg
                </span>
              </span>
              <CaretRight size={14} color="var(--color-neutral-600)" />
            </button>
          )}

          {!openBlock && (
            <button onClick={() => setShowSetup(true)} className="btn-primary w-full h-12 text-[15px] flex items-center justify-center gap-2">
              <Barbell size={18} weight="bold" />
              Start a new split
            </button>
          )}

          {closedBlocks.length > 0 && (
            <div className="flex flex-col gap-2">
              <span className="text-sm font-semibold" style={{ color: "var(--color-neutral-400)" }}>
                Past blocks
              </span>
              {closedBlocks.map((b) => (
                <button
                  key={b.id}
                  onClick={() => navigate(`/workout/power-split/${b.id}`)}
                  className="flex items-center gap-3 p-3.5 rounded-2xl text-left"
                  style={{ background: "var(--color-neutral-900)" }}
                >
                  <span className="w-9 h-9 rounded-full flex items-center justify-center shrink-0" style={{ background: "var(--color-neutral-800)", color: "var(--color-neutral-400)" }}>
                    <CheckCircle size={17} weight="duotone" />
                  </span>
                  <span className="flex-1 text-sm font-medium">Block #{b.blockNumber}</span>
                  <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                    {b.extensionWeeksTaken} extension week{b.extensionWeeksTaken === 1 ? "" : "s"}
                  </span>
                  <CaretRight size={14} color="var(--color-neutral-600)" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {showSetup && (
        <SetupForm
          prefill={prefill}
          onCancel={() => setShowSetup(false)}
          onCreated={(id) => navigate(`/workout/power-split/${id}`)}
        />
      )}
    </div>
  );
}

function SetupForm({
  prefill,
  onCancel,
  onCreated,
}: {
  prefill: PrefillMaxes | null;
  onCancel: () => void;
  onCreated: (id: string) => void;
}) {
  const [barKg, setBarKg] = useState(20);
  const [smallestPlateKg, setSmallestPlateKg] = useState(1.25);
  const [dumbbellStepKg, setDumbbellStepKg] = useState(2);
  const [cableStepKg, setCableStepKg] = useState(2.5);
  const [maxes, setMaxes] = useState<PrefillMaxes>(prefill ?? { bench: 0, squat: 0, deadlift: 0, ohp: 0 });
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const allFilled = MAIN_LIFTS.every((l) => maxes[l.key] > 0);

  async function handleGenerate() {
    setGenerating(true);
    setError(null);
    try {
      const block = await createPowerSplitBlock({
        plates: { unit: "kg", barKg, smallestPlateKg, dumbbellStepKg, cableStepKg },
        maxesKg: maxes,
      });
      onCreated(block.id);
    } catch (e) {
      setError((e as Error).message);
      setGenerating(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <span className="text-sm font-semibold" style={{ color: "var(--color-neutral-400)" }}>
          Plates &amp; equipment (kg)
        </span>
        <div className="grid grid-cols-2 gap-2">
          <NumberField
            label="Bar weight"
            value={barKg}
            onChange={setBarKg}
            info="The empty barbell itself, before any plates — a standard Olympic bar is 20kg (15kg for a women's bar). No set is ever generated below this weight."
          />
          <NumberField
            label="Smallest plate"
            value={smallestPlateKg}
            onChange={setSmallestPlateKg}
            step={0.25}
            info="The lightest plate you own, one side. This sets your real barbell increment — you load plates in pairs, so the bar can only move up or down by 2x this amount (e.g. 1.25kg plates → 2.5kg jumps)."
          />
          <NumberField
            label="Dumbbell step"
            value={dumbbellStepKg}
            onChange={setDumbbellStepKg}
            info="The smallest jump between two dumbbells at your gym (e.g. 2kg, 2.5kg, or a 5lb jump converted to kg). Used for accessory exercises done with dumbbells."
          />
          <NumberField
            label="Cable/machine step"
            value={cableStepKg}
            onChange={setCableStepKg}
            info="The smallest weight-stack/pin jump on your cable or machine stations. Used for accessory exercises done on cables or machines."
          />
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-sm font-semibold flex items-center gap-1.5" style={{ color: "var(--color-neutral-400)" }}>
          Training maxes (kg)
          <ChartInfoButton
            title="Training maxes"
            description="Your training max, not your true 1-rep max — typically ~90% of a true 1RM. Every percentage in the split works off these four numbers, so being conservative here keeps every prescribed weight honest."
          />
        </span>
        <div className="grid grid-cols-2 gap-2">
          {MAIN_LIFTS.map((lift) => (
            <div key={lift.key} className="flex flex-col gap-1.5 rounded-2xl p-3" style={{ background: "var(--color-neutral-900)" }}>
              <label className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                {lift.label}
              </label>
              <input
                type="number"
                inputMode="decimal"
                value={maxes[lift.key] || ""}
                onChange={(e) => setMaxes((prev) => ({ ...prev, [lift.key]: Number(e.target.value) || 0 }))}
                placeholder="0"
                className="w-full h-10 px-2.5 rounded-xl text-[15px] outline-none"
                style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-bg)", color: "var(--color-text)" }}
              />
            </div>
          ))}
        </div>
      </div>

      {error && (
        <p className="text-sm" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      <div className="flex gap-2">
        <button onClick={onCancel} className="h-12 px-5 rounded-full text-sm font-semibold" style={{ background: "var(--color-neutral-900)", color: "var(--color-neutral-300)" }}>
          Cancel
        </button>
        <button onClick={handleGenerate} disabled={generating || !allFilled} className="btn-primary flex-1 h-12 text-[15px] flex items-center justify-center gap-2 disabled:opacity-40">
          <Barbell size={18} weight="bold" />
          {generating ? "Building your split..." : "Generate Day 1 – Day 4"}
        </button>
      </div>
    </div>
  );
}

function NumberField({ label, value, onChange, step = 0.5, info }: { label: string; value: number; onChange: (v: number) => void; step?: number; info?: string }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-2xl p-3" style={{ background: "var(--color-neutral-900)" }}>
      <label className="text-xs flex items-center gap-1" style={{ color: "var(--color-neutral-500)" }}>
        {label}
        {info && <ChartInfoButton title={label} description={info} />}
      </label>
      <input
        type="number"
        inputMode="decimal"
        step={step}
        value={value || ""}
        onChange={(e) => onChange(Number(e.target.value) || 0)}
        className="w-full h-10 px-2.5 rounded-xl text-[15px] outline-none"
        style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-bg)", color: "var(--color-text)" }}
      />
    </div>
  );
}
