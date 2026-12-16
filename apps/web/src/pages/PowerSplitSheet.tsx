import { Fragment, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { ArrowCounterClockwise, ArrowUUpLeft, ArrowUUpRight, Barbell, CalendarBlank, CaretDown, CaretUp, FileText, Info, Minus, PencilSimple, Plus, Sliders, Trash } from "@phosphor-icons/react";
import type { Exercise } from "@gym-tracker/shared";
import { formatKg, halfToKg, rirStatus } from "@gym-tracker/shared";
import { SetTypeSheet, type SetType } from "../components/SetTypeSheet";
import { toDisplayWeight, useUserUnits } from "../lib/units";
import {
  DISPLAY_TOGGLE_KEYS,
  getPersistedDay,
  RIR_COLOR,
  ROLE_BADGE_LABEL,
  ROLE_LEGEND,
  setPersistedWeek,
  SPLIT_ROLE_STYLE,
  SplitRole,
  roleForExercise,
  round1,
  usePersistedToggle,
} from "../lib/powerSplitDisplay";
import { BackButton } from "../components/BackButton";
import { ChartInfoButton } from "../components/ChartInfo";
import { useConfirm } from "../components/ConfirmDialog";
import { DropdownMenu } from "../components/DropdownMenu";
import { Nav } from "../components/Nav";
import { AddExercisePortal, findCompletedSession, PrevWeekReference, usePowerSplitDayEditor } from "../components/PowerSplitDayEditor";
import { PowerSplitReference } from "../components/PowerSplitReference";
import { PowerSplitStatusCard } from "../components/PowerSplitStatusCard";
import { ToggleRow } from "../components/ToggleRow";
import { saveDraft, loadDraft, clearDraft } from "../lib/pageDraft";
import { saveReturnScroll } from "../lib/returnScroll";
import { deletePowerSplitBlock, getExercises, getPowerSplitBlock, listSessions, PsBlock, PsDayId, PsExerciseBlock, PsMaxes, PsPlateSettings, resetPowerSplitWeekOverride, SessionDto } from "../api";
import { useActiveWorkoutBar } from "../lib/useActiveWorkoutBar";

const DAY_LABELS: Record<string, string> = { "1": "Day 1", "2": "Day 2", "3": "Day 3", "4": "Day 4" };

// Equipment words that eat the most horizontal space in a narrow name
// column, swapped for the shorthand any lifter already reads on a gym
// whiteboard — whole-word only, so "Barbell" shortens but "Barbellish"
// (hypothetically) wouldn't.
const NAME_ABBREVIATIONS: [RegExp, string][] = [
  [/\bBarbell\b/gi, "BB"],
  [/\bDumbbells?\b/gi, "DB"],
  [/\bBodyweight\b/gi, "BW"],
  [/\bKettlebell\b/gi, "KB"],
  [/\bMachine\b/gi, "Mach"],
  [/\bSmith Mach\b/gi, "Smith"],
  [/\bCable\b/gi, "Cbl"],
];
function abbreviateExerciseName(name: string): string {
  return NAME_ABBREVIATIONS.reduce((acc, [pattern, short]) => acc.replace(pattern, short), name);
}

// The one visual treatment for an actual math formula on the sheet (dark
// pill, light tabular-nums text) — used for every formula shown anywhere,
// in and out of popups, so a formula always reads the same way.
function FormulaPill({ children }: { children: React.ReactNode }) {
  return (
    <span className="self-start text-[12px] font-semibold px-2.5 py-1 rounded-full tabular-nums" style={{ background: "var(--color-surface)", color: "var(--color-text)" }}>
      {children}
    </span>
  );
}

const REFERENCE_COLLAPSED_KEY = "gym-tracker-power-split-sheet-reference-collapsed";
const DISPLAY_COLLAPSED_KEY = "gym-tracker-power-split-sheet-display-collapsed";

// Full-page, read-only "program sheet" for one Power Split block - laid out
// like a real coaching spreadsheet (training maxes, RPE/formula/%1RM
// reference, a split overview grid, then a per-week table of every set)
// instead of the Block page's stacked cards. Reached from the Block page's
// header button; that page's day-tab + card workflow is unchanged and stays
// the primary log/edit view - this is purely "read the whole program at a
// glance."
export default function PowerSplitSheet() {
  const { id, weekNumber: weekNumberParam } = useParams<{ id: string; weekNumber: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const hasFloatingBar = useActiveWorkoutBar();
  const weekNumber = weekNumberParam ? Number(weekNumberParam) : null;
  // Arriving here from Day view's switcher skips the page's own entrance
  // fade (it starts at opacity 0) — without this, every tap between Day
  // view and Sheet view replays a ~0.4s fade-from-blank that reads as a
  // flash, even though the page itself loads instantly.
  const skipEntrance = !!(location.state as { fromSwitch?: boolean } | null)?.fromSwitch;
  const { weightUnit } = useUserUnits();

  const [block, setBlock] = useState<PsBlock | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Both cards default to collapsed (header + chevron visible, content
  // hidden) so a first-time visit isn't dominated by reference tables and
  // toggles before the actual program sheet — the visible chevron is what
  // signals there's more to expand.
  const [referenceCollapsed, setReferenceCollapsed] = usePersistedToggle(REFERENCE_COLLAPSED_KEY, true);
  const [displayCollapsed, setDisplayCollapsed] = usePersistedToggle(DISPLAY_COLLAPSED_KEY, true);
  const [hideWarmups, setHideWarmups] = usePersistedToggle(DISPLAY_TOGGLE_KEYS.hideWarmups, false);
  const [hideAccessories, setHideAccessories] = usePersistedToggle(DISPLAY_TOGGLE_KEYS.hideAccessories, false);
  const [hideBodybuilding, setHideBodybuilding] = usePersistedToggle(DISPLAY_TOGGLE_KEYS.hideBodybuilding, false);
  const [hideTM, setHideTM] = usePersistedToggle(DISPLAY_TOGGLE_KEYS.hideTM, false);
  const [hideRPE, setHideRPE] = usePersistedToggle(DISPLAY_TOGGLE_KEYS.hideRPE, false);
  const [deleting, setDeleting] = useState(false);
  const { confirm, dialog } = useConfirm();
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!id) return;
    getPowerSplitBlock(id)
      .then(setBlock)
      .catch((e) => setError((e as Error).message));
  }, [id]);

  // Needed for the picture icons in the in-place editor's exercise cards.
  useEffect(() => {
    getExercises().then(setExercises).catch(() => {});
  }, []);

  useEffect(() => {
    if (id && weekNumber != null) setPersistedWeek(id, weekNumber);
  }, [id, weekNumber]);

  // Same completed-day lookup Day view uses, so the status card below the
  // switcher reads identically in both views.
  const [doneDays, setDoneDays] = useState<Set<PsDayId>>(new Set());
  // Kept around for the editor's "last week" reference line — see
  // PowerSplitBlock's identical comment.
  const [sessions, setSessions] = useState<SessionDto[]>([]);
  useEffect(() => {
    if (!block || weekNumber == null) return;
    listSessions()
      .then((sessions) => {
        setSessions(sessions);
        const done = new Set<PsDayId>();
        for (const d of [1, 2, 3, 4] as PsDayId[]) {
          const name = `Day ${d} — Block ${block.blockNumber}, Week ${weekNumber}`;
          if (sessions.some((s) => s.name === name && s.status === "completed")) done.add(d);
        }
        setDoneDays(done);
      })
      .catch(() => {});
  }, [block?.blockNumber, weekNumber]);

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
  if (!block || !week || !id) return null;
  const blockId = id;
  const currentBlock = block;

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

  async function handleResetWeek() {
    const ok = await confirm(`Reset Week ${weekNumber} to the generated numbers? This discards every hand edit on all 4 days.`);
    if (!ok) return;
    setBusy(true);
    try {
      const updated = await resetPowerSplitWeekOverride(blockId, weekNumber as number);
      setBlock(updated);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const isClosed = !!block.closedAt;

  return (
    <div
      className={`min-h-screen px-4 ${hasFloatingBar ? "pb-[184px]" : "pb-28"} max-w-lg mx-auto flex flex-col gap-5${skipEntrance ? "" : " animate-gt-page"}`}
      style={{ background: "var(--color-bg)", color: "var(--color-text)" }}
    >
      <Nav />
      <div className="flex items-center gap-2 pt-3">
        <BackButton variant="plain" to={`/workout/power-split/${id}`} />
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

      {/* ---- Daily view / Sheet view switcher ---- */}
      <div className="flex items-center gap-1 p-1 rounded-full" style={{ background: "var(--color-neutral-900)" }}>
        <button
          onClick={() => navigate(`/workout/power-split/${id}/week/${weekNumber}`, { state: { fromSwitch: true } })}
          className="flex-1 h-8 rounded-full text-[13px] font-semibold flex items-center justify-center gap-1.5"
          style={{ color: "var(--color-neutral-400)" }}
        >
          <Barbell size={14} weight="bold" />
          Daily view
        </button>
        <button
          className="flex-1 h-8 rounded-full text-[13px] font-semibold flex items-center justify-center gap-1.5"
          style={{ background: "var(--neon)", color: "#0a0a0a" }}
        >
          <FileText size={14} weight="bold" />
          Weekly sheet view
        </button>
      </div>

      {!isClosed && Object.keys(currentBlock.weekOverrides).some((k) => k.startsWith(`${weekNumber}-`)) && (
        <button
          onClick={handleResetWeek}
          disabled={busy}
          className="self-start text-xs font-semibold flex items-center gap-1 disabled:opacity-30"
          style={{ color: "var(--color-neutral-500)" }}
        >
          <ArrowCounterClockwise size={12} />
          Reset Week {weekNumber} to generated
        </button>
      )}

      {!isClosed && weekNumber != null && id && (
        <PowerSplitStatusCard
          weekNumber={weekNumber}
          totalWeeks={block.weeks.length}
          isDeload={weekNumber === block.weeks[block.weeks.length - 1].weekNumber}
          dayId={getPersistedDay(id) ?? 1}
          doneDays={doneDays}
        />
      )}

      {/* ---- Reference ---- */}
      <PowerSplitReference
        maxes={block.maxes}
        weightUnit={weightUnit}
        days={week.days}
        collapsed={referenceCollapsed}
        onToggleCollapsed={() => setReferenceCollapsed((c) => !c)}
        skipEntrance={skipEntrance}
      />

      {/* ---- View controls ---- */}
      <div className={`rounded-2xl p-3.5 flex flex-col${skipEntrance ? "" : " animate-gt-rise"}`} style={{ background: "var(--color-neutral-900)", animationDelay: "0.04s", gap: displayCollapsed ? 0 : "0.5rem" }}>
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

      {/* ---- Per-day spreadsheet tables for the selected week ---- */}
      <div key={weekNumber} className={`flex flex-col gap-5${skipEntrance ? "" : " animate-gt-rise"}`} style={{ animationDelay: "0.13s" }}>
        {([1, 2, 3, 4] as PsDayId[]).map((dayId) => (
          <DayTable
            key={dayId}
            blockId={blockId}
            weekNumber={weekNumber as number}
            dayId={dayId}
            exercises={week.days[dayId]}
            exerciseImages={exercises}
            maxes={currentBlock.maxes}
            plates={currentBlock.plates}
            locked={isClosed || week.locked}
            unit={weightUnit}
            hideWarmups={hideWarmups}
            hideAccessories={hideAccessories}
            hideBodybuilding={hideBodybuilding}
            hideTM={hideTM}
            hideRPE={hideRPE}
            onBlockUpdate={setBlock}
            confirm={confirm}
            prevWeekExercises={weekNumber != null ? block.weeks.find((w) => w.weekNumber === weekNumber - 1)?.days[dayId] : undefined}
            prevSession={weekNumber != null ? findCompletedSession(sessions, currentBlock.blockNumber, weekNumber - 1, dayId) : undefined}
          />
        ))}
      </div>
      {dialog}
    </div>
  );
}


interface SheetSubRow {
  key: string;
  sets: number;
  reps: string;
  weightDisplay: number;
  pct: number | null;
  rir: { prescribed: number; estimated: number | null } | null;
  isWarmup: boolean;
}
interface SheetExerciseGroup {
  key: string;
  exerciseName: string;
  note?: string;
  role: SplitRole;
  rows: SheetSubRow[];
}

function buildGroups(exercises: PsExerciseBlock[], unit: "kg" | "lbs"): SheetExerciseGroup[] {
  return exercises.map((ex, i) => ({
    key: `${ex.exerciseName}-${ex.lineId}-${i}`,
    exerciseName: abbreviateExerciseName(ex.exerciseName),
    note: ex.note,
    role: roleForExercise(ex),
    rows: ex.groups.map((g, gi) => ({
      // Index, not just g.key — several fixed-weight warm-up/ramp sets on
      // one exercise can share a key (e.g. multiple "work"-keyed warm-ups),
      // and duplicate React keys within a list make reconciliation
      // unreliable across re-renders (rows piling up instead of replacing).
      key: `${ex.exerciseName}-${ex.lineId}-${g.key}-${gi}`,
      sets: g.sets,
      reps: `${g.reps}${g.repRangeMax ? `-${g.repRangeMax}` : ""}${g.isAmrap ? "+" : ""}`,
      weightDisplay: toDisplayWeight(Number(formatKg(g.weightHalf)), unit),
      pct: g.actualPercent ?? g.targetPercent,
      rir: g.prescribedRir != null ? { prescribed: g.prescribedRir, estimated: g.estimatedRir } : null,
      isWarmup: !!g.isWarmup,
    })),
  }));
}

function DayTable({
  blockId,
  weekNumber,
  dayId,
  exercises,
  exerciseImages,
  maxes,
  plates,
  locked,
  unit,
  hideWarmups,
  hideAccessories,
  hideBodybuilding,
  hideTM,
  hideRPE,
  onBlockUpdate,
  confirm,
  prevWeekExercises,
  prevSession,
}: {
  blockId: string;
  weekNumber: number;
  dayId: PsDayId;
  exercises: PsExerciseBlock[];
  exerciseImages: Exercise[];
  maxes: PsMaxes;
  plates: PsPlateSettings;
  locked: boolean;
  unit: "kg" | "lbs";
  hideWarmups: boolean;
  hideAccessories: boolean;
  hideBodybuilding: boolean;
  hideTM: boolean;
  hideRPE: boolean;
  onBlockUpdate: (updated: PsBlock) => void;
  confirm: (message: string) => Promise<boolean>;
  prevWeekExercises?: PsExerciseBlock[];
  prevSession?: SessionDto;
}) {
  const navigate = useNavigate();
  const validNames = useMemo(() => new Set(exerciseImages.map((e) => e.name)), [exerciseImages]);
  const editor = usePowerSplitDayEditor({ blockId, weekNumber, dayId, maxes, plates, onSaved: onBlockUpdate, confirm, validNames });
  const [typeSheetFor, setTypeSheetFor] = useState<{ exIndex: number; groupIndex: number } | null>(null);
  // Picking/replacing which library exercise a row is, via the same
  // searchable, image-backed library browser Day view's "Add exercise"
  // uses — a hand-typed name field isn't enough on its own, per feedback.
  // Restored across "View in library" (a real route change that unmounts
  // this whole table) the same way the editor's own draft is, in
  // PowerSplitDayEditor.tsx — otherwise the replace sheet just silently
  // closes and doesn't reopen when the user comes back.
  const replaceExIndexKey = `power-split-replace:${blockId}:${weekNumber}:${dayId}`;
  const [replaceExIndex, setReplaceExIndexState] = useState<number | null>(() => loadDraft<number>(replaceExIndexKey));
  function setReplaceExIndex(index: number | null) {
    setReplaceExIndexState(index);
    if (index == null) clearDraft(replaceExIndexKey);
    else saveDraft(replaceExIndexKey, index);
  }
  const groups = useMemo(() => {
    const all = buildGroups(exercises, unit);
    return all
      .filter((g) => !(hideAccessories && g.role === "Accessory"))
      .filter((g) => !(hideBodybuilding && g.role === "Bodybuilding"))
      .map((g) => ({ ...g, rows: hideWarmups ? g.rows.filter((r) => !r.isWarmup) : g.rows }))
      .filter((g) => g.rows.length > 0);
  }, [exercises, unit, hideWarmups, hideAccessories, hideBodybuilding]);
  // Collapsed defaults to false (expanded) — persisted per day id, shared
  // across every block/week since the key doesn't include either, matching
  // how a lifter thinks of "Day 2" as the same slot block over block.
  const [collapsed, setCollapsed] = usePersistedToggle(`gym-tracker-power-split-sheet-day-${dayId}-collapsed`, false);
  if (groups.length === 0 && !editor.editing) return null;

  return (
    <div className="flex flex-col gap-1.5">
      <button onClick={() => setCollapsed((c) => !c)} className="flex items-center gap-1.5 px-0.5">
        <CalendarBlank size={14} weight="bold" color="var(--color-accent)" />
        <span className="text-sm font-semibold" style={{ color: "var(--color-accent)" }}>
          {DAY_LABELS[String(dayId)]}
        </span>
        <span onClick={(e) => e.stopPropagation()}>
          <ChartInfoButton
            title="Table columns"
            description={`What Sets, Reps, Wt, %TM and RPE mean for each row, in ${unit}.`}
            extra={
              <div className="flex flex-col gap-2 mt-1">
                <FormulaPill>%TM = weight ÷ max × 100</FormulaPill>
                <FormulaPill>RPE = 10 − RIR</FormulaPill>
                <span className="text-[12px] leading-snug" style={{ color: "var(--color-neutral-300)" }}>
                  %TM has no training max to measure against for accessory/bodybuilding work, shown as a dash. The number in parentheses after RPE is an{" "}
                  <span className="font-semibold" style={{ color: "var(--color-accent)" }}>estimated</span> RPE, recalculated from how far the actual, plate-rounded weight sits from your max.
                </span>
                <div className="flex items-center gap-2.5 flex-wrap">
                  {ROLE_LEGEND.map((r) => (
                    <span key={r.role} className="flex items-center gap-1 text-[9px]" style={{ color: "var(--color-neutral-400)" }}>
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ background: SPLIT_ROLE_STYLE[r.role].background }} />
                      {r.label}
                    </span>
                  ))}
                </div>
              </div>
            }
          />
        </span>
        {!locked && (
          <span onClick={(e) => e.stopPropagation()} className="ml-auto flex items-center gap-1.5">
            {editor.editing ? (
              <>
                <button onClick={editor.undo} disabled={!editor.canUndo} aria-label="Undo last edit" className="w-6 h-6 rounded-full flex items-center justify-center disabled:opacity-25" style={{ color: "var(--color-neutral-400)" }}>
                  <ArrowUUpLeft size={13} />
                </button>
                <button onClick={editor.redo} disabled={!editor.canRedo} aria-label="Redo edit" className="w-6 h-6 rounded-full flex items-center justify-center disabled:opacity-25" style={{ color: "var(--color-neutral-400)" }}>
                  <ArrowUUpRight size={13} />
                </button>
                <button onClick={editor.cancel} disabled={editor.saving} className="h-6 px-2 rounded-full text-[11px] font-semibold disabled:opacity-30" style={{ color: "var(--color-neutral-400)" }}>
                  Cancel
                </button>
                <button onClick={editor.save} disabled={editor.saving} className="h-6 px-2.5 rounded-full text-[11px] font-semibold disabled:opacity-40" style={{ background: "var(--neon)", color: "#0a0a0a" }}>
                  {editor.saving ? "Saving..." : "Save"}
                </button>
              </>
            ) : (
              <button onClick={() => editor.enter(exercises)} aria-label="Edit this day's numbers" className="h-6 px-2 rounded-full flex items-center gap-1 text-[11px] font-semibold" style={{ color: "var(--color-accent)" }}>
                <PencilSimple size={12} weight="bold" />
                Edit
              </button>
            )}
          </span>
        )}
        {!editor.editing && (
          <CaretDown
            size={14}
            weight="bold"
            color="var(--color-neutral-500)"
            className={locked ? "ml-auto mr-1" : "mr-1"}
            style={{ transform: collapsed ? "rotate(0deg)" : "rotate(180deg)", transition: "transform 0.25s ease" }}
          />
        )}
      </button>

      {editor.editing && editor.draft && (
        <div className="flex flex-col gap-1.5">
          <div className="overflow-x-auto rounded-2xl" style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-neutral-900)" }}>
            <table className="text-[11px] w-full" style={{ borderCollapse: "collapse", minWidth: 480 }}>
              <thead>
                <tr style={{ background: "var(--color-neutral-800)" }}>
                  <th className="text-center font-semibold px-1 py-1.5 text-[12px]" style={{ width: 34 }}>Type</th>
                  <th className="text-center font-semibold px-1 py-1.5 text-[12px]">Sets</th>
                  <th className="text-center font-semibold px-1 py-1.5 text-[12px]">Reps</th>
                  <th className="text-center font-semibold px-1 py-1.5 text-[12px]">Wt (kg)</th>
                  <th className="text-center font-semibold px-1 py-1.5 text-[12px]">%TM</th>
                  <th style={{ width: 28 }} />
                </tr>
              </thead>
              <tbody>
                {editor.draft.map((ex, exIndex, draft) => (
                  <Fragment key={exIndex}>
                    <tr style={{ borderTop: exIndex === 0 ? "none" : "2px solid var(--color-neutral-700)" }}>
                      <td className="px-1.5 py-1.5" colSpan={5}>
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => setReplaceExIndex(exIndex)}
                            className="flex-1 min-w-0 h-7 px-1.5 rounded text-[11px] text-left truncate"
                            style={{
                              border: "1px solid var(--color-neutral-800)",
                              background: "var(--color-bg)",
                              color: ex.exerciseName ? "var(--color-text)" : "var(--color-neutral-500)",
                            }}
                          >
                            {ex.exerciseName || "Tap to pick an exercise"}
                          </button>
                          {(() => {
                            const image = exerciseImages.find((e) => e.name === ex.exerciseName);
                            if (!image) return null;
                            return (
                              <button
                                onClick={() => {
                                  saveReturnScroll();
                                  navigate(`/exercise/${image.id}`);
                                }}
                                aria-label="View in library"
                                title="View in library"
                                className="w-7 h-7 rounded-full flex items-center justify-center shrink-0"
                                style={{ color: "var(--color-neutral-500)" }}
                              >
                                <Info size={14} />
                              </button>
                            );
                          })()}
                          <select
                            value={roleForExercise(ex) === "Top" || roleForExercise(ex) === "PracticeBench" ? "Main" : roleForExercise(ex)}
                            onChange={(e) => editor.updateExercise(exIndex, { displayRole: e.target.value as "Main" | "Accessory" | "Bodybuilding" })}
                            className="h-7 px-1 rounded text-[10px] font-semibold shrink-0 outline-none"
                            style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-bg)", color: "var(--color-text)" }}
                          >
                            <option value="Main">Main</option>
                            <option value="Accessory">Access.</option>
                            <option value="Bodybuilding">BB</option>
                          </select>
                        </div>
                      </td>
                      <td className="text-center">
                        <div className="flex flex-col items-center">
                          {exIndex > 0 && (
                            <button onClick={() => editor.moveExercise(exIndex, "up")} aria-label="Move exercise up" className="w-6 h-5 flex items-center justify-center" style={{ color: "var(--color-neutral-500)" }}>
                              <CaretUp size={10} weight="bold" />
                            </button>
                          )}
                          {exIndex < draft.length - 1 && (
                            <button onClick={() => editor.moveExercise(exIndex, "down")} aria-label="Move exercise down" className="w-6 h-5 flex items-center justify-center" style={{ color: "var(--color-neutral-500)" }}>
                              <CaretDown size={10} weight="bold" />
                            </button>
                          )}
                          <button onClick={() => editor.removeExercise(exIndex)} aria-label="Remove exercise" className="w-6 h-6 rounded-full flex items-center justify-center" style={{ color: "var(--color-neutral-500)" }}>
                            <Trash size={11} />
                          </button>
                        </div>
                      </td>
                    </tr>
                    <tr>
                      <td colSpan={6} className="px-1.5 pb-1.5">
                        <div className="flex flex-col gap-1">
                          <PrevWeekReference
                            exerciseName={ex.exerciseName}
                            exerciseId={exerciseImages.find((e) => e.name === ex.exerciseName)?.id}
                            prevWeekExercises={prevWeekExercises}
                            prevSession={prevSession}
                          />
                          <input
                            value={ex.note ?? ""}
                            onChange={(e) => editor.updateExercise(exIndex, { note: e.target.value })}
                            placeholder="Note for this exercise this week (optional)"
                            className="h-7 px-1.5 rounded text-[11px] outline-none"
                            style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-bg)", color: "var(--color-text)" }}
                          />
                        </div>
                      </td>
                    </tr>
                    <tr style={{ background: "var(--color-neutral-900)" }}>
                      <td className="text-center font-semibold px-1 py-1 text-[9px]" style={{ color: "var(--color-neutral-500)" }}>
                        Type
                      </td>
                      <td className="text-center font-semibold px-1 py-1 text-[9px]" style={{ color: "var(--color-neutral-500)" }}>
                        Sets
                      </td>
                      <td className="text-center font-semibold px-1 py-1 text-[9px]" style={{ color: "var(--color-neutral-500)" }}>
                        Reps
                      </td>
                      <td className="text-center font-semibold px-1 py-1 text-[9px]" style={{ color: "var(--color-neutral-500)" }}>
                        Wt (kg)
                      </td>
                      <td className="text-center font-semibold px-1 py-1 text-[9px]" style={{ color: "var(--color-neutral-500)" }}>
                        %TM
                      </td>
                      <td />
                    </tr>
                    {ex.groups.map((g, groupIndex) => (
                      <tr key={groupIndex} style={{ borderTop: "1px dashed var(--color-neutral-800)" }}>
                        <td className="px-1 py-1 text-center">
                          <button
                            onClick={() => setTypeSheetFor({ exIndex, groupIndex })}
                            aria-label="Choose set type"
                            className="w-full h-7 rounded flex items-center justify-center gap-0.5 text-[11px] font-bold"
                            style={{
                              border: "1px solid var(--color-neutral-800)",
                              background: "var(--color-bg)",
                              color: g.isWarmup ? "var(--color-accent)" : g.isDropset ? "var(--danger)" : g.isAmrap ? "var(--color-accent)" : "var(--color-neutral-400)",
                            }}
                          >
                            {g.isWarmup ? "W" : g.isDropset ? "D" : g.isAmrap ? "A" : "—"}
                          </button>
                        </td>
                        <td className="px-1 py-1 text-center">
                          <input
                            type="number"
                            inputMode="numeric"
                            value={g.sets}
                            onChange={(e) => editor.updateGroup(exIndex, groupIndex, { sets: Math.max(1, Number(e.target.value) || 1) })}
                            className="w-10 h-7 px-1 rounded text-[11px] text-center outline-none"
                            style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-bg)", color: "var(--color-text)" }}
                          />
                        </td>
                        <td className="px-1 py-1">
                          <div className="flex items-center gap-0.5 justify-center">
                            <button
                              onClick={() => editor.updateGroup(exIndex, groupIndex, { reps: Math.max(1, g.reps - 1) })}
                              aria-label="Fewer reps"
                              className="w-5 h-7 rounded flex items-center justify-center shrink-0"
                              style={{ background: "var(--color-neutral-800)" }}
                            >
                              <Minus size={9} />
                            </button>
                            <input
                              type="number"
                              inputMode="numeric"
                              value={g.reps}
                              onChange={(e) => editor.updateGroup(exIndex, groupIndex, { reps: Math.max(1, Number(e.target.value) || 1) })}
                              className="w-8 h-7 px-0.5 rounded text-[11px] text-center outline-none"
                              style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-bg)", color: "var(--color-text)" }}
                            />
                            <button
                              onClick={() => editor.updateGroup(exIndex, groupIndex, { reps: g.reps + 1 })}
                              aria-label="More reps"
                              className="w-5 h-7 rounded flex items-center justify-center shrink-0"
                              style={{ background: "var(--color-neutral-800)" }}
                            >
                              <Plus size={9} />
                            </button>
                          </div>
                        </td>
                        <td className="px-1 py-1">
                          <div className="flex items-center gap-0.5 justify-center">
                            <button
                              onClick={() => editor.setGroupWeightKg(exIndex, groupIndex, ex, Math.max(0, halfToKg(g.weightHalf) - 1.25))}
                              aria-label="Decrease weight by 1.25kg"
                              className="w-5 h-7 rounded flex items-center justify-center shrink-0"
                              style={{ background: "var(--color-neutral-800)" }}
                            >
                              <Minus size={9} />
                            </button>
                            <input
                              type="number"
                              inputMode="decimal"
                              step={0.5}
                              value={halfToKg(g.weightHalf)}
                              onChange={(e) => editor.setGroupWeightKg(exIndex, groupIndex, ex, Number(e.target.value) || 0)}
                              className="w-11 h-7 px-0.5 rounded text-[11px] text-center outline-none"
                              style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-bg)", color: "var(--color-text)" }}
                            />
                            <button
                              onClick={() => editor.setGroupWeightKg(exIndex, groupIndex, ex, halfToKg(g.weightHalf) + 1.25)}
                              aria-label="Increase weight by 1.25kg"
                              className="w-5 h-7 rounded flex items-center justify-center shrink-0"
                              style={{ background: "var(--color-neutral-800)" }}
                            >
                              <Plus size={9} />
                            </button>
                          </div>
                        </td>
                        <td className="px-1 py-1 text-center">
                          {ex.liftId != null ? (
                            <input
                              type="number"
                              inputMode="numeric"
                              value={g.targetPercent ?? ""}
                              onChange={(e) => {
                                const pct = Number(e.target.value);
                                if (Number.isFinite(pct)) editor.setGroupPercent(exIndex, groupIndex, ex, pct);
                              }}
                              className="w-10 h-7 px-1 rounded text-[11px] text-center outline-none"
                              style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-bg)", color: "var(--color-text)" }}
                            />
                          ) : (
                            <span className="block text-center" style={{ color: "var(--color-neutral-600)" }}>
                              —
                            </span>
                          )}
                        </td>
                        <td className="text-center">
                          {ex.groups.length > 1 && (
                            <button onClick={() => editor.removeGroup(exIndex, groupIndex)} aria-label="Remove set" className="w-6 h-6 rounded-full flex items-center justify-center" style={{ color: "var(--color-neutral-500)" }}>
                              <Trash size={10} />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                    <tr>
                      <td colSpan={6} className="px-1.5 py-1">
                        <button onClick={() => editor.addGroup(exIndex)} className="text-[10px] font-semibold" style={{ color: "var(--color-accent)" }}>
                          + Add set
                        </button>
                      </td>
                    </tr>
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
          <button
            onClick={() => editor.setAddingExercise(true)}
            className="h-9 rounded-xl flex items-center justify-center gap-1.5 text-xs font-semibold"
            style={{ border: "1.5px dashed var(--color-neutral-700)", color: "var(--color-neutral-400)" }}
          >
            <Plus size={13} weight="bold" />
            Add exercise row
          </button>
          <AddExercisePortal open={editor.addingExercise} onAdd={editor.handleAddExercise} onCancel={() => editor.setAddingExercise(false)} />
          <AddExercisePortal
            open={replaceExIndex != null}
            onAdd={(picked) => {
              const ex = picked[0];
              if (ex && replaceExIndex != null) editor.updateExercise(replaceExIndex, { exerciseName: ex.name });
              setReplaceExIndex(null);
            }}
            onCancel={() => setReplaceExIndex(null)}
          />
          {editor.error && (
            <p className="text-sm" style={{ color: "var(--danger)" }}>
              {editor.error}
            </p>
          )}
          {typeSheetFor && (
            <SetTypeSheet
              onClose={() => setTypeSheetFor(null)}
              onSelect={(type: SetType) => {
                editor.updateGroup(typeSheetFor.exIndex, typeSheetFor.groupIndex, {
                  isWarmup: type === "warmup",
                  isDropset: type === "dropset",
                  isAmrap: type === "amrap",
                });
                setTypeSheetFor(null);
              }}
              onRemove={() => {
                editor.removeGroup(typeSheetFor.exIndex, typeSheetFor.groupIndex);
                setTypeSheetFor(null);
              }}
            />
          )}
        </div>
      )}

      {!editor.editing && (
      <div
        style={{
          display: "grid",
          gridTemplateRows: collapsed ? "0fr" : "1fr",
          transition: "grid-template-rows 0.3s cubic-bezier(0.2, 0.8, 0.2, 1)",
          overflow: "hidden",
        }}
      >
      <div className="overflow-x-auto rounded-2xl" style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-neutral-900)", minHeight: 0 }}>
        {/* Keyed on the filters: rowSpan'd exercise cells span a variable
            number of rows depending on which are hidden, and patching that
            in place (rather than a clean remount) leaves stale rowSpan
            geometry behind in the browser's table layout, producing
            overlapping/ghosted rows. */}
        <table key={`${hideWarmups}-${hideAccessories}-${hideBodybuilding}-${hideTM}-${hideRPE}`} className="text-[11px]" style={{ borderCollapse: "collapse", minWidth: 400 }}>
          <thead>
            <tr style={{ background: "var(--color-neutral-800)" }}>
              <th className="sticky left-0 text-left font-semibold px-1.5 py-1.5" style={{ background: "var(--color-neutral-800)", minWidth: 64, maxWidth: 64 }}>
                Exercise
              </th>
              <th className="text-center font-semibold px-1 py-1.5 text-[12px]">Sets</th>
              <th className="text-center font-semibold px-1 py-1.5 text-[12px]">Reps</th>
              <th className="text-center font-semibold px-1 py-1.5 text-[12px]">Wt ({unit})</th>
              {!hideTM && <th className="text-center font-semibold px-1 py-1.5 text-[12px]">%TM</th>}
              {!hideRPE && <th className="text-center font-semibold px-1 py-1.5 text-[12px]">RPE</th>}
            </tr>
          </thead>
          <tbody>
            {groups.map((group, groupIndex) => {
              const style = SPLIT_ROLE_STYLE[group.role];
              const nameBg = `color-mix(in oklab, ${style.background} 20%, var(--color-neutral-900))`;
              return (
                <Fragment key={group.key}>
                  {group.rows.map((row, rowIndex) => {
                    const status = row.rir?.estimated != null ? rirStatus(row.rir.estimated) : null;
                    // A visibly thicker line only between two different
                    // exercises, not between one exercise's own set-group
                    // rows, so the table reads as grouped blocks instead of
                    // one undifferentiated stream of rows.
                    const borderTop = rowIndex === 0 ? (groupIndex === 0 ? "none" : "2px solid var(--color-neutral-700)") : "1px dashed var(--color-neutral-800)";
                    return (
                      <tr key={row.key} style={{ borderTop }}>
                        {rowIndex === 0 && (
                          <td
                            rowSpan={group.rows.length}
                            className="sticky left-0 px-1.5 py-1.5 align-top"
                            style={{ background: nameBg, borderLeft: `3px solid ${style.background}`, width: 64, maxWidth: 64 }}
                          >
                            <span className="text-[10px] font-medium leading-[1.2] block break-words">{group.exerciseName}</span>
                            {group.note && (
                              <span className="text-[8.5px] block leading-tight" style={{ color: "var(--color-neutral-500)" }}>
                                ({group.note})
                              </span>
                            )}
                            <span className="text-[8px] font-semibold uppercase tracking-wide block mt-0.5" style={{ color: style.background }}>
                              {ROLE_BADGE_LABEL[group.role]}
                            </span>
                          </td>
                        )}
                        <td className="text-center px-1 py-1.5 text-[14px] font-bold tabular-nums" style={row.isWarmup ? { color: "var(--color-accent)" } : undefined}>
                          {row.isWarmup ? "W" : row.sets}
                        </td>
                        <td className="text-center px-1 py-1.5 text-[14px] font-bold tabular-nums">{row.reps}</td>
                        <td className="text-center px-1 py-1.5 text-[14px] font-bold tabular-nums">{row.weightDisplay}</td>
                        {!hideTM && (
                          <td className="text-center px-1 py-1.5 text-[13px] font-semibold tabular-nums" style={{ color: "var(--color-neutral-400)" }}>
                            {row.pct != null ? `${Math.round(row.pct)}%` : "—"}
                          </td>
                        )}
                        {!hideRPE && (
                          <td className="text-center px-1 py-1.5 text-[14px] font-bold tabular-nums" style={{ color: status ? RIR_COLOR[status] : "var(--color-neutral-500)" }}>
                            {row.rir
                              ? `${round1(10 - row.rir.prescribed)}${row.rir.estimated != null ? ` (${round1(10 - row.rir.estimated)})` : ""}`
                              : "—"}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      </div>
      )}
    </div>
  );
}
