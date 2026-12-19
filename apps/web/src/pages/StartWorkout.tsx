import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowElbowDownRight, Barbell, CaretDown, CaretRight, CaretUp, CheckCircle, Info, ListChecks, Lock, Stack } from "@phosphor-icons/react";
import type { Exercise } from "@gym-tracker/shared";
import { BackButton } from "../components/BackButton";
import { ChartInfoButton } from "../components/ChartInfo";
import { Collapse } from "../components/Collapse";
import { EntityImage } from "../components/EntityImage";
import { Nav } from "../components/Nav";
import { PremiumBadge } from "../components/PremiumBadge";
import { RoutineCards } from "../components/RoutineCards";
import { SegmentBar } from "../components/SegmentBar";
import { SwipeBlocks } from "../components/SwipeBlocks";
import { createSession, getExercises, getPowerSplitBlock, getUser, listPowerSplitBlocks, listSessions, PsBlock, PsDayId, SessionDto } from "../api";
import { startPowerSplitDayWorkout } from "../lib/powerSplitStart";
import { consumeReturnScroll } from "../lib/returnScroll";
import { useActiveWorkoutBar } from "../lib/useActiveWorkoutBar";
import { useT } from "../i18n/I18nContext";

const DAY_LABELS: Record<PsDayId, string> = { 1: "Day 1", 2: "Day 2", 3: "Day 3", 4: "Day 4" };

// Which of a given week's 4 days already have a completed session logged —
// same name-matching convention startPowerSplitDayWorkout uses to name them.
function doneDaysForWeek(sessions: SessionDto[], blockNumber: number, weekNumber: number): Set<PsDayId> {
  const done = new Set<PsDayId>();
  for (const d of [1, 2, 3, 4] as PsDayId[]) {
    const name = `Day ${d} — Block ${blockNumber}, Week ${weekNumber}`;
    if (sessions.some((s) => s.status === "completed" && s.name === name)) done.add(d);
  }
  return done;
}

// The lifter's actual current week — independent of whichever week they
// last happened to be *viewing* on the block/day/sheet pages. Those pages
// persist their own last-viewed week to localStorage purely so their own
// UI can restore position; merely browsing ahead to a future week there
// (e.g. to check a number) would silently make this page start that future
// week's day 1 instead of continuing the real one. So, like PowerSplitBlock's
// `realCurrent`, this scans every week in order for the first that isn't
// fully logged yet, falling back to the last week once the whole block is
// done.
function findCurrentWeek(block: PsBlock, sessions: SessionDto[]): { weekNumber: number; done: Set<PsDayId> } {
  let result = { weekNumber: block.weeks[0].weekNumber, done: new Set<PsDayId>() };
  for (const w of block.weeks) {
    const done = doneDaysForWeek(sessions, block.blockNumber, w.weekNumber);
    result = { weekNumber: w.weekNumber, done };
    if (done.size < 4) break;
  }
  return result;
}

