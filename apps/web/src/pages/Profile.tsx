import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowElbowDownRight, CaretRight, Barbell, Bed, Bookmark, Check, Crown, Eye, EyeSlash, Flame, ListPlus, PencilSimple, PersonSimpleRun, Repeat, Trash, CalendarBlank, Scales, Stack, Trophy, Images } from "@phosphor-icons/react";
import type { Icon } from "@phosphor-icons/react";
import {
  ActivityLogDto,
  deleteActivityLog,
  deleteSession,
  getBodyMetrics,
  getExercises,
  getRepMaxes,
  getUser,
  listActivityLogs,
  listSessions,
  listSessionsMedia,
  mergeSessionMedia,
  SessionDto,
  SessionMediaDto,
  BodyMetricLogDto,
  startActivityLog,
  updateUser,
  UserDto,
} from "../api";
import { WeightChart } from "../components/WeightChart";
import { PRTable } from "../components/PRTable";
import { BestLift, UserCard, UserCardSkeleton } from "../components/UserCard";
import { RankCard } from "../components/RankCard";
import { CurrentWeekStrip } from "../components/CurrentWeekStrip";
import { dayKey } from "../components/RangeCalendar";
import { DateRangeFilterCard } from "../components/DateRangeFilterCard";
import { MuscleRecovery } from "../components/MuscleRecovery";
import { useActiveWorkoutBar } from "../lib/useActiveWorkoutBar";
import { safeSetItem } from "../lib/safeStorage";
import { collectProgressPhotos } from "../lib/progressPhotos";
import { GallerySection } from "../components/GallerySection";
import { EmptyState } from "../components/FeedSection";
import { Nav } from "../components/Nav";
import { SettingsButton } from "../components/SettingsButton";
import { formatDateEU } from "../lib/dateFormat";
import { Collapsible } from "../components/Collapsible";
import { useExpandScroll } from "../lib/useExpandScroll";
import { useConfirm } from "../components/ConfirmDialog";
import { usePromptPair } from "../components/PromptDialog";
import { DropdownMenu } from "../components/DropdownMenu";
import { AddToRoutineModal } from "../components/AddToRoutineModal";
import { SingleDatePickerModal } from "../components/SingleDatePickerModal";
import { Toast } from "../components/Toast";
import { addSessionAsDayToRoutines, getWorkoutName, parseDayBlockWeek, parseSplitAndDay, saveSessionAsRoutine } from "../lib/workoutActions";
import { toDisplayDistance, toDisplayWeight, useUserUnits, WeightUnit } from "../lib/units";
import { useT } from "../i18n/I18nContext";

type HistoryItem = { kind: "session"; date: string; data: SessionDto } | { kind: "activity"; date: string; data: ActivityLogDto };

function startOfWeek(d: Date): Date {
  const offset = (d.getDay() + 6) % 7; // Monday-first
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - offset);
}

// Consecutive weeks (walking backward from this week) with at least one
// completed workout/activity. The current week doesn't break the streak just
// for not having a workout yet — it simply isn't counted until it does,
// since the week in progress hasn't "failed" yet.
function computeWeekStreak(items: Array<{ date: string; status: string }>): number {
  const weekStarts = new Set(items.filter((i) => i.status === "completed").map((i) => startOfWeek(new Date(i.date)).getTime()));
  if (weekStarts.size === 0) return 0;
  let cursor = startOfWeek(new Date());
  if (!weekStarts.has(cursor.getTime())) cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() - 7);
  let streak = 0;
  while (weekStarts.has(cursor.getTime())) {
    streak++;
    cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() - 7);
  }
  return streak;
}

// Full days since the last completed workout/activity — pairs with the
// streak above to show both sides of consistency: how long a run has been
// going, and how long it's been since the last one.
function computeRestDays(items: Array<{ date: string; status: string }>): number {
  const completedTimes = items.filter((i) => i.status === "completed").map((i) => new Date(i.date).getTime());
  if (completedTimes.length === 0) return 0;
  const lastMs = Math.max(...completedTimes);
  return Math.max(0, Math.floor((Date.now() - lastMs) / 86400000));
}

// Sections the user can hide/unhide via the Edit toggle below — everything
// except the user card and Previous Workouts, which always stay visible.
// Persisted to localStorage (a per-device display preference, not account
// data) so a hidden section stays hidden across visits.
const HIDEABLE_SECTIONS: { id: string; label: string; icon: Icon }[] = [
  { id: "rank", label: "Rank", icon: Crown },
  { id: "muscleRecovery", label: "Muscle recovery", icon: Flame },
  { id: "calendar", label: "Calendar", icon: CalendarBlank },
  { id: "gallery", label: "Gallery", icon: Images },
  { id: "bodyweight", label: "Bodyweight", icon: Scales },
  { id: "personalRecords", label: "Personal records", icon: Trophy },
];
const HIDDEN_SECTIONS_KEY = "profile.hiddenSections";
const EDIT_HINT_SEEN_KEY = "profile.editHintSeen";

// Persisted the same way Progress persists its own date range — so
// switching to another tab and back (e.g. Home -> Profile) doesn't lose
// the picked range, same expectation the user has for Progress.
const PROFILE_RANGE_KEY = "gt-profile-range";

