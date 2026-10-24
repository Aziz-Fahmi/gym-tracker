import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { ArrowCounterClockwise, ArrowClockwise, Barbell, CaretDown, CaretRight, CheckCircle, Flag, FileText, Lock, Moon, PencilSimple, Plus, Minus, Sliders, Trash, TrendUp, Trophy, X } from "@phosphor-icons/react";
import type { Exercise } from "@gym-tracker/shared";
import { barbellIncrementHalf, e1rmFromTopSet, formatKg, guaranteeHigherStart, halfToKg, kgToHalf, rirStatus, suggestedMaxForLift } from "@gym-tracker/shared";
import { BackButton } from "../components/BackButton";
import { CelebrationOverlay } from "../components/PRCelebration";
import { useConfirm } from "../components/ConfirmDialog";
import { DropdownMenu } from "../components/DropdownMenu";
import { EntityImage } from "../components/EntityImage";
import { KgInput } from "../components/KgInput";
import { Nav } from "../components/Nav";
import { ToggleRow } from "../components/ToggleRow";
import {
  DISPLAY_TOGGLE_KEYS,
  getPersistedWeek,
  hasCelebratedWeek,
  markWeekCelebrated,
  RIR_COLOR,
  roleForExercise,
  round1,
  setPersistedWeek,
  SPLIT_ROLE_STYLE,
  usePersistedToggle,
} from "../lib/powerSplitDisplay";
import {
  addPowerSplitWeek,
  closePowerSplitBlock,
  deletePowerSplitBlock,
  editPowerSplitSet,
  getExercises,
  getPowerSplitBlock,
  listSessions,
  PsBlock,
  PsDayId,
  PsExerciseBlock,
  PsLiftId,
  PsLiftSummary,
  PsOverride,
  PsSetGroup,
  redoPowerSplit,
  removePowerSplitWeek,
  undoPowerSplit,
} from "../api";
import { startPowerSplitDayWorkout } from "../lib/powerSplitStart";

const DAY_LABELS: Record<string, string> = { "1": "Day 1", "2": "Day 2", "3": "Day 3", "4": "Day 4" };
const DAY_FOCUS: Record<string, string> = {
  "1": "Squat & Bench",
  "2": "Deadlift & Paused Bench",
  "3": "Squat Top Set, Bench Top Set & OHP",
  "4": "Deadlift Top Set & Close-Grip Bench",
};
const DISPLAY_COLLAPSED_KEY = "gym-tracker-power-split-dayview-display-collapsed";

interface EditTarget {
  weekNumber: number;
  ex: PsExerciseBlock;
  group: PsSetGroup;
}

