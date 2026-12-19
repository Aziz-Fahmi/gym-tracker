import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import type { Exercise } from "@gym-tracker/shared";
import { Barbell, CalendarCheck, Lightning, Medal, Stack, Star, Target, Trophy } from "@phosphor-icons/react";
import {
  ExerciseHistoryRow,
  favoriteExercise,
  getAdminUserExerciseHistory,
  getAdminUserRepMaxes,
  getExercise,
  getExerciseHistory,
  getRepMaxes,
  RepMaxRow,
  unfavoriteExercise,
} from "../api";
import { BackButton } from "../components/BackButton";
import { ChartInfoButton } from "../components/ChartInfo";
import { Nav } from "../components/Nav";
import { EmptyState } from "../components/FeedSection";
import { EntityImage } from "../components/EntityImage";
import { formatCompactWeight, toDisplayWeight, useUserUnits } from "../lib/units";
import { consumeReturnScroll, saveReturnScroll } from "../lib/returnScroll";
import { parseDayBlockWeek } from "../lib/workoutActions";
import { useActiveWorkoutBar } from "../lib/useActiveWorkoutBar";
import { useT } from "../i18n/I18nContext";

const WIDTH = 360;
const HEIGHT = 150;
// Left/bottom padding widened from the original 10px to make room for
// y-axis weight labels and x-axis date labels — the chart used to be just a
// floating line with no scale, which read as "a bunch of dots" with no way
// to tell what any of them meant.
const PAD = { top: 16, right: 10, bottom: 20, left: 30 };

// Local (not UTC) Monday-start week key — history rows are grouped by the
// calendar week they fall in, so "Show more" reveals one week at a time
// instead of dumping the entire history in one paint.
function localWeekKey(iso: string): string {
  const d = new Date(iso);
  const mondayOffset = (d.getDay() + 6) % 7;
  const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - mondayOffset);
  return `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, "0")}-${String(monday.getDate()).padStart(2, "0")}`;
}

function formatWeekLabel(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  const monday = new Date(y, m - 1, d);
  return monday.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function buildChartYTicks(lo: number, hi: number): number[] {
  const range = hi - lo;
  const step = Math.max(1, Math.round(range / 3));
  const ticks: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) ticks.push(v);
  return ticks;
}

