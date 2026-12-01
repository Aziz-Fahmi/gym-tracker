import { halfToKg } from "@gym-tracker/shared";
import { PsBlock, PsDayId, PsLiftId, PsSetGroupKey, SessionDto } from "../api";

export type HealthStatus = "green" | "yellow" | "red" | "unknown";

export interface SetCompliance {
  weekNumber: number;
  dayId: PsDayId;
  exerciseName: string;
  groupKey: PsSetGroupKey;
  plannedReps: number;
  plannedWeightKg: number;
  prescribedRir: number | null;
  loggedReps: number | null; // null = never marked done at all
  loggedWeightKg: number | null;
  loggedRir: number | null;
  met: boolean;
  // Links back to the exact session/exercise/set this row came from, so the
  // UI can deep-link straight to it — null for a prescribed set that was
  // never logged at all (nothing to jump to).
  sessionId: string | null;
  exerciseId: string | null;
  setId: string | null;
}

export interface WeekCompliance {
  weekNumber: number;
  anyLogged: boolean;
  allMet: boolean;
  sets: SetCompliance[];
}

// The one number a coach actually tracks week to week — the heaviest set
// logged that week (for a main lift's combined card, restricted to "work"/
// "top" groups — see computeLiftHealth; for a single isolated exercise,
// whatever it trained that week).
export interface TopSetPoint {
  weekNumber: number;
  plannedWeightKg: number;
  actualWeightKg: number | null; // null = not logged
  actualReps: number | null;
  met: boolean;
}

// Shared shape for anything this page tracks compliance on — a main lift,
// one isolated line (Paused Bench, Close-Grip Bench), or an accessory.
export interface ExerciseHealth {
  exerciseName: string;
  status: HealthStatus;
  completionRate: number | null;
  metSets: number;
  totalSets: number;
  weeks: WeekCompliance[];
  topSets: TopSetPoint[];
}

export interface LiftHealth {
  lift: PsLiftId;
  status: HealthStatus;
  headline: string;
  totalSets: number;
  metSets: number;
  completionRate: number | null; // null when nothing logged yet
  missStreak: number; // consecutive most-recent logged weeks with a miss on a non-backoff set
  weeks: WeekCompliance[];
  topSets: TopSetPoint[]; // one per week that has a work/top set, in week order
}

// OHP isn't a tracked main lift anymore (see powerSplitDisplay.ts's
// NAMED_ACCESSORIES) — it shows up in computeAccessoryHealth below instead.
const LIFTS: PsLiftId[] = ["squat", "bench", "deadlift"];
const DAY_IDS: PsDayId[] = [1, 2, 3, 4];

// Bench's combined card tracks the real progressive line (5s work / 3s top)
// — these practice variants get their own separate sections instead (see
// computeBenchSubLines), so they're excluded from the main Bench number to
// avoid mixing several different weights into one misleading average.
const BENCH_SUB_LINES = ["Barbell Paused Bench Press", "Barbell Close-Grip Bench Press", "Barbell Incline Bench Press"];

