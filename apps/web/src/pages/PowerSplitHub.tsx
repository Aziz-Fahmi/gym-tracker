import { ReactNode, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Barbell, CalendarCheck, CaretRight, CheckCircle, FileText, HeartStraight, Info, Lightning, Lock, Minus, Plus, Scales, TrendDown, TrendUp, X } from "@phosphor-icons/react";
import { BackButton } from "../components/BackButton";
import { ChartInfoButton } from "../components/ChartInfo";
import { EntityImage } from "../components/EntityImage";
import { KgInput } from "../components/KgInput";
import { Nav } from "../components/Nav";
import { SegmentBar } from "../components/SegmentBar";
import type { Exercise, Maxes as EngineMaxes, PlateSettings as EnginePlateSettings } from "@gym-tracker/shared";
import { EXERCISE_NAMES, generateBlock, halfToKg, kgToHalf } from "@gym-tracker/shared";
import { createPowerSplitBlock, getAdminUser, getAdminUserSessions, getExercises, getPowerSplitBlock, getPowerSplitHistory, getRepMaxes, getUser, listPowerSplitBlocks, listSessions, PsBlock, PsBlockSummary, PsExerciseBlock, PsExerciseOrderPref, PsHistoryEntry, PsLiftId, PsOverride, PsWarmupPref, updateUser } from "../api";
import { DAY_FOCUS, roleForExercise } from "../lib/powerSplitDisplay";
import { usePremiumStatus } from "../lib/premium";
import { safeSetItem } from "../lib/safeStorage";
import { useActiveWorkoutBar } from "../lib/useActiveWorkoutBar";

const DAY_LABEL: Record<number, string> = { 1: "Day 1", 2: "Day 2", 3: "Day 3", 4: "Day 4" };

interface AccessoryPreviewItem {
  exerciseName: string;
  dayId: number;
  weightHalf: number;
  sets: number;
}

// A training max above this is never a typo-free real input for any of
// these four lifts — guards against "1000" fat-fingered into a field with
// no other sanity check.
const MAX_REALISTIC_TM_KG = 400;

const ONBOARDING_SEEN_KEY = "gym-tracker-power-split-onboarding-seen";

const MAIN_LIFTS = [
  { key: "bench" as const, label: "Bench" },
  { key: "squat" as const, label: "Squat" },
  { key: "deadlift" as const, label: "Deadlift" },
  { key: "ohp" as const, label: "OHP" },
];

