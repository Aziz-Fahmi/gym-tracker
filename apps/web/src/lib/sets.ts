// Shared "warmup sets always come first" ordering — used anywhere a list of
// sets is built or edited (routine builder, live session, routine preview)
// so a warmup set never ends up sitting after working sets just because of
// when it was added or toggled. Array.prototype.sort is stable, so this only
// moves warmups to the front without disturbing relative order within each
// group (multiple warmup sets keep their own order, same for working sets).
export function sortWarmupFirst<T extends { isWarmup?: boolean }>(sets: T[]): T[] {
  return [...sets].sort((a, b) => Number(!!b.isWarmup) - Number(!!a.isWarmup));
}
