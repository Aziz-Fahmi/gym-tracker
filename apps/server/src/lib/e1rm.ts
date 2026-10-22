// Epley formula — standard estimated 1-rep-max calculation.
export function estimate1RM(weight: number, reps: number): number {
  if (reps <= 1) return weight;
  return weight * (1 + reps / 30);
}