export default function PowerSplitBlockPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  // Arriving here from the Sheet view's switcher skips the page's own
  // entrance fade (it starts at opacity 0) — without this, every tap
  // between Day view and Sheet view replays a ~0.4s fade-from-blank that
  // reads as a flash, even though the page itself loads instantly.
  const skipEntrance = !!(location.state as { fromSwitch?: boolean } | null)?.fromSwitch;
  const [block, setBlock] = useState<PsBlock | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [weekNumber, setWeekNumber] = useState<number | null>(null);
  const [dayId, setDayId] = useState<PsDayId>(1);
  const [editTarget, setEditTarget] = useState<EditTarget | null>(null);
  const [closing, setClosing] = useState(false);
  const [blockCelebration, setBlockCelebration] = useState<{ summaries: PsLiftSummary[]; accessoryOverrides: PsOverride[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [starting, setStarting] = useState(false);
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [deleting, setDeleting] = useState(false);
  const { confirm, dialog } = useConfirm();

  // Same storage keys as the Sheet view, so a filter set in either view
  // stays set in the other. Only whether the card itself is expanded is
  // page-local — it defaults collapsed here too, same reasoning as Sheet.
  const [displayCollapsed, setDisplayCollapsed] = usePersistedToggle(DISPLAY_COLLAPSED_KEY, true);
  const [hideWarmups, setHideWarmups] = usePersistedToggle(DISPLAY_TOGGLE_KEYS.hideWarmups, false);
  const [hideAccessories, setHideAccessories] = usePersistedToggle(DISPLAY_TOGGLE_KEYS.hideAccessories, false);
  const [hideBodybuilding, setHideBodybuilding] = usePersistedToggle(DISPLAY_TOGGLE_KEYS.hideBodybuilding, false);
  const [hideTM, setHideTM] = usePersistedToggle(DISPLAY_TOGGLE_KEYS.hideTM, false);
  const [hideRPE, setHideRPE] = usePersistedToggle(DISPLAY_TOGGLE_KEYS.hideRPE, false);

  // Warm the Sheet view's lazy chunk as soon as Day view mounts, so tapping
  // "Sheet view" resolves instantly instead of showing Suspense's fallback
  // (a blank page-colored flash) while it downloads.
  useEffect(() => {
    import("./PowerSplitSheet");
  }, []);

  useEffect(() => {
    if (!id) return;
    getPowerSplitBlock(id)
      .then((b) => {
        setBlock(b);
        const persisted = getPersistedWeek(id);
        const fallback = b.weeks.find((w) => !w.locked) ?? b.weeks[b.weeks.length - 1];
        setWeekNumber(persisted != null && b.weeks.some((w) => w.weekNumber === persisted) ? persisted : fallback.weekNumber);
      })
      .catch((e) => setError((e as Error).message));
  }, [id]);

  useEffect(() => {
    if (id && weekNumber != null) setPersistedWeek(id, weekNumber);
  }, [id, weekNumber]);

  // Needed up front for the picture icons on every exercise row/card, not
  // just lazily when starting a workout — same cached GET as every other
  // page that lists the library, so a repeat visit is instant.
  useEffect(() => {
    getExercises().then(setExercises).catch(() => {});
  }, []);

  // Which of this week's 4 days already have a completed workout logged —
  // sessions are matched by the exact name startPowerSplitDayWorkout gives
  // them ("Day X — Block #N, Week W"), since that's the only link back to
  // a block/week/day a session carries. Used to mark a day done and skip
  // straight to the next undone one, instead of the lifter having to
  // remember and manually click past what they already finished.
  const [doneDays, setDoneDays] = useState<Set<PsDayId>>(new Set());
  useEffect(() => {
    if (!block || weekNumber == null) return;
    listSessions()
      .then((sessions) => {
        const done = new Set<PsDayId>();
        for (const d of [1, 2, 3, 4] as PsDayId[]) {
          const name = `Day ${d} — Block #${block.blockNumber}, Week ${weekNumber}`;
          if (sessions.some((s) => s.name === name && s.status === "completed")) done.add(d);
        }
        setDoneDays(done);
      })
      .catch(() => {});
  }, [block?.blockNumber, weekNumber]);

  // Land on the first undone day for this week rather than always day 1 —
  // only on week/day-completion changes, not on every dayId click, so the
  // lifter can still freely look back at a day they already finished.
  useEffect(() => {
    if (doneDays.size === 0) return;
    if (doneDays.has(dayId) && doneDays.size < 4) {
      const nextUndone = ([1, 2, 3, 4] as PsDayId[]).find((d) => !doneDays.has(d));
      if (nextUndone) setDayId(nextUndone);
    }
  }, [doneDays]);

  // Fires once per block+week, the moment the 4th day gets logged — see
  // the celebration sheet rendered near the bottom of this component.
  const [weekCelebration, setWeekCelebration] = useState<{ weekNumber: number; nextWeekNumber: number | null } | null>(null);
  useEffect(() => {
    if (!block || !id || weekNumber == null || doneDays.size !== 4) return;
    if (hasCelebratedWeek(id, weekNumber)) return;
    markWeekCelebrated(id, weekNumber);
    const idx = block.weeks.findIndex((w) => w.weekNumber === weekNumber);
    const next = idx >= 0 ? block.weeks[idx + 1] ?? null : null;
    setWeekCelebration({ weekNumber, nextWeekNumber: next?.weekNumber ?? null });
  }, [doneDays, block, id, weekNumber]);

  // Any of this page's bottom sheets being open shouldn't let the page
  // behind it keep scrolling on a touch drag — same idea as MuscleRecovery's
  // pinch-zoom lock, just gated on "is any sheet open" instead of "is zoomed".
  useEffect(() => {
    const anySheetOpen = !!editTarget || closing || !!blockCelebration;
    document.body.style.overflow = anySheetOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [editTarget, closing, blockCelebration]);

  const week = useMemo(() => block?.weeks.find((w) => w.weekNumber === weekNumber) ?? null, [block, weekNumber]);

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
      const updated = await fn();
      setBlock(updated);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleAddWeek() {
    setBusy(true);
    try {
      const updated = await addPowerSplitWeek(blockId, currentBlock.version);
      setBlock(updated);
      const deloadIdx = updated.weeks.length - 1;
      setWeekNumber(updated.weeks[deloadIdx - 1].weekNumber);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveWeek() {
    if (!window.confirm("Remove the last added extension week? This can't be undone from here (use Undo on the previous screen if you change your mind).")) return;
    await refresh(() => removePowerSplitWeek(blockId));
  }

  async function handleUndo() {
    await refresh(() => undoPowerSplit(blockId));
  }
  async function handleRedo() {
    await refresh(() => redoPowerSplit(blockId));
  }

  function proceedToNextBlock() {
    if (!blockCelebration) return;
    const { summaries, accessoryOverrides } = blockCelebration;
    const suggestedMaxes = {
      bench: halfToKg(summaries.find((s) => s.lift === "bench")!.newMaxHalf),
      squat: halfToKg(summaries.find((s) => s.lift === "squat")!.newMaxHalf),
      deadlift: halfToKg(summaries.find((s) => s.lift === "deadlift")!.newMaxHalf),
      ohp: halfToKg(summaries.find((s) => s.lift === "ohp")!.newMaxHalf),
    };
    navigate("/workout/power-split", { state: { prefillMaxes: suggestedMaxes, prefillOverrides: accessoryOverrides } });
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

  async function handleStartWorkout(dayWeek: typeof week) {
    if (!dayWeek) return;
    setStarting(true);
    setError(null);
    try {
      const exerciseList = exercises.length > 0 ? exercises : await getExercises();
      if (exercises.length === 0) setExercises(exerciseList);
      const session = await startPowerSplitDayWorkout(currentBlock, dayWeek, dayId, exerciseList);
      navigate(`/session/${session.id}`);
    } catch (e) {
      setError((e as Error).message);
      setStarting(false);
    }
  }

  const deloadWeek = block.weeks[block.weeks.length - 1];
  const nonDeloadWeeks = block.weeks.slice(0, -1);
  const isClosed = !!block.closedAt;

  return (
    <div className={`min-h-screen px-4 pb-28 max-w-lg mx-auto flex flex-col gap-4${skipEntrance ? "" : " animate-gt-page"}`} style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <Nav />
      <div className="flex items-center gap-2 pt-3">
        <BackButton variant="plain" to="/workout/power-split" />
        <div className="flex-1 flex items-center gap-1.5 text-xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          Block #{block.blockNumber}
        </div>
        {!isClosed && (
          <>
            <button onClick={handleUndo} disabled={busy} aria-label="Undo last change" className="h-8 px-2 rounded-full flex items-center gap-1 text-xs font-semibold disabled:opacity-30" style={{ color: "var(--color-neutral-400)" }}>
              <ArrowCounterClockwise size={15} />
              Undo
            </button>
            <button onClick={handleRedo} disabled={busy} aria-label="Redo last undone change" className="h-8 px-2 rounded-full flex items-center gap-1 text-xs font-semibold disabled:opacity-30" style={{ color: "var(--color-neutral-400)" }}>
              <ArrowClockwise size={15} />
              Redo
            </button>
          </>
        )}
        {/* Delete lives behind the overflow menu, not as its own always-
            visible button — it was one accidental tap away from undo/redo
            otherwise, right next to buttons people tap constantly. */}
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

      {!isClosed && weekNumber != null && (
        <div
          className="rounded-2xl p-3.5 flex flex-col gap-2.5"
          style={{ background: "linear-gradient(135deg, color-mix(in oklab, var(--neon) 16%, var(--color-neutral-900)), var(--color-neutral-900))" }}
        >
          <div className="flex items-center justify-between">
            <span className="text-[15px] font-semibold" style={{ fontFamily: "var(--font-display)" }}>
              {weekNumber === deloadWeek.weekNumber ? "Deload week" : `Week ${weekNumber} of ${block.weeks.length}`}
            </span>
            <span className="text-xs font-semibold px-2.5 py-1 rounded-full shrink-0" style={{ background: "var(--neon)", color: "#0a0a0a" }}>
              Day {dayId} of 4
            </span>
          </div>
          <div className="text-[13px]" style={{ color: "var(--color-neutral-400)" }}>
            {DAY_FOCUS[String(dayId)]}
          </div>
          <div className="flex gap-1.5">
            {([1, 2, 3, 4] as PsDayId[]).map((d) => (
              <span
                key={d}
                className="flex-1 h-1.5 rounded-full"
                style={{ background: doneDays.has(d) ? "var(--neon)" : d === dayId ? "var(--color-neutral-500)" : "var(--color-neutral-800)" }}
              />
            ))}
          </div>
        </div>
      )}

      {isClosed && (
        <div className="rounded-2xl px-3.5 py-2.5 text-xs font-semibold" style={{ background: "var(--color-neutral-900)", color: "var(--color-neutral-400)" }}>
          This block is closed. Read-only.
        </div>
      )}

      {/* ---- Day view / Sheet view switcher ---- */}
      <div className="flex items-center gap-1 p-1 rounded-full" style={{ background: "var(--color-neutral-900)" }}>
        <button
          className="flex-1 h-8 rounded-full text-[13px] font-semibold flex items-center justify-center gap-1.5"
          style={{ background: "var(--neon)", color: "#0a0a0a" }}
        >
          <Barbell size={14} weight="bold" />
          Day view
        </button>
        <button
          onClick={() => navigate(`/workout/power-split/${blockId}/sheet`, { state: { weekNumber, fromSwitch: true } })}
          className="flex-1 h-8 rounded-full text-[13px] font-semibold flex items-center justify-center gap-1.5"
          style={{ color: "var(--color-neutral-400)" }}
        >
          <FileText size={14} weight="bold" />
          Sheet view
        </button>
      </div>

      {/* ---- Display options ---- */}
      <div className="rounded-2xl p-3.5 flex flex-col" style={{ background: "var(--color-neutral-900)", gap: displayCollapsed ? 0 : "0.5rem" }}>
        <button onClick={() => setDisplayCollapsed((c) => !c)} className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wide flex items-center gap-1.5" style={{ color: "var(--color-accent)" }}>
            <Sliders size={14} weight="bold" />
            Display options
          </span>
          <CaretDown
            size={14}
            weight="bold"
            color="var(--color-neutral-500)"
            style={{ transform: displayCollapsed ? "rotate(0deg)" : "rotate(180deg)", transition: "transform 0.25s ease" }}
          />
        </button>
        <div
          style={{
            display: "grid",
            gridTemplateRows: displayCollapsed ? "0fr" : "1fr",
            transition: "grid-template-rows 0.3s cubic-bezier(0.2, 0.8, 0.2, 1)",
            overflow: "hidden",
          }}
        >
          <div className="flex flex-col -mx-3.5" style={{ minHeight: 0 }}>
            <ToggleRow label="Hide warmup sets" on={hideWarmups} onClick={() => setHideWarmups((v) => !v)} />
            <ToggleRow label="Hide accessory exercises" on={hideAccessories} onClick={() => setHideAccessories((v) => !v)} />
            <ToggleRow label="Hide bodybuilding exercises" on={hideBodybuilding} onClick={() => setHideBodybuilding((v) => !v)} />
            <ToggleRow label="Hide %TM column" on={hideTM} onClick={() => setHideTM((v) => !v)} />
            <ToggleRow label="Hide RPE column" on={hideRPE} onClick={() => setHideRPE((v) => !v)} last />
          </div>
        </div>
      </div>

      {error && (
        <p className="text-sm" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      <div className="flex items-center gap-1.5 overflow-x-auto pb-1" style={{ scrollbarWidth: "none" }}>
        {nonDeloadWeeks.map((w) => (
          <WeekChip key={w.weekNumber} label={`W${w.weekNumber}`} locked={w.locked} active={w.weekNumber === weekNumber} onClick={() => setWeekNumber(w.weekNumber)} />
        ))}
        {/* Only offered once the base 4 weeks exist (always true) and the
            lifter hasn't already moved on to the deload — extending from
            an earlier week wouldn't make sense while later weeks are still
            ahead of you. Labeled (not just an icon) since a bare "+" circle
            at the end of a scrolling chip row is easy to miss entirely. */}
        {!isClosed && (
          <button
            onClick={handleAddWeek}
            disabled={busy}
            aria-label="Add another week before the deload"
            className="shrink-0 h-8 px-3 rounded-full text-[13px] font-semibold flex items-center gap-1 whitespace-nowrap"
            style={{ background: "var(--color-neutral-900)", color: "var(--color-accent)", border: "1px dashed var(--color-neutral-700)" }}
          >
            <Plus size={13} weight="bold" />
            Add week
          </button>
        )}
        {!isClosed && block.extensionWeeksTaken > 0 && (
          <button
            onClick={handleRemoveWeek}
            disabled={busy}
            aria-label="Remove last added week"
            className="shrink-0 w-8 h-8 rounded-full flex items-center justify-center"
            style={{ background: "var(--color-neutral-900)", color: "var(--danger)", border: "1px dashed var(--color-neutral-700)" }}
          >
            <Minus size={14} weight="bold" />
          </button>
        )}
        <WeekChip label="Deload" deload locked={deloadWeek.locked} active={deloadWeek.weekNumber === weekNumber} onClick={() => setWeekNumber(deloadWeek.weekNumber)} />
      </div>

      <div className="flex justify-center gap-1.5">
        {([1, 2, 3, 4] as PsDayId[]).map((d) => {
          const on = d === dayId;
          const done = doneDays.has(d);
          return (
            <button
              key={d}
              onClick={() => setDayId(d)}
              className="shrink-0 h-8 px-3 rounded-full text-[13px] font-semibold flex items-center gap-1 whitespace-nowrap"
              style={{
                border: `1px solid ${on ? "var(--neon)" : done ? "transparent" : "var(--color-neutral-700)"}`,
                background: on ? "var(--neon)" : done ? "var(--color-neutral-900)" : "transparent",
                color: on ? "#0a0a0a" : done ? "var(--color-neutral-600)" : "var(--color-text)",
              }}
            >
              {done ? <CheckCircle size={12} weight="fill" /> : <Barbell size={12} weight={on ? "bold" : "regular"} />}
              {DAY_LABELS[String(d)]}
            </button>
          );
        })}
      </div>

      {week && (
        <button
          onClick={() => handleStartWorkout(week)}
          disabled={starting || doneDays.has(dayId)}
          className="btn-primary w-full h-11 text-sm flex items-center justify-center gap-2 disabled:opacity-40"
        >
          {doneDays.has(dayId) ? (
            <>
              <CheckCircle size={16} weight="bold" />
              Day {dayId} done
            </>
          ) : (
            <>
              <Barbell size={16} weight="bold" />
              {starting ? "Starting..." : `Start Day ${dayId} workout`}
            </>
          )}
        </button>
      )}

      {week && (
        <div className="flex flex-col gap-3">
          {week.days[dayId]
            .filter((ex) => !(hideAccessories && roleForExercise(ex) === "Accessory"))
            .filter((ex) => !(hideBodybuilding && roleForExercise(ex) === "Bodybuilding"))
            .map((ex, i) => (
            <ExerciseCard
              key={`${ex.exerciseName}-${ex.lineId}-${i}`}
              ex={ex}
              image={exercises.find((e) => e.name === ex.exerciseName)}
              locked={week.locked || isClosed}
              onEditGroup={(group) => setEditTarget({ weekNumber: week.weekNumber, ex, group })}
              hideWarmups={hideWarmups}
              hideTM={hideTM}
              hideRPE={hideRPE}
            />
          ))}
        </div>
      )}

      {!isClosed && (
        <button onClick={() => setClosing(true)} className="h-11 rounded-full text-sm font-semibold mt-2" style={{ background: "var(--color-neutral-900)", color: "var(--color-neutral-300)" }}>
          Close this block
        </button>
      )}

      {editTarget && (
        <EditSheet
          target={editTarget}
          onClose={() => setEditTarget(null)}
          onSave={async (body) => {
            await refresh(() => editPowerSplitSet(blockId, body));
            setEditTarget(null);
          }}
        />
      )}

      {closing && (
        <CloseSheet
          block={block}
          onClose={() => setClosing(false)}
          onConfirm={async (summaries, accessoryOverrides) => {
            await refresh(() => closePowerSplitBlock(blockId, summaries));
            setClosing(false);
            setBlockCelebration({ summaries, accessoryOverrides });
          }}
        />
      )}

      {weekCelebration && (
        <CelebrationOverlay
          icon={<Flag size={28} weight="fill" color="#0a0a0a" />}
          title={`Week ${weekCelebration.weekNumber} complete!`}
          subtitle={weekCelebration.nextWeekNumber != null ? `All 4 days logged — on to week ${weekCelebration.nextWeekNumber}.` : "All 4 days logged — close the block when you're ready."}
          onDone={() => {
            if (weekCelebration.nextWeekNumber != null) setWeekNumber(weekCelebration.nextWeekNumber);
            setWeekCelebration(null);
          }}
        />
      )}

      {blockCelebration && (
        <CelebrationOverlay
          icon={<Trophy size={28} weight="fill" color="#0a0a0a" />}
          title={`Block #${block.blockNumber} complete!`}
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

function WeekChip({ label, deload, locked, active, onClick }: { label: string; deload?: boolean; locked: boolean; active: boolean; onClick: () => void }) {
  const iconColor = active ? "#0a0a0a" : "var(--color-neutral-400)";
  return (
    <button
      onClick={onClick}
      className="shrink-0 h-8 px-3.5 rounded-full text-[13px] font-semibold flex items-center gap-1 whitespace-nowrap"
      style={{
        border: `1px solid ${active ? "var(--neon)" : "var(--color-neutral-700)"}`,
        background: active ? "var(--neon)" : "transparent",
        color: active ? "#0a0a0a" : "var(--color-text)",
      }}
    >
      {deload ? <Moon size={11} weight="fill" color={iconColor} /> : <TrendUp size={11} weight="bold" color={iconColor} />}
      {locked && <Lock size={10} weight="bold" />}
      {label}
    </button>
  );
}

function ExerciseCard({
  ex,
  image,
  locked,
  onEditGroup,
  hideWarmups,
  hideTM,
  hideRPE,
}: {
  ex: PsExerciseBlock;
  image?: Exercise;
  locked: boolean;
  onEditGroup: (group: PsSetGroup) => void;
  hideWarmups: boolean;
  hideTM: boolean;
  hideRPE: boolean;
}) {
  const groups = hideWarmups ? ex.groups.filter((g) => !g.isWarmup) : ex.groups;
  if (groups.length === 0) return null;
  const roleStyle = SPLIT_ROLE_STYLE[roleForExercise(ex)];
  const cardBg = `color-mix(in oklab, ${roleStyle.background} 10%, var(--color-neutral-900))`;
  return (
    <div
      className="rounded-2xl p-3.5 flex flex-col gap-2"
      style={{ background: cardBg, borderLeft: `3px solid ${roleStyle.background}` }}
    >
      <div className="flex items-center gap-2.5">
        <span className="w-9 h-9 shrink-0 rounded-full overflow-hidden">
          <EntityImage name={ex.exerciseName} imageUrl={image?.imageUrl} thumbPath={image?.thumbPath} demoImageUrl={image?.demoImageUrl} />
        </span>
        <div className="text-[14px] font-semibold">
          {ex.exerciseName}
          {ex.note && <span className="ml-1.5 text-xs font-normal" style={{ color: "var(--color-neutral-500)" }}>({ex.note})</span>}
        </div>
      </div>
      <div className="flex items-center gap-2 px-2.5 text-[10px] font-semibold" style={{ color: "var(--color-neutral-600)" }}>
        <span className="w-14 shrink-0">Reps</span>
        <span className="flex-1">Weight</span>
        {!hideTM && <span className="w-10 text-right">%TM</span>}
        {!hideRPE && <span className="w-14 text-right">RPE</span>}
      </div>
      <div className="flex flex-col gap-1.5">
        {groups.map((g) => {
          const editable = !locked && !g.isWarmup && g.targetPercent != null;
          const status = g.estimatedRir != null ? rirStatus(g.estimatedRir) : null;
          const repsLabel = `${g.sets}x${g.reps}${g.repRangeMax ? `-${g.repRangeMax}` : ""}${g.isAmrap ? "+" : ""}`;
          const rpePrescribed = g.prescribedRir != null ? round1(10 - g.prescribedRir) : null;
          const rpeEstimated = g.estimatedRir != null ? round1(10 - g.estimatedRir) : null;
          return (
            <div
              key={g.key}
              onClick={() => editable && onEditGroup(g)}
              className="flex items-center gap-2 rounded-xl px-2.5 py-2"
              style={{ background: g.isWarmup ? "transparent" : "var(--color-surface)", cursor: editable ? "pointer" : "default" }}
            >
              <span className="text-xs w-14 shrink-0 whitespace-nowrap" style={{ color: "var(--color-neutral-500)" }}>
                {repsLabel}
              </span>
              <span className="flex-1 text-sm font-semibold whitespace-nowrap flex items-center gap-1.5">
                {formatKg(g.weightHalf)} kg
                {editable && <PencilSimple size={11} style={{ color: "var(--color-neutral-500)" }} />}
              </span>
              {!hideTM && (
                <span className="text-xs w-10 text-right whitespace-nowrap" style={{ color: "var(--color-neutral-500)" }}>
                  {g.actualPercent != null ? `${g.actualPercent}%` : "—"}
                </span>
              )}
              {!hideRPE && (
                <span className="text-xs w-14 text-right font-semibold whitespace-nowrap" style={{ color: status ? RIR_COLOR[status] : "var(--color-neutral-500)" }}>
                  {rpePrescribed != null ? `${rpePrescribed}${rpeEstimated != null ? ` (${rpeEstimated})` : ""}` : "—"}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function EditSheet({
  target,
  onClose,
  onSave,
}: {
  target: EditTarget;
  onClose: () => void;
  onSave: (body: { exerciseName: string; lineId: PsExerciseBlock["lineId"]; setGroup: PsSetGroup["key"]; fromWeek: number; currentWeightHalf: number; editedWeightHalf: number; scope: "week" | "week-and-following" | "whole-block"; includeDeload?: boolean }) => Promise<void>;
}) {
  const [weightKg, setWeightKg] = useState(halfToKg(target.group.weightHalf));
  const [scope, setScope] = useState<"week" | "week-and-following" | "whole-block">("week");
  const [includeDeload, setIncludeDeload] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function handleSave() {
    setSaving(true);
    setErr(null);
    try {
      await onSave({
        exerciseName: target.ex.exerciseName,
        lineId: target.ex.lineId,
        setGroup: target.group.key,
        fromWeek: target.weekNumber,
        currentWeightHalf: target.group.weightHalf,
        editedWeightHalf: kgToHalf(weightKg),
        scope,
        includeDeload,
      });
    } catch (e) {
      setErr((e as Error).message);
      setSaving(false);
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end animate-gt-fade" style={{ background: "rgba(0,0,0,.6)" }} onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="w-full max-w-lg mx-auto flex flex-col gap-3 p-4 pb-5 animate-gt-sheet" style={{ background: "var(--color-surface)", borderRadius: "24px 24px 0 0" }}>
        <div className="w-9 h-1 rounded-full mx-auto mb-1" style={{ background: "var(--color-neutral-700)" }} />
        <div className="flex items-center gap-2">
          <span className="flex-1 text-base font-semibold">
            {target.ex.exerciseName} (W{target.weekNumber})
          </span>
          <button onClick={onClose} aria-label="Close" className="w-7 h-7 rounded-full flex items-center justify-center" style={{ color: "var(--color-neutral-500)" }}>
            <X size={14} />
          </button>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
            Weight (kg)
          </label>
          <KgInput
            step={0.5}
            max={500}
            value={weightKg}
            onChange={setWeightKg}
            className="w-full h-11 px-3 rounded-xl text-[16px] outline-none"
            style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-bg)", color: "var(--color-text)" }}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
            Apply to
          </label>
          <div className="flex flex-col gap-1.5">
            {([
              ["week", "Just this week"],
              ["week-and-following", "This week and every week after"],
              ["whole-block", "The whole block"],
            ] as const).map(([val, label]) => (
              <button
                key={val}
                onClick={() => setScope(val)}
                className="flex items-center gap-2 px-3 py-2.5 rounded-xl text-left text-sm"
                style={{ border: `1.5px solid ${scope === val ? "var(--neon)" : "var(--color-neutral-800)"}`, background: scope === val ? "color-mix(in oklab, var(--neon) 14%, var(--color-neutral-900))" : "var(--color-neutral-900)" }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {scope !== "week" && (
          <label className="flex items-center gap-2 text-sm px-1">
            <input type="checkbox" checked={includeDeload} onChange={(e) => setIncludeDeload(e.target.checked)} />
            Also apply to the deload week
          </label>
        )}

        {err && (
          <p className="text-sm" style={{ color: "var(--danger)" }}>
            {err}
          </p>
        )}

        <button onClick={handleSave} disabled={saving} className="btn-primary h-12 text-[15px] disabled:opacity-40">
          {saving ? "Saving..." : "Save"}
        </button>
      </div>
    </div>,
    document.body
  );
}

const LIFTS: { key: PsLiftId; label: string; dayId: PsDayId; lineId: string; groupKey: string }[] = [
  { key: "bench", label: "Bench", dayId: 1, lineId: "d1_bench_work", groupKey: "work" },
  { key: "squat", label: "Squat", dayId: 1, lineId: "d1_squat_work", groupKey: "work" },
  { key: "deadlift", label: "Deadlift", dayId: 2, lineId: "d2_deadlift_work", groupKey: "work" },
  { key: "ohp", label: "OHP", dayId: 3, lineId: "d3_ohp", groupKey: "top" },
];

function firstWeekPercentFor(block: PsBlock, lift: (typeof LIFTS)[number]): number {
  const week1 = block.weeks.find((w) => w.weekNumber === 1)!;
  const ex = week1.days[lift.dayId].find((e) => e.lineId === lift.lineId);
  const group = ex?.groups.find((g) => g.key === lift.groupKey) ?? ex?.groups.find((g) => !g.isWarmup);
  return group?.targetPercent ?? 70;
}

interface AccessoryFeedbackCandidate {
  name: string;
  deltaHalf: number; // this exercise's own week-1→week-2 table step, reused as "one notch"
}

// Accessory/bodybuilding weight never moves during a block (it's frozen —
// see powerSplitDisplay.ts/buildAccessoryWaveWeek) — this is the only place
// it can move at all: a 3-way call per exercise at close time, turned into
// whole-block overrides seeded into the next block at creation.
function accessoryFeedbackCandidates(block: PsBlock): AccessoryFeedbackCandidate[] {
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
      list.push({ name: ex.exerciseName, deltaHalf: g1 && g2 ? g2.weightHalf - g1.weightHalf : 0 });
    }
  }
  return list;
}

function CloseSheet({
  block,
  onClose,
  onConfirm,
}: {
  block: PsBlock;
  onClose: () => void;
  onConfirm: (summaries: PsLiftSummary[], accessoryOverrides: PsOverride[]) => Promise<void>;
}) {
  const incrementHalf = barbellIncrementHalf(block.plates);
  const [decisions, setDecisions] = useState<Record<PsLiftId, "clean" | "grind" | "missed">>({ bench: "clean", squat: "clean", deadlift: "clean", ohp: "clean" });
  const [topSets, setTopSets] = useState<Record<PsLiftId, { weightKg: number; reps: number; rir: number | null }>>({
    bench: { weightKg: 0, reps: 1, rir: null },
    squat: { weightKg: 0, reps: 1, rir: null },
    deadlift: { weightKg: 0, reps: 1, rir: null },
    ohp: { weightKg: 0, reps: 1, rir: null },
  });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const accessoryCandidates = useMemo(() => accessoryFeedbackCandidates(block), [block]);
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
          return (
            <div key={lift.key} className="rounded-2xl p-3 flex flex-col gap-2" style={{ background: "var(--color-neutral-900)" }}>
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold">{lift.label}</span>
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
              {decisions[lift.key] === "clean" && (
                <div className="grid grid-cols-3 gap-1.5">
                  <MiniNumberField label="Weight (kg)" value={top.weightKg} onChange={(v) => setTopSets((p) => ({ ...p, [lift.key]: { ...p[lift.key], weightKg: v } }))} />
                  <MiniNumberField label="Reps" value={top.reps} onChange={(v) => setTopSets((p) => ({ ...p, [lift.key]: { ...p[lift.key], reps: v } }))} step={1} />
                  <MiniNumberField label="RIR (opt.)" value={top.rir ?? 0} onChange={(v) => setTopSets((p) => ({ ...p, [lift.key]: { ...p[lift.key], rir: v } }))} step={1} />
                </div>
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
              return (
                <div key={c.name} className="rounded-2xl p-3 flex items-center gap-2" style={{ background: "var(--color-neutral-900)" }}>
                  <span className="flex-1 text-sm font-medium min-w-0 truncate">{c.name}</span>
                  <div className="flex gap-1.5 shrink-0">
                    {([
                      ["easier", "Too easy"],
                      ["same", "Just right"],
                      ["harder", "Too hard"],
                    ] as const).map(([val, label]) => (
                      <button
                        key={val}
                        onClick={() => setAccessoryFeedback((prev) => ({ ...prev, [c.name]: val }))}
                        className="h-8 px-2.5 rounded-full text-[11px] font-semibold whitespace-nowrap"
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