// Same positional convention as ActiveSession's mainLiftPlannedSets/
// plannedForSet: a PsSetGroup's `sets` count has no FK to individual
// SetLogs, so working (non-warmup) sets are matched to planned slots by
// order, within one exercise, within one day's session.
function setsForExerciseBlock(
  block: PsBlock,
  weekNumber: number,
  dayId: PsDayId,
  exerciseName: string,
  isMainLift: boolean,
  session: SessionDto | undefined
): SetCompliance[] {
  // No completed session for this day at all yet (not started, or still
  // in progress) — there's nothing to report. Without this, every set the
  // plan prescribes for a day the lifter simply hasn't reached yet showed
  // up as "Skipped", indistinguishable from a day they actually did and
  // genuinely skipped a set on.
  if (!session) return [];
  const week = block.weeks.find((w) => w.weekNumber === weekNumber);
  const ex = week?.days[dayId]?.find((e) => e.exerciseName === exerciseName && e.isMainLift === isMainLift);
  if (!ex) return [];
  const workingGroups = ex.groups.filter((g) => !g.isWarmup);
  const entry = session.entries.find((e) => e.exercise.name === exerciseName);
  const loggedWorking = entry ? entry.sets.filter((s) => !s.isWarmup).slice().sort((a, b) => a.setNumber - b.setNumber) : [];
  const out: SetCompliance[] = [];
  let li = 0;
  for (const g of workingGroups) {
    for (let i = 0; i < g.sets; i++) {
      const logged = loggedWorking[li];
      li++;
      const loggedReps = logged?.isDone ? logged.reps : null;
      out.push({
        weekNumber,
        dayId,
        exerciseName,
        groupKey: g.key,
        plannedReps: g.reps,
        plannedWeightKg: halfToKg(g.weightHalf),
        prescribedRir: g.prescribedRir,
        loggedReps,
        loggedWeightKg: logged?.isDone ? logged.weight : null,
        loggedRir: logged?.rir ?? null,
        met: loggedReps != null && loggedReps >= g.reps,
        sessionId: logged ? session?.id ?? null : null,
        exerciseId: logged ? entry?.exerciseId ?? null : null,
        setId: logged?.id ?? null,
      });
    }
  }
  return out;
}

function sessionFor(sessions: SessionDto[], blockNumber: number, dayId: PsDayId, weekNumber: number): SessionDto | undefined {
  const name = `Day ${dayId} — Block ${blockNumber}, Week ${weekNumber}`;
  return sessions.find((s) => s.status === "completed" && s.name === name);
}

function computeLiftHealth(block: PsBlock, sessions: SessionDto[], lift: PsLiftId): LiftHealth {
  const excluded = lift === "bench" ? BENCH_SUB_LINES : [];
  const weeks: WeekCompliance[] = block.weeks.map((week) => {
    const sets: SetCompliance[] = [];
    for (const dayId of DAY_IDS) {
      const exerciseBlocks = (week.days[dayId] ?? []).filter((e) => e.isMainLift && e.liftId === lift && !excluded.includes(e.exerciseName));
      if (exerciseBlocks.length === 0) continue;
      const session = sessionFor(sessions, block.blockNumber, dayId, week.weekNumber);
      for (const ex of exerciseBlocks) {
        sets.push(...setsForExerciseBlock(block, week.weekNumber, dayId, ex.exerciseName, true, session));
      }
    }
    return {
      weekNumber: week.weekNumber,
      anyLogged: sets.some((s) => s.loggedReps != null),
      allMet: sets.length > 0 && sets.every((s) => s.met),
      sets,
    };
  });

  const loggedWeeks = weeks.filter((w) => w.anyLogged);
  const allSets = loggedWeeks.flatMap((w) => w.sets);
  const metSets = allSets.filter((s) => s.met).length;
  const completionRate = allSets.length > 0 ? metSets / allSets.length : null;

  // Backoff sets are intentionally submaximal — a coach watches the
  // top/work sets for a stall, not whether the easy backoff set got done.
  const primarySets = (w: WeekCompliance) => w.sets.filter((s) => s.groupKey !== "backoff");
  let missStreak = 0;
  for (let i = loggedWeeks.length - 1; i >= 0; i--) {
    const primary = primarySets(loggedWeeks[i]);
    if (primary.length === 0) continue;
    const hadMiss = primary.some((s) => !s.met);
    if (!hadMiss) break;
    missStreak++;
  }

  let status: HealthStatus;
  let headline: string;
  if (allSets.length === 0) {
    status = "unknown";
    headline = "No sets logged yet this block";
  } else if (missStreak >= 2) {
    status = "red";
    headline = `Missed top sets ${missStreak} weeks in a row. Consider lowering the max.`;
  } else {
    const lastMissedWeek = loggedWeeks
      .slice()
      .reverse()
      .find((w) => primarySets(w).some((s) => !s.met));
    if (missStreak === 1 || (completionRate != null && completionRate < 0.9)) {
      status = "yellow";
      headline = lastMissedWeek
        ? `Missed a rep target in Week ${lastMissedWeek.weekNumber}`
        : `${metSets}/${allSets.length} sets on target this block`;
    } else {
      status = "green";
      headline = `${metSets}/${allSets.length} sets on target this block`;
    }
  }

  const topSets: TopSetPoint[] = [];
  for (const week of weeks) {
    const candidates = week.sets.filter((s) => s.groupKey === "work" || s.groupKey === "top");
    if (candidates.length === 0) continue;
    // The heaviest planned candidate is "the" top set when a lift trains
    // twice in one week (e.g. bench's 5s work on Day 1 and 3s top on
    // Day 3) — the higher-intensity one is what a coach actually watches.
    const heaviest = candidates.reduce((best, s) => (s.plannedWeightKg > best.plannedWeightKg ? s : best));
    topSets.push({
      weekNumber: week.weekNumber,
      plannedWeightKg: heaviest.plannedWeightKg,
      actualWeightKg: heaviest.loggedWeightKg,
      actualReps: heaviest.loggedReps,
      met: heaviest.met,
    });
  }

  return { lift, status, headline, totalSets: allSets.length, metSets, completionRate, missStreak, weeks, topSets };
}

