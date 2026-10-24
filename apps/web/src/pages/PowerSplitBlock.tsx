import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { ArrowCounterClockwise, ArrowClockwise, Barbell, CaretDown, CheckCircle, FileText, GearSix, Lock, Moon, Plus, Minus, Sliders, Trash, TrendUp, X } from "@phosphor-icons/react";
import type { Exercise } from "@gym-tracker/shared";
import { barbellIncrementHalf, e1rmFromTopSet, formatKg, guaranteeHigherStart, halfToKg, kgToHalf, rirStatus, suggestedMaxForLift } from "@gym-tracker/shared";
import { BackButton } from "../components/BackButton";
import { useConfirm } from "../components/ConfirmDialog";
import { DropdownMenu } from "../components/DropdownMenu";
import { EntityImage } from "../components/EntityImage";
import { Nav } from "../components/Nav";
import { ToggleRow } from "../components/ToggleRow";
import { DISPLAY_TOGGLE_KEYS, RIR_COLOR, roleForExercise, round1, SPLIT_ROLE_STYLE, usePersistedToggle } from "../lib/powerSplitDisplay";
import {
  addPowerSplitWeek,
  closePowerSplitBlock,
  deletePowerSplitBlock,
  editPowerSplitSet,
  getExercises,
  getPowerSplitBlock,
  PsBlock,
  PsDayId,
  PsExerciseBlock,
  PsLiftId,
  PsLiftSummary,
  PsSetGroup,
  redoPowerSplit,
  removePowerSplitWeek,
  setPowerSplitHeldAccessories,
  undoPowerSplit,
} from "../api";
import { startPowerSplitDayWorkout } from "../lib/powerSplitStart";

