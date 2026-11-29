import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { ArrowCounterClockwise, Barbell, CaretDown, CaretRight, MagnifyingGlass, SlidersHorizontal, X } from "@phosphor-icons/react";
import { ActivityLogDto, getDailyTip, getUser, listActivityLogs, listSessions, SessionDto, TipDetail, updateUser } from "../api";
import { getTipIcon } from "../lib/tipIcons";
import { Nav } from "../components/Nav";
import { FeedSection } from "../components/FeedSection";
import { FriendSuggestions } from "../components/FriendSuggestions";
import { NotificationsBell } from "../components/NotificationsBell";
import { MuscleGroupFilterSheet } from "../components/MuscleGroupFilterSheet";
import { dayKey } from "../components/RangeCalendar";
import { DateRangeFilterCard } from "../components/DateRangeFilterCard";
import { getWeeklyGoal, shouldShowGoalNudge, startOfWeek } from "../lib/weeklyGoal";
import { consumeReturnScroll } from "../lib/returnScroll";
import { useActiveWorkoutBar } from "../lib/useActiveWorkoutBar";
import { useT } from "../i18n/I18nContext";

const FEED_SCOPE_KEY = "gt-home-feed-scope";

// The new Home — a feed/recovery screen only. Starting a workout, managing
// routines, activities and the exercise library all moved to the Workout tab
// (see WorkoutHub.tsx) to match the design handoff's IA (Gym Tracker
// App.dc.html's `rt.home` no longer has a "Start Workout" button or a
// settings gear — only Profile keeps the gear now).
export default function Home() {
  const navigate = useNavigate();
  const hasFloatingBar = useActiveWorkoutBar();
  const { t, tRaw } = useT();
  const [sessions, setSessions] = useState<SessionDto[]>([]);
  const [activityLogs, setActivityLogs] = useState<ActivityLogDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [feedMuscles, setFeedMuscles] = useState<string[]>([]);
  // Persisted (not just local state) so that tapping into someone's profile
  // from the "Everyone" tab and then hitting back doesn't dump the user onto
  // "My workouts" — this page fully unmounts/remounts on that round trip (a
  // real route change), so plain useState would otherwise always reset to
  // the default.
  const [feedScope, setFeedScope] = useState<"mine" | "everyone">(() => {
    try {
      return sessionStorage.getItem(FEED_SCOPE_KEY) === "everyone" ? "everyone" : "mine";
    } catch {
      return "mine";
    }
  });
  const scrollRestoredRef = useRef(false);
  const [rangeStart, setRangeStart] = useState<number | null>(null);
  const [rangeEnd, setRangeEnd] = useState<number | null>(null);
  const [calendarExpanded, setCalendarExpanded] = useState(false);
  const [muscleSheetOpen, setMuscleSheetOpen] = useState(false);
  // Whether to show the weekly-goal toast this visit — decided ONCE, after
  // the real session list has loaded, not recomputed on every render. Before
  // that first load resolves, `sessions` is `[]`, so `doneThisWeek` reads as
  // 0 and `goalRemaining` looks bigger than it really is — recomputing the
  // show/hide condition live against that briefly-wrong number meant the
  // toast could mount, then get yanked back out the instant real data
  // arrived and revealed the goal was already met (or just hidden until
  // tomorrow but caught before the flag was readable) — reading as a flash
  // that appears and vanishes almost immediately instead of either not
  // showing at all or staying up for its normal few seconds.
  const [showGoalToast, setShowGoalToast] = useState<boolean | null>(null);
  const [sessionsLoaded, setSessionsLoaded] = useState(false);
  // Starts from the cached (localStorage) value for an instant first paint,
  // then reconciles against the server — same source of truth as
  // WeeklyGoalRing, so a target set on one device doesn't look "reset" here.
  const [weeklyGoal, setWeeklyGoal] = useState(getWeeklyGoal);
  const [weeklyGoalLoaded, setWeeklyGoalLoaded] = useState(false);
  const [dailyTip, setDailyTip] = useState<TipDetail | null>(null);
  const [hideDailyTip, setHideDailyTip] = useState(false);

  useEffect(() => {
    getDailyTip()
      .then(setDailyTip)
      .catch(() => {});
  }, []);

  useEffect(() => {
    listSessions()
      .then(setSessions)
      .catch((e) => setError(e.message))
      .finally(() => setSessionsLoaded(true));
  }, []);

  // Standalone (non-workout) activity logs count toward the weekly goal too
  // — Progress.tsx's ring already includes them, and this toast needs to
  // agree with that number instead of under-counting sessions only.
  useEffect(() => {
    listActivityLogs().then(setActivityLogs).catch(() => {});
  }, []);

  useEffect(() => {
    getUser()
      .then((u) => {
        setWeeklyGoal(u.weeklyGoal);
        setHideDailyTip(u.hideDailyTip);
      })
      .catch(() => {})
      .finally(() => setWeeklyGoalLoaded(true));
  }, []);

  function handleHideDailyTip() {
    setHideDailyTip(true);
    updateUser({ hideDailyTip: true }).catch(() => {});
  }

  function handleShowDailyTip() {
    setHideDailyTip(false);
    updateUser({ hideDailyTip: false }).catch(() => {});
  }

  useEffect(() => {
    try {
      sessionStorage.setItem(FEED_SCOPE_KEY, feedScope);
    } catch {
      // ignore — worst case the tab just doesn't survive a remount
    }
  }, [feedScope]);

  // Restores scroll position after returning from a profile opened via the
  // feed/friend suggestions — a real route change, so this page unmounts.
  useEffect(() => {
    if (scrollRestoredRef.current || !sessionsLoaded) return;
    scrollRestoredRef.current = true;
    const y = consumeReturnScroll();
    if (y) requestAnimationFrame(() => window.scrollTo(0, y));
  }, [sessionsLoaded]);

  // The filters panel sits inline in the page flow (not a portal), so without
  // this the body scrolls right along behind it — same lock MediaViewer/
  // other full-screen overlays use.
  useEffect(() => {
    if (!filtersOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [filtersOpen]);

  function toggleFeedMuscle(m: string) {
    setFeedMuscles((prev) => (prev.includes(m) ? prev.filter((x) => x !== m) : [...prev, m]));
  }

  function resetFilters() {
    setFeedMuscles([]);
    setRangeStart(null);
    setRangeEnd(null);
  }

  const weekStart = startOfWeek(new Date());
  const standaloneActivityLogs = activityLogs.filter((l) => !l.sessionId);
  const doneThisWeek = [...sessions, ...standaloneActivityLogs].filter((h) => h.status === "completed" && new Date(h.date) >= weekStart).length;
  const goalRemaining = Math.max(0, weeklyGoal - doneThisWeek);

  useEffect(() => {
    if (!sessionsLoaded || !weeklyGoalLoaded || showGoalToast != null) return;
    setShowGoalToast(goalRemaining > 0 && shouldShowGoalNudge());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionsLoaded, weeklyGoalLoaded]);

  const availableFeedMuscles = Array.from(new Set(sessions.flatMap((s) => s.entries.flatMap((e) => e.exercise.muscleGroups))));
  // Reuses whatever exercises already came down with the sessions list (no
  // extra fetch) purely as a source of cover photos for the muscle sheet —
  // same tile design as the exercise picker/library's muscle filter.
  const libraryExercises = sessions.flatMap((s) => s.entries.map((e) => e.exercise));
  const workoutDayKeys = new Set(sessions.filter((s) => s.status === "completed").map((s) => dayKey(new Date(s.date))));
  const activeFilterCount = feedMuscles.length + (rangeStart != null ? 1 : 0);

  const resultCount = sessions.filter((s) => {
    if (s.status !== "completed") return false;
    if (rangeStart != null) {
      const k = dayKey(new Date(s.date));
      if (rangeEnd != null ? k < rangeStart || k > rangeEnd : k !== rangeStart) return false;
    }
    const musclesInSession = s.entries.flatMap((e) => e.exercise.muscleGroups);
    if (feedMuscles.length && !feedMuscles.some((m) => musclesInSession.includes(m))) return false;
    return true;
  }).length;

  return (
    <div className={`min-h-screen ${hasFloatingBar ? "pb-[184px]" : "pb-28"} max-w-lg mx-auto`} style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <Nav />
      <div
        className="sticky top-0 z-20 flex items-center justify-between gap-2 px-4 pt-[30px] pb-3 min-h-11"
        style={{ background: "var(--color-bg)" }}
      >
        <div className="text-[32px] font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          {t("home.title")}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <NotificationsBell />
          <button
            onClick={() => navigate("/friends")}
            aria-label={t("home.search")}
            className="w-12 h-12 rounded-full flex items-center justify-center"
            style={{ background: "var(--color-surface)", color: "var(--color-text)" }}
          >
            <MagnifyingGlass size={20} weight="bold" />
          </button>
          <button
            onClick={() => setFiltersOpen((v) => !v)}
            aria-label={t("home.filters")}
            className="relative w-12 h-12 shrink-0 rounded-full flex items-center justify-center"
            style={{
              background: activeFilterCount || filtersOpen ? "var(--neon)" : "var(--color-surface)",
              color: activeFilterCount || filtersOpen ? "#0a0a0a" : "var(--color-text)",
            }}
          >
            <SlidersHorizontal size={21} weight="bold" />
            {activeFilterCount > 0 && (
              <span
                className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full text-[11px] font-bold flex items-center justify-center"
                style={{ background: "var(--color-text)", color: "var(--color-bg)" }}
              >
                {activeFilterCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {filtersOpen && (
        <div
          className="sticky top-[76px] z-20 mx-4 mb-3 rounded-[20px] p-3.5 flex flex-col gap-3 animate-gt-modal"
          style={{ background: "var(--color-surface)", maxHeight: "calc(100vh - 100px)", overflowY: "auto" }}
        >
          <div className="flex items-center justify-between">
            <span className="text-[15px] font-semibold">{t("home.filters")}</span>
            <button onClick={resetFilters} className="flex items-center gap-1.5 text-[13px] font-semibold" style={{ color: "var(--color-accent)" }}>
              <ArrowCounterClockwise size={13} weight="bold" />
              {t("home.reset")}
            </button>
          </div>

          <DateRangeFilterCard
            workoutDates={workoutDayKeys}
            start={rangeStart}
            end={rangeEnd}
            expanded={calendarExpanded}
            onToggleExpanded={() => setCalendarExpanded((v) => !v)}
            onChange={(s, e) => {
              setRangeStart(s);
              setRangeEnd(e);
            }}
            placeholder={t("home.anyDate")}
          />

          {availableFeedMuscles.length === 0 ? (
            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] tracking-[0.08em] uppercase" style={{ color: "var(--color-neutral-500)" }}>
                {t("home.musclesTrained")}
              </span>
              <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                {t("home.noTaggedExercises")}
              </span>
            </div>
          ) : (
            // Same card shape as the date-range filter above it — icon chip +
            // uppercase sublabel + value + chevron — instead of a thin
            // bordered pill, so the two filters read as a matched pair.
            <button
              onClick={() => setMuscleSheetOpen(true)}
              className="h-14 px-4 rounded-2xl text-left flex items-center gap-3"
              style={{
                border: `1.5px solid ${feedMuscles.length ? "var(--color-accent)" : "var(--color-neutral-800)"}`,
                background: feedMuscles.length ? "color-mix(in oklab, var(--color-accent) 10%, var(--color-surface))" : "var(--color-surface)",
              }}
            >
              <span className="w-9 h-9 rounded-full flex items-center justify-center shrink-0" style={{ background: "color-mix(in oklab, var(--neon) 16%, var(--color-neutral-900))" }}>
                <SlidersHorizontal size={17} weight="bold" color="var(--color-accent)" />
              </span>
              <span className="flex-1 min-w-0 flex flex-col">
                <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: "var(--color-neutral-500)" }}>
                  {t("home.musclesTrained")}
                </span>
                <span className="text-[15px] font-semibold truncate" style={{ color: feedMuscles.length ? "var(--color-accent)" : "var(--color-text)" }}>
                  {feedMuscles.length ? feedMuscles.map((m) => tRaw(`muscles.${m}`)).join(", ") : t("library.allMuscleGroups")}
                </span>
              </span>
              <CaretDown size={14} weight="bold" />
            </button>
          )}

          <button onClick={() => setFiltersOpen(false)} className="btn-primary h-14 rounded-2xl w-full flex items-center justify-center text-[15px] font-semibold">
            {t("home.showResult")} {resultCount} {resultCount === 1 ? t("home.result") : t("home.results")}
          </button>
        </div>
      )}

      {muscleSheetOpen && (
        <MuscleGroupFilterSheet
          exercises={libraryExercises}
          selected={feedMuscles}
          onToggle={toggleFeedMuscle}
          onClear={() => setFeedMuscles([])}
          onClose={() => setMuscleSheetOpen(false)}
          resultCount={resultCount}
        />
      )}

      {error && (
        <p className="text-sm px-4 mb-4" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      {showGoalToast && <WeeklyGoalToast doneThisWeek={doneThisWeek} weeklyGoal={weeklyGoal} goalRemaining={goalRemaining} />}

      <FriendSuggestions />

      {dailyTip && !hideDailyTip && <DailyTipCard tip={dailyTip} onHide={handleHideDailyTip} />}
      {dailyTip && hideDailyTip && <ShowDailyTipRow onShow={handleShowDailyTip} />}

      <div className="flex flex-col gap-3 px-4 mb-6">
        <div className="grid grid-cols-2 p-1 rounded-full" style={{ background: "var(--color-surface)" }}>
          <button
            onClick={() => setFeedScope("mine")}
            className="h-[34px] rounded-full text-[13px] font-semibold"
            style={{ background: feedScope === "mine" ? "var(--neon)" : "transparent", color: feedScope === "mine" ? "#0a0a0a" : "var(--color-text)" }}
          >
            {t("home.feedMine")}
          </button>
          <button
            onClick={() => setFeedScope("everyone")}
            className="h-[34px] rounded-full text-[13px] font-semibold"
            style={{ background: feedScope === "everyone" ? "var(--neon)" : "transparent", color: feedScope === "everyone" ? "#0a0a0a" : "var(--color-text)" }}
          >
            {t("home.feedEveryone")}
          </button>
        </div>

        <FeedSection muscles={feedMuscles} rangeStart={rangeStart} rangeEnd={rangeEnd} scope={feedScope} />
      </div>
    </div>
  );
}

// One random-but-stable (same all day, see GET /api/tips/daily) tip, full
// text shown right here instead of just a title. Tapping the body opens the
// tip's own page for the source; the X hides the whole card (see
// ShowDailyTipRow below for how it comes back). Icon/color come from the
// tip's own category, same icon-first language as every other card in the
// app.
function DailyTipCard({ tip, onHide }: { tip: TipDetail; onHide: () => void }) {
  const navigate = useNavigate();
  const Icon = getTipIcon(tip.category.icon);
  return (
    <div className="mx-4 rounded-2xl p-3.5 flex flex-col gap-2.5 mb-4 animate-gt-rise" style={{ background: "var(--color-surface)" }}>
      <div className="flex items-center gap-3">
        <span
          className="w-10 h-10 rounded-full flex items-center justify-center shrink-0"
          style={{ background: `color-mix(in oklab, ${tip.category.color} 22%, var(--color-neutral-900))` }}
        >
          <Icon size={18} weight="duotone" color={tip.category.color} />
        </span>
        <div className="flex-1 min-w-0 flex flex-col gap-0.5">
          <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: "var(--color-neutral-500)" }}>
            Tip of the day · {tip.category.name}
          </span>
          <span className="text-[14px] font-semibold leading-tight">{tip.title}</span>
        </div>
        <button
          onClick={onHide}
          aria-label="Hide tip of the day"
          className="w-7 h-7 rounded-full flex items-center justify-center shrink-0"
          style={{ background: "var(--color-neutral-900)" }}
        >
          <X size={13} color="var(--color-neutral-500)" />
        </button>
      </div>
      <button onClick={() => navigate(`/tips/${tip.id}`)} className="text-left">
        <p className="text-[13px] leading-relaxed" style={{ color: "var(--color-neutral-300)" }}>
          {tip.body}
        </p>
        <span className="text-[12px] font-semibold inline-flex items-center gap-1 mt-1.5" style={{ color: "var(--color-accent)" }}>
          See source <CaretRight size={11} />
        </span>
      </button>
    </div>
  );
}

// Shown in place of the full card once the user hides it for the day — a
// single tappable row so turning it back on is just as easy as turning it
// off, instead of burying the switch in a settings page nobody would find.
function ShowDailyTipRow({ onShow }: { onShow: () => void }) {
  return (
    <button
      onClick={onShow}
      className="mx-4 h-11 rounded-2xl flex items-center justify-center gap-1.5 mb-4 text-[13px] font-semibold"
      style={{ background: "var(--color-surface)", color: "var(--color-neutral-400)" }}
    >
      Tip of the day is hidden, tap to show
    </button>
  );
}

const TOAST_VISIBLE_MS = 5000;
const TOAST_EXIT_MS = 350;

// An iOS-style floating banner — slides down from the top, sits for a few
// seconds, then slides back out on its own. No dismissal is persisted
// anywhere, so it reappears every time this page mounts (i.e. every time the
// user comes back to Home), which is the point — a lightweight per-visit
// nudge, not a one-time announcement.
function WeeklyGoalToast({ doneThisWeek, weeklyGoal, goalRemaining }: { doneThisWeek: number; weeklyGoal: number; goalRemaining: number }) {
  const navigate = useNavigate();
  const { t } = useT();
  const [visible, setVisible] = useState(false);
  const [mounted, setMounted] = useState(true);
  // Horizontal swipe-to-dismiss, iOS notification style — live-follows the
  // finger while dragging (no transition), then either flings fully off
  // screen past the threshold or snaps back if the swipe wasn't committed.
  // `draggedRef` suppresses the tap-to-open navigation for the same gesture
  // that just dismissed/snapped the card back, so a swipe never also
  // double-fires as a click.
  const [dragX, setDragX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const draggedRef = useRef(false);

  useEffect(() => {
    const showTimer = setTimeout(() => setVisible(true), 20);
    const hideTimer = setTimeout(() => setVisible(false), TOAST_VISIBLE_MS);
    return () => {
      clearTimeout(showTimer);
      clearTimeout(hideTimer);
    };
  }, []);

  useEffect(() => {
    if (visible) return;
    const unmountTimer = setTimeout(() => setMounted(false), TOAST_EXIT_MS);
    return () => clearTimeout(unmountTimer);
  }, [visible]);

  if (!mounted) return null;

  function handlePointerDown(e: React.PointerEvent<HTMLButtonElement>) {
    dragStartRef.current = { x: e.clientX, y: e.clientY };
    draggedRef.current = false;
    setIsDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function handlePointerMove(e: React.PointerEvent<HTMLButtonElement>) {
    const start = dragStartRef.current;
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(dy)) {
      draggedRef.current = true;
      setDragX(dx);
    }
  }

  function handlePointerUp(e: React.PointerEvent<HTMLButtonElement>) {
    const start = dragStartRef.current;
    dragStartRef.current = null;
    setIsDragging(false);
    if (!start) return;
    const dx = e.clientX - start.x;
    if (Math.abs(dx) > 70) {
      setDragX(dx > 0 ? 600 : -600);
      setVisible(false);
    } else {
      setDragX(0);
    }
  }

  function handleClick() {
    if (draggedRef.current) {
      draggedRef.current = false;
      return;
    }
    navigate("/goal-nudge", { state: { doneThisWeek, weeklyGoal, goalRemaining } });
  }

  return createPortal(
    <div className="fixed top-0 left-0 right-0 z-[70] flex justify-center px-4 pt-3 pointer-events-none">
      <button
        onClick={handleClick}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="pointer-events-auto w-full max-w-[420px] rounded-2xl px-3.5 py-3 flex items-center gap-3 text-left"
        style={{
          background: "var(--color-surface)",
          border: "1px solid var(--color-neutral-800)",
          boxShadow: "var(--shadow-md)",
          backdropFilter: "blur(16px)",
          touchAction: "pan-y",
          transform: `translateY(${visible ? "0" : "-130%"}) translateX(${dragX}px)`,
          opacity: visible ? Math.max(0, 1 - Math.abs(dragX) / 300) : 0,
          transition: isDragging ? "none" : `transform ${TOAST_EXIT_MS}ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity ${TOAST_EXIT_MS}ms ease`,
        }}
      >
        <span className="w-10 h-10 rounded-full flex items-center justify-center shrink-0" style={{ background: "var(--neon)" }}>
          <Barbell size={18} weight="fill" color="#0a0a0a" />
        </span>
        <div className="flex-1 min-w-0">
          <div className="text-[13px] font-semibold leading-snug">
            {goalRemaining} {goalRemaining === 1 ? t("home.goalMoreWorkouts") : t("home.goalMoreWorkoutsPlural")} {t("home.goalToHit")}
          </div>
          <div className="h-1.5 rounded-full mt-1.5" style={{ background: "var(--color-neutral-800)" }}>
            <div className="h-full rounded-full transition-all" style={{ width: `${(doneThisWeek / weeklyGoal) * 100}%`, background: "var(--neon)" }} />
          </div>
          <div className="text-[11px] mt-1" style={{ color: "var(--color-neutral-400)" }}>
            {doneThisWeek} {t("home.goalDoneOfWeek")} {weeklyGoal} {t("home.goalDoneThisWeek")}
          </div>
        </div>
      </button>
    </div>,
    document.body
  );
}
