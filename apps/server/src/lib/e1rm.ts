// Epley formula — standard estimated 1-rep-max calculation.
export function estimate1RM(weight: number, reps: number): number {
  if (reps <= 1) return weight;
  return weight * (1 + reps / 30);
}

// Inverts Epley to estimate the RPE (0-10) of a prescribed weight/reps pair,
// given the lifter's own e1RM for that exercise — same formula, run
// backwards: at `weight`, Epley says they could get `repsToFailure` reps
// before failing, so the gap between that and the reps actually prescribed
// is the reps-in-reserve (RIR), and RPE is just 10 minus that. Used by the
// coaching split builder so an admin prescribing a weight/reps for a client
// can see roughly how hard that set will land for them, based on their own
// logged history for the exercise — not a target the coach has to guess at.
export function estimateRPE(weight: number, reps: number, e1rm: number): number | null {
  if (weight <= 0 || reps <= 0 || e1rm <= 0) return null;
  const repsToFailure = 30 * (e1rm / weight - 1);
  const rir = repsToFailure - reps;
  return Math.max(0, Math.min(10, Math.round((10 - rir) * 2) / 2));
}