const DAY_LABELS: Record<string, string> = { "1": "Day 1", "2": "Day 2", "3": "Day 3", "4": "Day 4" };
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
  const [accessorySettingsOpen, setAccessorySettingsOpen] = useState(false);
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
        const firstUnlocked = b.weeks.find((w) => !w.locked);
        setWeekNumber((firstUnlocked ?? b.weeks[b.weeks.length - 1]).weekNumber);
      })
      .catch((e) => setError((e as Error).message));
  }, [id]);

  // Needed up front for the picture icons on every exercise row/card, not
  // just lazily when starting a workout — same cached GET as every other
  // page that lists the library, so a repeat visit is instant.
  useEffect(() => {
    getExercises().then(setExercises).catch(() => {});
  }, []);

  // Any of this page's bottom sheets being open shouldn't let the page
  // behind it keep scrolling on a touch drag — same idea as MuscleRecovery's
  // pinch-zoom lock, just gated on "is any sheet open" instead of "is zoomed".
  useEffect(() => {
    const anySheetOpen = !!editTarget || closing || accessorySettingsOpen;
    document.body.style.overflow = anySheetOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [editTarget, closing, accessorySettingsOpen]);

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
        <button onClick={() => setAccessorySettingsOpen(true)} aria-label="Accessory weight settings" className="w-8 h-8 rounded-full flex items-center justify-center" style={{ color: "var(--color-neutral-400)" }}>
          <GearSix size={17} />
        </button>
        {!isClosed && (
          <>
            <button onClick={handleUndo} disabled={busy} aria-label="Undo" className="w-8 h-8 rounded-full flex items-center justify-center disabled:opacity-30" style={{ color: "var(--color-neutral-400)" }}>
              <ArrowCounterClockwise size={17} />
            </button>
            <button onClick={handleRedo} disabled={busy} aria-label="Redo" className="w-8 h-8 rounded-full flex items-center justify-center disabled:opacity-30" style={{ color: "var(--color-neutral-400)" }}>
              <ArrowClockwise size={17} />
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
        {/* Only offered once the lifter has actually reached week 4 (or
            later) — there's no way to know you want to push for another
            week before you've lived through the base 4, so the button
            doesn't even appear while viewing weeks 1-3. */}
        {!isClosed && (week?.weekNumber ?? 0) >= 4 && (
          <button
            onClick={handleAddWeek}
            disabled={busy}
            aria-label="Add week"
            className="shrink-0 w-8 h-8 rounded-full flex items-center justify-center"
            style={{ background: "var(--color-neutral-900)", color: "var(--color-accent)", border: "1px dashed var(--color-neutral-700)" }}
          >
            <Plus size={14} weight="bold" />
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
          return (
            <button
              key={d}
              onClick={() => setDayId(d)}
              className="shrink-0 h-8 px-3 rounded-full text-[13px] font-semibold flex items-center gap-1 whitespace-nowrap"
              style={{
                border: `1px solid ${on ? "var(--neon)" : "var(--color-neutral-700)"}`,
                background: on ? "var(--neon)" : "transparent",
                color: on ? "#0a0a0a" : "var(--color-text)",
              }}
            >
              <Barbell size={12} weight={on ? "bold" : "regular"} />
              {DAY_LABELS[String(d)]}
            </button>
          );
        })}
      </div>

      {week && (
        <button
          onClick={() => handleStartWorkout(week)}
          disabled={starting}
          className="btn-primary w-full h-11 text-sm flex items-center justify-center gap-2 disabled:opacity-40"
        >
          <Barbell size={16} weight="bold" />
          {starting ? "Starting..." : `Start Day ${dayId} workout`}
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
          onConfirm={async (summaries) => {
            await refresh(() => closePowerSplitBlock(blockId, summaries));
            setClosing(false);
            const suggestedMaxes = {
              bench: halfToKg(summaries.find((s) => s.lift === "bench")!.newMaxHalf),
              squat: halfToKg(summaries.find((s) => s.lift === "squat")!.newMaxHalf),
              deadlift: halfToKg(summaries.find((s) => s.lift === "deadlift")!.newMaxHalf),
              ohp: halfToKg(summaries.find((s) => s.lift === "ohp")!.newMaxHalf),
            };
            navigate("/workout/power-split", { state: { prefillMaxes: suggestedMaxes } });
          }}
        />
      )}

      {accessorySettingsOpen && (
        <AccessorySettingsSheet
          block={block}
          exercises={exercises}
          onClose={() => setAccessorySettingsOpen(false)}
          onSave={async (names) => {
            await refresh(() => setPowerSplitHeldAccessories(blockId, names, week?.weekNumber ?? 1));
            setAccessorySettingsOpen(false);
          }}
        />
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
              <span className="flex-1 text-sm font-semibold whitespace-nowrap">{formatKg(g.weightHalf)} kg</span>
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
  onSave: (body: { exerciseName: string; lineId: PsExerciseBlock["lineId"]; setGroup: PsSetGroup["key"]; fromWeek: number; editedWeightHalf: number; scope: "week" | "week-and-following" | "whole-block"; includeDeload?: boolean }) => Promise<void>;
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
          <input
            type="number"
            inputMode="decimal"
            step={0.5}
            value={weightKg}
            onChange={(e) => setWeightKg(Number(e.target.value) || 0)}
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

function CloseSheet({ block, onClose, onConfirm }: { block: PsBlock; onClose: () => void; onConfirm: (summaries: PsLiftSummary[]) => Promise<void> }) {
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

  async function handleConfirm() {
    setSaving(true);
    setErr(null);
    try {
      await onConfirm(summaries);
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
      <input
        type="number"
        inputMode="decimal"
        step={step}
        value={value || ""}
        onChange={(e) => onChange(Number(e.target.value) || 0)}
        className="w-full h-8 px-2 rounded-lg text-[13px] outline-none"
        style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-bg)", color: "var(--color-text)" }}
      />
    </div>
  );
}

// Lets the lifter opt specific accessories out of the "Add week" weight
// increment (e.g. an elbow that doesn't want the curl going up every week) —
// the accessory still appears every week at whatever weight it's already at,
// just never steps further. Only affects extension weeks; weeks 1-4 and the
// deload follow the spec's fixed per-week table regardless.
export function AccessorySettingsSheet({
  block,
  exercises,
  onClose,
  onSave,
}: {
  block: PsBlock;
  exercises: Exercise[];
  onClose: () => void;
  onSave: (heldAccessoryNames: string[]) => Promise<void>;
}) {
  const accessoryNames = useMemo(() => {
    const seen = new Set<string>();
    const names: string[] = [];
    const week1 = block.weeks?.[0];
    if (!week1) return names;
    for (const dayId of [1, 2, 3, 4] as PsDayId[]) {
      for (const ex of week1.days?.[dayId] ?? []) {
        if (ex.lineId === null && !seen.has(ex.exerciseName)) {
          seen.add(ex.exerciseName);
          names.push(ex.exerciseName);
        }
      }
    }
    return names;
  }, [block]);

  const [held, setHeld] = useState<Set<string>>(new Set((block.heldAccessories ?? []).map((h) => h.name)));
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const allHeld = accessoryNames.length > 0 && accessoryNames.every((n) => held.has(n));

  function toggle(name: string) {
    setHeld((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  function toggleAll() {
    setHeld(allHeld ? new Set() : new Set(accessoryNames));
  }

  async function handleSave() {
    setSaving(true);
    setErr(null);
    try {
      await onSave([...held]);
    } catch (e) {
      setErr((e as Error).message);
      setSaving(false);
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end animate-gt-fade" style={{ background: "rgba(0,0,0,.6)" }} onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg mx-auto flex flex-col max-h-[85vh] animate-gt-sheet"
        style={{ background: "var(--color-surface)", borderRadius: "24px 24px 0 0" }}
      >
        <div className="flex flex-col gap-3 p-4 pb-2 shrink-0">
          <div className="w-9 h-1 rounded-full mx-auto mb-1" style={{ background: "var(--color-neutral-700)" }} />
          <div className="flex items-center gap-2">
            <span className="flex-1 text-base font-semibold">Accessory weight settings</span>
            <button onClick={onClose} aria-label="Close" className="w-7 h-7 rounded-full flex items-center justify-center" style={{ color: "var(--color-neutral-500)" }}>
              <X size={14} />
            </button>
          </div>
          <p className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
            Turn this on for any accessory you don't want getting heavier. It freezes at this week's weight from now on (including the rest of this block and any added weeks). Never affects the deload.
          </p>

          <button onClick={toggleAll} className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-left" style={{ background: "var(--color-neutral-900)" }}>
            <span className="flex-1 text-sm font-semibold">{allHeld ? "Release all" : "Hold all"}</span>
            <ToggleSwitch on={allHeld} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 flex flex-col gap-1.5">
          {accessoryNames.map((name) => {
            const isHeld = held.has(name);
            const image = exercises.find((e) => e.name === name);
            return (
              <button
                key={name}
                onClick={() => toggle(name)}
                className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-left"
                style={{ background: "var(--color-neutral-900)" }}
              >
                <span className="w-9 h-9 shrink-0 rounded-full overflow-hidden">
                  <EntityImage name={name} imageUrl={image?.imageUrl} thumbPath={image?.thumbPath} demoImageUrl={image?.demoImageUrl} />
                </span>
                <span className="flex-1 text-sm font-medium">{name}</span>
                <ToggleSwitch on={isHeld} />
              </button>
            );
          })}
        </div>

        {/* Sticky footer — stays visible at the bottom of the sheet
            regardless of scroll position in the list above, instead of
            requiring a scroll-to-bottom to find Save. */}
        <div className="flex flex-col gap-2 p-4 pt-2 shrink-0" style={{ paddingBottom: "max(16px, env(safe-area-inset-bottom))" }}>
          {err && (
            <p className="text-sm" style={{ color: "var(--danger)" }}>
              {err}
            </p>
          )}
          <button onClick={handleSave} disabled={saving} className="btn-primary h-12 text-[15px] disabled:opacity-40">
            {saving ? "Saving..." : "Save"}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

function ToggleSwitch({ on }: { on: boolean }) {
  return (
    <span className="shrink-0 w-10 h-6 rounded-full relative transition-colors" style={{ background: on ? "var(--neon)" : "var(--color-neutral-700)" }}>
      <span className="absolute top-0.5 w-5 h-5 rounded-full bg-white transition-transform" style={{ transform: on ? "translateX(18px)" : "translateX(2px)" }} />
    </span>
  );
}
