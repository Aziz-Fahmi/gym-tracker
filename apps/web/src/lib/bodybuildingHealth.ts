import { ProgramDetail, SessionDto } from "../api";

export type BbHealthStatus = "green" | "yellow" | "red" | "unknown";

export interface BbWeekPoint {
  weekNumber: number;
  topWeightKg: number | null; // heaviest non-warmup set logged that week, null = nothing logged
  setsLogged: number;
}

export interface BbExerciseHealth {
  exerciseId: string;
  exerciseName: string;
  status: BbHealthStatus;
  completionRate: number | null; // null = too early to judge (grace period)
  metSets: number;
  totalSets: number; // expected sets so far, across elapsed weeks
  weeks: BbWeekPoint[];
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const GRACE_MS = 3 * 24 * 60 * 60 * 1000;

// How many whole weeks have elapsed since this plan started — same math
// BodybuildingHub uses for "Week X of N", just not clamped to blockWeeks
// here (health looks at everything logged, even a flat/indefinite plan).
function weeksElapsed(startIso: string): number {
  return Math.max(1, Math.floor((Date.now() - new Date(startIso).getTime()) / WEEK_MS) + 1);
}

// Coach-facing completion snapshot: for each exercise in the plan's
// template, how many of the non-warmup sets it should have accumulated by
// now (template sets/week × elapsed weeks, capped at blockWeeks when set)
// were actually logged against this program. Deliberately coarse — unlike
// Power Split's per-set weight/rep compliance (which has a single prescribed
// weight to compare against), a Bodybuilding exercise can recur with several
// different rep/weight targets across its sets, so "logged a real non-warmup
// set that day" is treated as meeting one expected set rather than trying to
// match exact targets.
export function computeBodybuildingHealth(program: ProgramDetail, sessions: SessionDto[]): BbExerciseHealth[] {
  const days = program.weeks[0]?.days ?? [];
  const startIso = program.blockStartedAt ?? program.createdAt;
  let elapsed = weeksElapsed(startIso);
  if (program.blockWeeks != null) elapsed = Math.min(elapsed, program.blockWeeks);

  const linkedSessions = sessions.filter((s) => s.programId === program.id);

  type Acc = { exerciseName: string; setsPerWeek: number; logged: Array<{ weekNumber: number; weight: number }> };
  const byExercise = new Map<string, Acc>();

  for (const day of days) {
    for (const slot of day.exerciseSlots ?? []) {
      if (!slot.exercise) continue;
      const nonWarmup = slot.sets.filter((s) => !s.isWarmup).length;
      if (nonWarmup === 0) continue;
      const acc = byExercise.get(slot.exercise.id) ?? { exerciseName: slot.exercise.name, setsPerWeek: 0, logged: [] };
      acc.setsPerWeek += nonWarmup;
      byExercise.set(slot.exercise.id, acc);
    }
  }

  for (const session of linkedSessions) {
    const weekNumber = Math.max(1, Math.floor((new Date(session.date).getTime() - new Date(startIso).getTime()) / WEEK_MS) + 1);
    for (const entry of session.entries) {
      const acc = byExercise.get(entry.exerciseId);
      if (!acc) continue;
      for (const set of entry.sets) {
        if (set.isWarmup || !set.isDone) continue;
        acc.logged.push({ weekNumber, weight: set.weight });
      }
    }
  }

  const tooEarly = linkedSessions.length === 0 && Date.now() - new Date(startIso).getTime() < GRACE_MS;

  return Array.from(byExercise.entries()).map(([exerciseId, acc]) => {
    const totalSets = acc.setsPerWeek * elapsed;
    const metSets = Math.min(totalSets, acc.logged.length);
    const completionRate = tooEarly || totalSets === 0 ? null : metSets / totalSets;

    const weeks: BbWeekPoint[] = Array.from({ length: elapsed }, (_, i) => {
      const weekNumber = i + 1;
      const inWeek = acc.logged.filter((l) => l.weekNumber === weekNumber);
      return {
        weekNumber,
        topWeightKg: inWeek.length ? Math.max(...inWeek.map((l) => l.weight)) : null,
        setsLogged: inWeek.length,
      };
    });

    const status: BbHealthStatus =
      completionRate == null ? "unknown" : completionRate >= 0.8 ? "green" : completionRate >= 0.5 ? "yellow" : "red";

    return { exerciseId, exerciseName: acc.exerciseName, status, completionRate, metSets, totalSets, weeks };
  });
}
