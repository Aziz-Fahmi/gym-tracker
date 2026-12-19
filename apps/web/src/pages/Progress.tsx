import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Barbell,
  HourglassMedium,
  TrendUp,
  TrendDown,
  Trophy,
  Medal,
  Scales,
  ChartLineUp,
  ChartBar,
  ChartPieSlice,
  Check,
  Eye,
  EyeSlash,
  Info,
  PencilSimple,
} from "@phosphor-icons/react";
import type { Icon } from "@phosphor-icons/react";
import { safeSetItem } from "../lib/safeStorage";
import {
  ActivityLogDto,
  BodyMetricLogDto,
  getBodyMetrics,
  getRank,
  getStrengthGrowth,
  listActivityLogs,
  listSessions,
  RankSnapshot,
  SessionDto,
  StrengthGrowthRow,
} from "../api";
import { Nav } from "../components/Nav";
import { SettingsButton } from "../components/SettingsButton";
import { WeeklyGoalRing } from "../components/WeeklyGoalRing";
import { ChartInfoButton } from "../components/ChartInfo";
import { dayKey, fromKey } from "../components/RangeCalendar";
import { DateRangeFilterCard } from "../components/DateRangeFilterCard";
import { WeightChart } from "../components/WeightChart";
import { MuscleDistribution } from "../components/MuscleDistribution";
import { WorkoutFrequencyChart } from "../components/WorkoutFrequencyChart";
import { SwipeBlocks } from "../components/SwipeBlocks";
import { EntityImage } from "../components/EntityImage";
import { StrengthInfoSheet } from "../components/StrengthInfoSheet";
import { TIER_COLOR, TIER_ICON, TIER_LABEL } from "../components/strengthTierMeta";
import { useUserUnits } from "../lib/units";
import { consumeReturnScroll, saveReturnScroll } from "../lib/returnScroll";
import { useActiveWorkoutBar } from "../lib/useActiveWorkoutBar";
import { useT } from "../i18n/I18nContext";

// Graphs the user can hide/unhide via the Edit toggle below, same pattern
// and persistence as Profile's own Show/hide sections. The summary stats up
// top (Weekly Goal ring, Workouts/Hours) stay put — these are the actual
// charts and lists further down the page.
const HIDEABLE_GRAPHS: { id: string; label: string; icon: Icon }[] = [
  { id: "mainLifts", label: "Main lifts", icon: Trophy },
  { id: "bodyweight", label: "Bodyweight", icon: Scales },
  { id: "overallStrength", label: "Overall strength", icon: ChartLineUp },
  { id: "topMovers", label: "Top movers", icon: Trophy },
  { id: "workoutFrequency", label: "Workout frequency", icon: ChartBar },
  { id: "muscleDistribution", label: "Muscle distribution", icon: ChartPieSlice },
  { id: "prTimeline", label: "PR timeline", icon: Medal },
];
const HIDDEN_GRAPHS_KEY = "progress.hiddenGraphs";
const EDIT_HINT_SEEN_KEY = "progress.editHintSeen";

// Persisted so that tapping into an exercise's detail page from Top Movers
// or the PR timeline and hitting back doesn't lose the date-range pick —
// this page fully unmounts/remounts on that round trip (a real route
// change), so plain useState would otherwise always reset it.
const RANGE_KEY = "gt-progress-range";

function loadProgressRange(): { rangeStart: number | null; rangeEnd: number | null } {
  try {
    const raw = sessionStorage.getItem(RANGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore — just start from defaults
  }
  return { rangeStart: null, rangeEnd: null };
}

function startOfWeek(d: Date): Date {
  const offset = (d.getDay() + 6) % 7; // Monday-first
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - offset);
}

function endOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
}

interface PrTimelineRow {
  date: string;
  exerciseId: string;
  exerciseName: string;
  badges: number[];
  weight: number;
  reps: number;
}

