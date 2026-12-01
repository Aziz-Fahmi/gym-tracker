import { createPortal } from "react-dom";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { CalendarCheck, CaretRight, CheckCircle, HeartStraight, Lock, Minus, Moon, Plus, Trash, Trophy, X } from "@phosphor-icons/react";
import type { Exercise } from "@gym-tracker/shared";
import { barbellIncrementHalf, e1rmFromTopSet, EXERCISE_NAMES, formatKg, guaranteeHigherStart, halfToKg, kgToHalf, suggestedMaxForLift } from "@gym-tracker/shared";
import { BackButton } from "../components/BackButton";
import { CelebrationOverlay } from "../components/PRCelebration";
import { useConfirm } from "../components/ConfirmDialog";
import { DropdownMenu } from "../components/DropdownMenu";
import { EntityImage } from "../components/EntityImage";
import { KgInput } from "../components/KgInput";
import { Nav } from "../components/Nav";
import { roleForExercise } from "../lib/powerSplitDisplay";
import {
  addPowerSplitWeek,
  closePowerSplitBlock,
  deletePowerSplitBlock,
  getExercises,
  listSessions,
  PsBlock,
  PsDayId,
  PsExerciseBlock,
  PsLiftId,
  PsSetGroup,
  PsLiftSummary,
  PsOverride,
  PsWeek,
  removePowerSplitWeek,
  getPowerSplitBlock,
  SessionDto,
} from "../api";
import { useActiveWorkoutBar } from "../lib/useActiveWorkoutBar";

