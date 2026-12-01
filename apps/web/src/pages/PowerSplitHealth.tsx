import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { CaretDown, CaretRight, Check, Trophy, Warning, X } from "@phosphor-icons/react";
import { BackButton } from "../components/BackButton";
import { ChartInfoButton } from "../components/ChartInfo";
import { EntityImage } from "../components/EntityImage";
import { Nav } from "../components/Nav";
import type { Exercise } from "@gym-tracker/shared";
import { getExercises, getPowerSplitBlock, listSessions, PsBlock, PsLiftId, SessionDto } from "../api";
import { getMuscleCoverExercise } from "../lib/muscleCover";
import {
  computeAccessoryHealth,
  computeBenchSubLines,
  computeBlockHealth,
  ExerciseHealth,
  GroupSection,
  HealthStatus,
  LiftHealth,
  sectionsFor,
  SetCompliance,
  TopSetPoint,
  WeekCompliance,
} from "../lib/powerSplitHealth";
import { RIR_COLOR } from "../lib/powerSplitDisplay";
import { useActiveWorkoutBar } from "../lib/useActiveWorkoutBar";
import { consumeReturnScroll, saveReturnScroll } from "../lib/returnScroll";
import { safeSetItem } from "../lib/safeStorage";

// (lift key, display label) — same order LIFT_FIELDS uses everywhere else
// in the Power Split screens.
// OHP isn't a tracked main lift anymore — it shows up in the Accessories
// section instead (see powerSplitHealth.ts's computeAccessoryHealth).
const LIFTS: { key: PsLiftId; label: string }[] = [
  { key: "squat", label: "Squat" },
  { key: "bench", label: "Bench" },
  { key: "deadlift", label: "Deadlift" },
];

const STATUS_META: Record<HealthStatus, { label: string; color: string }> = {
  green: { label: "On track", color: RIR_COLOR.green },
  yellow: { label: "Watch", color: RIR_COLOR.amber },
  red: { label: "Struggling", color: RIR_COLOR.red },
  unknown: { label: "Not started", color: "var(--color-neutral-500)" },
};

// Bench's practice variants — matched against Exercise.name to exclude
// them from the "main" exercise lookup below (each lift's icon/header
// should point at its real progressive line, not a side variant).
const BENCH_VARIANT_NAMES = new Set(["Barbell Paused Bench Press", "Barbell Close-Grip Bench Press", "Barbell Incline Bench Press"]);

// Which of the library's 12 muscle-group tags count as "lower body" for the
// Bodybuilding split below — everything else lands in the upper-body row.
const LOWER_BODY_MUSCLES = new Set(["quads", "hamstrings", "glutes", "calves"]);

function titleCase(s: string) {
  return s.length === 0 ? s : s[0].toUpperCase() + s.slice(1);
}

// Timed exercises (planks, holds, carries) store duration in seconds in the
// same field a weighted set stores reps — "0kg × 45" reads as 45 reps of
// nothing, which is meaningless. Format it as a duration instead.
function formatDurationValue(totalSeconds: number): string {
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return s === 0 ? `${m}m` : `${m}m ${s}s`;
}

type ExerciseImageMap = Map<string, Exercise>;

interface MuscleGroup {
  muscle: string;
  items: ExerciseHealth[];
  cover: Exercise | undefined;
}

interface HealthLike {
  status: HealthStatus;
  completionRate: number | null;
  weeks: WeekCompliance[];
  topSets: TopSetPoint[];
}

interface Variant {
  key: string;
  fullName: string;
  health: HealthLike;
}

// One swipeable slide within a lift's card — a (variant, set-type section)
// pair, flattened so the whole card (Bench's 4 variants × their Volume/Top
// Set/Backoff/Working-Sets sections included) is a single swipe sequence
// instead of one swiper nested inside another. Two nested native scrollers
// at the same spot were the actual cause of the "borders touching"/stuck-
// mid-swipe bug — flattening removes the nesting entirely rather than
// trying to patch around it.
interface Slide {
  key: string;
  variant: Variant;
  section: GroupSection | null; // null = this variant has nothing logged for any set type yet
}

function slidesForVariants(variants: Variant[]): Slide[] {
  return variants.flatMap((v): Slide[] => {
    const sections = sectionsFor(v.health.weeks);
    if (sections.length === 0) return [{ key: `${v.key}:empty`, variant: v, section: null }];
    return sections.map((sec) => ({ key: `${v.key}:${sec.key}`, variant: v, section: sec }));
  });
}

