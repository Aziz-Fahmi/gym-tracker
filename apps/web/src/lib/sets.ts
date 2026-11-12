// Shared "warmup sets always come first" ordering — used anywhere a list of
// sets is built or edited (routine builder, live session, routine preview)
// so a warmup set never ends up sitting after working sets just because of
// when it was added or toggled. Array.prototype.sort is stable, so this only
// moves warmups to the front without disturbing relative order within each
// group (multiple warmup sets keep their own order, same for working sets).
export function sortWarmupFirst<T extends { isWarmup?: boolean }>(sets: T[]): T[] {
  return [...sets].sort((a, b) => Number(!!b.isWarmup) - Number(!!a.isWarmup));
}

// Inverts the Epley e1RM formula to estimate RPE (0-10) for a prescribed
// weight/reps pair, given the lifter's own e1RM for that exercise — mirrors
// apps/server/src/lib/e1rm.ts's estimateRPE exactly (duplicated rather than
// shared since the server lib isn't on the client's module graph). Used by
// the coaching split builder so a coach typing a weight/reps for a client
// can see roughly how hard that set will land for them.
export function estimateRPE(weight: number, reps: number, e1rm: number): number | null {
  if (weight <= 0 || reps <= 0 || e1rm <= 0) return null;
  const repsToFailure = 30 * (e1rm / weight - 1);
  const rir = repsToFailure - reps;
  return Math.max(0, Math.min(10, Math.round((10 - rir) * 2) / 2));
}

// A timed exercise's "reps" field (DraftSet.targetReps / ProgramSet.targetReps)
// holds a count of SECONDS, not reps — same convention ActiveSession uses for
// a timed exercise's logged hold (see its own local formatElapsed). Used
// anywhere a planned/target duration needs to read as "0:45" instead of a
// bare rep count: the routine builder, and every Bodybuilding plan-display
// page (Hub preview, Day view, Sheet view).
export function formatSeconds(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = Math.round(totalSeconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}