// Tapping an exercise in the Library used to do nothing (a documented known
// gap) — this is that page: heaviest weight / est. 1RM / best set volume /
// session count, an estimated-1RM trend line with PRs called out, and a
// history list. Ported from the design's `xd` view-model (Gym Tracker App.dc.html
// ~L1117-1136) — PR = a session's best estimated 1RM beats every session
// before it, computed server-side in `/api/progress/exercise-history`.
export default function ExerciseDetail() {
  const { exerciseId } = useParams<{ exerciseId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  // Coaching flow only (from CreateRoutine's "View in library" menu item on
  // a client's split) — shows the CLIENT's own history/chart/stats instead
  // of whichever admin happens to be looking, since those are what actually
  // matter for deciding what to prescribe.
  const forUserId = searchParams.get("forUserId");
  const forUserName = (location.state as { forUserName?: string } | null)?.forUserName ?? null;
  const hasFloatingBar = useActiveWorkoutBar();
  const { weightUnit } = useUserUnits();
  const { language } = useT();
  const [exercise, setExercise] = useState<Exercise | null>(null);
  const [history, setHistory] = useState<ExerciseHistoryRow[] | null>(null);
  const [repMax, setRepMax] = useState<RepMaxRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chartHoverIndex, setChartHoverIndex] = useState<number | null>(null);
  const chartSvgRef = useRef<SVGSVGElement | null>(null);
  const scrollRestoredRef = useRef(false);

  useEffect(() => {
    if (!exerciseId) return;
    getExercise(exerciseId).then(setExercise).catch((e) => setError(e.message));
    if (forUserId) {
      getAdminUserExerciseHistory(forUserId, exerciseId).then(setHistory).catch((e) => setError(e.message));
      getAdminUserRepMaxes(forUserId, [exerciseId]).then((rows) => setRepMax(rows[0] ?? null)).catch(() => {});
    } else {
      getExerciseHistory(exerciseId).then(setHistory).catch((e) => setError(e.message));
      getRepMaxes([exerciseId]).then((rows) => setRepMax(rows[0] ?? null)).catch(() => {});
    }
  }, [exerciseId, forUserId]);

  // Restores scroll position after returning from a history row's session —
  // a real route change, so this page unmounts.
  useEffect(() => {
    if (scrollRestoredRef.current || !history) return;
    scrollRestoredRef.current = true;
    const y = consumeReturnScroll();
    if (y) requestAnimationFrame(() => window.scrollTo(0, y));
  }, [history]);

  async function handleToggleFavorite() {
    if (!exercise) return;
    const next = !exercise.isFavorite;
    setExercise({ ...exercise, isFavorite: next });
    try {
      if (next) await favoriteExercise(exercise.id);
      else await unfavoriteExercise(exercise.id);
    } catch {
      setExercise((e) => (e ? { ...e, isFavorite: !next } : e));
    }
  }

  const chartRows = useMemo(() => (history ? history.slice(-16) : []), [history]);
  const recentFirst = useMemo(() => (history ? history.slice().reverse() : []), [history]);
  const [weeksShown, setWeeksShown] = useState(0);

  // First 3 sessions render immediately, un-grouped. Anything older is
  // bucketed by calendar week; "Show more" reveals one more week's worth
  // at a time, so a user who stops after a glance never paid for loading
  // (rendering) months of history rows.
  const initialRows = recentFirst.slice(0, 3);
  const olderWeekGroups = useMemo(() => {
    const rest = recentFirst.slice(3);
    const order: string[] = [];
    const byKey = new Map<string, ExerciseHistoryRow[]>();
    for (const row of rest) {
      const key = localWeekKey(row.date);
      if (!byKey.has(key)) {
        byKey.set(key, []);
        order.push(key);
      }
      byKey.get(key)!.push(row);
    }
    return order.map((key) => ({ key, rows: byKey.get(key)! }));
  }, [recentFirst]);
  const visibleWeekGroups = olderWeekGroups.slice(0, weeksShown);

  const heaviest = useMemo(
    () => (history?.length ? history.reduce((a, x) => (!a || x.topWeight > a.topWeight ? x : a)) : null),
    [history]
  );
  const bestE1 = useMemo(() => (history?.length ? history.reduce((a, x) => (!a || x.best > a.best ? x : a)) : null), [history]);
  const bestVol = useMemo(
    () => (history?.length ? history.reduce((a, x) => (!a || x.bestSetVolume > a.bestSetVolume ? x : a)) : null),
    [history]
  );

  const lo = chartRows.length ? Math.min(...chartRows.map((r) => r.best)) * 0.97 : 0;
  const hi = chartRows.length ? Math.max(...chartRows.map((r) => r.best)) * 1.02 : 1;
  const innerW = WIDTH - PAD.left - PAD.right;
  const innerH = HEIGHT - PAD.top - PAD.bottom;
  const xAt = (i: number) => (chartRows.length > 1 ? PAD.left + (i / (chartRows.length - 1)) * innerW : PAD.left + innerW / 2);
  const yAt = (v: number) => PAD.top + innerH - ((v - lo) / (hi - lo || 1)) * innerH;
  const linePath = chartRows.map((r, i) => `${i === 0 ? "M" : "L"} ${xAt(i)} ${yAt(r.best)}`).join(" ");
  const chartYTicks = buildChartYTicks(lo, hi);
  // Same "every Nth, always show the last" thinning as WeightChart's x-axis
  // dates — showing every point's date on a 16-point chart overlapped badly.
  function shouldShowChartDate(index: number, total: number): boolean {
    if (total <= 5) return true;
    const step = Math.max(1, Math.ceil(total / 5));
    return index % step === 0 || index === total - 1;
  }

  function formatDate(iso: string): string {
    return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  }

  function handleChartPointerMove(e: React.PointerEvent<SVGSVGElement>) {
    if (!chartSvgRef.current || chartRows.length === 0) return;
    const rect = chartSvgRef.current.getBoundingClientRect();
    const xInSvg = ((e.clientX - rect.left) / rect.width) * WIDTH;
    let nearest = 0;
    let nearestDist = Infinity;
    chartRows.forEach((_, i) => {
      const d = Math.abs(xAt(i) - xInSvg);
      if (d < nearestDist) {
        nearestDist = d;
        nearest = i;
      }
    });
    setChartHoverIndex(nearest);
  }

  if (error) {
    return (
      <div className="min-h-screen px-4 pt-3" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
        <BackButton variant="plain" />
        <p className="text-sm" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      </div>
    );
  }

  if (!exercise || !history) {
    return <div className="min-h-screen" style={{ background: "var(--color-bg)" }} />;
  }

  return (
    <div
      className={`min-h-screen px-4 ${hasFloatingBar ? "pb-[184px]" : "pb-28"} max-w-lg mx-auto flex flex-col gap-4 animate-gt-page`}
      style={{ background: "var(--color-bg)", color: "var(--color-text)" }}
    >
      <Nav />
      <div className="flex items-center gap-2">
        <BackButton variant="plain" />
        {forUserId && (
          <span className="text-xs font-medium px-2.5 py-1 rounded-full" style={{ background: "var(--color-surface)", color: "var(--color-neutral-400)" }}>
            Viewing {forUserName ?? "client"}'s history
          </span>
        )}
      </div>

      {exercise.gifPath && (
        // The source gifs are themselves roughly square — forcing them into
        // a wide rectangular hero (object-contain in a w-full box) left
        // pillarboxed bars on the sides. Making the frame itself a smaller,
        // centered square instead matches the content's own shape, so
        // there's no mismatched box around it and no stretching/upscaling.
        <div
          className="mx-auto rounded-2xl overflow-hidden animate-gt-pop"
          style={{ background: "var(--color-surface)", width: 220, height: 220 }}
        >
          <img src={exercise.gifPath} alt={`${exercise.name} demonstration`} loading="lazy" className="w-full h-full object-contain" />
        </div>
      )}

      <div className="flex items-start gap-3 animate-gt-rise" style={{ animationDelay: "60ms" }}>
        {!exercise.gifPath && (
          <span className="w-14 h-14 rounded-2xl flex items-center justify-center shrink-0" style={{ background: "var(--color-surface)" }}>
            <EntityImage name={exercise.name} imageUrl={exercise.imageUrl} thumbPath={exercise.thumbPath} demoImageUrl={exercise.demoImageUrl} />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="text-[22px] font-semibold leading-tight" style={{ fontFamily: "var(--font-display)" }}>
            {exercise.name}
          </div>
          <div className="text-xs capitalize" style={{ color: "var(--color-neutral-500)" }}>
            {[exercise.muscleGroups.join(", "), exercise.equipment, exercise.category].filter(Boolean).join(" · ")}
          </div>
        </div>
        {!forUserId && (
          <button
            onClick={handleToggleFavorite}
            aria-label={exercise.isFavorite ? "Unfavorite" : "Favorite"}
            className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
            style={{ background: "var(--color-surface)" }}
          >
            <Star size={18} weight={exercise.isFavorite ? "fill" : "regular"} color={exercise.isFavorite ? "#facc15" : "var(--color-neutral-400)"} />
          </button>
        )}
      </div>

      {(exercise.primaryMuscles?.length || exercise.secondaryMuscles?.length) && (
        <div className="flex flex-col gap-2 animate-gt-rise" style={{ animationDelay: "110ms" }}>
          {exercise.primaryMuscles && exercise.primaryMuscles.length > 0 && (
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] uppercase tracking-wide shrink-0" style={{ color: "var(--color-neutral-500)" }}>
                Primary
              </span>
              {exercise.primaryMuscles.map((m) => (
                <span
                  key={m}
                  className="text-xs capitalize px-2 py-0.5 rounded-full"
                  style={{ background: "var(--color-surface)", color: "var(--color-text)" }}
                >
                  {m}
                </span>
              ))}
            </div>
          )}
          {exercise.secondaryMuscles && exercise.secondaryMuscles.length > 0 && (
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] uppercase tracking-wide shrink-0" style={{ color: "var(--color-neutral-500)" }}>
                Secondary
              </span>
              {exercise.secondaryMuscles.map((m) => (
                <span
                  key={m}
                  className="text-xs capitalize px-2 py-0.5 rounded-full"
                  style={{ background: "var(--color-neutral-900)", color: "var(--color-neutral-400)" }}
                >
                  {m}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {(() => {
        const steps = exercise.instructionSteps?.[language] ?? exercise.instructionSteps?.en;
        const text = exercise.instructions?.[language] ?? exercise.instructions?.en;
        if (steps?.length) {
          return (
            <div className="rounded-2xl p-3 flex flex-col gap-2 animate-gt-rise" style={{ background: "var(--color-surface)", animationDelay: "160ms" }}>
              <span className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--color-neutral-500)" }}>
                How to perform
              </span>
              <ol className="flex flex-col gap-2 text-sm list-decimal list-inside" style={{ color: "var(--color-text)" }}>
                {steps.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>
            </div>
          );
        }
        if (text) {
          return (
            <div className="rounded-2xl p-3 flex flex-col gap-2 animate-gt-rise" style={{ background: "var(--color-surface)", animationDelay: "160ms" }}>
              <span className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--color-neutral-500)" }}>
                How to perform
              </span>
              <p className="text-sm" style={{ color: "var(--color-text)" }}>
                {text}
              </p>
            </div>
          );
        }
        return null;
      })()}

      {history.length === 0 ? (
        <EmptyState icon={Barbell} title="No history yet" message="Log this exercise in a workout and its stats, trend, and PRs will show up here." />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2">
            {[
              { icon: Trophy, label: "Heaviest weight", value: heaviest ? `${toDisplayWeight(heaviest.topWeight, weightUnit)} ${weightUnit}` : "-", sub: heaviest ? `× ${heaviest.topReps} · ${formatDate(heaviest.date)}` : "" },
              { icon: Lightning, label: "Est. 1RM", value: bestE1 ? `${toDisplayWeight(bestE1.best, weightUnit)} ${weightUnit}` : "-", sub: bestE1 ? formatDate(bestE1.date) : "" },
              { icon: Medal, label: "3RM", value: repMax?.threeRM != null ? `${toDisplayWeight(repMax.threeRM, weightUnit)} ${weightUnit}` : "-", sub: "" },
              { icon: Target, label: "5RM", value: repMax?.fiveRM != null ? `${toDisplayWeight(repMax.fiveRM, weightUnit)} ${weightUnit}` : "-", sub: "" },
              { icon: Stack, label: "Best set volume", value: bestVol ? `${formatCompactWeight(toDisplayWeight(bestVol.bestSetVolume, weightUnit))} ${weightUnit}` : "-", sub: bestVol ? `${toDisplayWeight(bestVol.bestSetWeight, weightUnit)} × ${bestVol.bestSetReps}` : "" },
              { icon: CalendarCheck, label: "Sessions", value: String(history.length), sub: history.length ? `Since ${formatDate(history[0].date)}` : "" },
            ].map((stat) => (
              <div key={stat.label} className="rounded-2xl p-3 flex flex-col gap-1" style={{ background: "var(--color-surface)" }}>
                <div className="flex items-center gap-1.5" style={{ color: "var(--color-neutral-500)" }}>
                  <stat.icon size={14} />
                  <span className="text-[11px]">{stat.label}</span>
                </div>
                <span className="text-lg font-semibold tabular-nums" style={{ fontFamily: "var(--font-display)" }}>
                  {stat.value}
                </span>
                <span className="text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
                  {stat.sub}
                </span>
              </div>
            ))}
          </div>

          {chartRows.length > 1 && (
            <div className="rounded-[20px] p-3.5" style={{ background: "var(--color-surface)" }}>
              <div className="flex items-center gap-1.5 mb-2">
                <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                  Estimated 1RM trend
                </span>
                <ChartInfoButton
                  title="Estimated 1RM trend"
                  description="One point per workout where you did this exercise. Each point is that session's best projected 1-rep max: every non-warmup set is run through a formula (weight × (1 + reps/30)) and the highest result is kept, so a set of 5 or 8 can count just as much as a single. Filled dots mark a personal record: a session that beat every one before it."
                />
              </div>
              <svg
                ref={chartSvgRef}
                viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
                className="w-full touch-pan-y"
                onPointerMove={handleChartPointerMove}
                onPointerLeave={() => setChartHoverIndex(null)}
                role="img"
                aria-label="Estimated 1RM over time"
              >
                {chartYTicks.map((v) => {
                  const y = yAt(v);
                  return (
                    <g key={v}>
                      <line x1={PAD.left} x2={WIDTH - PAD.right} y1={y} y2={y} stroke="var(--color-neutral-800)" strokeWidth={1} />
                      <text x={PAD.left - 6} y={y + 3} textAnchor="end" fontSize={9} fill="var(--color-neutral-500)">
                        {toDisplayWeight(v, weightUnit)}
                      </text>
                    </g>
                  );
                })}
                <path d={linePath} fill="none" stroke="var(--color-accent)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                {chartRows.map((r, i) => (
                  <circle
                    key={r.sessionId}
                    cx={xAt(i)}
                    cy={yAt(r.best)}
                    r={r.isPR ? 5.5 : 4}
                    fill={r.isPR ? "var(--color-accent)" : "var(--color-surface)"}
                    stroke="var(--color-accent)"
                    strokeWidth={r.isPR ? 0 : 1.5}
                  />
                ))}
                {chartRows.map((r, i) =>
                  shouldShowChartDate(i, chartRows.length) ? (
                    <text key={`date-${r.sessionId}`} x={xAt(i)} y={HEIGHT - PAD.bottom + 14} textAnchor="middle" fontSize={9} fill="var(--color-neutral-500)">
                      {formatDate(r.date)}
                    </text>
                  ) : null
                )}
                {chartHoverIndex !== null && (
                  <>
                    <line
                      x1={xAt(chartHoverIndex)}
                      x2={xAt(chartHoverIndex)}
                      y1={PAD.top}
                      y2={HEIGHT - PAD.bottom}
                      stroke="var(--color-neutral-500)"
                      strokeWidth={1}
                      strokeDasharray="2,2"
                    />
                    <circle cx={xAt(chartHoverIndex)} cy={yAt(chartRows[chartHoverIndex].best)} r={5} fill="var(--color-accent)" stroke="var(--color-surface)" strokeWidth={2} />
                  </>
                )}
              </svg>
              {chartHoverIndex !== null && (
                <div className="mt-2 text-xs rounded-lg px-2 py-1.5 inline-flex items-center gap-2" style={{ background: "var(--color-neutral-900)" }}>
                  <span style={{ color: "var(--color-neutral-400)" }}>{formatDate(chartRows[chartHoverIndex].date)}</span>
                  <span className="font-semibold tabular-nums">
                    {toDisplayWeight(chartRows[chartHoverIndex].best, weightUnit)} {weightUnit}
                  </span>
                  {chartRows[chartHoverIndex].isPR && <span style={{ color: "var(--color-accent)" }}>PR</span>}
                </div>
              )}
            </div>
          )}

          <div className="flex flex-col gap-2">
            <span className="text-[15px] font-semibold">History</span>
            {initialRows.map((row) => renderHistoryRow(row))}
            {visibleWeekGroups.map((group) => (
              <div key={group.key} className="flex flex-col gap-2">
                <div className="flex items-center gap-2 px-0.5 pt-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: "var(--color-neutral-500)" }}>
                    Week of {formatWeekLabel(group.key)}
                  </span>
                  <span className="flex-1 h-px" style={{ background: "var(--color-neutral-800)" }} />
                </div>
                {group.rows.map((row) => renderHistoryRow(row))}
              </div>
            ))}
            {weeksShown < olderWeekGroups.length && (
              <button
                onClick={() => setWeeksShown((n) => n + 1)}
                className="h-10 rounded-full text-sm font-semibold"
                style={{ border: "1px solid var(--color-neutral-700)", color: "var(--color-text)" }}
              >
                Show more
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );

  function renderHistoryRow(row: ExerciseHistoryRow) {
    // A client's individual session detail isn't something an admin owns/
    // can open (no admin override on that route) — the row just shows the
    // stats here instead of linking anywhere when viewing someone else's
    // history.
    const Tag: "div" | "button" = forUserId ? "div" : "button";
    // Power Split's auto-generated "Day X — Block Y, Week Z" reads as one
    // dense run-on string with an em dash in a title that's already
    // competing for space with the date and PR badges — re-formatted as
    // "Block Y · Week Z · Day X" instead, same separator style used
    // everywhere else in the app (e.g. StartWorkout's "Block 2 · Week 4").
    const dayBlockWeek = row.sessionName ? parseDayBlockWeek(row.sessionName) : null;
    const title = dayBlockWeek ? `${dayBlockWeek[1]} · ${dayBlockWeek[2]} · ${dayBlockWeek[0]}` : row.sessionName ?? "Freeform Workout";
    return (
      <Tag
        key={row.sessionId}
        onClick={
          forUserId
            ? undefined
            : () => {
                saveReturnScroll();
                navigate(`/session/${row.sessionId}?highlightExercise=${exerciseId}`);
              }
        }
        className="rounded-2xl p-3 flex flex-col gap-1 text-left"
        style={{ background: "var(--color-surface)" }}
      >
        <div className="flex items-center gap-2">
          <span className="flex-1 min-w-0 text-sm font-semibold whitespace-nowrap overflow-hidden text-ellipsis">{title}</span>
          {row.prBadges.length > 0 ? (
            <span className="flex items-center gap-1 shrink-0">
              {row.prBadges.map((b) => (
                <span key={b} className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ background: "var(--neon)", color: "#0a0a0a" }}>
                  {b}RM
                </span>
              ))}
            </span>
          ) : (
            row.isPR && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0" style={{ background: "var(--neon)", color: "#0a0a0a" }}>
                PR
              </span>
            )
          )}
          <span className="text-xs shrink-0" style={{ color: "var(--color-neutral-500)" }}>
            {formatDate(row.date)}
          </span>
        </div>
        <div className="text-xs" style={{ color: "var(--color-neutral-400)" }}>
          Est. 1RM {toDisplayWeight(row.best, weightUnit)} {weightUnit} · {formatCompactWeight(toDisplayWeight(row.volume, weightUnit))} {weightUnit} volume
        </div>
        <div className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
          {row.sets.map((s) => `${toDisplayWeight(s.weight, weightUnit)}×${s.reps}`).join(", ")}
        </div>
      </Tag>
    );
  }
}