function loadProfileRange(): { rangeStart: number | null; rangeEnd: number | null } {
  try {
    const raw = sessionStorage.getItem(PROFILE_RANGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore — just start from defaults
  }
  return { rangeStart: null, rangeEnd: null };
}

// Renders a workout title as a nested hierarchy — Block/Week/Day or
// Split/Day — instead of one run-on string. Each level past the first is
// indented further right and prefixed with a down-right elbow arrow, like
// descending into nested folders, with size/weight shrinking per level so
// the outermost (Block, or the routine's own name) reads as the most
// prominent line.
function HierarchyLabel({ levels }: { levels: { text: string; color: string; size: number; weight: 500 | 600 | 700; uppercase?: boolean }[] }) {
  return (
    <div className="flex-1 min-w-0 flex flex-col gap-0.5 py-0.5">
      {levels.map((lvl, i) => (
        <div key={i} className="flex items-center gap-1" style={{ paddingLeft: i * 10 }}>
          {i > 0 && <ArrowElbowDownRight size={11} color="var(--color-neutral-600)" className="shrink-0" />}
          <span
            className={`truncate leading-tight ${lvl.uppercase ? "tracking-[0.04em] uppercase" : ""}`}
            style={{ fontSize: lvl.size, fontWeight: lvl.weight, color: lvl.color }}
          >
            {lvl.text}
          </span>
        </div>
      ))}
    </div>
  );
}

export default function Profile() {
  const navigate = useNavigate();
  const { t } = useT();
  const { confirm, dialog } = useConfirm();
  const { promptPair, dialog: promptPairDialog } = usePromptPair();
  const { weightUnit, distanceUnit } = useUserUnits();
  // Reserve extra bottom space when FloatingWorkoutBar is showing, so its
  // fixed pill doesn't land on top of this page's own bottom buttons
  // (e.g. the workouts-history "Show all" toggle).
  const hasFloatingBar = useActiveWorkoutBar();
  const [user, setUser] = useState<UserDto | null>(null);
  const [sessionsRaw, setSessionsRaw] = useState<SessionDto[]>([]);
  const [media, setMedia] = useState<SessionMediaDto[]>([]);
  const [activityLogs, setActivityLogs] = useState<ActivityLogDto[]>([]);
  const [logs, setLogs] = useState<BodyMetricLogDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const restoredRange = useRef(loadProfileRange());
  const [rangeStart, setRangeStart] = useState<number | null>(restoredRange.current.rangeStart);
  const [rangeEnd, setRangeEnd] = useState<number | null>(restoredRange.current.rangeEnd);
  useEffect(() => {
    try {
      sessionStorage.setItem(PROFILE_RANGE_KEY, JSON.stringify({ rangeStart, rangeEnd }));
    } catch {
      // ignore — worst case the range just doesn't survive a remount
    }
  }, [rangeStart, rangeEnd]);
  // Whether the Progress-style DateRangeFilterCard's own calendar drill-down
  // is open — distinct from the outer Collapsible's open/closed state.
  const [rangeCardExpanded, setRangeCardExpanded] = useState(false);
  const calendarScroll = useExpandScroll();
  const galleryScroll = useExpandScroll();
  const bodyweightScroll = useExpandScroll();
  const prTableScroll = useExpandScroll();
  const [addingToRoutineSession, setAddingToRoutineSession] = useState<SessionDto | null>(null);
  const [repeatingActivityLog, setRepeatingActivityLog] = useState<ActivityLogDto | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [galleryShowAll, setGalleryShowAll] = useState(false);
  const [bestLifts, setBestLifts] = useState<BestLift[]>([]);
  const [exerciseNameById, setExerciseNameById] = useState<Map<string, string>>(new Map());
  const [editingSections, setEditingSections] = useState(false);
  // Purely visual first-run nudge for the icon-only edit button — a pulse
  // glow instead of caption text, matching the no-plain-text design
  // direction. Dismissed for good the first time the button is actually
  // tapped, not just viewed, so it only ever shows once per device.
  const [editHintSeen, setEditHintSeen] = useState(() => localStorage.getItem(EDIT_HINT_SEEN_KEY) === "1");
  const [hiddenSections, setHiddenSections] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem(HIDDEN_SECTIONS_KEY);
      return new Set(raw ? JSON.parse(raw) : []);
    } catch {
      return new Set();
    }
  });
  function toggleSectionHidden(id: string) {
    setHiddenSections((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      safeSetItem(HIDDEN_SECTIONS_KEY, JSON.stringify([...next]));
      return next;
    });
  }

  // Merged at render time, not stored as state — see FeedSection.tsx's copy
  // of this comment for why (a slow listSessions() resolving after the fast
  // listSessionsMedia() merge would otherwise wipe thumbnails back out).
  // Memoized because this rebuilds a new array (with new object references,
  // one per session, each potentially carrying a multi-MB base64 photo) —
  // recomputing that on literally every render of this page (every click,
  // every unrelated bit of state changing anywhere on it) is what made
  // everything downstream that reads `sessions` — the Calendar's workout
  // dots, Gallery, streak/rest-day stats — feel laggy, since each one's own
  // `useMemo` saw a "changed" `sessions` reference and recomputed too, even
  // when nothing about the actual data had changed.
  const sessions = useMemo(() => mergeSessionMedia(sessionsRaw, media), [sessionsRaw, media]);

  // Memoized — passed to the memo'd WeightChart as `onChanged`; a fresh
  // function reference every render (plain function declarations get a new
  // one just like arrow functions do) would defeat that memo and force
  // WeightChart to re-render (recompute/redraw its chart) on every unrelated
  // Profile state change, e.g. tapping a day on the Calendar above it.
  const refreshMetrics = useCallback(async () => {
    try {
      setLogs(await getBodyMetrics());
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  // Same memoization reasoning, for the memo'd RangeCalendar.
  const handleRangeChange = useCallback((s: number | null, e: number | null) => {
    setRangeStart(s);
    setRangeEnd(e);
  }, []);

  // Same memoization reasoning as `refreshMetrics` above, for the memo'd PRTable.
  const handleSavePrTable = useCallback((ids: string[]) => {
    setUser((prev) => (prev ? { ...prev, prTableExerciseIds: ids } : prev));
    updateUser({ prTableExerciseIds: ids }).catch((e) => setError((e as Error).message));
  }, []);

  useEffect(() => {
    getUser().then(setUser).catch((e) => setError(e.message));
    refreshSessions();
    refreshActivityLogs();
    refreshMetrics();
    getExercises()
      .then((exs) => setExerciseNameById(new Map(exs.map((e) => [e.id, e.name]))))
      .catch(() => {});
    // Progress-photo thumbnails only — deliberately not on the critical path,
    // see sessions.ts/Home.tsx for why.
    listSessionsMedia().then(setMedia).catch(() => {});
  }, []);

  function refreshSessions() {
    listSessions().then(setSessionsRaw).catch((e) => setError(e.message));
  }

  // Best-lifts podium on the UserCard. If the user has hand-picked exercises
  // for the card (Account Settings), those exact 3 show in that order —
  // even with no real 1RM yet (shown as "—"), since they explicitly asked
  // for that slot. Otherwise it auto-picks the top 3 by *actual* 1RM across
  // every exercise ever logged — a real logged single-rep set, not an Epley
  // estimate (the bigger PR table below also shows this same realized 1RM).
  useEffect(() => {
    const chosenIds = user?.cardExerciseIds?.length ? user.cardExerciseIds.slice(0, 3) : null;

    if (chosenIds) {
      getRepMaxes(chosenIds)
        .then((rows) => {
          const byRow = new Map(rows.map((r) => [r.exerciseId, r]));
          setBestLifts(
            chosenIds.map((id) => ({ exerciseId: id, name: exerciseNameById.get(id) ?? "Exercise", oneRM: byRow.get(id)?.oneRMActual ?? null }))
          );
        })
        .catch(() => {});
      return;
    }

    const byId = new Map<string, string>();
    for (const s of sessions) for (const e of s.entries) byId.set(e.exercise.id, e.exercise.name);
    const ids = [...byId.keys()];
    if (ids.length === 0) {
      setBestLifts([]);
      return;
    }
    getRepMaxes(ids)
      .then((rows) => {
        const top = rows
          .filter((r) => r.oneRMActual != null)
          .sort((a, b) => (b.oneRMActual as number) - (a.oneRMActual as number))
          .slice(0, 3)
          .map((r) => ({ exerciseId: r.exerciseId, name: byId.get(r.exerciseId) ?? "Exercise", oneRM: r.oneRMActual as number }));
        setBestLifts(top);
      })
      .catch(() => {});
  }, [sessions, user?.cardExerciseIds, exerciseNameById]);

  function refreshActivityLogs() {
    listActivityLogs().then(setActivityLogs).catch((e) => setError(e.message));
  }

  async function handleDeleteSession(session: SessionDto) {
    const ok = await confirm(`Are you sure you want to delete the workout from ${formatDateEU(session.date)}?`);
    if (!ok) return;
    try {
      await deleteSession(session.id);
      refreshSessions();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleDeleteActivityLog(log: ActivityLogDto) {
    const ok = await confirm(`Are you sure you want to delete this ${log.activity.name} entry?`);
    if (!ok) return;
    try {
      await deleteActivityLog(log.id);
    } catch (err) {
      // Already gone server-side (stale row from a double tap, or it was
      // just removed by another tab/action) — refresh either way since the
      // end result the user wants (row gone) already holds.
      if (!/not found/i.test((err as Error).message)) {
        setError((err as Error).message);
        return;
      }
    }
    refreshActivityLogs();
  }

  // Starts a brand-new activity log pre-filled from a past one instead of
  // picking the activity from scratch and retyping its usual target — for a
  // recurring activity (a weekly Judo class, say) that's the whole point of
  // repeating it. Uses the past log's actual logged duration as the new
  // target, since that's a better guess at "how long this usually takes"
  // than whatever target (if any) was originally set.
  async function handleRepeatActivityLog(log: ActivityLogDto) {
    try {
      const started = await startActivityLog(log.activityId, undefined, {
        targetDurationSec: log.durationSec ?? log.targetDurationSec,
        notes: log.notes,
      });
      navigate(`/activity/${started.id}`);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  // The other half of "repeat" — for a day that's already happened (or just
  // skipping the live timer entirely, e.g. logging this week's Judo after
  // the fact with the same duration as always), this writes a completed
  // entry straight into history on the chosen day instead of opening a live
  // session for it.
  async function handleRepeatActivityLogOnDay(log: ActivityLogDto, date: Date) {
    try {
      const iso = date.toISOString();
      await startActivityLog(log.activityId, undefined, {
        date: iso,
        status: "completed",
        finishedAt: iso,
        durationSec: log.durationSec ?? log.targetDurationSec,
        notes: log.notes,
      });
      refreshActivityLogs();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleSaveAsRoutine(session: SessionDto) {
    const result = await promptPair("Name your new split", [
      { label: "Split name", icon: Stack, defaultValue: "" },
      { label: "Workout name", icon: Barbell, defaultValue: getWorkoutName(session) },
    ]);
    if (!result) return;
    const [splitName, workoutName] = result;
    if (!splitName) return;
    try {
      await saveSessionAsRoutine(session, splitName, workoutName || getWorkoutName(session));
      navigate("/workout/routines");
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function handleConfirmAddToRoutine(programIds: string[]) {
    const session = addingToRoutineSession;
    setAddingToRoutineSession(null);
    if (!session) return;
    try {
      await addSessionAsDayToRoutines(session, programIds, getWorkoutName(session));
      setToast("Added to split");
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // The "no routines yet" branch of AddToRoutineModal — builds a brand-new
  // routine straight from this workout instead of making the user cancel
  // out, go create one by hand, and lose the workout they were trying to add.
  async function handleCreateRoutineFromSession(name: string, dayLabel: string) {
    const session = addingToRoutineSession;
    setAddingToRoutineSession(null);
    if (!session) return;
    try {
      await saveSessionAsRoutine(session, name, dayLabel);
      setToast("Split created");
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const standaloneActivityLogs = useMemo(() => activityLogs.filter((l) => !l.sessionId), [activityLogs]);

  const history = useMemo<HistoryItem[]>(() => {
    const items: HistoryItem[] = [
      ...sessions.map((s): HistoryItem => ({ kind: "session", date: s.date, data: s })),
      ...standaloneActivityLogs.map((l): HistoryItem => ({ kind: "activity", date: l.date, data: l })),
    ];
    return items.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [sessions, standaloneActivityLogs]);

  function inRange(iso: string): boolean {
    if (rangeStart == null) return true;
    const k = dayKey(new Date(iso));
    return rangeEnd != null ? k >= rangeStart && k <= rangeEnd : k === rangeStart;
  }

  const visibleHistory = useMemo(() => history.filter((h) => inRange(h.date)), [history, rangeStart, rangeEnd]);

  // Unfiltered (all-time) version of hoursTrained, for the UserCard —
  // that card is a permanent account summary, not scoped to whatever date
  // range happens to be selected in the Calendar section below it.
  const allTimeHoursTrained = useMemo(() => {
    const completed = sessions.filter((s) => s.status === "completed");
    const completedActivities = standaloneActivityLogs.filter((l) => l.status === "completed");
    return (
      completed.reduce((sum, s) => {
        if (!s.finishedAt) return sum;
        const ms = new Date(s.finishedAt).getTime() - new Date(s.date).getTime();
        return sum + Math.max(0, ms) / 3600000;
      }, 0) + completedActivities.reduce((sum, l) => sum + (l.durationSec ?? 0) / 3600, 0)
    );
  }, [sessions, standaloneActivityLogs]);
  const allTimeWorkoutsCompleted = useMemo(
    () =>
      sessions.filter((s) => s.status === "completed").length +
      standaloneActivityLogs.filter((l) => l.status === "completed").length,
    [sessions, standaloneActivityLogs]
  );

  const calendarDates = useMemo(() => [...sessions.map((s) => s.date), ...standaloneActivityLogs.map((l) => l.date)], [sessions, standaloneActivityLogs]);
  // Memoized so the memo'd RangeCalendar below doesn't see a "new" Set
  // (recreated inline) and bail out of its own memoization on every render.
  const workoutDateKeys = useMemo(() => new Set(calendarDates.map((d) => dayKey(new Date(d)))), [calendarDates]);
  const weekStreak = useMemo(() => computeWeekStreak([...sessions, ...standaloneActivityLogs]), [sessions, standaloneActivityLogs]);
  const restDays = useMemo(() => computeRestDays([...sessions, ...standaloneActivityLogs]), [sessions, standaloneActivityLogs]);
  // Every workout/activity photo (not just a session's cover shot) —
  // offered to the Bodyweight card's "Compare progress photos" alongside
  // dedicated bodyweight-log photos, since that's realistically where most
  // people's progress photos actually end up. Bodyweight-log photos aren't
  // included here (empty bodyLogs arg) — WeightChart already merges those
  // in itself with their real logged weight.
  const workoutComparePhotos = useMemo(() => collectProgressPhotos(sessions, activityLogs, []), [sessions, activityLogs]);
  const visibleLogs = useMemo(() => logs.filter((l) => inRange(l.date)), [logs, rangeStart, rangeEnd]);
  const latestWeightKg = useMemo(() => {
    const withWeight = logs.filter((l) => l.weight != null).sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    return withWeight[0]?.weight ?? null;
  }, [logs]);

  const weekStart = startOfWeek(new Date());

  // Most recent date with an actual photo/video, across both sessions and
  // activity logs — same media criteria GallerySection itself uses. Lets the
  // gallery default to the week that actually has something instead of
  // always "this week", which showed a misleading "No matches" the moment
  // this week happened to be empty even though older photos exist.
  const mostRecentMediaDate = useMemo(() => {
    let latest: Date | null = null;
    for (const s of sessions) {
      if (s.status === "completed" && s.mediaUrl) {
        const d = new Date(s.date);
        if (!latest || d > latest) latest = d;
      }
    }
    for (const l of activityLogs) {
      if (l.status === "completed" && l.media && l.media.length > 0) {
        const d = new Date(l.date);
        if (!latest || d > latest) latest = d;
      }
    }
    for (const l of logs) {
      if (l.imageUrl) {
        const d = new Date(l.date);
        if (!latest || d > latest) latest = d;
      }
    }
    return latest;
  }, [sessions, activityLogs, logs]);
  const galleryDefaultWeekStart = mostRecentMediaDate && mostRecentMediaDate < weekStart ? startOfWeek(mostRecentMediaDate) : weekStart;
  const galleryDefaultWeekEnd =
    mostRecentMediaDate && mostRecentMediaDate < weekStart
      ? new Date(galleryDefaultWeekStart.getFullYear(), galleryDefaultWeekStart.getMonth(), galleryDefaultWeekStart.getDate() + 6)
      : new Date();

  // Default to just the current week — an explicit date-range pick from the
  // calendar above always wins over that default (the user went out of their
  // way to ask for a specific range, so narrowing it further to "this week"
  // on top of that would silently hide things they asked for).
  const hasExplicitRangeFilter = rangeStart != null;
  const currentWeekHistory = useMemo(
    () => visibleHistory.filter((h) => new Date(h.date) >= weekStart),
    [visibleHistory, weekStart]
  );
  // An empty "this week" used to leave the whole section blank — show the
  // last 3 workouts instead (with a nudge banner above explaining why
  // they're not from this week) so the section never just looks dead.
  const noWorkoutsThisWeek = !hasExplicitRangeFilter && !showAll && currentWeekHistory.length === 0 && visibleHistory.length > 0;

  // "Show all" used to render every workout you've ever logged in one go —
  // fine for a handful, but a long history meant a huge DOM dump the moment
  // you tapped the button. Instead it reveals one calendar week at a time,
  // growing as you actually scroll down (via the sentinel below), so weeks
  // you never scroll to never get rendered at all.
  const weekGroups = useMemo(() => {
    const groups: { weekStart: number; items: HistoryItem[] }[] = [];
    for (const item of visibleHistory) {
      const ws = startOfWeek(new Date(item.date)).getTime();
      const last = groups[groups.length - 1];
      if (last && last.weekStart === ws) last.items.push(item);
      else groups.push({ weekStart: ws, items: [item] });
    }
    return groups;
  }, [visibleHistory]);
  const [weeksShown, setWeeksShown] = useState(2);
  const loadMoreRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showAll || hasExplicitRangeFilter) return;
    const el = loadMoreRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) setWeeksShown((n) => n + 2);
      },
      { rootMargin: "200px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [showAll, hasExplicitRangeFilter, weekGroups.length]);

  const rowsShown = hasExplicitRangeFilter
    ? visibleHistory
    : showAll
    ? weekGroups.slice(0, weeksShown).flatMap((g) => g.items)
    : noWorkoutsThisWeek
    ? visibleHistory.slice(0, 3)
    : currentWeekHistory;
  const hasMoreThanCurrentWeek = !hasExplicitRangeFilter && visibleHistory.length > (showAll ? currentWeekHistory.length : rowsShown.length);
  const hasMoreWeeksToLoad = showAll && !hasExplicitRangeFilter && weeksShown < weekGroups.length;

  return (
    <div
      className={`min-h-screen ${hasFloatingBar ? "pb-[184px]" : "pb-28"} max-w-lg mx-auto flex flex-col gap-4`}
      style={{ background: "var(--color-bg)", color: "var(--color-text)" }}
    >
      <Nav />
      <div className="sticky top-0 z-20 flex flex-col gap-3 pt-[30px] pb-3" style={{ background: "var(--color-bg)" }}>
        <div className="flex items-center justify-between gap-2 px-4 min-h-11">
          <div className="text-[32px] font-semibold" style={{ fontFamily: "var(--font-display)" }}>
            {t("profile.title")}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => {
                setEditingSections((v) => !v);
                if (!editHintSeen) {
                  setEditHintSeen(true);
                  safeSetItem(EDIT_HINT_SEEN_KEY, "1");
                }
              }}
              aria-label={editingSections ? "Done editing" : "Edit profile sections"}
              className={`w-12 h-12 rounded-full flex items-center justify-center shrink-0 ${!editHintSeen && !editingSections ? "animate-gt-pulse-glow" : ""}`}
              style={{
                background: editingSections ? "var(--neon)" : "var(--color-surface)",
                color: editingSections ? "#0a0a0a" : "var(--color-text)",
                boxShadow: !editHintSeen && !editingSections ? "0 0 0 1px var(--neon), 0 0 12px var(--neon)" : undefined,
              }}
            >
              {editingSections ? <Check size={19} weight="bold" /> : <PencilSimple size={19} weight="bold" />}
            </button>
            <SettingsButton />
          </div>
        </div>

        {editingSections && (
          <div className="flex flex-col gap-2 mx-4 p-3 rounded-[20px] animate-gt-rise" style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-md)" }}>
            <div className="flex items-center justify-between gap-2 px-0.5">
              <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: "var(--color-neutral-500)" }}>
                Show / hide sections
              </span>
              <button
                onClick={() => {
                  const allHidden = HIDEABLE_SECTIONS.every((s) => hiddenSections.has(s.id));
                  const next = allHidden ? new Set<string>() : new Set(HIDEABLE_SECTIONS.map((s) => s.id));
                  setHiddenSections(next);
                  safeSetItem(HIDDEN_SECTIONS_KEY, JSON.stringify([...next]));
                }}
                className="text-[12px] font-semibold"
                style={{ color: "var(--color-accent)" }}
              >
                {HIDEABLE_SECTIONS.every((s) => hiddenSections.has(s.id)) ? "Show all" : "Hide all"}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {HIDEABLE_SECTIONS.map((s) => {
                const hidden = hiddenSections.has(s.id);
                const SectionIcon = s.icon;
                return (
                  <button
                    key={s.id}
                    onClick={() => toggleSectionHidden(s.id)}
                    className="h-11 px-3 rounded-2xl flex items-center gap-2 text-[13px] font-semibold"
                    style={{
                      background: hidden ? "var(--color-neutral-900)" : "color-mix(in oklab, var(--color-accent) 12%, var(--color-neutral-900))",
                      color: hidden ? "var(--color-neutral-500)" : "var(--color-accent)",
                      border: hidden ? "1px solid var(--color-neutral-800)" : "1px solid var(--color-accent)",
                    }}
                  >
                    <SectionIcon size={15} weight="bold" />
                    <span className="flex-1 min-w-0 text-left truncate">{s.label}</span>
                    {hidden ? <EyeSlash size={15} weight="bold" /> : <Eye size={15} weight="bold" />}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {hasExplicitRangeFilter && (
          <div className="mx-4">
            <DateRangeFilterCard
              workoutDates={workoutDateKeys}
              start={rangeStart}
              end={rangeEnd}
              expanded={rangeCardExpanded}
              onToggleExpanded={() => setRangeCardExpanded((v) => !v)}
              onChange={handleRangeChange}
              placeholder={t("home.anyDate")}
            />
          </div>
        )}
      </div>

      {error && (
        <p className="text-sm px-4" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      {user ? (
        <UserCard
          user={user}
          weightUnit={weightUnit}
          latestWeightKg={latestWeightKg}
          bestLifts={bestLifts}
          weekStreak={weekStreak}
          hoursTrained={allTimeHoursTrained}
          workoutsCompleted={allTimeWorkoutsCompleted}
        />
      ) : (
        <UserCardSkeleton />
      )}

      {!hiddenSections.has("rank") && <RankCard />}

      {!hiddenSections.has("muscleRecovery") && (
        <div className="mb-5">
          <MuscleRecovery sessions={sessions} />
        </div>
      )}

      {!hiddenSections.has("calendar") && (
      <div className="mx-4" ref={calendarScroll.ref}>
        <Collapsible
          title={t("profile.calendar")}
          icon={<CalendarBlank size={16} weight="fill" color="var(--color-accent)" />}
          peek={<CurrentWeekStrip dates={calendarDates} />}
          lazyMount
          instant
          onOpen={() => {
            calendarScroll.scrollIntoView();
            setRangeCardExpanded(true);
          }}
        >
          <div className="flex gap-2.5 mb-3">
            <div className="flex-1 flex items-center gap-2 px-3.5 py-2.5 rounded-2xl" style={{ background: "var(--color-surface)" }}>
              <Flame size={16} weight="fill" color="var(--color-accent)" />
              <div className="flex flex-col leading-tight">
                <span className="text-sm font-semibold">
                  {weekStreak} {weekStreak === 1 ? t("profile.week") : t("profile.weeks")}
                </span>
                <span className="text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
                  {t("profile.streak")}
                </span>
              </div>
            </div>
            <div className="flex-1 flex items-center gap-2 px-3.5 py-2.5 rounded-2xl" style={{ background: "var(--color-surface)" }}>
              <Bed size={16} weight="fill" color="var(--color-accent)" />
              <div className="flex flex-col leading-tight">
                <span className="text-sm font-semibold">
                  {restDays} {restDays === 1 ? t("profile.day") : t("profile.days")}
                </span>
                <span className="text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
                  {t("profile.restDays")}
                </span>
              </div>
            </div>
          </div>
          {!hasExplicitRangeFilter && (
            <DateRangeFilterCard
              workoutDates={workoutDateKeys}
              start={rangeStart}
              end={rangeEnd}
              expanded={rangeCardExpanded}
              onToggleExpanded={() => setRangeCardExpanded((v) => !v)}
              onChange={handleRangeChange}
              placeholder={t("home.anyDate")}
            />
          )}
        </Collapsible>
      </div>
      )}

      {!hiddenSections.has("gallery") && (
      <div className="mx-4" ref={galleryScroll.ref}>
        <Collapsible
          title={t("profile.gallery")}
          icon={<Images size={16} weight="fill" color="var(--color-accent)" />}
          peek={<GalleryPeekStrip sessions={sessions} bodyLogs={logs} rangeStart={rangeStart} rangeEnd={rangeEnd} />}
          lazyMount
          instant
          unmountOnClose
          onOpen={galleryScroll.scrollIntoView}
        >
          {/* Defaults to one week of photos, not this week specifically —
              opening the section used to decode every photo/video you've
              ever logged in one go, which was the other big chunk of the
              reported lag (on top of the `sessions` memoization above). If
              this week has nothing, the default falls back to the most
              recent week that actually has a photo/video (mostRecentMediaDate
              above) instead of showing a misleading "No matches" against an
              empty current week; truly having zero media anywhere falls
              through to rangeStart null, which renders the real "No photos
              yet" empty state. An explicit page-level date filter (from the
              Calendar above) still wins over all of this. */}
          <GallerySection
            sessions={sessions}
            query=""
            muscles={[]}
            rangeStart={rangeStart ?? (galleryShowAll ? null : mostRecentMediaDate ? dayKey(galleryDefaultWeekStart) : null)}
            rangeEnd={rangeStart != null ? rangeEnd : galleryShowAll ? null : mostRecentMediaDate ? dayKey(galleryDefaultWeekEnd) : null}
            bodyLogs={logs}
          />
          {rangeStart == null && !galleryShowAll && (
            <button
              onClick={() => setGalleryShowAll(true)}
              className="h-10 rounded-full text-sm font-semibold w-full mt-3"
              style={{ border: "1px solid var(--color-neutral-700)", color: "var(--color-neutral-300)" }}
            >
              {t("profile.showMorePhotos")}
            </button>
          )}
        </Collapsible>
      </div>
      )}

      {!hiddenSections.has("bodyweight") && (
      <div className="mx-4" ref={bodyweightScroll.ref}>
        <Collapsible
          title={t("profile.bodyweight")}
          icon={<Scales size={16} weight="fill" color="var(--color-accent)" />}
          peek={<LastBodyweightPeek logs={visibleLogs} unit={weightUnit} />}
          onOpen={bodyweightScroll.scrollIntoView}
        >
          <WeightChart logs={visibleLogs} unit={weightUnit} onChanged={refreshMetrics} extraComparePhotos={workoutComparePhotos} />
        </Collapsible>
      </div>
      )}

      {user && !hiddenSections.has("personalRecords") && (
        <div className="mx-4" ref={prTableScroll.ref}>
          <Collapsible
            title={t("profile.personalRecords")}
            icon={<Trophy size={16} weight="fill" color="var(--color-accent)" />}
            defaultOpen
            onOpen={prTableScroll.scrollIntoView}
          >
            <PRTable unit={weightUnit} savedExerciseIds={user.prTableExerciseIds} onSave={handleSavePrTable} />
          </Collapsible>
        </div>
      )}

      <div className="flex flex-col gap-1 px-4">
        <span className="text-lg font-semibold">{t("profile.previousWorkouts")}</span>
        {noWorkoutsThisWeek && (
          <div className="flex items-center gap-1.5 animate-gt-rise" style={{ color: "var(--color-accent)" }}>
            <Barbell size={12} weight="fill" />
            <span className="text-xs font-medium">{t("profile.noWorkoutsThisWeekNudge")}</span>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-2 px-4">
        {rowsShown.map((item) =>
          item.kind === "session" ? (
            <div
              key={`s-${item.data.id}`}
              onClick={() => navigate(`/session/${item.data.id}`)}
              className="relative overflow-hidden rounded-2xl p-3.5 flex flex-col gap-2 cursor-pointer animate-gt-rise"
              style={{
                background: "var(--color-surface)",
                backgroundImage: "radial-gradient(90% 65% at 0% 0%, var(--color-accent-900), transparent 70%)",
              }}
            >
              {(() => {
                const workoutName = getWorkoutName(item.data);
                const dayBlockWeek = parseDayBlockWeek(workoutName);
                const splitAndDay = !dayBlockWeek ? parseSplitAndDay(item.data) : null;
                // A Power Split block gets its own icon — Stack (layered
                // weeks within a block) — instead of reusing the plain
                // Barbell every other workout card uses, so the two concepts
                // don't look identical at a glance.
                const Icon = dayBlockWeek ? Stack : Barbell;
                return (
                  <div className="flex items-start gap-2.5">
                    <span
                      className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
                      style={{ background: "color-mix(in oklab, var(--neon) 16%, var(--color-neutral-900))" }}
                    >
                      <Icon size={17} weight="bold" color="var(--color-accent)" />
                    </span>
                    {dayBlockWeek ? (
                      // Actual hierarchy top to bottom: a Block contains
                      // Weeks, a Week contains Days — size scales with that
                      // nesting (Block biggest/most prominent, Day smallest).
                      <HierarchyLabel
                        levels={[
                          { text: dayBlockWeek[1], color: "#e8b84b", size: 16, weight: 700 },
                          { text: dayBlockWeek[2], color: "var(--color-neutral-300)", size: 13, weight: 600 },
                          { text: dayBlockWeek[0], color: "var(--color-neutral-500)", size: 11, weight: 500, uppercase: true },
                        ]}
                      />
                    ) : splitAndDay ? (
                      <HierarchyLabel
                        levels={[
                          { text: splitAndDay[0], color: "var(--color-accent)", size: 16, weight: 700 },
                          { text: splitAndDay[1], color: "var(--color-neutral-300)", size: 13, weight: 600 },
                        ]}
                      />
                    ) : (
                      <span className="flex-1 min-w-0 text-[16px] font-bold leading-snug line-clamp-2 self-center">{workoutName}</span>
                    )}
                    <span
                      className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full shrink-0 mt-0.5"
                      style={{
                        background: item.data.status === "completed" ? "var(--color-accent-900)" : "var(--color-neutral-900)",
                        color: item.data.status === "completed" ? "var(--color-accent-200)" : "var(--color-neutral-300)",
                      }}
                    >
                      {item.data.status === "completed" ? "completed" : t("profile.inProgress")}
                    </span>
                    <div onClick={(e) => e.stopPropagation()} className="mt-0.5">
                      <DropdownMenu
                        items={[
                          { label: t("profile.saveAsRoutine"), icon: <Bookmark size={16} />, onSelect: () => handleSaveAsRoutine(item.data) },
                          { label: t("profile.addToRoutine"), icon: <ListPlus size={16} />, onSelect: () => setAddingToRoutineSession(item.data) },
                          { label: t("profile.editWorkout"), icon: <PencilSimple size={16} />, onSelect: () => navigate(`/session/${item.data.id}`) },
                          { label: t("profile.deleteWorkout"), icon: <Trash size={16} />, onSelect: () => handleDeleteSession(item.data), danger: true },
                        ]}
                      />
                    </div>
                  </div>
                );
              })()}
              <div className="h-px" style={{ background: "var(--color-neutral-800)" }} />
              <div className="flex items-center gap-1.5 pl-11 text-xs" style={{ color: "var(--color-neutral-500)" }}>
                <CalendarBlank size={12} />
                {formatDateEU(item.data.date)}
              </div>
              <div className="text-[13px] pl-11" style={{ color: "var(--color-neutral-300)" }}>
                {item.data.finishedAt ? formatDuration(item.data.date, item.data.finishedAt) : t("profile.inProgress")} ·{" "}
                {(() => {
                  const total = item.data.entries.reduce((sum, e) => sum + e.sets.length, 0);
                  const done = item.data.entries.reduce((sum, e) => sum + e.sets.filter((s) => s.isDone).length, 0);
                  return done < total ? `${done}/${total}` : total;
                })()}{" "}
                {t("profile.sets")}
                {item.data.activityLogs.length > 0 &&
                  ` · ${item.data.activityLogs.map((l) => `${l.activity.name}${l.durationSec ? ` (${formatElapsedShort(l.durationSec)})` : ""}`).join(", ")}`}
              </div>
              {item.data.mediaUrl && (
                <div className="grid grid-cols-3 gap-1.5 pl-11 pt-1">
                  <div className="relative rounded-xl overflow-hidden" style={{ aspectRatio: "1" }}>
                    {item.data.mediaType === "video" ? (
                      <video src={item.data.mediaUrl} className="w-full h-full object-cover" muted />
                    ) : (
                      <img src={item.data.mediaUrl} alt="" className="w-full h-full object-cover" />
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div
              key={`a-${item.data.id}`}
              onClick={() => navigate(`/activity/${item.data.id}`)}
              className="relative overflow-hidden rounded-2xl p-3.5 flex flex-col gap-2 cursor-pointer animate-gt-rise"
              style={{
                background: "var(--color-surface)",
                backgroundImage: "radial-gradient(90% 65% at 0% 0%, var(--color-accent-900), transparent 70%)",
              }}
            >
              <div className="flex items-center gap-2.5">
                <span
                  className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
                  style={{ background: "color-mix(in oklab, var(--neon) 16%, var(--color-neutral-900))" }}
                >
                  <PersonSimpleRun size={17} weight="bold" color="var(--color-accent)" />
                </span>
                <span className="flex-1 min-w-0 text-[16px] font-bold whitespace-nowrap overflow-hidden text-ellipsis">{item.data.activity.name}</span>
                <span
                  className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full shrink-0"
                  style={{
                    background: item.data.status === "completed" ? "var(--color-accent-900)" : "var(--color-neutral-900)",
                    color: item.data.status === "completed" ? "var(--color-accent-200)" : "var(--color-neutral-300)",
                  }}
                >
                  {item.data.status === "completed" ? "completed" : t("profile.inProgress")}
                </span>
                <div onClick={(e) => e.stopPropagation()}>
                  <DropdownMenu
                    items={[
                      { label: t("common.edit"), icon: <PencilSimple size={16} />, onSelect: () => navigate(`/activity/${item.data.id}`) },
                      ...(item.data.status === "completed"
                        ? [
                            { label: "Repeat now", icon: <Repeat size={16} />, onSelect: () => handleRepeatActivityLog(item.data) },
                            { label: "Repeat on a day…", icon: <CalendarBlank size={16} />, onSelect: () => setRepeatingActivityLog(item.data) },
                          ]
                        : []),
                      { label: t("common.delete"), icon: <Trash size={16} />, onSelect: () => handleDeleteActivityLog(item.data), danger: true },
                    ]}
                  />
                </div>
              </div>
              <div className="h-px" style={{ background: "var(--color-neutral-800)" }} />
              <div className="flex items-center gap-1.5 pl-11 text-xs" style={{ color: "var(--color-neutral-500)" }}>
                <CalendarBlank size={12} />
                {formatDateEU(item.data.date)}
              </div>
              <div className="text-[13px] pl-11" style={{ color: "var(--color-neutral-300)" }}>
                {item.data.durationSec != null ? formatElapsedShort(item.data.durationSec) : t("profile.inProgress")}
                {item.data.distance != null && ` · ${toDisplayDistance(item.data.distance, distanceUnit)}${distanceUnit}`}
              </div>
              {item.data.media && item.data.media.length > 0 && (
                <div className="grid grid-cols-3 gap-1.5 pl-11 pt-1">
                  {item.data.media.slice(0, 3).map((m, i) => (
                    <div key={i} className="relative rounded-xl overflow-hidden" style={{ aspectRatio: "1" }}>
                      {m.type === "video" ? <video src={m.url} className="w-full h-full object-cover" muted /> : <img src={m.url} alt="" className="w-full h-full object-cover" />}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        )}
        {rowsShown.length === 0 && (
          <EmptyState
            icon={Barbell}
            title={t("profile.nothingLoggedHere")}
            message={hasExplicitRangeFilter ? t("profile.noWorkoutsInRange") : t("profile.noWorkoutsThisWeek")}
          />
        )}
        {hasMoreWeeksToLoad && (
          <div ref={loadMoreRef} className="h-8 flex items-center justify-center">
            <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
              {t("common.loading")}
            </span>
          </div>
        )}
        {hasMoreThanCurrentWeek && (
          <button
            onClick={() => {
              setShowAll((v) => !v);
              setWeeksShown(2);
            }}
            className="h-[46px] rounded-full text-sm font-semibold flex items-center justify-center gap-2"
            style={{ border: "1px solid var(--color-neutral-700)" }}
          >
            {showAll ? t("profile.showCurrentWeekOnly") : t("profile.showAllWorkouts")}
            <CaretRight size={13} style={{ transform: showAll ? "rotate(-90deg)" : "rotate(90deg)", transition: "transform .2s" }} />
          </button>
        )}
      </div>

      {dialog}
      {promptPairDialog}
      {addingToRoutineSession && (
        <AddToRoutineModal
          onConfirm={handleConfirmAddToRoutine}
          onCreateNew={handleCreateRoutineFromSession}
          onCancel={() => setAddingToRoutineSession(null)}
          defaultWorkoutName={getWorkoutName(addingToRoutineSession)}
        />
      )}
      {toast && <Toast message={toast} onDone={() => setToast(null)} />}
      {repeatingActivityLog && (
        <SingleDatePickerModal
          initialDate={new Date()}
          onCancel={() => setRepeatingActivityLog(null)}
          onConfirm={(date) => {
            handleRepeatActivityLogOnDay(repeatingActivityLog, date);
            setRepeatingActivityLog(null);
          }}
        />
      )}
    </div>
  );
}

// Collapsed preview for the Gallery section — a handful of the most recent
// workout photo thumbnails in a row, not the full grid. Tapping any part of
// the row (same as Bodyweight/Calendar's peeks) opens the real section below,
// so there's never a moment where Profile dumps the whole gallery open.
function GalleryPeekStrip({
  sessions,
  bodyLogs,
  rangeStart,
  rangeEnd,
}: {
  sessions: SessionDto[];
  bodyLogs: BodyMetricLogDto[];
  rangeStart: number | null;
  rangeEnd: number | null;
}) {
  const { t } = useT();
  function inRange(iso: string): boolean {
    if (rangeStart == null) return true;
    const k = dayKey(new Date(iso));
    return rangeEnd != null ? k >= rangeStart && k <= rangeEnd : k === rangeStart;
  }
  const sessionThumbs = sessions
    .filter((s) => s.status === "completed" && s.mediaUrl && inRange(s.date))
    .map((s) => ({ key: s.id, date: s.date, url: s.mediaUrl!, type: s.mediaType ?? "image" }));
  const bodyThumbs = bodyLogs.filter((l) => l.imageUrl && inRange(l.date)).map((l) => ({ key: l.id, date: l.date, url: l.imageUrl!, type: "image" as const }));
  const thumbs = [...sessionThumbs, ...bodyThumbs].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 5);

  if (thumbs.length === 0) {
    return (
      <span className="text-sm" style={{ color: "var(--color-neutral-500)" }}>
        {t("profile.noPhotosYet")}
      </span>
    );
  }

  return (
    <div className="flex gap-1.5">
      {thumbs.map((s) => (
        <div key={s.key} className="w-11 h-11 rounded-xl overflow-hidden shrink-0" style={{ background: "#000" }}>
          {s.type === "video" ? (
            <video src={s.url} className="w-full h-full object-cover" muted preload="metadata" />
          ) : (
            <img src={s.url} alt="" className="w-full h-full object-cover" loading="lazy" decoding="async" />
          )}
        </div>
      ))}
    </div>
  );
}

function LastBodyweightPeek({ logs, unit }: { logs: BodyMetricLogDto[]; unit: WeightUnit }) {
  const { t } = useT();
  const last = logs
    .filter((l) => l.weight != null)
    .slice()
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0];

  if (!last) {
    return (
      <div className="flex items-baseline gap-2.5">
        <span className="text-sm" style={{ color: "var(--color-neutral-500)" }}>
          {t("profile.noBodyweightLogged")}
        </span>
      </div>
    );
  }

  return (
    <div className="flex items-baseline gap-2.5">
      <span className="text-[30px] font-semibold" style={{ fontFamily: "var(--font-display)", color: "var(--color-accent)" }}>
        {toDisplayWeight(last.weight!, unit)}
        {unit}
      </span>
      <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
        {new Date(last.date).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}
      </span>
    </div>
  );
}


function formatDuration(startIso: string, endIso: string): string {
  const minutes = Math.max(0, Math.round((new Date(endIso).getTime() - new Date(startIso).getTime()) / 60000));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function formatElapsedShort(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}
