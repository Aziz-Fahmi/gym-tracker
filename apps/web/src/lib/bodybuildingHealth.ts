import { ProgramDetail, SessionDto } from "../api";
import { applyBodybuildingDeloadWeight, assignBodybuildingWeeks, isBodybuildingDeloadWeek } from "./bodybuildingWeeks";

export type BbHealthStatus = "green" | "yellow" | "red" | "unknown";

// One prescribed set vs what actually got logged for it — same role as
// Power Split's SetCompliance, just without %TM/RIR (Bodybuilding sets are
// literal reps/weight) and keyed by day label instead of a fixed 1-4 day id.
export interface BbSetCompliance {
  weekNumber: number;
  dayLabel: string;
  exerciseName: string;
  isTimed: boolean;
  plannedReps: number;
  plannedWeightKg: number | null; // null = free-choice weight, nothing to compare against
  loggedReps: number | null; // null = never logged at all
  loggedWeightKg: number | null;
  met: boolean;
  // Links back to the exact session/exercise/set this row came from, so the
  // UI can deep-link straight to it — null for a prescribed set that was
  // never logged at all.
  sessionId: string | null;
  exerciseId: string | null;
  setId: string | null;
}

export interface BbWeekDetail {
  weekNumber: number;
  anyLogged: boolean;
  sets: BbSetCompliance[];
}

// The one number a coach actually tracks week to week — the heaviest set
// logged that week (falls back to whatever was planned if nothing logged).
export interface BbTopSetPoint {
  weekNumber: number;
  plannedWeightKg: number | null;
  actualWeightKg: number | null;
  actualReps: number | null;
  met: boolean;
}

export interface BbExerciseHealth {
  exerciseId: string;
  exerciseName: string;
  isTimed: boolean;
  status: BbHealthStatus;
  completionRate: number | null; // null = too early to judge (grace period) or nothing logged yet
  metSets: number;
  totalSets: number;
  weeks: BbWeekDetail[];
  topSets: BbTopSetPoint[];
}

const GRACE_MS = 3 * 24 * 60 * 60 * 1000;

interface SlotRef {
  dayId: string;
  dayLabel: string;
  exerciseId: string;
  exerciseName: string;
  isTimed: boolean;
  sets: Array<{ setNumber: number; targetReps: number | null; fixedWeight: number | null }>;
}

