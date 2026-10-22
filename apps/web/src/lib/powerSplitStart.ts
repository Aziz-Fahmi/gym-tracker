import type { Exercise } from "@gym-tracker/shared";
import { halfToKg } from "@gym-tracker/shared";
import { addEntriesBulk, createSession, PsBlock, PsDayId, PsWeek, SessionDto } from "../api";

// Shared by the power-split block screen's "Start Day X workout" button and
// Start Workout's "From your split" card — both need the exact same
// resolve-names-then-bulk-add sequence, so it lives here once rather than
// being copy-pasted.
export async function startPowerSplitDayWorkout(block: PsBlock, week: PsWeek, dayId: PsDayId, exercises: Exercise[]): Promise<SessionDto> {
  const dayExercises = week.days[dayId];
  const entries = dayExercises.map((ex) => ({ exerciseId: exercises.find((e) => e.name === ex.exerciseName)?.id, ex }));
  const missing = entries.find((e) => !e.exerciseId);
  if (missing) {
    throw new Error(`Couldn't find "${missing.ex.exerciseName}" in your exercise library`);
  }

  const session = await createSession({ name: `Day ${dayId} — Block #${block.blockNumber}, Week ${week.weekNumber}` });
  await addEntriesBulk(
    session.id,
    entries.map(({ exerciseId, ex }) => ({
      exerciseId: exerciseId!,
      sets: ex.groups.flatMap((g) =>
        Array.from({ length: g.sets }, () => ({
          weight: halfToKg(g.weightHalf),
          reps: g.reps,
          isAmrap: g.isAmrap ?? false,
          isWarmup: g.isWarmup ?? false,
        }))
      ),
    }))
  );
  return session;
}
