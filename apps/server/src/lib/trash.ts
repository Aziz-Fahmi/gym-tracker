import { prisma } from "./prisma";

// Deleting a routine, workout or logged activity sets `deletedAt` instead of
// removing the row (see each route's DELETE handler) — this is the one place
// that knows how long a soft-deleted row sticks around and how to actually
// erase it once that window passes.
export const TRASH_RETENTION_DAYS = 30;

function cutoff(): Date {
  return new Date(Date.now() - TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000);
}

// Mirrors deleteProgramStructure in routes/programs.ts — a hard-purge has to
// clear the same child rows a real delete would, since soft-delete left them
// all in place for restore.
async function purgeProgram(programId: string) {
  const weeks = await prisma.programWeek.findMany({ where: { programId }, select: { id: true } });
  const weekIds = weeks.map((w) => w.id);
  const days = await prisma.programDay.findMany({ where: { weekId: { in: weekIds } }, select: { id: true } });
  const dayIds = days.map((d) => d.id);
  const slots = await prisma.programExerciseSlot.findMany({ where: { dayId: { in: dayIds } }, select: { id: true } });
  const slotIds = slots.map((s) => s.id);

  await prisma.programSet.deleteMany({ where: { slotId: { in: slotIds } } });
  await prisma.programExerciseSlot.deleteMany({ where: { dayId: { in: dayIds } } });
  await prisma.programDayActivity.deleteMany({ where: { dayId: { in: dayIds } } });
  await prisma.programDay.deleteMany({ where: { weekId: { in: weekIds } } });
  await prisma.programWeek.deleteMany({ where: { programId } });
  await prisma.program.delete({ where: { id: programId } });
}

async function purgeSession(sessionId: string) {
  const entries = await prisma.workoutExerciseEntry.findMany({ where: { sessionId }, select: { id: true } });
  const entryIds = entries.map((e) => e.id);
  await prisma.setLog.deleteMany({ where: { entryId: { in: entryIds } } });
  await prisma.workoutExerciseEntry.deleteMany({ where: { sessionId } });
  await prisma.workoutSession.delete({ where: { id: sessionId } });
}

// Lazily hard-deletes anything past its retention window for this user —
// called at the top of every Trash read/write instead of running on a
// schedule, since there's no background job runner in this app.
export async function purgeExpired(userId: string): Promise<void> {
  const before = cutoff();

  const [programs, sessions, activityLogs] = await Promise.all([
    prisma.program.findMany({ where: { userId, deletedAt: { lt: before } }, select: { id: true } }),
    prisma.workoutSession.findMany({ where: { userId, deletedAt: { lt: before } }, select: { id: true } }),
    prisma.activityLog.findMany({ where: { userId, deletedAt: { lt: before } }, select: { id: true } }),
  ]);

  for (const p of programs) await purgeProgram(p.id);
  for (const s of sessions) await purgeSession(s.id);
  if (activityLogs.length) await prisma.activityLog.deleteMany({ where: { id: { in: activityLogs.map((l) => l.id) } } });
}