// Coach-facing weekly compliance, same role as Power Split's
// computeAccessoryHealth: for every exercise in the plan's (single, repeated)
// template, how many of its prescribed sets actually got logged — matched
// week by week against the exact completed session for that program day
// (session.programDayId), so each week's numbers are real set-by-set
// comparisons rather than a coarse "logged something that day" guess.
export function computeBodybuildingHealth(program: ProgramDetail, sessions: SessionDto[]): BbExerciseHealth[] {
  const days = program.weeks[0]?.days ?? [];
  const startIso = program.blockStartedAt ?? program.createdAt;
  const assignment = assignBodybuildingWeeks(sessions, program.id, days.map((d) => d.id));
  // How many weeks to render — every week touched so far (including the
  // trailing, not-yet-finished one so its partial progress still shows up),
  // capped at the block's fixed length if it has one.
  let elapsed = assignment[assignment.length - 1]?.weekNumber ?? 1;
  if (program.blockWeeks != null) elapsed = Math.min(elapsed, program.blockWeeks);

  const linkedSessions = sessions.filter((s) => s.programId === program.id && s.status === "completed");
  const tooEarly = linkedSessions.length === 0 && Date.now() - new Date(startIso).getTime() < GRACE_MS;

  const slotsByExercise = new Map<string, SlotRef[]>();
  for (const day of days) {
    for (const slot of day.exerciseSlots ?? []) {
      if (!slot.exercise) continue;
      const nonWarmup = slot.sets.filter((s) => !s.isWarmup).slice().sort((a, b) => a.setNumber - b.setNumber);
      if (nonWarmup.length === 0) continue;
      const ref: SlotRef = {
        dayId: day.id,
        dayLabel: day.label || `Day ${day.dayNumber}`,
        exerciseId: slot.exercise.id,
        exerciseName: slot.exercise.name,
        isTimed: slot.exercise.isTimed,
        sets: nonWarmup.map((s) => ({ setNumber: s.setNumber, targetReps: s.targetReps, fixedWeight: s.fixedWeight })),
      };
      const list = slotsByExercise.get(slot.exercise.id) ?? [];
      list.push(ref);
      slotsByExercise.set(slot.exercise.id, list);
    }
  }

  const sessionByDayWeek = new Map<string, SessionDto>();
  for (const w of assignment) {
    for (const [dayId, s] of w.sessionByDay) {
      sessionByDayWeek.set(`${dayId}:${w.weekNumber}`, s);
    }
  }

  const result: BbExerciseHealth[] = [];
  for (const [exerciseId, refs] of slotsByExercise) {
    const exerciseName = refs[0].exerciseName;
    const isTimed = refs[0].isTimed;

    const weeks: BbWeekDetail[] = Array.from({ length: elapsed }, (_, i) => {
      const weekNumber = i + 1;
      const sets: BbSetCompliance[] = [];
      for (const ref of refs) {
        const session = sessionByDayWeek.get(`${ref.dayId}:${weekNumber}`);
        const entry = session?.entries.find((e) => e.exerciseId === exerciseId);
        const loggedWorking = entry ? entry.sets.filter((s) => !s.isWarmup).slice().sort((a, b) => a.setNumber - b.setNumber) : [];
        ref.sets.forEach((plannedSet, i2) => {
          const logged = loggedWorking[i2];
          const loggedReps = logged?.isDone ? logged.reps : null;
          // Prefer the snapshot taken when this set was actually logged, so
          // editing the template later (new weight/exercise for next week)
          // doesn't retroactively change whether an already-completed week
          // met its target. Falls back to the live template for weeks that
          // haven't been logged yet, or sets logged before this snapshot
          // existed.
          const plannedReps = logged?.plannedReps ?? plannedSet.targetReps ?? 0;
          const plannedWeightKg = logged?.plannedWeight ?? applyBodybuildingDeloadWeight(plannedSet.fixedWeight, isBodybuildingDeloadWeek(weekNumber, program.blockWeeks));
          sets.push({
            weekNumber,
            dayLabel: ref.dayLabel,
            exerciseName,
            isTimed,
            plannedReps,
            plannedWeightKg,
            loggedReps,
            loggedWeightKg: logged?.isDone ? logged.weight : null,
            met: loggedReps != null && loggedReps >= plannedReps,
            sessionId: logged && session ? session.id : null,
            exerciseId: logged ? exerciseId : null,
            setId: logged?.id ?? null,
          });
        });
      }
      return { weekNumber, anyLogged: sets.some((s) => s.loggedReps != null), sets };
    });

    const loggedWeeks = weeks.filter((w) => w.anyLogged);
    const allSets = loggedWeeks.flatMap((w) => w.sets);
    const metSets = allSets.filter((s) => s.met).length;
    const completionRate = tooEarly || allSets.length === 0 ? null : metSets / allSets.length;
    const status: BbHealthStatus =
      completionRate == null ? "unknown" : completionRate >= 0.8 ? "green" : completionRate >= 0.5 ? "yellow" : "red";

    const topSets: BbTopSetPoint[] = weeks
      .filter((w) => w.sets.length > 0)
      .map((w) => {
        const score = (s: BbSetCompliance) => s.loggedWeightKg ?? s.plannedWeightKg ?? -1;
        const heaviest = w.sets.reduce((best, s) => (score(s) > score(best) ? s : best));
        return {
          weekNumber: w.weekNumber,
          plannedWeightKg: heaviest.plannedWeightKg,
          actualWeightKg: heaviest.loggedWeightKg,
          actualReps: heaviest.loggedReps,
          met: heaviest.met,
        };
      });

    result.push({ exerciseId, exerciseName, isTimed, status, completionRate, metSets, totalSets: allSets.length, weeks, topSets });
  }

  // Exercises with something logged float to the front — same reasoning as
  // Power Split's accessory list: early in a block, most exercises simply
  // haven't been reached yet and shouldn't crowd out ones worth looking at.
  return result.sort((a, b) => {
    if ((a.totalSets > 0) !== (b.totalSets > 0)) return a.totalSets > 0 ? -1 : 1;
    return a.exerciseName.localeCompare(b.exerciseName);
  });
}
