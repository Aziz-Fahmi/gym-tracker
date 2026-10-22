// Scoped lookups used across routes to enforce that an id belongs to the
// requesting user before it's read/mutated. Every helper returns the row (or
// null) rather than throwing, so callers can respond 404 — not 403 — on a
// mismatch, which avoids leaking whether the id exists at all.
import { prisma } from "./prisma";

export const Owned = {
  // Soft-deleted rows (see lib/trash.ts) are excluded here so a trashed item
  // is invisible/unreachable to every normal route — it only comes back
  // through the dedicated Trash restore endpoint.
  session: (id: string, userId: string) => prisma.workoutSession.findFirst({ where: { id, userId, deletedAt: null } }),

  entry: (id: string, userId: string) =>
    prisma.workoutExerciseEntry.findFirst({ where: { id, session: { userId, deletedAt: null } } }),

  set: (id: string, userId: string) =>
    prisma.setLog.findFirst({ where: { id, entry: { session: { userId, deletedAt: null } } } }),

  bodyMetric: (id: string, userId: string) => prisma.bodyMetricLog.findFirst({ where: { id, userId } }),

  activityLog: (id: string, userId: string) => prisma.activityLog.findFirst({ where: { id, userId, deletedAt: null } }),

  trainingMax: (id: string, userId: string) => prisma.trainingMax.findFirst({ where: { id, userId } }),

  program: (id: string, userId: string) => prisma.program.findFirst({ where: { id, userId, deletedAt: null } }),

  programDay: (id: string, userId: string) =>
    prisma.programDay.findFirst({ where: { id, week: { program: { userId } } } }),
};