// Coach-style read on the currently open Power Split block — for each main
// lift, how many prescribed sets actually got the planned reps, whether
// there's a stall pattern worth acting on, and the actual top-set weight
// trend across weeks. Built entirely from data already logged (SetLog.reps/
// weight/isDone cross-referenced against the engine's own prescribed groups
// for that exact week/day) — no new tracking fields, just a read on what's
// already there.
export default function PowerSplitHealth() {
  const { id } = useParams();
  const navigate = useNavigate();
  const hasFloatingBar = useActiveWorkoutBar();
  const [block, setBlock] = useState<PsBlock | null>(null);
  const [sessions, setSessions] = useState<SessionDto[] | null>(null);
  const [exercises, setExercises] = useState<Exercise[] | null>(null);
  // Which lift card is expanded survives a round trip to a set's session and
  // back — that navigation fully remounts this page (a real route change),
  // which would otherwise silently re-collapse whatever the user had open.
  const expandedStorageKey = id ? `gym-tracker-ps-health-expanded-${id}` : null;
  const [expanded, setExpanded] = useState<PsLiftId | null>(() => {
    if (!expandedStorageKey) return null;
    const saved = localStorage.getItem(expandedStorageKey);
    return (LIFTS.some((l) => l.key === saved) ? (saved as PsLiftId) : null);
  });
  function updateExpanded(next: PsLiftId | null) {
    setExpanded(next);
    if (expandedStorageKey) safeSetItem(expandedStorageKey, next ?? "");
  }

  useEffect(() => {
    if (!id) return;
    getPowerSplitBlock(id).then(setBlock).catch(() => {});
    listSessions().then(setSessions).catch(() => setSessions([]));
    getExercises().then(setExercises).catch(() => setExercises([]));
  }, [id]);

  const images: ExerciseImageMap = useMemo(() => new Map((exercises ?? []).map((e) => [e.name, e])), [exercises]);

  // The real exercise name behind each lift key — used for the card's icon
  // and (for Bench) as the "main" variant's full name. Bench's practice
  // variants are excluded so this always resolves to the actual progressive
  // line (e.g. plain Barbell Bench Press), not whichever variant happens to
  // appear first in the block.
  const mainExerciseName = useMemo(() => {
    const map = {} as Record<PsLiftId, string>;
    if (!block) return map;
    for (const week of block.weeks) {
      for (const dayId of [1, 2, 3, 4] as const) {
        for (const ex of week.days[dayId] ?? []) {
          if (ex.isMainLift && ex.liftId && !map[ex.liftId] && !BENCH_VARIANT_NAMES.has(ex.exerciseName)) {
            map[ex.liftId] = ex.exerciseName;
          }
        }
      }
    }
    return map;
  }, [block]);

  const health = useMemo(() => {
    if (!block || !sessions) return null;
    return computeBlockHealth(block, sessions);
  }, [block, sessions]);

  const benchVariants: Variant[] = useMemo(() => {
    if (!health || !block || !sessions) return [];
    const subs = computeBenchSubLines(block, sessions);
    return [
      { key: "main", fullName: mainExerciseName.bench ?? "Bench", health: health.bench },
      ...subs.map((s) => ({ key: s.exerciseName, fullName: s.exerciseName, health: s })),
    ];
  }, [health, block, sessions, mainExerciseName]);

  const accessories = useMemo(() => {
    if (!block || !sessions) return null;
    return computeAccessoryHealth(block, sessions);
  }, [block, sessions]);

  // Exactly two rows — Upper Body / Lower Body — grouped by muscle, built
  // for the Bodybuilding accordion below.
  const bodybuildingRows = useMemo(() => {
    if (!accessories || !exercises) return null;
    const muscleByName = new Map(exercises.map((e) => [e.name, e.muscleGroups?.[0] ?? "other"]));
    const byMuscle = new Map<string, ExerciseHealth[]>();
    for (const a of accessories) {
      const muscle = muscleByName.get(a.exerciseName) ?? "other";
      if (!byMuscle.has(muscle)) byMuscle.set(muscle, []);
      byMuscle.get(muscle)!.push(a);
    }
    const byLoggedThenName = (a: ExerciseHealth, b: ExerciseHealth) => {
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
  }, [accessories, exercises]);

  const [expandedMuscle, setExpandedMuscle] = useState<string | null>(null);
  const [selectedAccessory, setSelectedAccessory] = useState<string | null>(null);

  const blockClosed = block?.closedAt != null;

  // Lifts that have missed their top/work set 2+ weeks running — the same
  // "red" stall condition each LiftHealthCard already shows individually,
  // surfaced once at the top so it's visible without opening every card.
  const stalledLifts = useMemo(() => {
    if (!health) return [];
    return LIFTS.filter(({ key }) => health[key].missStreak >= 2);
  }, [health]);

  // Once a block is closed, the per-week stall warning above stops being
  // actionable — nothing left to adjust — so a wrap-up card replaces it:
  // net kg moved per lift across the block, overall compliance, and which
  // lift needs the most attention next block. All derived from data this
  // page already computes, no extra fields.
  const blockSummary = useMemo(() => {
    if (!health || !blockClosed) return null;
    const perLift = LIFTS.map(({ key, label }) => {
      const h = health[key];
      const first = h.topSets[0];
      const lastLogged = [...h.topSets].reverse().find((p) => p.actualWeightKg != null);
      const deltaKg = first && lastLogged ? Math.round((lastLogged.actualWeightKg! - first.plannedWeightKg) * 10) / 10 : null;
      return { key, label, deltaKg, completionRate: h.completionRate };
    });
    const rated = perLift.filter((p) => p.completionRate != null);
    const avgCompletion = rated.length > 0 ? rated.reduce((sum, p) => sum + p.completionRate!, 0) / rated.length : null;
    const worst = rated.length > 0 ? rated.reduce((a, b) => (a.completionRate! <= b.completionRate! ? a : b)) : null;
    return { perLift, avgCompletion, worst };
  }, [health, blockClosed]);

  // Scroll position restore on return from a set's session — a single
  // rAF isn't reliable here since the lift cards' real height (especially
  // an already-expanded one, restored above) only settles once `health`
  // finishes computing after block/sessions load, which happens after the
  // first paint. Retries over ~400ms to catch that late growth instead of
  // landing short partway down the page. See feedback_scroll_restore_race.
  const scrollRestoredRef = useRef(false);
  useEffect(() => {
    if (scrollRestoredRef.current || !health) return;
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

  function openBlock() {
    saveReturnScroll();
    navigate(`/workout/power-split/${id}`);
  }

  return (
    <div
      className={`min-h-screen px-4 ${hasFloatingBar ? "pb-[184px]" : "pb-28"} max-w-lg mx-auto flex flex-col gap-4 animate-gt-page`}
      style={{ background: "var(--color-bg)", color: "var(--color-text)" }}
    >
      <Nav />
      <div className="flex items-center gap-3 pt-3">
        <BackButton variant="plain" />
        <div className="flex-1 flex items-center gap-2 text-2xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          Block Health
        </div>
        <ChartInfoButton
          title="Block Health"
          description="For each lift: the actual top-set weight you're hitting week to week, and which prescribed sets actually got the planned reps. Swipe across to see Volume/Top Set/Backoff/Working Sets, and across Bench specifically to see Paused/Close-Grip/Incline."
        />
      </div>

      {!health && (
        <div className="flex flex-col gap-3">
          {LIFTS.map((l) => (
            <div key={l.key} className="h-[92px] rounded-2xl animate-pulse" style={{ background: "var(--color-surface)" }} />
          ))}
        </div>
      )}

      {blockSummary && <BlockSummaryCard summary={blockSummary} />}

      {!blockClosed && stalledLifts.length > 0 && (
        <button
          onClick={() => updateExpanded(stalledLifts[0].key)}
          className="rounded-2xl p-3.5 flex items-center gap-3 text-left"
          style={{
            background: "color-mix(in oklab, var(--danger) 14%, var(--color-surface))",
            border: "1px solid color-mix(in oklab, var(--danger) 35%, transparent)",
          }}
        >
          <span
            className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
            style={{ background: "color-mix(in oklab, var(--danger) 22%, transparent)", color: "var(--danger)" }}
          >
            <Warning size={18} weight="fill" />
          </span>
          <span className="flex-1 min-w-0 flex flex-col">
            <span className="text-sm font-semibold">Stalling: {stalledLifts.map((l) => l.label).join(", ")}</span>
            <span className="text-xs" style={{ color: "var(--color-neutral-400)" }}>
              Missed the top set 2+ weeks in a row. Consider lowering the max.
            </span>
          </span>
        </button>
      )}

      {health && (
        <div className="flex flex-col gap-3">
          {LIFTS.map(({ key, label }) => (
            <LiftHealthCard
              key={key}
              label={label}
              liftHealth={health[key]}
              iconName={mainExerciseName[key] ?? label}
              images={images}
              variants={key === "bench" ? benchVariants : [{ key: "main", fullName: mainExerciseName[key] ?? label, health: health[key] }]}
              expanded={expanded === key}
              onToggle={() => updateExpanded(expanded === key ? null : key)}
              onOpenBlock={openBlock}
              slideStorageKey={id ? `gym-tracker-ps-health-slide-${id}-${key}` : null}
            />
          ))}
        </div>
      )}

      {bodybuildingRows && (bodybuildingRows.upper.length > 0 || bodybuildingRows.lower.length > 0) && (
        <div className="flex flex-col gap-3">
          <span className="text-xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
            Bodybuilding
          </span>
          {bodybuildingRows.upper.length > 0 && (
            <MuscleAccordionGroup
              title="Upper Body"
              groups={bodybuildingRows.upper}
              images={images}
              expandedMuscle={expandedMuscle}
              onToggleMuscle={(m) => setExpandedMuscle((prev) => (prev === m ? null : m))}
              selectedAccessory={selectedAccessory}
              onSelectAccessory={(name) => setSelectedAccessory((prev) => (prev === name ? null : name))}
            />
          )}
          {bodybuildingRows.lower.length > 0 && (
            <MuscleAccordionGroup
              title="Lower Body"
              groups={bodybuildingRows.lower}
              images={images}
              expandedMuscle={expandedMuscle}
              onToggleMuscle={(m) => setExpandedMuscle((prev) => (prev === m ? null : m))}
              selectedAccessory={selectedAccessory}
              onSelectAccessory={(name) => setSelectedAccessory((prev) => (prev === name ? null : name))}
            />
          )}
        </div>
      )}
    </div>
  );
}

function LiftHealthCard({
  label,
  liftHealth,
  iconName,
  images,
  variants,
  expanded,
  onToggle,
  onOpenBlock,
  slideStorageKey,
}: {
  label: string;
  liftHealth: LiftHealth;
  iconName: string;
  images: ExerciseImageMap;
  variants: Variant[];
  expanded: boolean;
  onToggle: () => void;
  onOpenBlock: () => void;
  slideStorageKey: string | null;
}) {
  const meta = STATUS_META[liftHealth.status];
  const pct = liftHealth.completionRate != null ? Math.round(liftHealth.completionRate * 100) : null;
  const iconImage = images.get(iconName);
  const slides = useMemo(() => slidesForVariants(variants), [variants]);
  const showVariantHeader = variants.length > 1;

  return (
    <div className="rounded-2xl overflow-hidden" style={{ background: "var(--color-surface)" }}>
      <button onClick={onToggle} className="w-full flex items-center gap-3 p-3.5 text-left">
        <span className="w-10 h-10 rounded-full overflow-hidden shrink-0">
          <EntityImage name={iconName} imageUrl={iconImage?.imageUrl} thumbPath={iconImage?.thumbPath} demoImageUrl={iconImage?.demoImageUrl} />
        </span>
        <span className="flex-1 min-w-0 flex flex-col gap-0.5">
          <span className="flex items-center gap-1.5">
            <span className="text-[15px] font-semibold">{label}</span>
            <span
              className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full"
              style={{ background: `color-mix(in oklab, ${meta.color} 18%, transparent)`, color: meta.color }}
            >
              {meta.label}
            </span>
          </span>
          <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
            {liftHealth.headline}
          </span>
        </span>
        {pct != null && (
          <span className="text-sm font-semibold shrink-0" style={{ fontFamily: "var(--font-display)", color: meta.color }}>
            {pct}%
          </span>
        )}
        <CaretDown
          size={14}
          color="var(--color-neutral-600)"
          className="shrink-0 transition-transform"
          style={{ transform: expanded ? "rotate(180deg)" : "rotate(0deg)" }}
        />
      </button>

      {pct != null && (
        <div className="px-3.5 pb-3.5 -mt-1">
          <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "var(--color-neutral-800)" }}>
            <div className="h-full rounded-full transition-all duration-500" style={{ width: `${pct}%`, background: meta.color }} />
          </div>
        </div>
      )}

      {expanded && (
        <div className="px-3.5 pb-3.5 animate-gt-rise">
          <HorizontalSwiper
            items={slides}
            keyFor={(s) => s.key}
            dotColor={meta.color}
            renderItem={(s) => <SlideContent slide={s} images={images} onOpenBlock={onOpenBlock} showVariantHeader={showVariantHeader} />}
            storageKey={slideStorageKey}
          />
        </div>
      )}
    </div>
  );
}

// One swipe slide's content — an identity row (icon + exercise name, only
// shown when the card has more than one variant, e.g. Bench) followed by
// that one set-type section's trend + per-week sets.
function SlideContent({
  slide,
  images,
  onOpenBlock,
  showVariantHeader,
}: {
  slide: Slide;
  images: ExerciseImageMap;
  onOpenBlock: () => void;
  showVariantHeader: boolean;
}) {
  const { variant, section } = slide;
  const meta = STATUS_META[variant.health.status];
  const pct = variant.health.completionRate != null ? Math.round(variant.health.completionRate * 100) : null;
  const image = images.get(variant.fullName);

  return (
    <div className="flex flex-col gap-3">
      {showVariantHeader && (
        <div className="flex items-center gap-2.5 px-0.5">
          <span className="w-7 h-7 rounded-full overflow-hidden shrink-0">
            <EntityImage name={variant.fullName} imageUrl={image?.imageUrl} thumbPath={image?.thumbPath} demoImageUrl={image?.demoImageUrl} />
          </span>
          <span className="flex-1 min-w-0 text-sm font-semibold truncate">{variant.fullName}</span>
          {pct != null && (
            <span className="text-xs font-semibold shrink-0" style={{ color: meta.color }}>
              {pct}%
            </span>
          )}
        </div>
      )}

      {section ? (
        <SectionContent section={section} images={images} />
      ) : (
        <p className="text-xs px-0.5" style={{ color: "var(--color-neutral-500)" }}>
          Nothing logged for this one yet.
        </p>
      )}

      <button onClick={onOpenBlock} className="flex items-center justify-center gap-1.5 h-9 rounded-full text-xs font-semibold" style={{ border: "1px solid var(--color-neutral-700)" }}>
        Open block <CaretRight size={11} color="var(--color-neutral-500)" />
      </button>
    </div>
  );
}

// Generic swipe-only carousel — no tappable tabs anywhere, just a native
// horizontal scroll (CSS scroll-snap) and a row of non-interactive
// position dots.
//
// This deliberately leaves the swipe gesture itself to the browser instead
// of hand-rolling it with touch events + a JS-computed transform: the
// hand-rolled version (tracked in git history) stalled mid-swipe under
// fast flicks and showed the adjacent slide's edge mid-drag. There is
// exactly one of these active at a time per lift card now (see `Slide` /
// `slidesForVariants` above, which flattens variant × section into one
// sequence) — two of these were briefly nested here and that's what
// actually caused the stuck-halfway/overlap bug, not the swipe mechanics
// themselves.
function HorizontalSwiper<T>({
  items,
  keyFor,
  renderItem,
  dotColor = "var(--neon)",
  storageKey = null,
}: {
  items: T[];
  keyFor: (item: T, index: number) => string;
  renderItem: (item: T, index: number) => ReactNode;
  dotColor?: string;
  // Which slide was active survives a round trip to a set's session and
  // back (same reasoning/pattern as the page's own `expanded` lift-card
  // key) — without this, drilling into a set from the "Backoff" slide and
  // going back silently snapped you to slide 0, even though the page
  // itself scrolled back to the right Y position.
  storageKey?: string | null;
}) {
  const [index, setIndex] = useState(() => {
    if (!storageKey) return 0;
    const saved = Number(localStorage.getItem(storageKey));
    return Number.isFinite(saved) && saved >= 0 ? saved : 0;
  });
  const scrollerRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);
  const restoredRef = useRef(false);

  function onScroll() {
    if (rafRef.current != null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const el = scrollerRef.current;
      if (!el || el.clientWidth === 0) return;
      const i = Math.round(el.scrollLeft / el.clientWidth);
      setIndex((prev) => {
        if (prev === i) return prev;
        if (storageKey) safeSetItem(storageKey, String(i));
        return i;
      });
    });
  }

  useEffect(() => {
    return () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  // CSS scroll-snap always starts at the first slide on mount — jump the
  // scroller to the restored index once its real width is known. Retries
  // over a couple frames since `clientWidth` can still be 0 on the very
  // first paint right after `expanded` flips true.
  useEffect(() => {
    if (restoredRef.current || index === 0) return;
    restoredRef.current = true;
    const target = Math.min(index, items.length - 1);
    const jump = () => {
      const el = scrollerRef.current;
      if (!el || el.clientWidth === 0) return;
      el.scrollLeft = target * el.clientWidth;
    };
    requestAnimationFrame(() => requestAnimationFrame(jump));
    const t = window.setTimeout(jump, 150);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (items.length === 0) return null;
  if (items.length === 1) return <>{renderItem(items[0], 0)}</>;
  const clampedIndex = Math.min(index, items.length - 1);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-center gap-1.5">
        {items.map((item, i) => (
          <span
            key={keyFor(item, i)}
            className="rounded-full transition-all"
            style={{ width: i === clampedIndex ? 16 : 6, height: 6, background: i === clampedIndex ? dotColor : "var(--color-neutral-700)" }}
          />
        ))}
      </div>
      <div
        ref={scrollerRef}
        onScroll={onScroll}
        className="flex overflow-x-auto"
        style={{ scrollSnapType: "x mandatory", scrollbarWidth: "none", WebkitOverflowScrolling: "touch" }}
      >
        {items.map((item, i) => (
          <div key={keyFor(item, i)} className="w-full shrink-0 px-1" style={{ scrollSnapAlign: "start", scrollSnapStop: "always" }}>
            {renderItem(item, i)}
          </div>
        ))}
      </div>
    </div>
  );
}

// One prescribed set type (Volume/Top Set/Backoff/Working Sets) — its own
// completion %, trend, and per-week set rows. Fully shown, not collapsed,
// since swiping to it already is the "open" action.
function SectionContent({ section, images }: { section: GroupSection; images: ExerciseImageMap }) {
  const meta = STATUS_META[section.status];
  const pct = section.completionRate != null ? Math.round(section.completionRate * 100) : null;
  const loggedWeeks = section.weeks.filter((w) => w.anyLogged);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2 px-0.5">
        <span className="w-1.5 h-5 rounded-full shrink-0" style={{ background: meta.color }} />
        <span className="flex-1 text-xs font-semibold">{section.label}</span>
        {pct != null && (
          <span className="text-xs font-semibold shrink-0" style={{ color: meta.color }}>
            {pct}%
          </span>
        )}
      </div>
      {section.topSets.length > 1 && <TopSetTrend topSets={section.topSets} color={meta.color} compact />}
      {loggedWeeks.length === 0 ? (
        <p className="text-[11px] px-0.5" style={{ color: "var(--color-neutral-500)" }}>
          Nothing logged yet.
        </p>
      ) : (
        loggedWeeks.map((w) => (
          <div key={w.weekNumber} className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold px-0.5">Week {w.weekNumber}</span>
            {w.sets.map((s, i) => (
              <SetRow key={i} set={s} images={images} />
            ))}
          </div>
        ))
      )}
    </div>
  );
}

function SetRow({ set, images }: { set: SetCompliance; images: ExerciseImageMap }) {
  const navigate = useNavigate();
  const skipped = set.loggedReps == null;
  const color = skipped ? "var(--color-neutral-500)" : set.met ? "var(--neon)" : "var(--danger)";
  const isTimed = images.get(set.exerciseName)?.isTimed ?? false;
  // Nothing to jump to if this prescribed set was never logged at all (no
  // session entry exists yet for it) — only a real set has an id.
  const canOpen = set.sessionId != null && set.exerciseId != null && set.setId != null;
  const Tag = canOpen ? "button" : "div";
  return (
    <Tag
      onClick={
        canOpen
          ? () => {
              saveReturnScroll();
              navigate(
                `/session/${set.sessionId}?readonly=1&highlightExercise=${set.exerciseId}&highlightSet=${set.setId}&highlightSetStatus=${set.met ? "met" : "missed"}`
              );
            }
          : undefined
      }
      className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-left"
      style={{ background: "var(--color-neutral-900)" }}
    >
      <span className="w-5 h-5 rounded-full flex items-center justify-center shrink-0" style={{ background: `color-mix(in oklab, ${color} 20%, transparent)`, color }}>
        {skipped ? <X size={11} weight="bold" /> : set.met ? <Check size={11} weight="bold" /> : <X size={11} weight="bold" />}
      </span>
      <span className="flex-1 min-w-0 flex flex-col">
        <span className="text-xs font-medium truncate">Day {set.dayId} · {set.exerciseName}</span>
        <span className="text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
          Planned {set.plannedWeightKg}kg × {isTimed ? formatDurationValue(set.plannedReps) : set.plannedReps}
          {set.prescribedRir != null ? ` @RIR${set.prescribedRir}` : ""}
        </span>
      </span>
      <span className="text-xs font-semibold shrink-0 text-right" style={{ color }}>
        {skipped ? "Skipped" : `${set.loggedWeightKg}kg × ${isTimed ? formatDurationValue(set.loggedReps!) : set.loggedReps}`}
      </span>
      {canOpen && <CaretRight size={12} color="var(--color-neutral-600)" className="shrink-0" />}
    </Tag>
  );
}

// Compact inline sparkline — actual top-set weight (solid dot + line) vs
// planned (dim dashed line) across the weeks this section has a logged
// set. Deliberately small and axis-light: this lives inside an already-
// expanded card, not its own chart page, so it only needs to answer "is
// the number going up" at a glance, not support hover/zoom. `compact`
// shrinks it further for nesting inside a SectionContent/accessory panel.
function TopSetTrend({ topSets, color, compact = false }: { topSets: TopSetPoint[]; color: string; compact?: boolean }) {
  const WIDTH = 300;
  const HEIGHT = compact ? 62 : 74;
  // left/right need enough room for a full value label ("122.5") centered
  // on the first/last point — 6px clipped the trailing decimal at the
  // viewBox edge since SVG content outside its own coordinate box is cut off
  // (unlike regular CSS overflow, padding on the parent div doesn't help).
  const PAD = { top: 16, right: 18, bottom: 16, left: 18 };
  const weights = topSets.flatMap((p) => [p.plannedWeightKg, p.actualWeightKg ?? p.plannedWeightKg]);
  const min = Math.min(...weights);
  const max = Math.max(...weights);
  const range = Math.max(1, max - min);
  const innerW = WIDTH - PAD.left - PAD.right;
  const innerH = HEIGHT - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (topSets.length > 1 ? (i / (topSets.length - 1)) * innerW : innerW / 2);
  const y = (w: number) => PAD.top + innerH - ((w - min) / range) * innerH;

  const plannedPath = topSets.map((p, i) => `${i === 0 ? "M" : "L"}${x(i)},${y(p.plannedWeightKg)}`).join(" ");
  const actualPoints = topSets.map((p, i) => ({ i, w: p.actualWeightKg, met: p.met }));
  const actualSegments = actualPoints.filter((p) => p.w != null);
  const actualPath = actualSegments.map((p, idx) => `${idx === 0 ? "M" : "L"}${x(p.i)},${y(p.w as number)}`).join(" ");

  const first = topSets[0];
  const last = topSets[topSets.length - 1];

  return (
    <div className="rounded-xl p-2.5" style={{ background: compact ? "var(--color-surface)" : "var(--color-neutral-900)" }}>
      <div className="flex items-center justify-between px-0.5 mb-0.5">
        <span className="flex items-center gap-1 text-[10px] font-medium" style={{ color: "var(--color-neutral-500)" }}>
          Top-set weight
          <ChartInfoButton
            title="Top-set weight"
            description="The heaviest prescribed set each week. Dashed line = what the plan calls for, solid line = what you actually logged. A red dot means you hit the weight but came up short on reps that week."
          />
        </span>
        {last.actualWeightKg != null && first.plannedWeightKg !== last.actualWeightKg && (
          <span className="text-[10px] font-semibold" style={{ color }}>
            {first.plannedWeightKg}kg → {last.actualWeightKg}kg
          </span>
        )}
      </div>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="w-full" role="img" aria-label="Top set weight per week">
        <path d={plannedPath} fill="none" stroke="var(--color-neutral-700)" strokeWidth={1.5} strokeDasharray="3,3" />
        {actualPath && <path d={actualPath} fill="none" stroke={color} strokeWidth={2} />}
        {topSets.map((p, i) => {
          const value = p.actualWeightKg ?? p.plannedWeightKg;
          const pointColor = p.actualWeightKg == null ? "var(--color-neutral-600)" : p.met ? color : RIR_COLOR.red;
          return (
            <g key={p.weekNumber}>
              {p.actualWeightKg != null ? (
                <circle cx={x(i)} cy={y(p.actualWeightKg)} r={3} fill={pointColor} />
              ) : (
                <circle cx={x(i)} cy={y(p.plannedWeightKg)} r={2.5} fill="none" stroke="var(--color-neutral-600)" strokeWidth={1.5} />
              )}
              <text x={x(i)} y={y(value) - 6} textAnchor="middle" fontSize={9} fontWeight={600} fill={pointColor}>
                {value}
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

// Shown once a block is closed in place of the stall banner — net kg
// moved per lift (first week's planned top set → the last logged actual),
// overall compliance across the four lifts, and whichever one struggled
// most, as a quick "how did this block go" readout.
function BlockSummaryCard({
  summary,
}: {
  summary: {
    perLift: { key: PsLiftId; label: string; deltaKg: number | null; completionRate: number | null }[];
    avgCompletion: number | null;
    worst: { label: string; completionRate: number | null } | null;
  };
}) {
  const pct = summary.avgCompletion != null ? Math.round(summary.avgCompletion * 100) : null;
  return (
    <div className="rounded-2xl p-4 flex flex-col gap-3" style={{ background: "var(--color-surface)" }}>
      <div className="flex items-center gap-2">
        <span className="w-9 h-9 rounded-full flex items-center justify-center shrink-0" style={{ background: "color-mix(in oklab, var(--neon) 20%, transparent)", color: "var(--neon)" }}>
          <Trophy size={18} weight="duotone" />
        </span>
        <span className="flex-1 text-base font-semibold">Block complete</span>
        {pct != null && (
          <span className="text-sm font-semibold shrink-0" style={{ fontFamily: "var(--font-display)", color: "var(--neon)" }}>
            {pct}% overall
          </span>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {summary.perLift.map((p) => (
          <div key={p.key} className="rounded-xl p-2.5 flex flex-col gap-0.5" style={{ background: "var(--color-neutral-900)" }}>
            <span className="text-xs font-semibold" style={{ color: "var(--color-neutral-400)" }}>
              {p.label}
            </span>
            <span
              className="text-sm font-semibold"
              style={{ fontFamily: "var(--font-display)", color: p.deltaKg == null ? "var(--color-neutral-500)" : p.deltaKg >= 0 ? "var(--neon)" : "var(--danger)" }}
            >
              {p.deltaKg == null ? "—" : `${p.deltaKg > 0 ? "+" : ""}${p.deltaKg}kg`}
            </span>
          </div>
        ))}
      </div>
      {summary.worst && (
        <p className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
          {summary.worst.label} struggled most this block ({summary.worst.completionRate != null ? Math.round(summary.worst.completionRate * 100) : 0}% sets on target).
        </p>
      )}
    </div>
  );
}

function aggregateMuscleStatus(items: ExerciseHealth[]): { status: HealthStatus; pct: number | null } {
  const logged = items.filter((i) => i.completionRate != null);
  if (logged.length === 0) return { status: "unknown", pct: null };
  const avg = logged.reduce((sum, i) => sum + (i.completionRate as number), 0) / logged.length;
  const status: HealthStatus = avg >= 0.9 ? "green" : avg >= 0.6 ? "yellow" : "red";
  return { status, pct: Math.round(avg * 100) };
}

// One of the two Bodybuilding rows (Upper Body / Lower Body) — a plain
// vertical list of muscle groups, collapsed by default. This replaces an
// earlier horizontal-chip-grid design the user found overwhelming: nothing
// is shown until you tap a muscle, and tapping an exercise inside it drops
// its trend graph inline rather than opening yet another panel elsewhere.
function MuscleAccordionGroup({
  title,
  groups,
  images,
  expandedMuscle,
  onToggleMuscle,
  selectedAccessory,
  onSelectAccessory,
}: {
  title: string;
  groups: MuscleGroup[];
  images: ExerciseImageMap;
  expandedMuscle: string | null;
  onToggleMuscle: (muscle: string) => void;
  selectedAccessory: string | null;
  onSelectAccessory: (exerciseName: string) => void;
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
            isLast={i === groups.length - 1}
            expanded={expandedMuscle === g.muscle}
            onToggle={() => onToggleMuscle(g.muscle)}
            selectedAccessory={selectedAccessory}
            onSelectAccessory={onSelectAccessory}
          />
        ))}
      </div>
    </div>
  );
}

function MuscleRow({
  group,
  images,
  isLast,
  expanded,
  onToggle,
  selectedAccessory,
  onSelectAccessory,
}: {
  group: MuscleGroup;
  images: ExerciseImageMap;
  isLast: boolean;
  expanded: boolean;
  onToggle: () => void;
  selectedAccessory: string | null;
  onSelectAccessory: (exerciseName: string) => void;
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
          {group.items.map((a) => (
            <AccessoryRow
              key={a.exerciseName}
              health={a}
              images={images}
              selected={selectedAccessory === a.exerciseName}
              onSelect={() => onSelectAccessory(a.exerciseName)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// One exercise inside an expanded muscle group — a compact single-line
// row; tapping it drops its trend graph + per-week sets directly beneath,
// only one open at a time across the whole page.
function AccessoryRow({
  health,
  images,
  selected,
  onSelect,
}: {
  health: ExerciseHealth;
  images: ExerciseImageMap;
  selected: boolean;
  onSelect: () => void;
}) {
  const meta = STATUS_META[health.status];
  const pct = health.completionRate != null ? Math.round(health.completionRate * 100) : null;
  const image = images.get(health.exerciseName);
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
          {health.topSets.length > 1 && <TopSetTrend topSets={health.topSets} color={meta.color} compact />}
          {loggedWeeks.length === 0 ? (
            <p className="text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
              Nothing logged for this one yet.
            </p>
          ) : (
            loggedWeeks.map((w) => (
              <div key={w.weekNumber} className="flex flex-col gap-1">
                <span className="text-[11px] font-semibold px-0.5">Week {w.weekNumber}</span>
                {w.sets.map((s, i) => (
                  <SetRow key={i} set={s} images={images} />
                ))}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
