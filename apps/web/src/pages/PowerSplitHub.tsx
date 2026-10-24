import { ReactNode, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { Barbell, CalendarCheck, CaretRight, CheckCircle, FileText, Info, Lightning, Minus, Scales, TrendDown, TrendUp, X } from "@phosphor-icons/react";
import { BackButton } from "../components/BackButton";
import { ChartInfoButton } from "../components/ChartInfo";
import { Nav } from "../components/Nav";
import { createPowerSplitBlock, getPowerSplitBlock, getPowerSplitHistory, listPowerSplitBlocks, PsBlock, PsBlockSummary, PsHistoryEntry, PsLiftId, PsOverride } from "../api";
import { getPersistedWeek } from "../lib/powerSplitDisplay";

const ONBOARDING_SEEN_KEY = "gym-tracker-power-split-onboarding-seen";

const MAIN_LIFTS = [
  { key: "bench" as const, label: "Bench" },
  { key: "squat" as const, label: "Squat" },
  { key: "deadlift" as const, label: "Deadlift" },
  { key: "ohp" as const, label: "OHP" },
];

// (lift key, display label, the half-unit field it reads off PsMaxes) — used
// for both the current-block TM grid and the past-block trend badges so the
// four lifts are always presented in the same order everywhere.
const LIFT_FIELDS: { key: PsLiftId; label: string; abbr: string; half: keyof PsBlockSummary["maxes"] }[] = [
  { key: "squat", label: "Squat", abbr: "Sq", half: "squatHalf" },
  { key: "bench", label: "Bench", abbr: "Bn", half: "benchHalf" },
  { key: "deadlift", label: "Deadlift", abbr: "Dl", half: "deadliftHalf" },
  { key: "ohp", label: "OHP", abbr: "OH", half: "ohpHalf" },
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
  const prefillOverrides = (location.state as { prefillOverrides?: PsOverride[] } | null)?.prefillOverrides ?? null;

  const [blocks, setBlocks] = useState<PsBlockSummary[] | null>(null);
  const [history, setHistory] = useState<PsHistoryEntry[]>([]);
  const [openBlockDetail, setOpenBlockDetail] = useState<PsBlock | null>(null);
  const [showSetup, setShowSetup] = useState(false);
  // Shown automatically the very first time this page is ever opened
  // (regardless of whether a block already exists), and reopenable anytime
  // via the header's info icon — so an existing user can pull it up without
  // needing to be in a fresh, block-less state to see it.
  const [onboardingOpen, setOnboardingOpen] = useState(false);

  useEffect(() => {
    listPowerSplitBlocks()
      .then(setBlocks)
      .catch(() => setBlocks([]));
    getPowerSplitHistory().then(setHistory).catch(() => {});
    if (!localStorage.getItem(ONBOARDING_SEEN_KEY)) setOnboardingOpen(true);
  }, []);

  function closeOnboarding() {
    localStorage.setItem(ONBOARDING_SEEN_KEY, "1");
    setOnboardingOpen(false);
  }

  useEffect(() => {
    if (prefill) setShowSetup(true);
  }, [prefill]);

  const openBlock = blocks?.find((b) => !b.closedAt) ?? null;
  const closedBlocks = blocks?.filter((b) => b.closedAt) ?? [];

  // The hub's list view only needs a lightweight summary per block (that's
  // all /blocks returns) - but the current block's progress dots need the
  // full computed week list, so it's fetched separately, once, only for
  // whichever block is actually open.
  useEffect(() => {
    if (!openBlock) {
      setOpenBlockDetail(null);
      return;
    }
    getPowerSplitBlock(openBlock.id)
      .then(setOpenBlockDetail)
      .catch(() => {});
  }, [openBlock?.id]);

  const historyByBlockId = useMemo(() => new Map(history.map((h) => [h.blockId, h])), [history]);

  const currentWeekInfo = useMemo(() => {
    if (!openBlockDetail) return null;
    // `PsWeek.locked` has no writer anywhere in the app yet (see
    // powerSplitDisplay.ts) — every week reports unlocked, so it can't tell
    // us which week the lifter is actually on. The last-viewed week
    // persisted by Day/Sheet view is the only real signal available;
    // defaults to week 1 for a block that's never been opened yet.
    const persisted = getPersistedWeek(openBlockDetail.id);
    const idx = persisted != null ? openBlockDetail.weeks.findIndex((w) => w.weekNumber === persisted) : -1;
    const pos = idx === -1 ? 1 : idx + 1;
    const weekNumber = idx === -1 ? openBlockDetail.weeks[0].weekNumber : openBlockDetail.weeks[idx].weekNumber;
    return { pos, total: openBlockDetail.weeks.length, weekNumber };
  }, [openBlockDetail]);

  return (
    <div className="min-h-screen px-4 pb-28 max-w-lg mx-auto flex flex-col gap-5 animate-gt-page" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <Nav />
      <div className="flex items-center gap-3 pt-3">
        <BackButton variant="plain" />
        <div className="flex-1 text-2xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          4-Day Powerlifting Split
        </div>
        <button onClick={() => setOnboardingOpen(true)} aria-label="How this works" className="w-8 h-8 rounded-full flex items-center justify-center" style={{ color: "var(--color-neutral-400)" }}>
          <Info size={19} />
        </button>
      </div>

      {blocks === null && (
        <p className="text-sm" style={{ color: "var(--color-neutral-500)" }}>
          Loading…
        </p>
      )}

      {blocks !== null && !showSetup && (
        <div className="flex flex-col gap-3">
          {openBlock && (
            <div className="rounded-2xl p-4 flex flex-col gap-3.5" style={{ background: "var(--color-neutral-900)", border: "1.5px solid var(--neon)" }}>
              <div className="flex items-center gap-3">
                <span className="w-10 h-10 rounded-full flex items-center justify-center shrink-0" style={{ background: "color-mix(in oklab, var(--neon) 20%, transparent)", color: "var(--neon)" }}>
                  <Lightning size={18} weight="duotone" />
                </span>
                <button onClick={() => navigate(`/workout/power-split/${openBlock.id}`)} className="flex-1 flex flex-col gap-0.5 text-left">
                  <span className="text-sm font-semibold">Block #{openBlock.blockNumber}</span>
                  <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                    {currentWeekInfo ? `Week ${currentWeekInfo.pos} of ${currentWeekInfo.total}` : "Loading…"}
                  </span>
                </button>
                <button onClick={() => navigate(`/workout/power-split/${openBlock.id}`)} aria-label="Open block">
                  <CaretRight size={14} color="var(--color-neutral-600)" />
                </button>
              </div>

              {currentWeekInfo && (
                <div className="flex items-center gap-1">
                  {Array.from({ length: currentWeekInfo.total }, (_, i) => i + 1).map((n) => (
                    <span
                      key={n}
                      className="flex-1 h-1.5 rounded-full"
                      style={{
                        background: n <= currentWeekInfo.pos ? "var(--neon)" : "var(--color-neutral-800)",
                        opacity: n === currentWeekInfo.pos ? 0.55 : 1,
                      }}
                    />
                  ))}
                </div>
              )}

              <div className="grid grid-cols-4 gap-1.5">
                {LIFT_FIELDS.map((l) => (
                  <div key={l.key} className="flex flex-col items-center gap-0.5 rounded-xl py-2" style={{ background: "var(--color-neutral-850, var(--color-bg))" }}>
                    <span className="text-[10px] font-medium" style={{ color: "var(--color-neutral-500)" }}>
                      {l.label}
                    </span>
                    <span className="text-[13px] font-semibold">{openBlock.maxes[l.half] / 2}kg</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {!openBlock && blocks.length === 0 && (
            <button onClick={() => setOnboardingOpen(true)} className="rounded-2xl p-4 flex items-center gap-3 text-left" style={{ background: "var(--color-neutral-900)" }}>
              <span className="w-9 h-9 rounded-full flex items-center justify-center shrink-0" style={{ background: "color-mix(in oklab, var(--neon) 16%, transparent)", color: "var(--neon)" }}>
                <Info size={18} />
              </span>
              <span className="flex-1 flex flex-col gap-0.5">
                <span className="text-sm font-semibold">What this is</span>
                <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                  Tap to see how the split, the two views, and accessory progression work.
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
              {closedBlocks.map((b) => {
                const entry = historyByBlockId.get(b.id);
                return (
                  <button
                    key={b.id}
                    onClick={() => navigate(`/workout/power-split/${b.id}`)}
                    className="flex items-center gap-3 p-3.5 rounded-2xl text-left"
                    style={{ background: "var(--color-neutral-900)" }}
                  >
                    <span className="w-9 h-9 rounded-full flex items-center justify-center shrink-0" style={{ background: "var(--color-neutral-800)", color: "var(--color-neutral-400)" }}>
                      <CheckCircle size={17} weight="duotone" />
                    </span>
                    <span className="flex-1 flex flex-col gap-1 min-w-0">
                      <span className="text-sm font-medium">Block #{b.blockNumber}</span>
                      {entry && Array.isArray(entry.liftSummaries) && entry.liftSummaries.length > 0 ? (
                        <span className="flex items-center gap-1.5 flex-wrap">
                          {LIFT_FIELDS.map((l) => {
                            const s = entry.liftSummaries.find((ls) => ls.lift === l.key);
                            if (!s) return null;
                            const deltaKg = (s.newMaxHalf - s.oldMaxHalf) / 2;
                            const color = s.decision === "clean" ? "var(--neon)" : s.decision === "grind" ? "#e8b84b" : "var(--danger)";
                            const Icon = deltaKg > 0 ? TrendUp : deltaKg < 0 ? TrendDown : Minus;
                            return (
                              <span key={l.key} className="inline-flex items-center gap-0.5 text-[11px] font-semibold" style={{ color }}>
                                <Icon size={11} weight="bold" />
                                {l.abbr} {deltaKg > 0 ? "+" : ""}{deltaKg}
                              </span>
                            );
                          })}
                        </span>
                      ) : (
                        <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                          {b.extensionWeeksTaken} extension week{b.extensionWeeksTaken === 1 ? "" : "s"}
                        </span>
                      )}
                    </span>
                    <CaretRight size={14} color="var(--color-neutral-600)" />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {showSetup && (
        <SetupForm
          prefill={prefill}
          prefillOverrides={prefillOverrides}
          onCancel={() => setShowSetup(false)}
          onCreated={(id) => navigate(`/workout/power-split/${id}`)}
        />
      )}

      {onboardingOpen && <OnboardingSheet onClose={closeOnboarding} />}
    </div>
  );
}

function OnboardingPoint({ icon, text }: { icon: ReactNode; text: string }) {
  return (
    <div className="flex items-start gap-2.5">
      <span className="w-6 h-6 rounded-full flex items-center justify-center shrink-0 mt-0.5" style={{ background: "color-mix(in oklab, var(--neon) 16%, transparent)", color: "var(--neon)" }}>
        {icon}
      </span>
      <p className="text-xs leading-relaxed flex-1" style={{ color: "var(--color-neutral-400)" }}>
        {text}
      </p>
    </div>
  );
}

function OnboardingSheet({ onClose }: { onClose: () => void }) {
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end animate-gt-fade" style={{ background: "rgba(0,0,0,.6)" }} onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg mx-auto flex flex-col gap-4 p-4 pb-5 max-h-[85vh] overflow-y-auto animate-gt-sheet"
        style={{ background: "var(--color-surface)", borderRadius: "24px 24px 0 0" }}
      >
        <div className="w-9 h-1 rounded-full mx-auto mb-1 shrink-0" style={{ background: "var(--color-neutral-700)" }} />
        <div className="flex items-center gap-2">
          <span className="flex-1 text-base font-semibold">How the 4-Day Powerlifting Split works</span>
          <button onClick={onClose} aria-label="Close" className="w-7 h-7 rounded-full flex items-center justify-center" style={{ color: "var(--color-neutral-500)" }}>
            <X size={14} />
          </button>
        </div>
        <p className="text-xs leading-relaxed" style={{ color: "var(--color-neutral-400)" }}>
          A fixed 4-day split (squat, bench, deadlift, OHP) built around your training maxes. Enter your plates and current training maxes once
          and every week's weights are generated for you, with a deload built into every block.
        </p>
        <div className="flex flex-col gap-3 pt-1" style={{ borderTop: "1px solid var(--color-neutral-800)" }}>
          <OnboardingPoint icon={<FileText size={15} />} text="Two ways to view a block: Day view for logging sets as you train, Sheet view for the whole week at a glance. Switch between them anytime from either page." />
          <OnboardingPoint icon={<Scales size={15} />} text="Accessory and bodybuilding weights stay fixed for the whole block — only your main lifts (squat/bench/deadlift/OHP) progress week to week." />
          <OnboardingPoint icon={<CalendarCheck size={15} />} text="When you close a block, you'll rate each accessory/bodybuilding exercise (too easy / just right / too hard) — that's what decides its starting weight next block." />
          <OnboardingPoint icon={<Barbell size={15} />} text="Feeling strong at the end of week 4? Add another week before the deload right from the week switcher, instead of being forced into it." />
        </div>
        <button onClick={onClose} className="btn-primary h-12 text-[15px] mt-1 shrink-0">
          Got it
        </button>
      </div>
    </div>,
    document.body
  );
}

function SetupForm({
  prefill,
  prefillOverrides,
  onCancel,
  onCreated,
}: {
  prefill: PrefillMaxes | null;
  prefillOverrides: PsOverride[] | null;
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
        overrides: prefillOverrides ?? undefined,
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

      {prefillOverrides && prefillOverrides.length > 0 && (
        <p className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
          {prefillOverrides.length} accessory weight adjustment{prefillOverrides.length === 1 ? "" : "s"} from your last block's close-out
          feedback will carry over to this one.
        </p>
      )}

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