export default function StartWorkout() {
  const navigate = useNavigate();
  const hasFloatingBar = useActiveWorkoutBar();
  const { t } = useT();
  const [error, setError] = useState<string | null>(null);
  const [showInfo, setShowInfo] = useState(false);
  const scrollRestoredRef = useRef(false);
  const [loadingSplit, setLoadingSplit] = useState(true);
  const [splitBlock, setSplitBlock] = useState<PsBlock | null>(null);
  const [completedDays, setCompletedDays] = useState<Set<PsDayId>>(new Set());
  // Which week of the open block you're actually on — computed in the effect
  // below but not previously surfaced anywhere on this card, so "Block N"
  // gave no way to tell which week within it you were currently training.
  const [currentWeekInfo, setCurrentWeekInfo] = useState<{ number: number; pos: number; total: number } | null>(null);
  const [currentWeekNumber, setCurrentWeekNumber] = useState<number | null>(null);
  // True only once the real-progress scan below has actually resolved —
  // splitBlock itself goes truthy a render earlier, while completedDays is
  // still its empty initial Set, so gating the auto-select effect on
  // splitBlock alone picked day 1 every time (nextSplitDay read as 1 before
  // the real done-days ever landed) and then never ran again.
  const [progressLoaded, setProgressLoaded] = useState(false);
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [startingDay, setStartingDay] = useState<PsDayId | null>(null);
  const [selectedSplitDay, setSelectedSplitDay] = useState<PsDayId | null>(null);
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const sessionsCardRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  function scrollSoon(ref: React.RefObject<HTMLDivElement>) {
    setTimeout(() => ref.current?.scrollIntoView({ behavior: "smooth", block: "center" }), 80);
  }

  useEffect(() => {
    getUser()
      .then((u) => setIsAdmin(u.isAdmin))
      .catch(() => {});
  }, []);

  useEffect(() => {
    listPowerSplitBlocks()
      .then((blocks) => {
        const open = blocks.find((b) => !b.closedAt);
        if (!open) {
          setLoadingSplit(false);
          return;
        }
        return getPowerSplitBlock(open.id).then((b) => {
          setSplitBlock(b);
          setLoadingSplit(false);
          return listSessions()
            .then((sessions) => {
              const { weekNumber, done } = findCurrentWeek(b, sessions);
              const weekIdx = b.weeks.findIndex((w) => w.weekNumber === weekNumber);
              setCurrentWeekNumber(weekNumber);
              setCurrentWeekInfo({ number: weekNumber, pos: weekIdx + 1, total: b.weeks.length });
              setCompletedDays(done);
              setProgressLoaded(true);
            })
            .catch(() => setProgressLoaded(true));
        });
      })
      .catch(() => setLoadingSplit(false));
  }, []);

  // Restores scroll position after returning from an explore program's
  // detail page — a real route change, so this page unmounts.
  useEffect(() => {
    if (scrollRestoredRef.current) return;
    scrollRestoredRef.current = true;
    const y = consumeReturnScroll();
    if (y) requestAnimationFrame(() => window.scrollTo(0, y));
  }, []);

  async function startFreeform() {
    try {
      const session = await createSession({});
      navigate(`/session/${session.id}`);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const nextSplitDay = (([1, 2, 3, 4] as PsDayId[]).find((d) => !completedDays.has(d)) ?? 1) as PsDayId;

  // Pre-selects a sensible default day once, the first time the block loads
  // — keyed on `autoSelectedSplitRef` rather than "selectedSplitDay === null"
  // so that closing the day the user has open (tapping it again sets this
  // back to null, on purpose) doesn't get immediately overridden by this
  // effect re-firing and reselecting it, which read as "tapping a day does
  // nothing" — every re-render with selectedSplitDay still null looked like
  // a fresh "not yet chosen" state to this effect.
  const autoSelectedSplitRef = useRef(false);
  useEffect(() => {
    if (splitBlock && progressLoaded && !autoSelectedSplitRef.current) {
      autoSelectedSplitRef.current = true;
      setSelectedSplitDay(nextSplitDay);
      setSessionsOpen(true);
    }
  }, [splitBlock, progressLoaded, nextSplitDay]);

  const currentWeek = splitBlock && currentWeekNumber != null ? splitBlock.weeks.find((w) => w.weekNumber === currentWeekNumber) ?? null : null;
  const previewExercises = selectedSplitDay && currentWeek ? currentWeek.days[selectedSplitDay] : [];

  // Covers both the auto-selected default day (above) and a manual tap —
  // previously this fetch only happened inside selectSplitDay, so the
  // auto-selected day's preview rendered with no exercise data (and so no
  // icons) until the user manually tapped a day themselves.
  useEffect(() => {
    if (selectedSplitDay && exercises.length === 0) getExercises().then(setExercises).catch(() => {});
  }, [selectedSplitDay, exercises.length]);

  function selectSplitDay(dayId: PsDayId) {
    setSelectedSplitDay((prev) => {
      const next = prev === dayId ? null : dayId;
      if (next) scrollSoon(previewRef);
      return next;
    });
  }

  async function startSplitDay(dayId: PsDayId) {
    if (!splitBlock) return;
    setStartingDay(dayId);
    setError(null);
    try {
      const week = currentWeek;
      if (!week) return;
      const exerciseList = exercises.length > 0 ? exercises : await getExercises();
      if (exercises.length === 0) setExercises(exerciseList);
      const session = await startPowerSplitDayWorkout(splitBlock, week, dayId, exerciseList);
      navigate(`/session/${session.id}`);
    } catch (e) {
      setError((e as Error).message);
      setStartingDay(null);
    }
  }

  return (
    <div className={`min-h-screen ${hasFloatingBar ? "pb-[184px]" : "pb-28"} max-w-lg mx-auto flex flex-col gap-4`} style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <Nav />
      <div className="sticky top-0 z-20 flex items-center gap-3 px-4 pt-3 pb-2" style={{ background: "var(--color-bg)" }}>
        <BackButton variant="plain" />
        <div className="text-[28px] font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          {t("workout.startWorkout")}
        </div>
      </div>
      {error && (
        <p className="text-sm px-4" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}
      <div className="px-4 flex flex-col gap-2">
        <button onClick={startFreeform} className="btn-primary w-full h-[60px] text-[17px]">
          {t("workout.startEmptyWorkout")}
        </button>
        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={() => navigate("/routines/new")}
            className="h-12 rounded-full text-sm font-semibold flex items-center justify-center gap-1.5"
            style={{ border: "1px solid var(--color-neutral-700)", color: "var(--color-text)" }}
          >
            <ListChecks size={15} /> {t("workout.createRoutine")}
          </button>
          {/* Locked on hold pending a rework (2026-10-23) for everyone but
              admin (2026-10-30) — page still works end to end, but the
              entry point needs another pass before it's exposed to regular
              users. */}
          {isAdmin ? (
            <button
              onClick={() => navigate("/workout/explore")}
              className="h-12 rounded-full text-sm font-semibold flex items-center justify-center gap-1.5"
              style={{ border: "1px solid var(--color-neutral-700)", color: "var(--color-text)" }}
            >
              <Stack size={15} /> {t("explore.title")}
            </button>
          ) : (
            <button
              disabled
              className="h-12 rounded-full text-sm font-semibold flex items-center justify-center gap-1.5 opacity-50 cursor-not-allowed"
              style={{ border: "1px solid var(--color-neutral-800)", color: "var(--color-neutral-500)" }}
            >
              <Lock size={15} /> {t("explore.title")}
            </button>
          )}
        </div>
      </div>

      {loadingSplit && (
        <div className="px-4 flex flex-col gap-2">
          <div className="h-[23px] w-40 rounded-md animate-pulse" style={{ background: "var(--color-neutral-900)" }} />
          <div className="h-[220px] rounded-[20px] animate-pulse" style={{ background: "var(--color-surface)" }} />
        </div>
      )}

      {splitBlock && (
        <div className="flex flex-col gap-2">
          <span className="text-lg font-semibold flex items-center gap-1.5 px-4">
            Powerlifting Split
            <PremiumBadge compact />
            <ChartInfoButton
              title="Powerlifting Split"
              description="Your currently open 4-Day Powerlifting Split block. Tapping a day starts a real logging session pre-loaded with every prescribed weight, rep and warm-up for that day's exercises. A green check means that day's already done for the current week."
            />
          </span>
          <div className="mx-4 rounded-[20px] overflow-hidden" style={{ background: "var(--color-surface)" }} ref={sessionsCardRef}>
            <button
              onClick={() => navigate(`/workout/power-split/${splitBlock.id}`)}
              className="w-full flex items-center gap-2.5 pt-2.5 pb-3 pl-4 pr-3 text-left"
            >
              <span className="shrink-0 w-9 h-9 rounded-full flex items-center justify-center" style={{ background: "var(--color-neutral-900)", color: "var(--color-accent)" }}>
                <Stack size={17} weight="bold" />
              </span>
              <div
                className="flex-1 min-w-0 flex flex-col rounded-xl px-3 py-1.5 overflow-hidden"
                style={{ background: "color-mix(in oklab, var(--neon) 10%, var(--color-neutral-900))" }}
              >
                <span className="truncate text-[15px] font-semibold leading-tight" style={{ fontFamily: "var(--font-display)", color: "var(--color-accent)" }}>
                  Block {splitBlock.blockNumber}
                  {currentWeekInfo && ` · Week ${currentWeekInfo.number} of ${currentWeekInfo.total}`}
                </span>
                {currentWeekInfo && (
                  <span className="mt-1.5">
                    <SegmentBar total={currentWeekInfo.total} filled={currentWeekInfo.pos} dimCurrent />
                  </span>
                )}
                <span className="flex items-center gap-1 pl-2 truncate text-[11px] font-medium mt-1.5" style={{ color: "var(--color-accent-200)" }}>
                  <ArrowElbowDownRight size={9} className="shrink-0" />
                  Day {nextSplitDay} of 4
                </span>
                <span className="mt-1.5 ml-2" style={{ width: "calc(100% - 0.5rem)" }}>
                  <SegmentBar total={4} filled={completedDays.size} />
                </span>
              </div>
              <CaretRight size={14} color="var(--color-neutral-600)" />
            </button>
            <div className="px-3.5 pb-3">
              <button
                onClick={() =>
                  setSessionsOpen((v) => {
                    const next = !v;
                    if (next) scrollSoon(sessionsCardRef);
                    return next;
                  })
                }
                className="w-full h-9 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5"
                style={{ background: "var(--color-neutral-900)", color: "var(--color-neutral-300)" }}
              >
                {sessionsOpen ? <CaretUp size={13} weight="bold" /> : <CaretDown size={13} weight="bold" />}
                {sessionsOpen ? "Hide sessions" : "Show sessions"}
              </button>
            </div>
            <Collapse open={sessionsOpen}>
              <div className="px-3.5 pb-3.5 flex flex-col gap-2">
                <div className="grid grid-cols-2 gap-1.5">
                  {([1, 2, 3, 4] as PsDayId[]).map((dayId) => {
                    const done = completedDays.has(dayId);
                    const on = selectedSplitDay === dayId;
                    return (
                      <button
                        key={dayId}
                        onClick={() => selectSplitDay(dayId)}
                        className="h-[54px] rounded-[14px] px-3 flex items-center gap-2 text-left"
                        style={{
                          background: on ? "var(--neon)" : done ? "color-mix(in oklab, var(--neon) 16%, var(--color-neutral-900))" : "var(--color-neutral-900)",
                          color: on ? "#0a0a0a" : "var(--color-text)",
                        }}
                      >
                        {done ? (
                          <CheckCircle size={18} weight="fill" color={on ? "#0a0a0a" : "var(--neon)"} />
                        ) : (
                          <Barbell size={16} color={on ? "#0a0a0a" : "var(--color-neutral-400)"} />
                        )}
                        <span className="text-sm font-semibold">{DAY_LABELS[dayId]}</span>
                      </button>
                    );
                  })}
                </div>
                <Collapse open={!!selectedSplitDay && previewExercises.length > 0}>
                  <div className="rounded-2xl p-2" style={{ background: "var(--color-neutral-900)" }} ref={previewRef}>
                    <SwipeBlocks
                      items={previewExercises}
                      blockSize={3}
                      renderItem={(ex) => {
                        const image = exercises.find((e) => e.name === ex.exerciseName);
                        const working = ex.groups.filter((g) => !g.isWarmup);
                        return (
                          <div key={`${ex.lineId ?? ex.exerciseName}`} className="flex items-center gap-2.5 px-2 py-1.5">
                            <span className="w-8 h-8 rounded-lg overflow-hidden shrink-0" style={{ background: "var(--color-neutral-800)" }}>
                              <EntityImage name={ex.exerciseName} imageUrl={image?.imageUrl} thumbPath={image?.thumbPath} demoImageUrl={image?.demoImageUrl} />
                            </span>
                            <span className="flex-1 min-w-0 text-sm truncate">{ex.exerciseName}</span>
                            <span className="text-xs shrink-0" style={{ color: "var(--color-neutral-500)" }}>
                              {working.length} x {working[0]?.reps ?? "-"}
                            </span>
                          </div>
                        );
                      }}
                    />
                  </div>
                </Collapse>
                <button
                  onClick={() => selectedSplitDay && startSplitDay(selectedSplitDay)}
                  disabled={!selectedSplitDay || startingDay !== null}
                  className="btn-primary h-[50px] w-full text-[15px] disabled:opacity-40"
                >
                  {startingDay !== null ? "Starting..." : selectedSplitDay ? `Start ${DAY_LABELS[selectedSplitDay]} Workout` : "Start Workout"}
                </button>
              </div>
            </Collapse>
          </div>
        </div>
      )}

      <div className="relative flex items-center gap-1.5 px-4 pt-0.5">
        <span className="text-lg font-semibold">{t("workout.fromARoutine")}</span>
        <button
          onClick={() => setShowInfo((v) => !v)}
          aria-label="About splits"
          className="w-5 h-5 rounded-full flex items-center justify-center"
          style={{ color: "var(--color-neutral-500)" }}
        >
          <Info size={14} />
        </button>
        {showInfo && (
          <div
            onClick={() => setShowInfo(false)}
            className="fixed inset-0 z-40"
          />
        )}
        {showInfo && (
          <div
            className="absolute top-full left-4 mt-1 z-50 px-3 py-2 rounded-xl text-xs max-w-[240px] animate-gt-pop"
            style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-md)", color: "var(--color-neutral-300)" }}
          >
            {t("workout.fromARoutineDesc")}
          </div>
        )}
      </div>
      <RoutineCards />
    </div>
  );
}