export function computeBlockHealth(block: PsBlock, sessions: SessionDto[]): Record<PsLiftId, LiftHealth> {
  const out = {} as Record<PsLiftId, LiftHealth>;
  for (const lift of LIFTS) out[lift] = computeLiftHealth(block, sessions, lift);
  return out;
}

// Generic single-exercise compliance — same math as computeLiftHealth minus
// the stall-streak/headline (those are lift-specific coaching language),
// used both for Bench's Paused/Close-Grip sub-sections and every accessory.
// `topSets` here takes the heaviest set logged each week regardless of
// group key — there's no "work vs. backoff" ambiguity once already scoped
// to one exercise.
export function computeExerciseHealth(block: PsBlock, sessions: SessionDto[], exerciseName: string, isMainLift: boolean): ExerciseHealth {
  const weeks: WeekCompliance[] = block.weeks.map((week) => {
    const sets: SetCompliance[] = [];
    for (const dayId of DAY_IDS) {
      const hasIt = (week.days[dayId] ?? []).some((e) => e.isMainLift === isMainLift && e.exerciseName === exerciseName);
      if (!hasIt) continue;
      const session = sessionFor(sessions, block.blockNumber, dayId, week.weekNumber);
      sets.push(...setsForExerciseBlock(block, week.weekNumber, dayId, exerciseName, isMainLift, session));
    }
    return {
      weekNumber: week.weekNumber,
      anyLogged: sets.some((s) => s.loggedReps != null),
      allMet: sets.length > 0 && sets.every((s) => s.met),
      sets,
    };
  });

  const loggedWeeks = weeks.filter((w) => w.anyLogged);
  const allSets = loggedWeeks.flatMap((w) => w.sets);
  const metSets = allSets.filter((s) => s.met).length;
  const completionRate = allSets.length > 0 ? metSets / allSets.length : null;
  const status: HealthStatus =
    completionRate == null ? "unknown" : completionRate >= 0.9 ? "green" : completionRate >= 0.6 ? "yellow" : "red";

  const topSets: TopSetPoint[] = [];
  for (const week of weeks) {
    if (week.sets.length === 0) continue;
    const heaviest = week.sets.reduce((best, s) => (s.plannedWeightKg > best.plannedWeightKg ? s : best));
    topSets.push({
      weekNumber: week.weekNumber,
      plannedWeightKg: heaviest.plannedWeightKg,
      actualWeightKg: heaviest.loggedWeightKg,
      actualReps: heaviest.loggedReps,
      met: heaviest.met,
    });
  }

  return { exerciseName, status, completionRate, metSets, totalSets: allSets.length, weeks, topSets };
}

// Bench's two practice variants (see BENCH_SUB_LINES) — only computed/
// returned when the block actually has them on its days (older blocks
// generated before these lines existed won't).
export function computeBenchSubLines(block: PsBlock, sessions: SessionDto[]): ExerciseHealth[] {
  const present = new Set<string>();
  for (const week of block.weeks) {
    for (const dayId of DAY_IDS) {
      for (const ex of week.days[dayId] ?? []) {
        if (BENCH_SUB_LINES.includes(ex.exerciseName)) present.add(ex.exerciseName);
      }
    }
  }
  return BENCH_SUB_LINES.filter((n) => present.has(n)).map((n) => computeExerciseHealth(block, sessions, n, true));
}