// Block-level home screen, reached by tapping a block anywhere in the app —
// lists every week (1..N, deload last), lets you add/remove an extension
// week before the deload, and holds the block-wide actions (close, delete)
// that don't belong to any single week. Tapping a week goes to the
// existing Day/Sheet view, now scoped to just that week.
export default function PowerSplitWeeksPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const hasFloatingBar = useActiveWorkoutBar();
  const [block, setBlock] = useState<PsBlock | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [closing, setClosing] = useState(false);
  const [blockCelebration, setBlockCelebration] = useState<{ summaries: PsLiftSummary[]; accessoryOverrides: PsOverride[] } | null>(null);
  const [doneByWeek, setDoneByWeek] = useState<Record<number, number>>({});
  const [sessions, setSessions] = useState<SessionDto[]>([]);
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const { confirm, dialog } = useConfirm();

  useEffect(() => {
    getExercises().then(setExercises).catch(() => {});
  }, []);

  useEffect(() => {
    if (!id) return;
    getPowerSplitBlock(id)
      .then(setBlock)
      .catch((e) => setError((e as Error).message));
  }, [id]);

  // Per-week completed-day counts, computed from one session-list fetch
  // (not one fetch per week) — same name-matching Day view uses to mark a
  // day done, just rolled up across every week at once.
  useEffect(() => {
    if (!block) return;
    listSessions()
      .then((sessions) => {
        setSessions(sessions);
        const counts: Record<number, number> = {};
        for (const w of block.weeks) {
          let n = 0;
          for (const d of [1, 2, 3, 4] as PsDayId[]) {
            const name = `Day ${d} — Block ${block.blockNumber}, Week ${w.weekNumber}`;
            if (sessions.some((s) => s.name === name && s.status === "completed")) n++;
          }
          counts[w.weekNumber] = n;
        }
        setDoneByWeek(counts);
      })
      .catch(() => {});
  }, [block?.id, block?.blockNumber, block?.weeks.length]);

  useEffect(() => {
    const anySheetOpen = closing || !!blockCelebration;
    document.body.style.overflow = anySheetOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [closing, blockCelebration]);

  if (error) {
    return (
      <div className="min-h-screen px-4 pb-10 max-w-lg mx-auto flex flex-col gap-4" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
        <div className="flex items-center gap-3 pt-3">
          <BackButton variant="plain" to="/workout/power-split" />
        </div>
        <p className="text-sm" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      </div>
    );
  }
  if (!block || !id) return null;
  const blockId = id;
  const currentBlock = block;

  async function refresh(fn: () => Promise<PsBlock>) {
    setBusy(true);
    try {
      setBlock(await fn());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleAddWeek() {
    await refresh(() => addPowerSplitWeek(blockId, currentBlock.version));
  }
  async function handleRemoveWeek() {
    if (!window.confirm("Remove the last added extension week? This can't be undone from here (use Undo from inside a week if you change your mind).")) return;
    await refresh(() => removePowerSplitWeek(blockId));
  }

  async function handleDeleteBlock() {
    const ok = await confirm(`Delete block #${currentBlock.blockNumber}? This removes it completely, including its history. This can't be undone.`);
    if (!ok) return;
    setDeleting(true);
    try {
      await deletePowerSplitBlock(blockId);
      navigate("/workout/power-split");
    } catch (e) {
      setError((e as Error).message);
      setDeleting(false);
    }
  }

  function proceedToNextBlock() {
    if (!blockCelebration) return;
    const { summaries, accessoryOverrides } = blockCelebration;
    const suggestedMaxes = {
      bench: halfToKg(summaries.find((s) => s.lift === "bench")!.newMaxHalf),
      squat: halfToKg(summaries.find((s) => s.lift === "squat")!.newMaxHalf),
      deadlift: halfToKg(summaries.find((s) => s.lift === "deadlift")!.newMaxHalf),
      // No close-out summary for OHP anymore (see LIFTS) — carries forward
      // unchanged rather than being bump-suggested.
      ohp: halfToKg(currentBlock.maxes.ohpHalf),
    };
    // Warm-up prefs carry forward too, same reasoning as accessoryOverrides
    // — a saved habit stays a habit across blocks — but `fromWeek` is reset
    // to 1, since the new block's own week numbers start over.
    const prefillWarmupPrefs = currentBlock.warmupPrefs.map((p) => ({ ...p, fromWeek: 1 }));
    // Same reasoning — exercise order is a habit too, not tied to one block.
    const prefillExerciseOrderPrefs = currentBlock.exerciseOrderPrefs.map((p) => ({ ...p, fromWeek: 1 }));
    navigate("/workout/power-split", {
      state: { prefillMaxes: suggestedMaxes, prefillOverrides: accessoryOverrides, prefillWarmupPrefs, prefillExerciseOrderPrefs },
    });
  }

  // A hand-authored custom block (see build-block2-style scripts — no
  // generateBlock/addExtensionWeek involvement) can have no deload week at
  // all, unlike every auto-generated block which always ends in one.
  // Assuming the LAST week is always the deload used to be safe because
  // that was always true for a generated block; it silently mislabels a
  // custom block's final (often heaviest) week as "Deload" instead.
  const deloadWeek = block.weeks.find((w) => w.type === "deload");
  const nonDeloadWeeks = deloadWeek ? block.weeks.filter((w) => w !== deloadWeek) : block.weeks;
  const isClosed = !!block.closedAt;

  return (
    <div
      className={`min-h-screen px-4 ${hasFloatingBar ? "pb-[184px]" : "pb-28"} max-w-lg mx-auto flex flex-col gap-4 animate-gt-page`}
      style={{ background: "var(--color-bg)", color: "var(--color-text)" }}
    >
      <Nav />
      <div className="flex items-center gap-2 pt-3">
        <BackButton variant="plain" to="/workout/power-split" />
        <div className="flex-1 flex items-center gap-1.5 text-xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          Block {block.blockNumber}
        </div>
        <DropdownMenu
          items={[
            {
              label: deleting ? "Deleting..." : "Delete block",
              danger: true,
              icon: <Trash size={18} />,
              onSelect: () => {
                if (!deleting) handleDeleteBlock();
              },
            },
          ]}
        />
      </div>

      {isClosed && (
        <div className="rounded-2xl px-3.5 py-2.5 text-xs font-semibold" style={{ background: "var(--color-neutral-900)", color: "var(--color-neutral-400)" }}>
          This block is closed. Read-only.
        </div>
      )}

      <button
        onClick={() => navigate(`/workout/power-split/${blockId}/health`)}
        className="flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-left"
        style={{ background: "var(--color-neutral-900)" }}
      >
        <span className="w-7 h-7 rounded-full flex items-center justify-center shrink-0" style={{ background: "color-mix(in oklab, var(--neon) 20%, transparent)", color: "var(--neon)" }}>
          <HeartStraight size={14} weight="fill" />
        </span>
        <span className="flex-1 text-xs font-semibold">Block Health</span>
        <CaretRight size={13} color="var(--color-neutral-600)" />
      </button>

      {error && (
        <p className="text-sm" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      <span className="text-xs font-semibold uppercase tracking-wide px-1" style={{ color: "var(--color-accent)" }}>
        Week view
      </span>

      <div className="flex flex-col gap-2">
        {nonDeloadWeeks.map((w) => (
          <WeekRow key={w.weekNumber} week={w} isDeload={false} done={doneByWeek[w.weekNumber] ?? 0} onClick={() => navigate(`/workout/power-split/${blockId}/week/${w.weekNumber}`)} />
        ))}

        {/* Adding/removing weeks needs a deload to insert before (see
            addExtensionWeek/removeLastExtensionWeek, both of which require
            one) — a custom block with no deload at all just doesn't offer
            this, rather than throwing the moment it's tapped. */}
        {!isClosed && deloadWeek && (
          <button
            onClick={handleAddWeek}
            disabled={busy}
            className="flex items-center justify-center gap-1.5 p-3 rounded-2xl text-sm font-semibold"
            style={{ background: "var(--color-neutral-900)", color: "var(--color-accent)", border: "1px dashed var(--color-neutral-700)" }}
          >
            <Plus size={14} weight="bold" />
            Add another week
          </button>
        )}
        {!isClosed && deloadWeek && block.extensionWeeksTaken > 0 && (
          <button
            onClick={handleRemoveWeek}
            disabled={busy}
            className="flex items-center justify-center gap-1.5 p-2 rounded-2xl text-xs font-semibold"
            style={{ background: "var(--color-neutral-900)", color: "var(--danger)", border: "1px dashed var(--color-neutral-700)" }}
          >
            <Minus size={12} weight="bold" />
            Remove last added week
          </button>
        )}

        {deloadWeek && (
          <WeekRow week={deloadWeek} isDeload done={doneByWeek[deloadWeek.weekNumber] ?? 0} onClick={() => navigate(`/workout/power-split/${blockId}/week/${deloadWeek.weekNumber}`)} />
        )}
      </div>

      {!isClosed && (
        <button onClick={() => setClosing(true)} className="h-11 rounded-full text-sm font-semibold mt-2" style={{ background: "var(--color-neutral-900)", color: "var(--color-neutral-300)" }}>
          Close this block
        </button>
      )}

      {closing && (
        <CloseSheet
          block={block}
          exercises={exercises}
          sessions={sessions}
          onClose={() => setClosing(false)}
          onConfirm={async (summaries, accessoryOverrides) => {
            await refresh(() => closePowerSplitBlock(blockId, summaries));
            setClosing(false);
            setBlockCelebration({ summaries, accessoryOverrides });
          }}
        />
      )}

      {blockCelebration && (
        <CelebrationOverlay
          icon={<Trophy size={28} weight="fill" color="#0a0a0a" />}
          title={`Block ${block.blockNumber} complete!`}
          autoDismissMs={null}
          onDone={proceedToNextBlock}
        >
          <div className="flex flex-col gap-1.5 w-full pt-1">
            {LIFTS.map((lift) => {
              const s = blockCelebration.summaries.find((x) => x.lift === lift.key)!;
              const deltaKg = halfToKg(s.newMaxHalf) - halfToKg(s.oldMaxHalf);
              return (
                <div key={lift.key} className="flex items-center justify-between text-[13px] px-1">
                  <span className="font-medium">{lift.label}</span>
                  <span className="flex items-center gap-1" style={{ color: deltaKg > 0 ? "var(--neon)" : "var(--color-neutral-400)" }}>
                    {formatKg(s.oldMaxHalf)} <CaretRight size={10} /> {formatKg(s.newMaxHalf)} kg
                    {deltaKg > 0 && ` (+${formatKg(kgToHalf(deltaKg))})`}
                  </span>
                </div>
              );
            })}
          </div>
          <button onClick={proceedToNextBlock} className="btn-primary h-11 text-sm w-full mt-2">
            Start next block
          </button>
        </CelebrationOverlay>
      )}

      {dialog}
    </div>
  );
}

function WeekRow({ week, isDeload, done, onClick }: { week: PsWeek; isDeload: boolean; done: number; onClick: () => void }) {
  const complete = done === 4;
  const tint = isDeload ? "#5b9bf7" : "var(--neon)";
  return (
    <button
      onClick={onClick}
      className="flex flex-col gap-2.5 p-3.5 rounded-2xl text-left"
      style={{ background: `linear-gradient(135deg, color-mix(in oklab, ${tint} 14%, var(--color-neutral-900)), var(--color-neutral-900))` }}
    >
      <div className="flex items-center gap-3">
        <span
          className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
          style={{ background: `color-mix(in oklab, ${tint} 20%, transparent)`, color: tint }}
        >
          {isDeload ? <Moon size={16} weight="fill" /> : <CalendarCheck size={16} weight="bold" />}
        </span>
        <span className="flex-1 flex flex-col gap-0.5 min-w-0">
          <span className="text-sm font-semibold flex items-center gap-1.5">
            {isDeload ? "Deload week" : `Week ${week.weekNumber}`}
            {week.locked && <Lock size={11} weight="bold" color="var(--color-neutral-500)" />}
          </span>
          <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
            {complete ? "All 4 days done" : `${done}/4 days done`}
          </span>
        </span>
        {complete && <CheckCircle size={16} weight="fill" color="var(--neon)" />}
        <CaretRight size={14} color="var(--color-neutral-600)" />
      </div>
      <div className="flex gap-1.5">
        {[1, 2, 3, 4].map((d) => (
          <span key={d} className="flex-1 h-1.5 rounded-full" style={{ background: d <= done ? tint : "var(--color-neutral-800)" }} />
        ))}
      </div>
    </button>
  );
}

// Which "work"/"top" group is the real top-line set is derived (see
// topLineGroup below) rather than hardcoded here — it varies per line (e.g.
// bench's own work line keys its real set "top", not "work") and a stale
// guess here previously caused firstWeekPercentFor/detectedTopSet to pick a
// warmup group by accident.
// OHP isn't in this list anymore — it's a normal accessory now (see
// powerSplitDisplay.ts's NAMED_ACCESSORIES), not a tracked main lift with
// its own clean/grind/missed close-out decision, so it no longer gets a
// bump-suggested max here. Its training max carries forward unchanged
// (see proceedToNextBlock below).
const LIFTS: { key: PsLiftId; label: string; dayId: PsDayId; lineId: string }[] = [
  { key: "bench", label: "Bench", dayId: 1, lineId: "d1_bench_work" },
  { key: "squat", label: "Squat", dayId: 1, lineId: "d1_squat_work" },
  { key: "deadlift", label: "Deadlift", dayId: 2, lineId: "d2_deadlift_work" },
];

// The real top-line (test) set for a main lift's line — whichever "work"/
// "top" group (naming varies per line: bench/squat/deadlift's own work line
// keys its real set "top", not "work"; OHP's does use "top" too) carries the
// heaviest PLANNED weight among that exercise's non-warmup groups. Same
// convention as powerSplitHealth.ts's TopSetPoint. `lift.groupKey` used to be
// matched directly, but every main-lift line also has a "work"-keyed WARMUP
// group listed first, so a plain `.find(g => g.key === lift.groupKey)` could
// silently grab that warmup group instead of the real set — this picks the
// heaviest candidate instead of the first-matching-key one.
function topLineGroup(ex: PsExerciseBlock | undefined): PsSetGroup | undefined {
  const candidates = ex?.groups.filter((g) => !g.isWarmup && (g.key === "work" || g.key === "top")) ?? [];
  if (candidates.length === 0) return undefined;
  return candidates.reduce((best, g) => (g.weightHalf > best.weightHalf ? g : best));
}

function firstWeekPercentFor(block: PsBlock, lift: (typeof LIFTS)[number]): number {
  const week1 = block.weeks.find((w) => w.weekNumber === 1)!;
  const ex = week1.days[lift.dayId].find((e) => e.lineId === lift.lineId);
  const group = topLineGroup(ex) ?? ex?.groups.find((g) => !g.isWarmup);
  return group?.targetPercent ?? 70;
}

interface AccessoryFeedbackCandidate {
  name: string;
  deltaHalf: number; // this exercise's own week-1→week-2 table step, reused as "one notch"
  weightHalf: number | null; // the frozen planned weight (week 1) — null for a bodyweight-only move with no weighted group
  avgSets: number | null; // null = never logged anywhere in this block
  avgReps: number | null;
}

// Averaged across every completed session in the block that logged this
// exercise (not just week 1/2, unlike the weight-delta above) — the planned
// sets/reps are a target, this is what the lifter actually did, which is
// what they asked to see here alongside the easier/same/harder call.
function averageAccessoryPerformance(block: PsBlock, sessions: SessionDto[], exerciseName: string): { avgSets: number | null; avgReps: number | null } {
  let loggedOccurrences = 0;
  let totalSets = 0;
  let totalReps = 0;
  let totalLoggedSets = 0;
  for (const week of block.weeks) {
    for (const dayId of [1, 2, 3, 4] as PsDayId[]) {
      const sessionName = `Day ${dayId} — Block ${block.blockNumber}, Week ${week.weekNumber}`;
      const session = sessions.find((s) => s.status === "completed" && s.name === sessionName);
      const entry = session?.entries.find((e) => e.exercise.name === exerciseName);
      const done = entry?.sets.filter((s) => !s.isWarmup && s.isDone) ?? [];
      if (done.length === 0) continue;
      loggedOccurrences++;
      totalSets += done.length;
      totalLoggedSets += done.length;
      totalReps += done.reduce((sum, s) => sum + s.reps, 0);
    }
  }
  if (loggedOccurrences === 0) return { avgSets: null, avgReps: null };
  return { avgSets: Math.round(totalSets / loggedOccurrences), avgReps: Math.round(totalReps / totalLoggedSets) };
}

// Accessory/bodybuilding weight never moves during a block (it's frozen —
// see powerSplitDisplay.ts/buildAccessoryWaveWeek) — this is the only place
// it can move at all: a 3-way call per exercise at close time, turned into
// whole-block overrides seeded into the next block at creation.
function accessoryFeedbackCandidates(block: PsBlock, sessions: SessionDto[]): AccessoryFeedbackCandidate[] {
  const week1 = block.weeks.find((w) => w.weekNumber === 1);
  const week2 = block.weeks.find((w) => w.weekNumber === 2);
  if (!week1) return [];
  const seen = new Set<string>();
  const list: AccessoryFeedbackCandidate[] = [];
  for (const dayId of [1, 2, 3, 4] as PsDayId[]) {
    for (const ex of week1.days[dayId] ?? []) {
      const role = roleForExercise(ex);
      if (role !== "Accessory" && role !== "Bodybuilding") continue;
      if (seen.has(ex.exerciseName)) continue;
      seen.add(ex.exerciseName);
      const ex2 = week2?.days[dayId]?.find((e) => e.exerciseName === ex.exerciseName && e.lineId === null);
      const g1 = ex.groups.find((g) => !g.isWarmup);
      const g2 = ex2?.groups.find((g) => !g.isWarmup);
      const { avgSets, avgReps } = averageAccessoryPerformance(block, sessions, ex.exerciseName);
      list.push({ name: ex.exerciseName, deltaHalf: g1 && g2 ? g2.weightHalf - g1.weightHalf : 0, weightHalf: g1?.weightHalf ?? null, avgSets, avgReps });
    }
  }
  return list;
}

// The same week blockClose.ts's e1rmFromTopSet is meant to be fed from — the
// final progressive (wave/extension) week, never the deload (see
// packages/shared/src/powerSplit/extension.ts's own lastProgressiveWeek).
function lastProgressiveWeek(block: PsBlock): PsWeek | undefined {
  const progressive = block.weeks.filter((w) => w.type !== "deload");
  return progressive[progressive.length - 1];
}

// Finds what the lifter actually logged for a main lift's top-line set in
// the block's final progressive week, so the close-block sheet can start
// from the real number instead of asking the lifter to remember and re-type
// it. Positional matching against planned (non-warmup) groups, same
// convention as powerSplitHealth.ts's setsForExerciseBlock — picks the
// heaviest logged, completed set within the real top-line group (see
// topLineGroup; ties broken by more reps), or null if that week was never
// logged.
function detectedTopSet(block: PsBlock, sessions: SessionDto[], lift: (typeof LIFTS)[number]): { weightKg: number; reps: number; rir: number | null } | null {
  const week = lastProgressiveWeek(block);
  if (!week) return null;
  const sessionName = `Day ${lift.dayId} — Block ${block.blockNumber}, Week ${week.weekNumber}`;
  const session = sessions.find((s) => s.status === "completed" && s.name === sessionName);
  if (!session) return null;
  const ex = week.days[lift.dayId]?.find((e) => e.lineId === lift.lineId);
  if (!ex) return null;
  const entry = session.entries.find((e) => e.exercise.name === ex.exerciseName);
  if (!entry) return null;
  const workingGroups = ex.groups.filter((g) => !g.isWarmup);
  const targetGroup = topLineGroup(ex);
  if (!targetGroup) return null;
  const loggedWorking = entry.sets
    .filter((s) => !s.isWarmup)
    .slice()
    .sort((a, b) => a.setNumber - b.setNumber);
  let li = 0;
  let best: { weightKg: number; reps: number; rir: number | null } | null = null;
  for (const g of workingGroups) {
    for (let i = 0; i < g.sets; i++) {
      const logged = loggedWorking[li];
      li++;
      if (g !== targetGroup || !logged?.isDone) continue;
      if (!best || logged.weight > best.weightKg || (logged.weight === best.weightKg && logged.reps > best.reps)) {
        best = { weightKg: logged.weight, reps: logged.reps, rir: logged.rir ?? null };
      }
    }
  }
  return best;
}

function CloseSheet({
  block,
  exercises,
  sessions,
  onClose,
  onConfirm,
}: {
  block: PsBlock;
  exercises: Exercise[];
  sessions: SessionDto[];
  onClose: () => void;
  onConfirm: (summaries: PsLiftSummary[], accessoryOverrides: PsOverride[]) => Promise<void>;
}) {
  const incrementHalf = barbellIncrementHalf(block.plates);
  const [decisions, setDecisions] = useState<Record<PsLiftId, "clean" | "grind" | "missed">>({ bench: "clean", squat: "clean", deadlift: "clean", ohp: "clean" });
  // What was actually logged for each lift's top-line set, computed once up
  // front — used both to pre-fill topSets below and to show the "detected
  // from your logged set" caption, so the lifter just confirms clean/grind/
  // missed instead of re-typing their own top set.
  const detected = useMemo(
    () =>
      Object.fromEntries(LIFTS.map((lift) => [lift.key, detectedTopSet(block, sessions, lift)])) as Record<PsLiftId, { weightKg: number; reps: number; rir: number | null } | null>,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  // Still a plain editable field underneath for the rare case a week wasn't
  // logged (falls back to 0/1/no RIR) or the detected value needs a
  // correction.
  const [topSets, setTopSets] = useState<Record<PsLiftId, { weightKg: number; reps: number; rir: number | null }>>(() => {
    const fallback = { weightKg: 0, reps: 1, rir: null as number | null };
    return { bench: detected.bench ?? fallback, squat: detected.squat ?? fallback, deadlift: detected.deadlift ?? fallback, ohp: detected.ohp ?? fallback };
  });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const accessoryCandidates = useMemo(() => accessoryFeedbackCandidates(block, sessions), [block, sessions]);
  const [accessoryFeedback, setAccessoryFeedback] = useState<Record<string, "easier" | "same" | "harder">>({});

  const maxHalf = (lift: PsLiftId) =>
    lift === "bench" ? block.maxes.benchHalf : lift === "squat" ? block.maxes.squatHalf : lift === "deadlift" ? block.maxes.deadliftHalf : block.maxes.ohpHalf;
  const bump = (lift: PsLiftId) => block.bumps[lift];

  const summaries: PsLiftSummary[] = LIFTS.map((lift) => {
    const decision = decisions[lift.key];
    const oldMaxHalf = maxHalf(lift.key);
    const top = topSets[lift.key];
    const e1rmHalf = decision === "clean" && top.weightKg > 0 ? e1rmFromTopSet(kgToHalf(top.weightKg), top.reps, top.rir) : null;
    const suggested = suggestedMaxForLift(oldMaxHalf, decision, e1rmHalf, bump(lift.key));
    const pct = firstWeekPercentFor(block, lift);
    const { maxHalf: newMaxHalf, warning } = guaranteeHigherStart(suggested, oldMaxHalf, bump(lift.key).maxHalf, pct, incrementHalf);
    return { lift: lift.key, decision, oldMaxHalf, newMaxHalf: decision === "clean" ? newMaxHalf : oldMaxHalf, e1rmHalf, warning: decision === "clean" ? warning : false };
  });

  function buildAccessoryOverrides(): PsOverride[] {
    const now = new Date().toISOString();
    return accessoryCandidates
      .filter((c) => c.deltaHalf !== 0 && (accessoryFeedback[c.name] ?? "same") !== "same")
      .map((c) => ({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        exerciseName: c.name,
        lineId: null,
        setGroup: "all groups",
        fromWeek: 1,
        deltaHalf: accessoryFeedback[c.name] === "easier" ? c.deltaHalf : -c.deltaHalf,
        scope: "whole-block",
        includeDeload: true,
        createdAt: now,
      }));
  }

  async function handleConfirm() {
    setSaving(true);
    setErr(null);
    try {
      await onConfirm(summaries, buildAccessoryOverrides());
    } catch (e) {
      setErr((e as Error).message);
      setSaving(false);
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end animate-gt-fade" style={{ background: "rgba(0,0,0,.6)" }} onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="w-full max-w-lg mx-auto flex flex-col gap-3 p-4 pb-5 max-h-[85vh] overflow-y-auto animate-gt-sheet" style={{ background: "var(--color-surface)", borderRadius: "24px 24px 0 0" }}>
        <div className="w-9 h-1 rounded-full mx-auto mb-1 shrink-0" style={{ background: "var(--color-neutral-700)" }} />
        <div className="flex items-center gap-2">
          <span className="flex-1 text-base font-semibold">Close block #{block.blockNumber}</span>
          <button onClick={onClose} aria-label="Close" className="w-7 h-7 rounded-full flex items-center justify-center" style={{ color: "var(--color-neutral-500)" }}>
            <X size={14} />
          </button>
        </div>
        <p className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
          For each lift, how did the heaviest top set at the end of the block go? Grind/missed holds the max, it never goes down.
        </p>

        {LIFTS.map((lift) => {
          const summary = summaries.find((s) => s.lift === lift.key)!;
          const top = topSets[lift.key];
          const image = exercises.find((e) => e.name === EXERCISE_NAMES[lift.key]);
          return (
            <div key={lift.key} className="rounded-2xl p-3 flex flex-col gap-2" style={{ background: "var(--color-neutral-900)" }}>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-sm font-semibold">
                  <span className="w-7 h-7 shrink-0 rounded-full overflow-hidden">
                    <EntityImage name={lift.label} imageUrl={image?.imageUrl} thumbPath={image?.thumbPath} demoImageUrl={image?.demoImageUrl} />
                  </span>
                  {lift.label}
                </span>
                <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                  {formatKg(summary.oldMaxHalf)} → {formatKg(summary.newMaxHalf)} kg
                </span>
              </div>
              <div className="flex gap-1.5">
                {(["clean", "grind", "missed"] as const).map((d) => (
                  <button
                    key={d}
                    onClick={() => setDecisions((prev) => ({ ...prev, [lift.key]: d }))}
                    className="flex-1 h-8 rounded-full text-xs font-semibold capitalize"
                    style={{
                      border: `1px solid ${decisions[lift.key] === d ? "var(--neon)" : "var(--color-neutral-700)"}`,
                      background: decisions[lift.key] === d ? "var(--neon)" : "transparent",
                      color: decisions[lift.key] === d ? "#0a0a0a" : "var(--color-text)",
                    }}
                  >
                    {d}
                  </button>
                ))}
              </div>
              {decisions[lift.key] === "clean" ? (
                <>
                  <span className="text-[11px]" style={{ color: detected[lift.key] ? "var(--color-accent)" : "var(--color-neutral-500)" }}>
                    {detected[lift.key] ? "Filled in from your heaviest logged set this block — adjust if needed." : "Nothing logged for this lift's top set — enter it manually."}
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    <MiniNumberField label="Weight (kg)" value={top.weightKg} onChange={(v) => setTopSets((p) => ({ ...p, [lift.key]: { ...p[lift.key], weightKg: v } }))} />
                    <MiniNumberField label="Reps" value={top.reps} onChange={(v) => setTopSets((p) => ({ ...p, [lift.key]: { ...p[lift.key], reps: v } }))} step={1} />
                    <MiniNumberField label="RIR (opt.)" value={top.rir ?? 0} onChange={(v) => setTopSets((p) => ({ ...p, [lift.key]: { ...p[lift.key], rir: v } }))} step={1} />
                  </div>
                </>
              ) : (
                // Grind/missed never move the max regardless of what was
                // logged (see suggestedMaxForLift — only "clean" uses the
                // e1RM at all), so these fields stay plain text here instead
                // of editable — but the actual logged weight still shows,
                // instead of just vanishing the moment you pick Grind/Missed.
                <span className="text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
                  {detected[lift.key]
                    ? `Logged: ${detected[lift.key]!.weightKg}kg × ${detected[lift.key]!.reps}${detected[lift.key]!.rir != null ? ` @ RIR ${detected[lift.key]!.rir}` : ""}. Grind/missed holds the max regardless.`
                    : "Nothing logged for this lift's top set. Grind/missed holds the max regardless."}
                </span>
              )}
              {summary.warning && (
                <span className="text-[11px]" style={{ color: "#e8b84b" }}>
                  Couldn't guarantee a higher week 1 within the max bump, this lift is at its bump ceiling.
                </span>
              )}
            </div>
          );
        })}

        {accessoryCandidates.length > 0 && (
          <div className="flex flex-col gap-2">
            <p className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
              Accessories and bodybuilding never moved during this block. For each one, how did it feel? This decides the starting weight next
              block, not this one.
            </p>
            {accessoryCandidates.map((c) => {
              const feedback = accessoryFeedback[c.name] ?? "same";
              const image = exercises.find((e) => e.name === c.name);
              return (
                // Name + 3 buttons on one row used to squeeze the name down
                // to almost nothing on a phone-width screen ("Too easy"/
                // "Just right"/"Too hard" alone eat most of the row) —
                // buttons now sit on their own row underneath so the name
                // always gets the full width.
                <div key={c.name} className="rounded-2xl p-3 flex flex-col gap-2" style={{ background: "var(--color-neutral-900)" }}>
                  <span className="flex items-center gap-2">
                    <span className="w-8 h-8 shrink-0 rounded-full overflow-hidden">
                      <EntityImage name={c.name} imageUrl={image?.imageUrl} thumbPath={image?.thumbPath} demoImageUrl={image?.demoImageUrl} />
                    </span>
                    <span className="flex-1 min-w-0 flex flex-col">
                      <span className="text-sm font-medium truncate">{c.name}</span>
                      <span className="text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
                        {c.weightHalf ? `${formatKg(c.weightHalf)} kg · ` : ""}
                        {c.avgSets != null && c.avgReps != null ? `Avg ${c.avgSets} sets × ${c.avgReps} reps` : "Not logged this block"}
                      </span>
                    </span>
                  </span>
                  <div className="flex gap-1.5">
                    {([
                      ["easier", "Too easy"],
                      ["same", "Just right"],
                      ["harder", "Too hard"],
                    ] as const).map(([val, label]) => (
                      <button
                        key={val}
                        onClick={() => setAccessoryFeedback((prev) => ({ ...prev, [c.name]: val }))}
                        className="flex-1 h-8 rounded-full text-[11px] font-semibold whitespace-nowrap"
                        style={{
                          border: `1px solid ${feedback === val ? "var(--neon)" : "var(--color-neutral-700)"}`,
                          background: feedback === val ? "var(--neon)" : "transparent",
                          color: feedback === val ? "#0a0a0a" : "var(--color-text)",
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {err && (
          <p className="text-sm" style={{ color: "var(--danger)" }}>
            {err}
          </p>
        )}

        <button onClick={handleConfirm} disabled={saving} className="btn-primary h-12 text-[15px] flex items-center justify-center gap-2 disabled:opacity-40 shrink-0">
          <CheckCircle size={18} weight="bold" />
          {saving ? "Closing..." : "Close block & suggest next maxes"}
        </button>
      </div>
    </div>,
    document.body
  );
}

function MiniNumberField({ label, value, onChange, step = 0.5 }: { label: string; value: number; onChange: (v: number) => void; step?: number }) {
  return (
    <div className="flex flex-col gap-1">
      <label className="text-[10px]" style={{ color: "var(--color-neutral-500)" }}>
        {label}
      </label>
      <KgInput
        step={step}
        value={value}
        onChange={onChange}
        className="w-full h-8 px-2 rounded-lg text-[13px] outline-none"
        style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-bg)", color: "var(--color-text)" }}
      />
    </div>
  );
}
