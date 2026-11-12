import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CaretDown, CaretRight, Check, PencilSimple, X } from "@phosphor-icons/react";
import type { Exercise } from "@gym-tracker/shared";
import { BackButton } from "../components/BackButton";
import { EntityImage } from "../components/EntityImage";
import { Nav } from "../components/Nav";
import { getExercises } from "../api";
import {
  BbExerciseHealth,
  BbHealthStatus,
  BbSetCompliance,
  BbTopSetPoint,
  computeBodybuildingHealth,
} from "../lib/bodybuildingHealth";
import { formatSeconds } from "../lib/sets";
import { getMuscleCoverExercise } from "../lib/muscleCover";
import { useActiveWorkoutBar } from "../lib/useActiveWorkoutBar";
import { useBodybuildingPlan } from "../lib/useBodybuildingPlan";
import { consumeReturnScroll, saveReturnScroll } from "../lib/returnScroll";
import { safeSetItem } from "../lib/safeStorage";
import { toDisplayWeight, useUserUnits } from "../lib/units";

const STATUS_META: Record<BbHealthStatus, { label: string; color: string }> = {
  green: { label: "On track", color: "var(--neon)" },
  yellow: { label: "Falling behind", color: "#e8b339" },
  red: { label: "Struggling", color: "var(--danger)" },
  unknown: { label: "Not started", color: "var(--color-neutral-500)" },
};

// Same split as Power Split's Bodybuilding accessory section — everything
// that isn't one of these counts as upper body.
const LOWER_BODY_MUSCLES = new Set(["quads", "hamstrings", "glutes", "calves"]);

function titleCase(s: string) {
  return s.length === 0 ? s : s[0].toUpperCase() + s.slice(1);
}

interface MuscleGroup {
  muscle: string;
  items: BbExerciseHealth[];
  cover: Exercise | undefined;
}

function aggregateMuscleStatus(items: BbExerciseHealth[]): { status: BbHealthStatus; pct: number | null } {
  const logged = items.filter((i) => i.completionRate != null);
  if (logged.length === 0) return { status: "unknown", pct: null };
  const avg = logged.reduce((sum, i) => sum + (i.completionRate as number), 0) / logged.length;
  const status: BbHealthStatus = avg >= 0.9 ? "green" : avg >= 0.6 ? "yellow" : "red";
  return { status, pct: Math.round(avg * 100) };
}