// (lift key, display label, the half-unit field it reads off PsMaxes) — used
// for both the current-block TM grid and the past-block trend badges so the
// three tracked main lifts are always presented in the same order
// everywhere. OHP isn't one of them anymore (see powerSplitDisplay.ts's
// NAMED_ACCESSORIES) — it no longer gets a close-out trend badge either.
const LIFT_FIELDS: { key: PsLiftId; label: string; abbr: string; half: keyof PsBlockSummary["maxes"] }[] = [
  { key: "squat", label: "Squat", abbr: "Sq", half: "squatHalf" },
  { key: "bench", label: "Bench", abbr: "Bn", half: "benchHalf" },
  { key: "deadlift", label: "Deadlift", abbr: "Dl", half: "deadliftHalf" },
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
  const [searchParams] = useSearchParams();
  const hasFloatingBar = useActiveWorkoutBar();
  const prefill = (location.state as { prefillMaxes?: PrefillMaxes } | null)?.prefillMaxes ?? null;
  const prefillOverrides = (location.state as { prefillOverrides?: PsOverride[] } | null)?.prefillOverrides ?? null;
  const prefillWarmupPrefs = (location.state as { prefillWarmupPrefs?: PsWarmupPref[] } | null)?.prefillWarmupPrefs ?? null;
  const prefillExerciseOrderPrefs =
    (location.state as { prefillExerciseOrderPrefs?: PsExerciseOrderPref[] } | null)?.prefillExerciseOrderPrefs ?? null;

  // Coach mode, same as useBodybuildingPlan: an admin opening this page with
  // ?forUserId=<id> (reached from AdminUserDetail's Powerlifting card) sees
  // and provisions *that* user's split instead of their own — the server
  // enforces the admin check on every call this makes (resolveUserId in
  // powerSplit.ts), so this is trustworthy even if something upstream forgot
  // to hide the link.
  const forUserId = searchParams.get("forUserId");
  const [forUserName, setForUserName] = useState<string | null>(null);

  const { isPremium, premiumTrack, loading: premiumLoading } = usePremiumStatus();
  const [isAdmin, setIsAdmin] = useState(false);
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
    listPowerSplitBlocks(forUserId ?? undefined)
      .then(setBlocks)
      .catch(() => setBlocks([]));
    getPowerSplitHistory(forUserId ?? undefined)
      .then(setHistory)
      .catch(() => {});
    getUser()
      .then((u) => setIsAdmin(u.isAdmin))
      .catch(() => {});
    if (forUserId) {
      getAdminUser(forUserId)
        .then((u) => setForUserName(u.name || u.handle || u.email))
        .catch(() => {});
    } else if (!localStorage.getItem(ONBOARDING_SEEN_KEY)) {
      setOnboardingOpen(true);
    }
  }, [forUserId]);

  function closeOnboarding() {
    safeSetItem(ONBOARDING_SEEN_KEY, "1");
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
    getPowerSplitBlock(openBlock.id, forUserId ?? undefined)
      .then(setOpenBlockDetail)
      .catch(() => {});
  }, [openBlock?.id, forUserId]);

  const historyByBlockId = useMemo(() => new Map(history.map((h) => [h.blockId, h])), [history]);

  const [currentWeekInfo, setCurrentWeekInfo] = useState<{ pos: number; total: number; weekNumber: number } | null>(null);
  const [currentDay, setCurrentDay] = useState<number | null>(null);

  // The lifter's actual current week/day, from real logged progress — not
  // from whichever week/day Day/Sheet view last happened to have open.
  // `PsWeek.locked` has no writer anywhere in the app (see
  // powerSplitDisplay.ts), so "first unlocked week" can't stand in for "the
  // week the lifter is actually on" either; this scans every week in order
  // for the first one with an undone day, same as StartWorkout.tsx and
  // PowerSplitBlock.tsx's realCurrent.
  useEffect(() => {
    if (!openBlockDetail) {
      setCurrentWeekInfo(null);
      setCurrentDay(null);
      return;
    }
    const block = openBlockDetail;
    (forUserId ? getAdminUserSessions(forUserId) : listSessions())
      .then((sessions) => {
        let weekNumber = block.weeks[0].weekNumber;
        let done = new Set<number>();
        for (const w of block.weeks) {
          const wDone = new Set<number>();
          for (const d of [1, 2, 3, 4]) {
            const name = `Day ${d} — Block ${block.blockNumber}, Week ${w.weekNumber}`;
            if (sessions.some((s) => s.status === "completed" && s.name === name)) wDone.add(d);
          }
          weekNumber = w.weekNumber;
          done = wDone;
          if (wDone.size < 4) break;
        }
        const idx = block.weeks.findIndex((w) => w.weekNumber === weekNumber);
        setCurrentWeekInfo({ pos: idx + 1, total: block.weeks.length, weekNumber });
        setCurrentDay([1, 2, 3, 4].find((d) => !done.has(d)) ?? 1);
      })
      .catch(() => {});
  }, [openBlockDetail, forUserId]);

  // Mirrors Bodybuilding's model: a self-service lifter can only self-create
  // once premium-gated onto this track; an admin (their own account, or
  // coach mode for someone else) always can, since the "ask your coach"
  // wall doesn't apply to the coach.
  const canSelfServiceCreate = isAdmin || !!forUserId || (isPremium && (premiumTrack === "powerlifting" || premiumTrack === "both"));
  const hasAnyBlocks = (blocks?.length ?? 0) > 0;

  return (
    <div
      className={`min-h-screen px-4 ${hasFloatingBar ? "pb-[184px]" : "pb-28"} max-w-lg mx-auto flex flex-col gap-5 animate-gt-page`}
      style={{ background: "var(--color-bg)", color: "var(--color-text)" }}
    >
      <Nav />
      <div className="flex items-center gap-3 pt-3">
        <BackButton variant="plain" />
        <div className="flex-1 text-2xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          Powerlifting Split
        </div>
        <button onClick={() => setOnboardingOpen(true)} aria-label="How this works" className="w-8 h-8 rounded-full flex items-center justify-center" style={{ color: "var(--color-neutral-400)" }}>
          <Info size={19} />
        </button>
      </div>

      {forUserId && forUserName && (
        <div className="rounded-xl px-3 py-2 text-xs font-semibold" style={{ background: "var(--color-neutral-900)", color: "var(--color-neutral-400)" }}>
          Managing {forUserName}'s Powerlifting Split
        </div>
      )}

      {premiumLoading || blocks === null ? (
        <p className="text-sm" style={{ color: "var(--color-neutral-500)" }}>
          Loading…
        </p>
      ) : !hasAnyBlocks && !canSelfServiceCreate ? (
        <div className="flex flex-col items-center text-center gap-3 rounded-2xl p-6 mt-6" style={{ background: "var(--color-surface)" }}>
          <span className="w-12 h-12 rounded-full flex items-center justify-center" style={{ background: "color-mix(in oklab, var(--neon) 16%, transparent)", color: "var(--neon)" }}>
            <Lock size={22} />
          </span>
          <span className="text-base font-semibold">No split yet</span>
          <span className="text-sm leading-snug" style={{ color: "var(--color-neutral-400)" }}>
            {!isPremium
              ? "Ask your coach to set up a Powerlifting Split for you."
              : premiumTrack === "bodybuilding"
                ? "Your premium account is on the Bodybuilding track, not Powerlifting Split — ask me to switch it if that's what you want instead."
                : "Ask your coach to set up a Powerlifting Split for you."}
          </span>
        </div>
      ) : (
        <>
          {!showSetup && (
        <div className="flex flex-col gap-3">
          {openBlock && (
            <div
              className="rounded-2xl p-4 flex flex-col gap-3.5"
              style={{ background: "linear-gradient(135deg, color-mix(in oklab, var(--neon) 16%, var(--color-neutral-900)), var(--color-neutral-900))", border: "1px solid var(--color-neutral-800)" }}
            >
              <div className="flex items-center gap-3">
                <span className="w-10 h-10 rounded-full flex items-center justify-center shrink-0" style={{ background: "color-mix(in oklab, var(--neon) 20%, transparent)", color: "var(--neon)" }}>
                  <Lightning size={18} weight="duotone" />
                </span>
                <button onClick={() => !forUserId && navigate(`/workout/power-split/${openBlock.id}`)} className="flex-1 flex flex-col gap-0.5 text-left">
                  <span className="text-sm font-semibold">Block {openBlock.blockNumber}</span>
                  <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                    {currentWeekInfo ? `Week ${currentWeekInfo.pos} of ${currentWeekInfo.total}` : "Loading…"}
                  </span>
                </button>
                {!forUserId && (
                  <button onClick={() => navigate(`/workout/power-split/${openBlock.id}`)} aria-label="Open block">
                    <CaretRight size={14} color="var(--color-neutral-600)" />
                  </button>
                )}
              </div>

              {currentWeekInfo && <SegmentBar total={currentWeekInfo.total} filled={currentWeekInfo.pos} dimCurrent />}

              {currentDay != null && (
                <div className="flex items-center justify-between rounded-xl px-3 py-2" style={{ background: "var(--color-neutral-850, var(--color-bg))" }}>
                  <span className="text-xs font-semibold">Day {currentDay} of 4</span>
                  <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                    {DAY_FOCUS[currentDay]}
                  </span>
                </div>
              )}

              <span className="text-[10px] font-medium -mb-1" style={{ color: "var(--color-neutral-500)" }}>
                Training max
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {LIFT_FIELDS.map((l) => (
                  <div key={l.key} className="flex flex-col items-center gap-0.5 rounded-xl py-2" style={{ background: "var(--color-neutral-850, var(--color-bg))" }}>
                    <span className="text-[10px] font-medium" style={{ color: "var(--color-neutral-500)" }}>
                      {l.label}
                    </span>
                    <span className="text-[13px] font-semibold">{openBlock.maxes[l.half] / 2}kg</span>
                  </div>
                ))}
              </div>

              {!forUserId && (
                <button
                  onClick={() => navigate(`/workout/power-split/${openBlock.id}/health`)}
                  className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-left"
                  style={{ background: "var(--color-neutral-850, var(--color-bg))" }}
                >
                  <span className="w-7 h-7 rounded-full flex items-center justify-center shrink-0" style={{ background: "color-mix(in oklab, var(--neon) 20%, transparent)", color: "var(--neon)" }}>
                    <HeartStraight size={14} weight="fill" />
                  </span>
                  <span className="flex-1 text-xs font-semibold">Block Health</span>
                  <CaretRight size={13} color="var(--color-neutral-600)" />
                </button>
              )}
            </div>
          )}

          {!openBlock && !forUserId && blocks.length === 0 && (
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

          {!openBlock && canSelfServiceCreate && (
            <button onClick={() => setShowSetup(true)} className="btn-primary w-full h-12 text-[15px] flex items-center justify-center gap-2">
              <Barbell size={18} weight="bold" />
              {forUserId ? "Set up a new split" : "Start a new split"}
            </button>
          )}

          {closedBlocks.length > 0 && (
            <div className="flex flex-col gap-2">
              <span className="text-sm font-semibold" style={{ color: "var(--color-neutral-400)" }}>
                Past blocks
              </span>
              {closedBlocks.map((b) => {
                const entry = historyByBlockId.get(b.id);
                const summaries = entry && Array.isArray(entry.liftSummaries) ? entry.liftSummaries : [];
                const cleanCount = summaries.length > 0 ? summaries.filter((s) => s.decision === "clean").length : null;
                const worst = summaries.find((s) => s.decision === "missed") ?? summaries.find((s) => s.decision === "grind");
                const worstAbbr = worst ? LIFT_FIELDS.find((l) => l.key === worst.lift)?.abbr : null;
                return (
                  <div
                    key={b.id}
                    className="rounded-2xl overflow-hidden"
                    style={{ background: "linear-gradient(135deg, color-mix(in oklab, var(--color-neutral-700) 30%, var(--color-neutral-900)), var(--color-neutral-900))" }}
                  >
                    <button onClick={() => !forUserId && navigate(`/workout/power-split/${b.id}`)} className="w-full flex items-center gap-3 p-3.5 text-left">
                      <span className="w-9 h-9 rounded-full flex items-center justify-center shrink-0" style={{ background: "var(--color-neutral-800)", color: "var(--color-neutral-400)" }}>
                        <CheckCircle size={17} weight="duotone" />
                      </span>
                      <span className="flex-1 flex flex-col gap-1 min-w-0">
                        <span className="text-sm font-medium">Block {b.blockNumber}</span>
                        {summaries.length > 0 ? (
                          <span className="flex items-center gap-1.5 flex-wrap">
                            {LIFT_FIELDS.map((l) => {
                              const s = summaries.find((ls) => ls.lift === l.key);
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

                    {/* Minimalist teaser for the full Block Health page's
                        summary card — just enough to decide whether it's
                        worth opening, not a repeat of it. */}
                    {cleanCount != null && !forUserId && (
                      <button
                        onClick={() => navigate(`/workout/power-split/${b.id}/health`)}
                        className="w-full flex items-center gap-1.5 px-3.5 py-2 text-[11px] font-medium"
                        style={{ borderTop: "1px solid var(--color-neutral-800)", color: "var(--color-neutral-400)" }}
                      >
                        <HeartStraight size={11} weight="fill" color="var(--neon)" />
                        <span className="flex-1 text-left truncate">
                          {cleanCount}/4 lifts on target{worstAbbr ? ` · ${worstAbbr} struggled most` : ""}
                        </span>
                        <CaretRight size={11} color="var(--color-neutral-600)" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

          {showSetup && (
            <SetupForm
              nextBlockNumber={(blocks?.length ?? 0) + 1}
              prefill={prefill}
              prefillOverrides={prefillOverrides}
              prefillWarmupPrefs={prefillWarmupPrefs}
              prefillExerciseOrderPrefs={prefillExerciseOrderPrefs}
              forUserId={forUserId ?? undefined}
              onCancel={() => setShowSetup(false)}
              // Coach mode has no forUserId-aware detail/day/sheet page to
              // land on yet — the target user logs their own split from
              // their own self-service view, same as Bodybuilding (admin
              // provisions it, the lifter uses it). Just confirm and go
              // back to the hub's summary instead of navigating into a page
              // that would 404 for the admin.
              onCreated={(id) => {
                if (forUserId) {
                  setShowSetup(false);
                  listPowerSplitBlocks(forUserId)
                    .then(setBlocks)
                    .catch(() => {});
                } else {
                  navigate(`/workout/power-split/${id}`);
                }
              }}
            />
          )}

          {onboardingOpen && <OnboardingSheet onClose={closeOnboarding} />}
        </>
      )}
    </div>
  );
}

const ONBOARDING_TILES: { icon: ReactNode; color: string; title: string; text: string }[] = [
  { icon: <FileText size={18} />, color: "var(--neon)", title: "Day & Sheet view", text: "Log sets, or see the whole week" },
  { icon: <Scales size={18} />, color: "#e8b84b", title: "Fixed within a block", text: "Accessories don't move until close" },
  { icon: <CalendarCheck size={18} />, color: "#5b9bf7", title: "Close = feedback", text: "Rate each one, it sets next block" },
  { icon: <Barbell size={18} />, color: "#a78bfa", title: "Push further", text: "+Add week before the deload" },
];

function OnboardingSheet({ onClose }: { onClose: () => void }) {
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end animate-gt-fade" style={{ background: "rgba(0,0,0,.6)" }} onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg mx-auto flex flex-col gap-3 p-4 pb-5 animate-gt-sheet"
        style={{ background: "var(--color-surface)", borderRadius: "24px 24px 0 0" }}
      >
        <div className="w-9 h-1 rounded-full mx-auto mb-1 shrink-0" style={{ background: "var(--color-neutral-700)" }} />
        <div className="flex items-center gap-2">
          <span className="flex-1 text-base font-semibold">How this works</span>
          <button onClick={onClose} aria-label="Close" className="w-7 h-7 rounded-full flex items-center justify-center" style={{ color: "var(--color-neutral-500)" }}>
            <X size={14} />
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          {ONBOARDING_TILES.map((t) => (
            <div
              key={t.title}
              className="rounded-2xl p-3 flex flex-col gap-1.5"
              style={{ background: `color-mix(in oklab, ${t.color} 14%, var(--color-neutral-900))`, borderLeft: `3px solid ${t.color}` }}
            >
              <span className="w-8 h-8 rounded-full flex items-center justify-center" style={{ background: `color-mix(in oklab, ${t.color} 24%, transparent)`, color: t.color }}>
                {t.icon}
              </span>
              <span className="text-[13px] font-semibold leading-tight">{t.title}</span>
              <span className="text-[11px] leading-snug" style={{ color: "var(--color-neutral-400)" }}>
                {t.text}
              </span>
            </div>
          ))}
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
  nextBlockNumber,
  prefill,
  prefillOverrides,
  prefillWarmupPrefs,
  prefillExerciseOrderPrefs,
  forUserId,
  onCancel,
  onCreated,
}: {
  nextBlockNumber: number;
  prefill: PrefillMaxes | null;
  prefillOverrides: PsOverride[] | null;
  prefillWarmupPrefs: PsWarmupPref[] | null;
  prefillExerciseOrderPrefs: PsExerciseOrderPref[] | null;
  forUserId?: string;
  onCancel: () => void;
  onCreated: (id: string) => void;
}) {
  const [barKg, setBarKg] = useState(20);
  const [smallestPlateKg, setSmallestPlateKg] = useState(1.25);
  const [dumbbellStepKg, setDumbbellStepKg] = useState(2);
  const [cableStepKg, setCableStepKg] = useState(2.5);
  const [maxes, setMaxes] = useState<PrefillMaxes>(prefill ?? { bench: 0, squat: 0, deadlift: 0, ohp: 0 });
  const [generating, setGenerating] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [detectedCount, setDetectedCount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exercises, setExercises] = useState<Exercise[]>([]);

  useEffect(() => {
    getExercises().then(setExercises).catch(() => {});
  }, []);

  const allFilled = MAIN_LIFTS.every((l) => maxes[l.key] > 0);

  // Week 1's accessory/bodybuilding exercises, computed purely client-side
  // from the same engine the server uses — lets the confirm sheet show (and
  // let the lifter adjust) every exercise the block will include, not just
  // the 4 main lifts whose numbers were just typed in.
  const accessoryPreview: AccessoryPreviewItem[] = useMemo(() => {
    if (!allFilled) return [];
    try {
      const plates: EnginePlateSettings = {
        unit: "kg",
        barWeightHalf: Math.round(barKg * 2),
        smallestPlateHalf: smallestPlateKg * 2,
        dumbbellStepHalf: Math.round(dumbbellStepKg * 2),
        cableStepHalf: Math.round(cableStepKg * 2),
      };
      const engineMaxes: EngineMaxes = {
        benchHalf: Math.round(maxes.bench * 2),
        squatHalf: Math.round(maxes.squat * 2),
        deadliftHalf: Math.round(maxes.deadlift * 2),
        ohpHalf: Math.round(maxes.ohp * 2),
      };
      const { weeks } = generateBlock({ plates, maxes: engineMaxes, overrides: prefillOverrides ?? [] });
      const week1 = weeks[0];
      const list: AccessoryPreviewItem[] = [];
      for (const dayId of [1, 2, 3, 4] as const) {
        for (const ex of week1.days[dayId] ?? []) {
          const role = roleForExercise(ex as unknown as PsExerciseBlock);
          if (role !== "Accessory" && role !== "Bodybuilding") continue;
          const g = ex.groups.find((gr) => !gr.isWarmup);
          if (!g) continue;
          list.push({ exerciseName: ex.exerciseName, dayId, weightHalf: g.weightHalf, sets: g.sets });
        }
      }
      return list;
    } catch {
      return [];
    }
  }, [allFilled, barKg, smallestPlateKg, dumbbellStepKg, cableStepKg, maxes, prefillOverrides]);

  // Keyed by exerciseName; undefined means "use the preview's default".
  const [accessoryEdits, setAccessoryEdits] = useState<Record<string, number>>({});

  function mainLiftExerciseIds(): Partial<Record<(typeof MAIN_LIFTS)[number]["key"], string>> {
    const out: Partial<Record<(typeof MAIN_LIFTS)[number]["key"], string>> = {};
    for (const l of MAIN_LIFTS) {
      const id = exercises.find((e) => e.name === EXERCISE_NAMES[l.key])?.id;
      if (id) out[l.key] = id;
    }
    return out;
  }

  // Looks up each lift's heaviest logged single from the user's own history
  // and inserts it directly, unmodified — no 90% knockdown. A real tested
  // 1RM is inserted as-is; only when no true single has ever been logged
  // does this fall back to the Epley estimate (also inserted as-is). The
  // user is expected to dial these down to an actual training max
  // themselves if they want one — guessing a percentage on their behalf is
  // exactly what produced "wrong numbers" before.
  async function handleDetectMaxes() {
    setDetecting(true);
    setDetectedCount(null);
    try {
      const ids = mainLiftExerciseIds();
      const idList = Object.values(ids).filter((id): id is string => !!id);
      if (idList.length === 0) {
        setDetectedCount(0);
        return;
      }
      const rows = await getRepMaxes(idList);
      const byId = new Map(rows.map((r) => [r.exerciseId, r]));
      // Compute `found` plainly, up front — the previous version mutated it
      // inside the setMaxes updater function, then read it on the very next
      // line. That updater doesn't run synchronously (React defers it to
      // the next render), so `found` was always still 0 by the time
      // setDetectedCount saw it, showing "no logged history" even on a hit.
      let found = 0;
      const next = { ...maxes };
      for (const l of MAIN_LIFTS) {
        const id = ids[l.key];
        const row = id ? byId.get(id) : null;
        const oneRM = row?.oneRMActual ?? row?.oneRM ?? null;
        if (oneRM == null) continue;
        next[l.key] = Math.min(MAX_REALISTIC_TM_KG, Math.round(oneRM / 2.5) * 2.5);
        found++;
      }
      setMaxes(next);
      setDetectedCount(found);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setDetecting(false);
    }
  }

  // Best-effort: the new block's 4 main lifts get added to the Profile PR
  // table automatically (merged with whatever's already there, never
  // removing an existing pick) so the numbers this split is built around
  // show up there without the lifter having to separately go add them.
  async function addMainLiftsToPrTable() {
    try {
      const ids = Object.values(mainLiftExerciseIds());
      if (ids.length === 0) return;
      const user = await getUser();
      const existing = user.prTableExerciseIds ?? [];
      const merged = [...existing, ...ids.filter((id) => !existing.includes(id))];
      if (merged.length !== existing.length) await updateUser({ prTableExerciseIds: merged });
    } catch {
      // Never block block creation on this — it's a convenience, not a requirement.
    }
  }

  function accessoryEditOverrides(): PsOverride[] {
    const out: PsOverride[] = [];
    for (const item of accessoryPreview) {
      const edited = accessoryEdits[item.exerciseName];
      if (edited == null) continue;
      const deltaHalf = kgToHalf(edited) - item.weightHalf;
      if (deltaHalf === 0) continue;
      out.push({
        id: `confirm-${item.exerciseName}-${Date.now()}`,
        exerciseName: item.exerciseName,
        lineId: null,
        setGroup: "all groups",
        fromWeek: 1,
        deltaHalf,
        scope: "whole-block",
        includeDeload: true,
        createdAt: new Date().toISOString(),
      });
    }
    return out;
  }

  async function handleGenerate() {
    setGenerating(true);
    setError(null);
    try {
      const overrides = [...(prefillOverrides ?? []), ...accessoryEditOverrides()];
      const block = await createPowerSplitBlock(
        {
          plates: { unit: "kg", barKg, smallestPlateKg, dumbbellStepKg, cableStepKg },
          maxesKg: maxes,
          overrides: overrides.length > 0 ? overrides : undefined,
          warmupPrefs: prefillWarmupPrefs && prefillWarmupPrefs.length > 0 ? prefillWarmupPrefs : undefined,
          exerciseOrderPrefs:
            prefillExerciseOrderPrefs && prefillExerciseOrderPrefs.length > 0 ? prefillExerciseOrderPrefs : undefined,
        },
        forUserId
      );
      // The PR-table merge reads/writes the caller's own user row — only
      // meaningful for a self-service create, never for coach mode.
      if (!forUserId) await addMainLiftsToPrTable();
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
        <div className="flex items-center gap-1.5">
          <span className="flex-1 text-sm font-semibold flex items-center gap-1.5" style={{ color: "var(--color-neutral-400)" }}>
            Training maxes (kg)
            <ChartInfoButton
              title="Training maxes"
              description="Your training max, not your true 1-rep max — typically ~90% of a true 1RM. Every percentage in the split works off these four numbers, so being conservative here keeps every prescribed weight honest."
            />
          </span>
          <button
            onClick={handleDetectMaxes}
            disabled={detecting}
            className="h-7 px-2.5 rounded-full text-[11px] font-semibold disabled:opacity-40"
            style={{ background: "color-mix(in oklab, var(--neon) 16%, transparent)", color: "var(--neon)" }}
          >
            {detecting ? "Checking…" : "Detect from history"}
          </button>
        </div>
        {detectedCount != null && (
          <p className="text-xs" style={{ color: detectedCount > 0 ? "var(--neon)" : "var(--color-neutral-500)" }}>
            {detectedCount > 0 ? `Filled ${detectedCount} of 4 from your logged lifts (your best tested single, or an estimate if you've never tested one) — adjust down for your training max if you want one.` : "No logged history found for these lifts yet — enter them manually."}
          </p>
        )}
        <div className="grid grid-cols-2 gap-2">
          {MAIN_LIFTS.map((lift) => (
            <div key={lift.key} className="flex flex-col gap-1.5 rounded-2xl p-3" style={{ background: "var(--color-neutral-900)" }}>
              <label className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                {lift.label}
              </label>
              <KgInput
                max={MAX_REALISTIC_TM_KG}
                value={maxes[lift.key]}
                onChange={(v) => setMaxes((prev) => ({ ...prev, [lift.key]: v }))}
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
        <button onClick={() => setConfirming(true)} disabled={generating || !allFilled} className="btn-primary flex-1 h-12 text-[15px] flex items-center justify-center gap-2 disabled:opacity-40">
          <Barbell size={18} weight="bold" />
          Review &amp; generate
        </button>
      </div>

      {confirming && (
        <ConfirmGenerateSheet
          nextBlockNumber={nextBlockNumber}
          maxes={maxes}
          barKg={barKg}
          smallestPlateKg={smallestPlateKg}
          dumbbellStepKg={dumbbellStepKg}
          cableStepKg={cableStepKg}
          accessoryPreview={accessoryPreview}
          accessoryEdits={accessoryEdits}
          onAccessoryEdit={(name, v) => setAccessoryEdits((prev) => ({ ...prev, [name]: v }))}
          exercises={exercises}
          generating={generating}
          error={error}
          onBack={() => setConfirming(false)}
          onConfirm={handleGenerate}
        />
      )}
    </div>
  );
}

function ConfirmGenerateSheet({
  nextBlockNumber,
  maxes,
  barKg,
  smallestPlateKg,
  dumbbellStepKg,
  cableStepKg,
  accessoryPreview,
  accessoryEdits,
  onAccessoryEdit,
  exercises,
  generating,
  error,
  onBack,
  onConfirm,
}: {
  nextBlockNumber: number;
  maxes: PrefillMaxes;
  barKg: number;
  smallestPlateKg: number;
  dumbbellStepKg: number;
  cableStepKg: number;
  accessoryPreview: AccessoryPreviewItem[];
  accessoryEdits: Record<string, number>;
  onAccessoryEdit: (exerciseName: string, kg: number) => void;
  exercises: Exercise[];
  generating: boolean;
  error: string | null;
  onBack: () => void;
  onConfirm: () => void;
}) {
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end animate-gt-fade" style={{ background: "rgba(0,0,0,.6)" }} onClick={generating ? undefined : onBack}>
      <div onClick={(e) => e.stopPropagation()} className="w-full max-w-lg mx-auto flex flex-col gap-3 p-4 pb-5 animate-gt-sheet" style={{ background: "var(--color-surface)", borderRadius: "24px 24px 0 0" }}>
        <div className="w-9 h-1 rounded-full mx-auto mb-1" style={{ background: "var(--color-neutral-700)" }} />
        <span className="text-base font-semibold">Confirm Block {nextBlockNumber}</span>
        <p className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
          Double-check every number — training maxes drive every weight the split generates.
        </p>
        <div className="grid grid-cols-2 gap-2">
          {MAIN_LIFTS.map((l) => (
            <div key={l.key} className="flex items-center justify-between rounded-xl px-3 py-2" style={{ background: "var(--color-neutral-900)" }}>
              <span className="text-sm" style={{ color: "var(--color-neutral-400)" }}>
                {l.label}
              </span>
              <span className="text-sm font-semibold">{maxes[l.key]} kg</span>
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-1 text-xs px-1" style={{ color: "var(--color-neutral-500)" }}>
          <div className="flex justify-between">
            <span>Bar</span>
            <span>{barKg} kg</span>
          </div>
          <div className="flex justify-between">
            <span>Smallest plate</span>
            <span>{smallestPlateKg} kg</span>
          </div>
          <div className="flex justify-between">
            <span>Dumbbell step</span>
            <span>{dumbbellStepKg} kg</span>
          </div>
          <div className="flex justify-between">
            <span>Cable/machine step</span>
            <span>{cableStepKg} kg</span>
          </div>
        </div>

        {accessoryPreview.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold px-1" style={{ color: "var(--color-neutral-400)" }}>
              Starting weights — accessories &amp; bodybuilding
            </span>
            <div className="flex flex-col gap-1.5 overflow-y-auto" style={{ maxHeight: "44vh" }}>
              {accessoryPreview.map((item) => {
                const image = exercises.find((e) => e.name === item.exerciseName);
                const current = accessoryEdits[item.exerciseName] ?? halfToKg(item.weightHalf);
                return (
                  <div key={item.exerciseName} className="flex items-center gap-2.5 rounded-xl px-3 py-2" style={{ background: "var(--color-neutral-900)" }}>
                    <span className="w-9 h-9 shrink-0 rounded-full overflow-hidden">
                      <EntityImage name={item.exerciseName} imageUrl={image?.imageUrl} thumbPath={image?.thumbPath} demoImageUrl={image?.demoImageUrl} />
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm truncate">{item.exerciseName}</div>
                      <div className="text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
                        {DAY_LABEL[item.dayId]} · {item.sets} set{item.sets === 1 ? "" : "s"}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => onAccessoryEdit(item.exerciseName, Math.max(0, current - 1))}
                        aria-label={`Decrease ${item.exerciseName} weight`}
                        className="w-7 h-7 rounded-full flex items-center justify-center shrink-0"
                        style={{ background: "var(--color-neutral-800)", color: "var(--color-text)" }}
                      >
                        <Minus size={12} weight="bold" />
                      </button>
                      <KgInput
                        max={500}
                        value={current}
                        onChange={(v) => onAccessoryEdit(item.exerciseName, v)}
                        className="w-16 h-9 px-1.5 rounded-lg text-sm outline-none text-center"
                        style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-bg)", color: "var(--color-text)" }}
                      />
                      <button
                        onClick={() => onAccessoryEdit(item.exerciseName, current + 1)}
                        aria-label={`Increase ${item.exerciseName} weight`}
                        className="w-7 h-7 rounded-full flex items-center justify-center shrink-0"
                        style={{ background: "var(--color-neutral-800)", color: "var(--color-text)" }}
                      >
                        <Plus size={12} weight="bold" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {error && (
          <p className="text-sm" style={{ color: "var(--danger)" }}>
            {error}
          </p>
        )}
        <div className="flex gap-2">
          <button onClick={onBack} disabled={generating} className="h-12 px-5 rounded-full text-sm font-semibold disabled:opacity-40" style={{ background: "var(--color-neutral-900)", color: "var(--color-neutral-300)" }}>
            Back
          </button>
          <button onClick={onConfirm} disabled={generating} className="btn-primary flex-1 h-12 text-[15px] flex items-center justify-center gap-2 disabled:opacity-40">
            <Barbell size={18} weight="bold" />
            {generating ? "Building your split..." : "Confirm & generate"}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

function NumberField({ label, value, onChange, step = 0.5, info }: { label: string; value: number; onChange: (v: number) => void; step?: number; info?: string }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-2xl p-3" style={{ background: "var(--color-neutral-900)" }}>
      <label className="text-xs flex items-center gap-1" style={{ color: "var(--color-neutral-500)" }}>
        {label}
        {info && <ChartInfoButton title={label} description={info} />}
      </label>
      <KgInput
        step={step}
        value={value}
        onChange={onChange}
        className="w-full h-10 px-2.5 rounded-xl text-[15px] outline-none"
        style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-bg)", color: "var(--color-text)" }}
      />
    </div>
  );
}