export default function Progress() {
  const navigate = useNavigate();
  const hasFloatingBar = useActiveWorkoutBar();
  const { t } = useT();
  const { weightUnit } = useUserUnits();
  const [sessions, setSessions] = useState<SessionDto[]>([]);
  const [activityLogs, setActivityLogs] = useState<ActivityLogDto[]>([]);
  const [bodyLogs, setBodyLogs] = useState<BodyMetricLogDto[]>([]);
  const restoredRange = useRef(loadProgressRange());
  const [rangeStart, setRangeStart] = useState<number | null>(restoredRange.current.rangeStart);
  const [rangeEnd, setRangeEnd] = useState<number | null>(restoredRange.current.rangeEnd);
  const [calendarExpanded, setCalendarExpanded] = useState(false);
  const [growth, setGrowth] = useState<{ overallGrowthPct: number | null; exercises: StrengthGrowthRow[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Moved here from Profile's old Rank card — this page is where strength
  // tracking already lives (growth %, PR timeline), so the main-lift tier
  // snapshot fits alongside it instead of its own crowded card on Profile.
  const [rank, setRank] = useState<RankSnapshot | null>(null);
  const [showStrengthInfo, setShowStrengthInfo] = useState(false);
  useEffect(() => {
    getRank()
      .then(setRank)
      .catch(() => {});
  }, []);
  const scrollRestoredRef = useRef(false);
  const [editingGraphs, setEditingGraphs] = useState(false);
  // Purely visual first-run nudge for the icon-only edit button, same as
  // Profile's — dismissed for good the first time it's actually tapped.
  const [editHintSeen, setEditHintSeen] = useState(() => localStorage.getItem(EDIT_HINT_SEEN_KEY) === "1");
  const [hiddenGraphs, setHiddenGraphs] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem(HIDDEN_GRAPHS_KEY);
      return new Set(raw ? JSON.parse(raw) : []);
    } catch {
      return new Set();
    }
  });
  function toggleGraphHidden(id: string) {
    setHiddenGraphs((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      safeSetItem(HIDDEN_GRAPHS_KEY, JSON.stringify([...next]));
      return next;
    });
  }

  useEffect(() => {
    listSessions().then(setSessions).catch((e) => setError(e.message));
    listActivityLogs().then(setActivityLogs).catch((e) => setError(e.message));
    getBodyMetrics().then(setBodyLogs).catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    try {
      sessionStorage.setItem(RANGE_KEY, JSON.stringify({ rangeStart, rangeEnd }));
    } catch {
      // ignore — worst case the range just doesn't survive a remount
    }
  }, [rangeStart, rangeEnd]);

  // Restores scroll position after returning from an exercise's detail page
  // opened from Top Movers or the PR timeline — a real route change, so
  // this page unmounts.
  useEffect(() => {
    if (scrollRestoredRef.current) return;
    scrollRestoredRef.current = true;
    const y = consumeReturnScroll();
    if (y) requestAnimationFrame(() => window.scrollTo(0, y));
  }, []);

  const hasExplicitRange = rangeStart != null;

  // The effective window every section on this page filters by: the
  // explicit calendar pick when one's set, otherwise the last 90 days — a
  // true "all time" default would leave "Overall Strength" with no
  // before/after split to compare (every set would land in "during"), so
  // this stays a bounded lookback even with the period pills gone.
  const { windowStart, windowEnd } = useMemo(() => {
    if (hasExplicitRange) {
      return { windowStart: fromKey(rangeStart!), windowEnd: endOfDay(fromKey(rangeEnd ?? rangeStart!)) };
    }
    const start = new Date();
    start.setDate(start.getDate() - 90);
    return { windowStart: start, windowEnd: new Date() };
  }, [hasExplicitRange, rangeStart, rangeEnd]);

  useEffect(() => {
    getStrengthGrowth({ from: windowStart.toISOString(), to: windowEnd.toISOString() })
      .then(setGrowth)
      .catch((e) => setError(e.message));
  }, [windowStart.getTime(), windowEnd.getTime()]);

  const standaloneActivityLogs = useMemo(() => activityLogs.filter((l) => !l.sessionId), [activityLogs]);

  const weekStart = startOfWeek(new Date());
  const doneThisWeek = [...sessions, ...standaloneActivityLogs].filter((h) => h.status === "completed" && new Date(h.date) >= weekStart).length;

  function inWindow(iso: string): boolean {
    const d = new Date(iso);
    return d >= windowStart && d <= windowEnd;
  }

  const periodSessions = useMemo(() => sessions.filter((s) => s.status === "completed" && inWindow(s.date)), [sessions, windowStart, windowEnd]);
  const periodActivityLogs = useMemo(
    () => standaloneActivityLogs.filter((l) => l.status === "completed" && inWindow(l.date)),
    [standaloneActivityLogs, windowStart, windowEnd]
  );
  const periodBodyLogs = useMemo(() => bodyLogs.filter((l) => inWindow(l.date)), [bodyLogs, windowStart, windowEnd]);

  const workoutsInPeriod = periodSessions.length + periodActivityLogs.length;
  // Workouts-per-week average over the selected range, for the Weekly Goal
  // ring when a custom date range is active — "this week" doesn't mean
  // anything once the user has picked their own window.
  const weeksInWindow = Math.max(1, (windowEnd.getTime() - windowStart.getTime()) / (7 * 86400000));
  const weeklyAverageInRange = hasExplicitRange ? Math.round((workoutsInPeriod / weeksInWindow) * 10) / 10 : null;
  const hoursInPeriod =
    periodSessions.reduce((sum, s) => {
      if (!s.finishedAt) return sum;
      const ms = new Date(s.finishedAt).getTime() - new Date(s.date).getTime();
      return sum + Math.max(0, ms) / 3600000;
    }, 0) + periodActivityLogs.reduce((sum, l) => sum + (l.durationSec ?? 0) / 3600, 0);

  const chartDates = useMemo(() => [...periodSessions.map((s) => s.date), ...periodActivityLogs.map((l) => l.date)], [periodSessions, periodActivityLogs]);

  const prTimeline = useMemo(() => {
    const rows: PrTimelineRow[] = [];
    for (const s of periodSessions) {
      for (const entry of s.entries) {
        for (const set of entry.sets) {
          if (set.prBadges?.length) {
            rows.push({ date: s.date, exerciseId: entry.exerciseId, exerciseName: entry.exercise.name, badges: set.prBadges, weight: set.weight, reps: set.reps });
          }
        }
      }
    }
    return rows.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 25);
  }, [periodSessions]);

  const calendarDates = useMemo(() => [...sessions.map((s) => s.date), ...standaloneActivityLogs.map((l) => l.date)], [sessions, standaloneActivityLogs]);

  const topMovers = growth?.exercises ?? [];
  const overall = growth?.overallGrowthPct ?? null;

  const today = new Date();
  const thisMonthStart = dayKey(new Date(today.getFullYear(), today.getMonth(), 1));
  const threeMonthsStart = dayKey(new Date(today.getFullYear(), today.getMonth() - 3, today.getDate()));
  const sixMonthsStart = dayKey(new Date(today.getFullYear(), today.getMonth() - 6, today.getDate()));
  const todayKey = dayKey(today);
  const rangePresets = [
    { label: t("progressPage.presetThisMonth"), start: thisMonthStart, end: todayKey },
    { label: t("progressPage.preset3Months"), start: threeMonthsStart, end: todayKey },
    { label: t("progressPage.preset6Months"), start: sixMonthsStart, end: todayKey },
  ];

  function jumpToDateFilter() {
    setCalendarExpanded(true);
  }

  return (
    <div className={`min-h-screen ${hasFloatingBar ? "pb-[184px]" : "pb-28"} max-w-lg mx-auto flex flex-col gap-4`} style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <Nav />
      {/* The date filter sticks right under the title once a range is
          actually picked, so it stays reachable (and visibly active) while
          scrolling through the sections it's filtering — merged into one
          sticky container with the title row rather than two independently
          sticky elements, which would just overlap at the same offset
          instead of stacking. */}
      <div className={`${hasExplicitRange ? "sticky top-0 z-20" : ""} flex flex-col gap-3 pt-[18px] pb-3`} style={{ background: "var(--color-bg)" }}>
        <div className="flex items-center justify-between gap-2 px-4 min-h-11">
          <div className="text-[32px] font-semibold" style={{ fontFamily: "var(--font-display)" }}>
            {t("progressPage.title")}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => {
                setEditingGraphs((v) => !v);
                if (!editHintSeen) {
                  setEditHintSeen(true);
                  safeSetItem(EDIT_HINT_SEEN_KEY, "1");
                }
              }}
              aria-label={editingGraphs ? "Done editing" : "Edit progress graphs"}
              className={`w-12 h-12 rounded-full flex items-center justify-center shrink-0 ${!editHintSeen && !editingGraphs ? "animate-gt-pulse-glow" : ""}`}
              style={{
                background: editingGraphs ? "var(--neon)" : "var(--color-surface)",
                color: editingGraphs ? "#0a0a0a" : "var(--color-text)",
                boxShadow: !editHintSeen && !editingGraphs ? "0 0 0 1px var(--neon), 0 0 12px var(--neon)" : undefined,
              }}
            >
              {editingGraphs ? <Check size={19} weight="bold" /> : <PencilSimple size={19} weight="bold" />}
            </button>
            <SettingsButton />
          </div>
        </div>
        {editingGraphs && (
          <div className="mx-4 flex flex-col gap-2 p-3 rounded-[20px] animate-gt-rise" style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-md)" }}>
            <div className="flex items-center justify-between gap-2 px-0.5">
              <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: "var(--color-neutral-500)" }}>
                Show / hide graphs
              </span>
              <button
                onClick={() => {
                  const allHidden = HIDEABLE_GRAPHS.every((g) => hiddenGraphs.has(g.id));
                  const next = allHidden ? new Set<string>() : new Set(HIDEABLE_GRAPHS.map((g) => g.id));
                  setHiddenGraphs(next);
                  safeSetItem(HIDDEN_GRAPHS_KEY, JSON.stringify([...next]));
                }}
                className="text-[12px] font-semibold"
                style={{ color: "var(--color-accent)" }}
              >
                {HIDEABLE_GRAPHS.every((g) => hiddenGraphs.has(g.id)) ? "Show all" : "Hide all"}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {HIDEABLE_GRAPHS.map((g) => {
                const hidden = hiddenGraphs.has(g.id);
                const GraphIcon = g.icon;
                return (
                  <button
                    key={g.id}
                    onClick={() => toggleGraphHidden(g.id)}
                    className="h-11 px-3 rounded-2xl flex items-center gap-2 text-[13px] font-semibold"
                    style={{
                      background: hidden ? "var(--color-neutral-900)" : "color-mix(in oklab, var(--color-accent) 12%, var(--color-neutral-900))",
                      color: hidden ? "var(--color-neutral-500)" : "var(--color-accent)",
                      border: hidden ? "1px solid var(--color-neutral-800)" : "1px solid var(--color-accent)",
                    }}
                  >
                    <GraphIcon size={15} weight="bold" />
                    <span className="flex-1 min-w-0 text-left truncate">{g.label}</span>
                    {hidden ? <EyeSlash size={15} weight="bold" /> : <Eye size={15} weight="bold" />}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {hasExplicitRange && (
          <div className="mx-4">
            <DateRangeFilterCard
              workoutDates={new Set(calendarDates.map((d) => dayKey(new Date(d))))}
              start={rangeStart}
              end={rangeEnd}
              expanded={calendarExpanded}
              onToggleExpanded={() => setCalendarExpanded((v) => !v)}
              onChange={(s, e) => {
                setRangeStart(s);
                setRangeEnd(e);
              }}
              placeholder={t("progressPage.last90Days")}
              presets={rangePresets}
            />
          </div>
        )}
      </div>

      {error && (
        <p className="text-sm px-4" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      {!hasExplicitRange && (
        <div className="mx-4">
          <DateRangeFilterCard
            workoutDates={new Set(calendarDates.map((d) => dayKey(new Date(d))))}
            start={rangeStart}
            end={rangeEnd}
            expanded={calendarExpanded}
            onToggleExpanded={() => setCalendarExpanded((v) => !v)}
            onChange={(s, e) => {
              setRangeStart(s);
              setRangeEnd(e);
            }}
            placeholder={t("progressPage.last90Days")}
            presets={rangePresets}
          />
        </div>
      )}

      <div className="px-4 grid gap-2" style={{ gridTemplateColumns: "1.35fr 1fr" }}>
        <WeeklyGoalRing doneThisWeek={doneThisWeek} infoDescription={t("progressPage.weeklyGoalDesc")} rangeAverage={weeklyAverageInRange} />
        <div className="flex flex-col gap-2">
          <div className="flex-1 rounded-[24px] p-3.5 flex flex-col items-center justify-center gap-1 text-center relative" style={{ background: "var(--color-surface)" }}>
            <span className="absolute top-2 right-2">
              <ChartInfoButton title={t("progressPage.workouts")} description={t("progressPage.workoutsDesc")} />
            </span>
            <span className="w-[42px] h-[42px] rounded-full flex items-center justify-center" style={{ background: "color-mix(in oklab, var(--neon) 14%, var(--color-neutral-900))" }}>
              <Barbell size={21} weight="fill" color="var(--color-accent)" />
            </span>
            <span className="text-[30px] font-semibold leading-tight" style={{ fontFamily: "var(--font-display)" }}>
              {workoutsInPeriod}
            </span>
            <span className="text-xs font-semibold" style={{ color: "var(--color-accent)" }}>
              {t("progressPage.workouts")}
            </span>
          </div>
          <div className="flex-1 rounded-[24px] p-3.5 flex flex-col items-center justify-center gap-1 text-center relative" style={{ background: "var(--color-surface)" }}>
            <span className="absolute top-2 right-2">
              <ChartInfoButton title={t("progressPage.hoursTrained")} description={t("progressPage.hoursTrainedDesc")} />
            </span>
            <span className="w-[42px] h-[42px] rounded-full flex items-center justify-center" style={{ background: "color-mix(in oklab, var(--neon) 14%, var(--color-neutral-900))" }}>
              <HourglassMedium size={21} weight="fill" color="var(--color-accent)" />
            </span>
            <span className="text-[30px] font-semibold leading-tight" style={{ fontFamily: "var(--font-display)" }}>
              {Math.round(hoursInPeriod)}
            </span>
            <span className="text-xs font-semibold" style={{ color: "var(--color-accent)" }}>
              {t("progressPage.hoursTrained")}
            </span>
          </div>
        </div>
      </div>

      {!hiddenGraphs.has("mainLifts") && rank && (
        <div className="mx-4 rounded-[20px] p-4 flex flex-col gap-2.5" style={{ background: "var(--color-surface)" }}>
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[15px] font-semibold">
              <Trophy size={16} weight="fill" color="var(--color-accent)" />
              Main Lifts
            </span>
            <button
              onClick={() => setShowStrengthInfo(true)}
              className="shrink-0 w-7 h-7 rounded-full flex items-center justify-center -mr-1"
              style={{ color: "var(--color-neutral-500)" }}
              aria-label="How lift tiers are calculated"
            >
              <Info size={15} />
            </button>
          </div>
          <div className="flex flex-col gap-1.5">
            {rank.lifts.map((lift) => {
              const TierIcon = TIER_ICON[lift.tier];
              const row = (
                <div className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl" style={{ background: "var(--color-neutral-900)" }}>
                  <div className="shrink-0 w-9 h-9 rounded-lg overflow-hidden">
                    {lift.image ? (
                      <EntityImage name={lift.image.name} imageUrl={lift.image.imageUrl} thumbPath={lift.image.thumbPath} demoImageUrl={lift.image.demoImageUrl} />
                    ) : (
                      <div className="w-full h-full rounded-lg" style={{ background: "var(--color-neutral-800)" }} />
                    )}
                  </div>
                  <span className="flex-1 text-xs" style={{ color: "var(--color-neutral-400)" }}>
                    {lift.label}
                  </span>
                  <span className="flex items-center gap-1 text-xs font-semibold shrink-0" style={{ color: TIER_COLOR[lift.tier] }}>
                    {TierIcon && <TierIcon size={11} weight="fill" />}
                    {TIER_LABEL[lift.tier]}
                  </span>
                </div>
              );
              return lift.exerciseId ? (
                <Link key={lift.key} to={`/exercise/${lift.exerciseId}`}>
                  {row}
                </Link>
              ) : (
                <div key={lift.key}>{row}</div>
              );
            })}
          </div>
          {showStrengthInfo && <StrengthInfoSheet standards={rank.liftStandards} onClose={() => setShowStrengthInfo(false)} />}
        </div>
      )}

      {!hiddenGraphs.has("bodyweight") && (
        <div className="mx-4">
          <div className="flex items-center gap-1.5 mb-2 px-0.5">
            <Scales size={16} weight="fill" color="var(--color-accent)" />
            <span className="text-[15px] font-semibold">{t("progressPage.bodyweight")}</span>
          </div>
          <WeightChart logs={periodBodyLogs} unit={weightUnit} onChanged={() => getBodyMetrics().then(setBodyLogs).catch((e) => setError((e as Error).message))} />
        </div>
      )}

      {!hiddenGraphs.has("overallStrength") && (
        <div className="mx-4 rounded-[20px] p-4 flex flex-col items-center gap-1.5 text-center" style={{ background: "var(--color-surface)" }}>
        <div className="flex items-center gap-1.5">
          <ChartLineUp size={16} weight="fill" color="var(--color-accent)" />
          <span className="text-sm font-semibold" style={{ color: "var(--color-neutral-400)" }}>
            {t("progressPage.overallStrength")}
          </span>
          <ChartInfoButton title={t("progressPage.overallStrength")} description={t("progressPage.overallStrengthDesc")} />
        </div>
        {overall == null ? (
          <>
            <p className="text-sm py-1" style={{ color: "var(--color-neutral-500)" }}>
              {t("progressPage.notEnoughData")}
            </p>
            <button onClick={jumpToDateFilter} className="h-9 px-4 rounded-full text-xs font-semibold" style={{ background: "var(--color-accent-900)", color: "var(--color-accent)" }}>
              {t("progressPage.adjustDateRange")}
            </button>
          </>
        ) : (
          <>
            <div className="flex items-center gap-1.5">
              {overall >= 0 ? <TrendUp size={26} weight="bold" color="var(--color-accent)" /> : <TrendDown size={26} weight="bold" color="var(--danger)" />}
              <span className="text-[38px] font-bold leading-none" style={{ fontFamily: "var(--font-display)", color: overall >= 0 ? "var(--color-accent)" : "var(--danger)" }}>
                {overall >= 0 ? "+" : ""}
                {overall}%
              </span>
            </div>
            <span className="text-[13px] font-semibold" style={{ color: "var(--color-accent)" }}>
              {t("progressPage.vsStart")}
            </span>
          </>
        )}
        </div>
      )}

      {!hiddenGraphs.has("topMovers") && (
        <div className="mx-4 flex flex-col gap-2">
        <div className="flex items-center gap-1.5 px-0.5">
          <Trophy size={16} weight="fill" color="var(--color-accent)" />
          <span className="text-[15px] font-semibold">{t("progressPage.topMovers")}</span>
          <ChartInfoButton title={t("progressPage.topMovers")} description={t("progressPage.topMoversDesc")} extra={<TopMoversExplainer />} />
        </div>
        {topMovers.length === 0 ? (
          <p className="text-sm px-0.5" style={{ color: "var(--color-neutral-500)" }}>
            {t("progressPage.topMoversEmpty")}
          </p>
        ) : (
          <SwipeBlocks
            items={topMovers}
            blockSize={5}
            renderItem={(row) => (
              <div
                key={row.exerciseId}
                onClick={() => {
                  saveReturnScroll();
                  navigate(`/exercise/${row.exerciseId}`);
                }}
                className="rounded-2xl p-3.5 flex items-center gap-3 cursor-pointer"
                style={{ background: "var(--color-surface)" }}
              >
                <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                  <span className="text-[14px] font-semibold truncate">{row.name}</span>
                  <span className="text-[13px] font-semibold" style={{ color: "var(--color-accent)" }}>
                    {row.baseline}kg → {row.current}kg
                  </span>
                </div>
                <span
                  className="shrink-0 text-sm font-bold px-2.5 py-1 rounded-full"
                  style={{
                    background: row.growthPct >= 0 ? "var(--color-accent-900)" : "color-mix(in oklab, var(--danger) 18%, transparent)",
                    color: row.growthPct >= 0 ? "var(--color-accent-200)" : "var(--danger)",
                  }}
                >
                  {row.growthPct >= 0 ? "+" : ""}
                  {row.growthPct}%
                </span>
              </div>
            )}
          />
        )}
        </div>
      )}

      {!hiddenGraphs.has("workoutFrequency") && (
        <div className="mx-4">
          <WorkoutFrequencyChart dates={chartDates} externalRange={hasExplicitRange ? { start: windowStart, end: windowEnd } : null} />
        </div>
      )}

      {!hiddenGraphs.has("muscleDistribution") && <MuscleDistribution sessions={periodSessions} />}

      {!hiddenGraphs.has("prTimeline") && (
        <div className="mx-4 flex flex-col gap-2">
        <div className="flex items-center gap-1.5 px-0.5">
          <Medal size={16} weight="fill" color="var(--color-accent)" />
          <span className="text-[15px] font-semibold">{t("progressPage.prTimeline")}</span>
          <ChartInfoButton title={t("progressPage.prTimeline")} description={t("progressPage.prTimelineDesc")} />
        </div>
        {prTimeline.length === 0 ? (
          <p className="text-sm px-0.5" style={{ color: "var(--color-neutral-500)" }}>
            {t("progressPage.prTimelineEmpty")}
          </p>
        ) : (
          <SwipeBlocks
            items={prTimeline}
            blockSize={5}
            renderItem={(row, i) => (
              <div
                key={i}
                onClick={() => {
                  saveReturnScroll();
                  navigate(`/exercise/${row.exerciseId}`);
                }}
                className="rounded-2xl p-3 pl-3.5 flex items-center gap-3 cursor-pointer"
                style={{ background: "var(--color-surface)" }}
              >
                <span className="w-9 h-9 shrink-0 rounded-full flex items-center justify-center" style={{ background: "color-mix(in oklab, var(--neon) 16%, var(--color-neutral-900))" }}>
                  <Trophy size={16} weight="fill" color="var(--color-accent)" />
                </span>
                <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                  <span className="text-[14px] font-semibold truncate">{row.exerciseName}</span>
                  <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                    {row.weight}kg × {row.reps} · {new Date(row.date).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                  </span>
                </div>
                <span className="shrink-0 text-xs font-semibold px-2.5 py-1 rounded-full" style={{ background: "var(--color-accent-900)", color: "var(--color-accent-200)" }}>
                  {row.badges.map((n) => `${n}RM`).join(" & ")}
                </span>
              </div>
            )}
          />
        )}
        </div>
      )}
    </div>
  );
}

// Worked example inside Top Movers' info popup — the formula alone
// ("estimated 1RM") doesn't explain *why* an estimate is used at all, so
// this walks through one concrete before/after pair with the actual Epley
// math, color-coded the same way the growth badges on the cards above it
// are (neutral "before", accent "during"/growth).
function TopMoversExplainer() {
  return (
    <div className="flex flex-col gap-2.5 mt-1 rounded-xl p-3" style={{ background: "var(--color-neutral-900)" }}>
      <span className="text-xs font-semibold" style={{ color: "var(--color-accent)" }}>
        Why estimated, not your actual lift?
      </span>
      <p className="text-[12px] leading-snug" style={{ color: "var(--color-neutral-400)" }}>
        A true 1 rep max is rarely tested. The Epley formula turns any set into one number, so different rep ranges can still be compared fairly:
      </p>
      <span
        className="self-center text-[11px] font-semibold px-2.5 py-1 rounded-full tabular-nums"
        style={{ background: "var(--color-neutral-800)", color: "var(--color-text)" }}
      >
        e1RM = weight × (1 + reps ÷ 30)
      </span>
      <div className="flex items-center gap-2">
        <div className="flex-1 rounded-lg p-2 flex flex-col gap-0.5 text-center" style={{ background: "var(--color-neutral-800)" }}>
          <span className="text-[9px] font-semibold uppercase tracking-wide" style={{ color: "var(--color-neutral-500)" }}>
            Before
          </span>
          <span className="text-[13px] font-semibold">60kg × 8</span>
          <span className="text-[11px]" style={{ color: "var(--color-neutral-300)" }}>
            ≈ <b>76kg</b> e1RM
          </span>
        </div>
        <TrendUp size={16} color="var(--color-accent)" weight="bold" className="shrink-0" />
        <div
          className="flex-1 rounded-lg p-2 flex flex-col gap-0.5 text-center"
          style={{ background: "color-mix(in oklab, var(--color-accent) 16%, var(--color-neutral-900))" }}
        >
          <span className="text-[9px] font-semibold uppercase tracking-wide" style={{ color: "var(--color-accent-200)" }}>
            During
          </span>
          <span className="text-[13px] font-semibold" style={{ color: "var(--color-accent)" }}>
            65kg × 6
          </span>
          <span className="text-[11px]" style={{ color: "var(--color-accent-200)" }}>
            ≈ <b>78kg</b> e1RM
          </span>
        </div>
      </div>
      <span className="self-center text-sm font-bold" style={{ color: "var(--color-accent)" }}>
        +2.6% growth
      </span>
      <p className="text-[11px] leading-snug" style={{ color: "var(--color-neutral-500)" }}>
        Heavier weight, fewer reps. Raw weight alone can't show which set was harder, the estimate can.
      </p>
    </div>
  );
}