export function computeAccessoryHealth(block: PsBlock, sessions: SessionDto[]): ExerciseHealth[] {
  const names = new Set<string>();
  for (const week of block.weeks) {
    for (const dayId of DAY_IDS) {
      for (const ex of week.days[dayId] ?? []) {
        if (!ex.isMainLift) names.add(ex.exerciseName);
      }
    }
  }

  const out = Array.from(names).map((exerciseName) => computeExerciseHealth(block, sessions, exerciseName, false));

  // Exercises with something logged float to the front — a block with 15
  // accessories across the week is mostly ones you haven't reached yet
  // early on, and those shouldn't crowd out the ones worth actually
  // looking at.
  return out.sort((a, b) => {
    if ((a.totalSets > 0) !== (b.totalSets > 0)) return a.totalSets > 0 ? -1 : 1;
    return a.exerciseName.localeCompare(b.exerciseName);
  });
}

export interface GroupSection {
  key: PsSetGroupKey;
  label: string;
  status: HealthStatus;
  completionRate: number | null;
  weeks: WeekCompliance[];
  topSets: TopSetPoint[];
}

// "single" here is the engine's internal term for "one SetGroup for this
// exercise" (as opposed to top+backoff) — it has nothing to do with a
// powerlifting 1-rep single, so it's labeled by what it actually is
// (Paused Bench is 3x7, Incline is 2x4) rather than reusing that word.
const GROUP_SECTION_LABEL: Record<PsSetGroupKey, string> = {
  work: "Volume",
  top: "Top Set",
  backoff: "Backoff",
  ramp1: "Ramp 1",
  ramp2: "Ramp 2",
  single: "Working Sets",
};
const GROUP_SECTION_ORDER: PsSetGroupKey[] = ["work", "top", "backoff", "ramp1", "ramp2", "single"];

// Splits a lift/exercise's already-computed weeks into one section per
// prescribed set type (Volume/Top Set/Backoff/Singles) — what a coach
// actually watches is rarely "all sets this week" as one blob, it's "is the
// top set still going up" separately from "is backoff volume holding."
export function sectionsFor(weeks: WeekCompliance[]): GroupSection[] {
  const present = new Set<PsSetGroupKey>();
  for (const w of weeks) for (const s of w.sets) present.add(s.groupKey);

  return GROUP_SECTION_ORDER.filter((k) => present.has(k)).map((key) => {
    const sectionWeeks: WeekCompliance[] = weeks.map((w) => {
      const sets = w.sets.filter((s) => s.groupKey === key);
      return {
        weekNumber: w.weekNumber,
        anyLogged: sets.some((s) => s.loggedReps != null),
        allMet: sets.length > 0 && sets.every((s) => s.met),
        sets,
      };
    });
    const loggedWeeks = sectionWeeks.filter((w) => w.anyLogged);
    const allSets = loggedWeeks.flatMap((w) => w.sets);
    const metSets = allSets.filter((s) => s.met).length;
    const completionRate = allSets.length > 0 ? metSets / allSets.length : null;
    const status: HealthStatus =
      completionRate == null ? "unknown" : completionRate >= 0.9 ? "green" : completionRate >= 0.6 ? "yellow" : "red";

    const topSets: TopSetPoint[] = [];
    for (const w of sectionWeeks) {
      if (w.sets.length === 0) continue;
      const heaviest = w.sets.reduce((best, s) => (s.plannedWeightKg > best.plannedWeightKg ? s : best));
      topSets.push({
        weekNumber: w.weekNumber,
        plannedWeightKg: heaviest.plannedWeightKg,
        actualWeightKg: heaviest.loggedWeightKg,
        actualReps: heaviest.loggedReps,
        met: heaviest.met,
      });
    }

    return { key, label: GROUP_SECTION_LABEL[key], status, completionRate, weeks: sectionWeeks, topSets };
  });
}