// Coach-facing completion snapshot for a Bodybuilding plan — same design as
// Power Split's Block Health (Upper Body/Lower Body accordions, per-exercise
// trend graph, set-by-set drill-down), just against a flat template instead
// of %TM-periodized weeks. See lib/bodybuildingHealth.ts for the compliance
// math this reads.
export default function BodybuildingHealthPage() {
  const navigate = useNavigate();
  const hasFloatingBar = useActiveWorkoutBar();
  const { weightUnit } = useUserUnits();
  const { program, sessions, loading, error, forUserId, forUserName } = useBodybuildingPlan();
  const [exercises, setExercises] = useState<Exercise[]>([]);
  useEffect(() => {
    getExercises().then(setExercises).catch(() => {});
  }, []);

  // Which muscle/exercise is expanded survives a round trip to a set's
  // session and back — that navigation fully remounts this page (a real
  // route change), which would otherwise silently re-collapse whatever was
  // open. Keyed by program id so a different client's plan doesn't restore
  // the wrong exercise expanded. Same pattern as PowerSplitHealth.
  const storageKey = program ? `gym-tracker-bb-health-${program.id}` : null;
  const [expandedMuscle, setExpandedMuscle] = useState<string | null>(null);
  const [selectedExercise, setSelectedExercise] = useState<string | null>(null);
  const restoredExpandedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!storageKey || restoredExpandedRef.current === storageKey) return;
    restoredExpandedRef.current = storageKey;
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const saved = JSON.parse(raw) as { muscle: string | null; exercise: string | null };
        setExpandedMuscle(saved.muscle);
        setSelectedExercise(saved.exercise);
      }
    } catch {
      // ignore — just won't restore
    }
  }, [storageKey]);
  useEffect(() => {
    if (!storageKey) return;
    safeSetItem(storageKey, JSON.stringify({ muscle: expandedMuscle, exercise: selectedExercise }));
  }, [storageKey, expandedMuscle, selectedExercise]);

  const qs = forUserId ? `?forUserId=${forUserId}` : "";
  const health = useMemo(() => (program ? computeBodybuildingHealth(program, sessions) : []), [program, sessions]);
  const anyStruggling = health.some((h) => h.status === "red");
  const images = useMemo(() => new Map(exercises.map((e) => [e.id, e])), [exercises]);

  // Scroll position restore on return from a set's session — a single rAF
  // isn't reliable here since the accordion's real height (especially an
  // already-expanded one, restored above) only settles once `health`
  // finishes computing after program/sessions load, which happens after the
  // first paint. Retries over ~400ms to catch that late growth instead of
  // landing short partway down the page — see feedback_scroll_restore_race.
  const scrollRestoredRef = useRef(false);
  useEffect(() => {
    if (scrollRestoredRef.current || health.length === 0) return;
    scrollRestoredRef.current = true;
    const y = consumeReturnScroll();
    if (!y) return;
    const scrollToTarget = () => window.scrollTo(0, y);
    requestAnimationFrame(() => requestAnimationFrame(scrollToTarget));
    const t1 = window.setTimeout(scrollToTarget, 150);
    const t2 = window.setTimeout(scrollToTarget, 400);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [health]);

  const rows = useMemo(() => {
    if (exercises.length === 0) return null;
    const muscleByExerciseId = new Map(exercises.map((e) => [e.id, e.muscleGroups?.[0] ?? "other"]));
    const byMuscle = new Map<string, BbExerciseHealth[]>();
    for (const h of health) {
      const muscle = muscleByExerciseId.get(h.exerciseId) ?? "other";
      if (!byMuscle.has(muscle)) byMuscle.set(muscle, []);
      byMuscle.get(muscle)!.push(h);
    }
    const byLoggedThenName = (a: BbExerciseHealth, b: BbExerciseHealth) => {
      if ((a.totalSets > 0) !== (b.totalSets > 0)) return a.totalSets > 0 ? -1 : 1;
      return a.exerciseName.localeCompare(b.exerciseName);
    };
    const toGroup = (muscle: string): MuscleGroup => ({
      muscle,
      items: byMuscle.get(muscle)!.slice().sort(byLoggedThenName),
      cover: getMuscleCoverExercise(muscle, exercises),
    });
    const muscles = Array.from(byMuscle.keys()).sort((a, b) => {
      const aLogged = byMuscle.get(a)!.some((h) => h.totalSets > 0);
      const bLogged = byMuscle.get(b)!.some((h) => h.totalSets > 0);
      if (aLogged !== bLogged) return aLogged ? -1 : 1;
      return a.localeCompare(b);
    });
    return {
      upper: muscles.filter((m) => !LOWER_BODY_MUSCLES.has(m)).map(toGroup),
      lower: muscles.filter((m) => LOWER_BODY_MUSCLES.has(m)).map(toGroup),
    };
  }, [health, exercises]);

  function adjustInSplit(exerciseId: string) {
    if (!forUserId || !program) return;
    navigate(`/routines/${program.id}/edit?forUserId=${forUserId}`, { state: { forUserName, focusExerciseId: exerciseId } });
  }

  return (
    <div
      className={`min-h-screen px-4 ${hasFloatingBar ? "pb-[184px]" : "pb-28"} max-w-lg mx-auto flex flex-col gap-4 animate-gt-page`}
      style={{ background: "var(--color-bg)", color: "var(--color-text)" }}
    >
      <Nav />
      <div className="flex items-center gap-2 pt-3">
        <BackButton variant="plain" to={program?.blockWeeks != null ? `/workout/bodybuilding/weeks${qs}` : `/workout/bodybuilding${qs}`} />
        <div className="flex-1 flex flex-col min-w-0">
          <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: "var(--color-accent)" }}>
            Bodybuilding
          </span>
          <span className="text-xl font-semibold truncate" style={{ fontFamily: "var(--font-display)" }}>
            Block Health
          </span>
        </div>
      </div>

      {forUserName && (
        <div className="rounded-xl px-3 py-2 text-xs font-semibold" style={{ background: "var(--color-neutral-900)", color: "var(--color-neutral-400)" }}>
          Viewing {forUserName}'s plan — read-only
        </div>
      )}

      {error && (
        <p className="text-sm" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      {loading ? (
        <p className="text-sm" style={{ color: "var(--color-neutral-500)" }}>
          Loading…
        </p>
      ) : !program ? (
        <p className="text-sm" style={{ color: "var(--color-neutral-500)" }}>
          No plan assigned.
        </p>
      ) : health.length === 0 ? (
        <p className="text-sm" style={{ color: "var(--color-neutral-500)" }}>
          Nothing to show yet.
        </p>
      ) : (
        <>
          {anyStruggling && (
            <div className="rounded-xl px-3.5 py-2.5 text-xs font-semibold" style={{ background: "color-mix(in oklab, var(--danger) 16%, var(--color-neutral-900))", color: "var(--danger)" }}>
              One or more exercises are falling well behind their prescribed sets.
            </div>
          )}

          {rows && (rows.upper.length > 0 || rows.lower.length > 0) && (
            <div className="flex flex-col gap-3">
              {rows.upper.length > 0 && (
                <MuscleAccordionGroup
                  title="Upper Body"
                  groups={rows.upper}
                  images={images}
                  weightUnit={weightUnit}
                  expandedMuscle={expandedMuscle}
                  onToggleMuscle={(m) => setExpandedMuscle((prev) => (prev === m ? null : m))}
                  selectedExercise={selectedExercise}
                  onSelectExercise={(id) => setSelectedExercise((prev) => (prev === id ? null : id))}
                  onAdjust={forUserId ? adjustInSplit : undefined}
                />
              )}
              {rows.lower.length > 0 && (
                <MuscleAccordionGroup
                  title="Lower Body"
                  groups={rows.lower}
                  images={images}
                  weightUnit={weightUnit}
                  expandedMuscle={expandedMuscle}
                  onToggleMuscle={(m) => setExpandedMuscle((prev) => (prev === m ? null : m))}
                  selectedExercise={selectedExercise}
                  onSelectExercise={(id) => setSelectedExercise((prev) => (prev === id ? null : id))}
                  onAdjust={forUserId ? adjustInSplit : undefined}
                />
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function MuscleAccordionGroup({
  title,
  groups,
  images,
  weightUnit,
  expandedMuscle,
  onToggleMuscle,
  selectedExercise,
  onSelectExercise,
  onAdjust,
}: {
  title: string;
  groups: MuscleGroup[];
  images: Map<string, Exercise>;
  weightUnit: "kg" | "lbs";
  expandedMuscle: string | null;
  onToggleMuscle: (muscle: string) => void;
  selectedExercise: string | null;
  onSelectExercise: (exerciseId: string) => void;
  onAdjust?: (exerciseId: string) => void;
}) {
  const total = groups.reduce((sum, g) => sum + g.items.length, 0);
  return (
    <div className="flex flex-col gap-2">
      <span className="text-xs font-semibold px-0.5" style={{ color: "var(--color-neutral-400)" }}>
        {total} · {title}
      </span>
      <div className="rounded-2xl overflow-hidden" style={{ background: "var(--color-surface)" }}>
        {groups.map((g, i) => (
          <MuscleRow
            key={g.muscle}
            group={g}
            images={images}
            weightUnit={weightUnit}
            isLast={i === groups.length - 1}
            expanded={expandedMuscle === g.muscle}
            onToggle={() => onToggleMuscle(g.muscle)}
            selectedExercise={selectedExercise}
            onSelectExercise={onSelectExercise}
            onAdjust={onAdjust}
          />
        ))}
      </div>
    </div>
  );
}

function MuscleRow({
  group,
  images,
  weightUnit,
  isLast,
  expanded,
  onToggle,
  selectedExercise,
  onSelectExercise,
  onAdjust,
}: {
  group: MuscleGroup;
  images: Map<string, Exercise>;
  weightUnit: "kg" | "lbs";
  isLast: boolean;
  expanded: boolean;
  onToggle: () => void;
  selectedExercise: string | null;
  onSelectExercise: (exerciseId: string) => void;
  onAdjust?: (exerciseId: string) => void;
}) {
  const agg = aggregateMuscleStatus(group.items);
  const meta = STATUS_META[agg.status];

  return (
    <div style={{ borderBottom: isLast ? "none" : "1px solid var(--color-neutral-800)" }}>
      <button onClick={onToggle} className="w-full flex items-center gap-3 p-3 text-left">
        <span className="w-9 h-9 rounded-full overflow-hidden shrink-0" style={{ background: "var(--color-neutral-900)" }}>
          {group.cover && (
            <EntityImage name={group.cover.name} imageUrl={group.cover.imageUrl} thumbPath={group.cover.thumbPath} demoImageUrl={group.cover.demoImageUrl} />
          )}
        </span>
        <span className="flex-1 min-w-0 flex flex-col">
          <span className="text-sm font-semibold">{titleCase(group.muscle)}</span>
          <span className="text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
            {group.items.length} exercise{group.items.length === 1 ? "" : "s"}
          </span>
        </span>
        {agg.pct != null && (
          <span className="text-sm font-semibold shrink-0" style={{ fontFamily: "var(--font-display)", color: meta.color }}>
            {agg.pct}%
          </span>
        )}
        <CaretDown
          size={13}
          color="var(--color-neutral-600)"
          className="shrink-0 transition-transform"
          style={{ transform: expanded ? "rotate(180deg)" : "rotate(0deg)" }}
        />
      </button>
      {expanded && (
        <div className="px-3 pb-3 flex flex-col gap-1.5 animate-gt-rise">
          {group.items.map((h) => (
            <ExerciseRow
              key={h.exerciseId}
              health={h}
              image={images.get(h.exerciseId)}
              weightUnit={weightUnit}
              selected={selectedExercise === h.exerciseId}
              onSelect={() => onSelectExercise(h.exerciseId)}
              onAdjust={onAdjust ? () => onAdjust(h.exerciseId) : undefined}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function ExerciseRow({
  health,
  image,
  weightUnit,
  selected,
  onSelect,
  onAdjust,
}: {
  health: BbExerciseHealth;
  image: Exercise | undefined;
  weightUnit: "kg" | "lbs";
  selected: boolean;
  onSelect: () => void;
  onAdjust?: () => void;
}) {
  const meta = STATUS_META[health.status];
  const pct = health.completionRate != null ? Math.round(health.completionRate * 100) : null;
  const loggedWeeks = health.weeks.filter((w) => w.anyLogged);

  return (
    <div className="flex flex-col gap-1.5">
      <button
        onClick={onSelect}
        className="w-full flex items-center gap-2.5 rounded-xl p-2"
        style={{
          background: selected ? "color-mix(in oklab, var(--neon) 12%, var(--color-neutral-900))" : "var(--color-neutral-900)",
          border: selected ? "1px solid var(--neon)" : "1px solid transparent",
        }}
      >
        <span className="w-8 h-8 rounded-full overflow-hidden shrink-0">
          <EntityImage name={health.exerciseName} imageUrl={image?.imageUrl} thumbPath={image?.thumbPath} demoImageUrl={image?.demoImageUrl} />
        </span>
        <span className="flex-1 min-w-0 text-xs font-medium truncate text-left">{health.exerciseName}</span>
        <span className="text-xs font-semibold shrink-0" style={{ color: meta.color }}>
          {pct != null ? `${pct}%` : "—"}
        </span>
        <CaretDown size={11} color="var(--color-neutral-600)" className="shrink-0 transition-transform" style={{ transform: selected ? "rotate(180deg)" : "rotate(0deg)" }} />
      </button>
      {selected && (
        <div className="rounded-xl p-2.5 flex flex-col gap-2.5 animate-gt-rise" style={{ background: "var(--color-neutral-900)" }}>
          {health.topSets.length > 1 && <TopSetTrend topSets={health.topSets} color={meta.color} weightUnit={weightUnit} />}
          {loggedWeeks.length === 0 ? (
            <p className="text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
              Nothing logged for this one yet.
            </p>
          ) : (
            loggedWeeks.map((w) => (
              <div key={w.weekNumber} className="flex flex-col gap-1">
                <span className="text-[11px] font-semibold px-0.5">Week {w.weekNumber}</span>
                {w.sets.map((s, i) => (
                  <SetRow key={i} set={s} weightUnit={weightUnit} />
                ))}
              </div>
            ))
          )}
          {onAdjust && (
            <button
              onClick={onAdjust}
              className="self-start flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full"
              style={{ background: "var(--color-surface)", color: "var(--color-text)" }}
            >
              <PencilSimple size={12} weight="bold" />
              Adjust in split
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function SetRow({ set, weightUnit }: { set: BbSetCompliance; weightUnit: "kg" | "lbs" }) {
  const navigate = useNavigate();
  const skipped = set.loggedReps == null;
  const color = skipped ? "var(--color-neutral-500)" : set.met ? "var(--neon)" : "var(--danger)";
  const canOpen = set.sessionId != null && set.exerciseId != null && set.setId != null;
  const Tag = canOpen ? "button" : "div";
  const fmt = (n: number) => (set.isTimed ? formatSeconds(n) : String(n));

  return (
    <Tag
      onClick={
        canOpen
          ? () => {
              saveReturnScroll();
              navigate(`/session/${set.sessionId}?readonly=1&highlightExercise=${set.exerciseId}&highlightSet=${set.setId}&highlightSetStatus=${set.met ? "met" : "missed"}`);
            }
          : undefined
      }
      className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-left"
      style={{ background: "var(--color-surface)" }}
    >
      <span className="w-5 h-5 rounded-full flex items-center justify-center shrink-0" style={{ background: `color-mix(in oklab, ${color} 20%, transparent)`, color }}>
        {skipped ? <X size={11} weight="bold" /> : set.met ? <Check size={11} weight="bold" /> : <X size={11} weight="bold" />}
      </span>
      <span className="flex-1 min-w-0 flex flex-col">
        <span className="text-xs font-medium truncate">{set.dayLabel}</span>
        <span className="text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
          Planned {set.plannedWeightKg != null ? `${toDisplayWeight(set.plannedWeightKg, weightUnit)}${weightUnit} × ` : ""}
          {fmt(set.plannedReps)}
        </span>
      </span>
      <span className="text-xs font-semibold shrink-0 text-right" style={{ color }}>
        {skipped ? "Skipped" : `${set.loggedWeightKg != null ? `${toDisplayWeight(set.loggedWeightKg, weightUnit)}${weightUnit} × ` : ""}${fmt(set.loggedReps!)}`}
      </span>
      {canOpen && <CaretRight size={12} color="var(--color-neutral-600)" className="shrink-0" />}
    </Tag>
  );
}

// Compact inline sparkline — actual top-set weight (solid dot + line) vs
// planned (dim dashed line, skipped entirely for free-choice-weight
// exercises) across the weeks logged, same idea as Power Split's own
// TopSetTrend: answer "is the number going up" at a glance.
function TopSetTrend({ topSets, color, weightUnit }: { topSets: BbTopSetPoint[]; color: string; weightUnit: "kg" | "lbs" }) {
  const WIDTH = 300;
  const HEIGHT = 62;
  const PAD = { top: 16, right: 18, bottom: 16, left: 18 };
  const weights = topSets.flatMap((p) => [p.plannedWeightKg, p.actualWeightKg]).filter((w): w is number => w != null);
  if (weights.length === 0) return null;
  const min = Math.min(...weights);
  const max = Math.max(...weights);
  const range = Math.max(1, max - min);
  const innerW = WIDTH - PAD.left - PAD.right;
  const innerH = HEIGHT - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (topSets.length > 1 ? (i / (topSets.length - 1)) * innerW : innerW / 2);
  const y = (w: number) => PAD.top + innerH - ((w - min) / range) * innerH;

  const plannedPoints = topSets.map((p, i) => ({ i, w: p.plannedWeightKg })).filter((p) => p.w != null);
  const plannedPath = plannedPoints.map((p, idx) => `${idx === 0 ? "M" : "L"}${x(p.i)},${y(p.w as number)}`).join(" ");
  const actualPoints = topSets.map((p, i) => ({ i, w: p.actualWeightKg, met: p.met }));
  const actualSegments = actualPoints.filter((p) => p.w != null);
  const actualPath = actualSegments.map((p, idx) => `${idx === 0 ? "M" : "L"}${x(p.i)},${y(p.w as number)}`).join(" ");

  const firstActual = topSets.find((p) => p.actualWeightKg != null);
  const lastActual = [...topSets].reverse().find((p) => p.actualWeightKg != null);

  return (
    <div className="rounded-xl p-2.5" style={{ background: "var(--color-surface)" }}>
      <div className="flex items-center justify-between px-0.5 mb-0.5">
        <span className="text-[10px] font-medium" style={{ color: "var(--color-neutral-500)" }}>
          Top-set weight
        </span>
        {firstActual && lastActual && firstActual !== lastActual && (
          <span className="text-[10px] font-semibold" style={{ color }}>
            {toDisplayWeight(firstActual.actualWeightKg!, weightUnit)}
            {weightUnit} → {toDisplayWeight(lastActual.actualWeightKg!, weightUnit)}
            {weightUnit}
          </span>
        )}
      </div>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="w-full" role="img" aria-label="Top set weight per week">
        {plannedPath && <path d={plannedPath} fill="none" stroke="var(--color-neutral-700)" strokeWidth={1.5} strokeDasharray="3,3" />}
        {actualPath && <path d={actualPath} fill="none" stroke={color} strokeWidth={2} />}
        {topSets.map((p, i) => {
          const value = p.actualWeightKg ?? p.plannedWeightKg;
          if (value == null) return null;
          const pointColor = p.actualWeightKg == null ? "var(--color-neutral-600)" : p.met ? color : "var(--danger)";
          return (
            <g key={p.weekNumber}>
              {p.actualWeightKg != null ? (
                <circle cx={x(i)} cy={y(p.actualWeightKg)} r={3} fill={pointColor} />
              ) : (
                <circle cx={x(i)} cy={y(value)} r={2.5} fill="none" stroke="var(--color-neutral-600)" strokeWidth={1.5} />
              )}
              <text x={x(i)} y={y(value) - 6} textAnchor="middle" fontSize={9} fontWeight={600} fill={pointColor}>
                {toDisplayWeight(value, weightUnit)}
              </text>
              <text x={x(i)} y={HEIGHT - 3} textAnchor="middle" fontSize={8} fill="var(--color-neutral-600)">
                W{p.weekNumber}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
