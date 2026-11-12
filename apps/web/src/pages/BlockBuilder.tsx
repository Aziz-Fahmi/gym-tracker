import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Barbell, ChartLineUp } from "@phosphor-icons/react";
import { BackButton } from "../components/BackButton";
import { PremiumBadge } from "../components/PremiumBadge";
import { usePremiumStatus } from "../lib/premium";
import { useUserUnits } from "../lib/units";
import { BLOCK_PRESETS, BlockPreset, generateBlock, MAIN_LIFTS, MainLiftInputs } from "../lib/generateBlock";
import { isAtCharLimit, isInvalidNumberKey, NUMBER_MAX_LENGTH } from "../lib/inputLimits";
import { InlineFieldWarning } from "../components/Toast";

// Premium-only, reached from WorkoutHub's merged "Plan Builder" card (Quick
// Plan vs Full Block). Unlike Smart Plan (ProgramGenerator), this only ever
// produces one shape of program — a %TM periodized strength block — so
// there's no multi-step wizard, just "pick a length" + "enter your maxes."
export default function BlockBuilder() {
  const { isPremium, loading: loadingUser } = usePremiumStatus();

  if (loadingUser) return null;

  if (!isPremium) {
    return (
      <div className="min-h-screen px-4 pb-10 max-w-lg mx-auto flex flex-col gap-4 animate-gt-page" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
        <div className="flex items-center gap-3 pt-3">
          <BackButton variant="plain" />
        </div>
        <p className="text-sm" style={{ color: "var(--color-neutral-400)" }}>
          Block Builder is a premium feature.
        </p>
      </div>
    );
  }

  return <BlockBuilderForm />;
}

function BlockBuilderForm() {
  const navigate = useNavigate();
  const { weightUnit, loading: loadingUnits } = useUserUnits();
  const [presetId, setPresetId] = useState(BLOCK_PRESETS[1].id); // 12-week default — the standard length
  const [lifts, setLifts] = useState<MainLiftInputs>({ squat: 0, bench: 0, deadlift: 0, ohp: 0 });
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [liftWarningKey, setLiftWarningKey] = useState<string | null>(null);

  const preset = BLOCK_PRESETS.find((p) => p.id === presetId) as BlockPreset;
  const allFilled = MAIN_LIFTS.every((l) => lifts[l.key] > 0);

  async function handleGenerate() {
    setGenerating(true);
    setError(null);
    try {
      const program = await generateBlock(preset, lifts, weightUnit);
      navigate("/workout/routines", { state: { highlightProgramId: program.id } });
    } catch (e) {
      setError((e as Error).message);
      setGenerating(false);
    }
  }

  if (loadingUnits) return null;

  return (
    <div className="min-h-screen px-4 pb-10 max-w-lg mx-auto flex flex-col gap-5 animate-gt-page" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <div className="flex items-center gap-3 pt-3">
        <BackButton variant="plain" />
        <div className="flex-1 flex items-center gap-2 text-2xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          Block Builder <PremiumBadge compact />
        </div>
      </div>

      {error && (
        <p className="text-sm" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      <div className="flex flex-col gap-2">
        <span className="text-sm font-semibold" style={{ color: "var(--color-neutral-400)" }}>
          Block length
        </span>
        <div className="flex flex-col gap-2">
          {BLOCK_PRESETS.map((p) => (
            <button
              key={p.id}
              onClick={() => setPresetId(p.id)}
              className="flex flex-col gap-0.5 px-4 py-3 rounded-2xl text-left transition-colors"
              style={{
                border: `1.5px solid ${presetId === p.id ? "var(--neon)" : "var(--color-neutral-800)"}`,
                background: presetId === p.id ? "color-mix(in oklab, var(--neon) 16%, var(--color-neutral-900))" : "var(--color-neutral-900)",
              }}
            >
              <span className="text-sm font-semibold" style={{ color: presetId === p.id ? "var(--color-accent)" : "var(--color-text)" }}>
                {p.label}
              </span>
              <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                {p.description}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-sm font-semibold" style={{ color: "var(--color-neutral-400)" }}>
          Current training maxes ({weightUnit})
        </span>
        <div className="grid grid-cols-2 gap-2">
          {MAIN_LIFTS.map((lift) => (
            <div key={lift.key} className="relative flex flex-col gap-1.5 rounded-2xl p-3" style={{ background: "var(--color-neutral-900)" }}>
              <label className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                {lift.label}
              </label>
              <input
                type="number"
                inputMode="decimal"
                value={lifts[lift.key] || ""}
                onChange={(e) => {
                  if (e.target.value.length > NUMBER_MAX_LENGTH) return;
                  setLifts((prev) => ({ ...prev, [lift.key]: Number(e.target.value) || 0 }));
                }}
                onKeyDown={(e) => {
                  if (isInvalidNumberKey(e) || isAtCharLimit(String(lifts[lift.key] || "").length, NUMBER_MAX_LENGTH, e)) setLiftWarningKey(lift.key);
                }}
                placeholder="0"
                className="w-full h-10 px-2.5 rounded-xl text-[15px] outline-none"
                style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-bg)", color: "var(--color-text)" }}
              />
              {liftWarningKey === lift.key && (
                <InlineFieldWarning message="Numbers only" onDone={() => setLiftWarningKey(null)} />
              )}
            </div>
          ))}
        </div>
        <p className="text-xs flex items-start gap-1.5" style={{ color: "var(--color-neutral-500)" }}>
          <ChartLineUp size={13} className="shrink-0 mt-0.5" />
          Your training max, not your one-rep max — typically ~90% of a true 1RM. The block works off these for every set.
        </p>
      </div>

      <button onClick={handleGenerate} disabled={generating || !allFilled} className="btn-primary w-full h-12 text-[15px] flex items-center justify-center gap-2 disabled:opacity-40">
        <Barbell size={18} weight="bold" />
        {generating ? "Building your block..." : "Generate my block"}
      </button>
    </div>
  );
}
