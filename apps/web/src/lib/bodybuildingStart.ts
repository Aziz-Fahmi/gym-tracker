import { addEntriesBulk, createSession, ProgramDetail, SessionDto } from "../api";
import { applyBodybuildingDeloadWeight } from "./bodybuildingWeeks";

type BodybuildingDay = ProgramDetail["weeks"][number]["days"][number];

// Bodybuilding's "start workout" counterpart to powerSplitStart.ts's
// startPowerSplitDayWorkout — much simpler since there's no %TM resolution:
// a day's ProgramExerciseSlot/ProgramSet rows already hold literal
// reps/weight, so they map straight onto addEntriesBulk's set shape.
// programId/programDayId are passed through to createSession (real columns
// on WorkoutSession) instead of Power Split's session-name string-matching,
// so sessions link back to the program/day structurally.
export async function startBodybuildingDayWorkout(program: ProgramDetail, day: BodybuildingDay, isDeload = false): Promise<SessionDto> {
  const session = await createSession({ programId: program.id, programDayId: day.id });
  await addEntriesBulk(
    session.id,
    (day.exerciseSlots ?? [])
      .filter((slot) => slot.exercise)
      .map((slot) => ({
        exerciseId: slot.exercise!.id,
        sets: slot.sets.map((s) => ({
          weight: applyBodybuildingDeloadWeight(s.fixedWeight, isDeload) ?? 0,
          reps: s.targetReps ?? 0,
          isAmrap: s.isAmrap,
          isWarmup: s.isWarmup,
          isDropset: s.isDropset,
        })),
      }))
  );
  return session;
}
