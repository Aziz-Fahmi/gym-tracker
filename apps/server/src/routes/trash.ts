import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../lib/asyncHandler";
import { purgeExpired, TRASH_RETENTION_DAYS } from "../lib/trash";

export const trashRouter = Router();

function daysRemaining(deletedAt: Date): number {
  const expiresAt = deletedAt.getTime() + TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  return Math.max(0, Math.ceil((expiresAt - Date.now()) / (24 * 60 * 60 * 1000)));
}

// GET /api/trash — everything soft-deleted in the last 30 days, newest first.
// Purges anything past that window first, lazily — there's no background
// job runner in this app, so this is the one place that check happens.
trashRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    await purgeExpired(user.id);

    const [programs, sessions, activityLogs] = await Promise.all([
      prisma.program.findMany({ where: { userId: user.id, deletedAt: { not: null } }, orderBy: { deletedAt: "desc" } }),
      prisma.workoutSession.findMany({ where: { userId: user.id, deletedAt: { not: null } }, orderBy: { deletedAt: "desc" } }),
      prisma.activityLog.findMany({
        where: { userId: user.id, deletedAt: { not: null } },
        orderBy: { deletedAt: "desc" },
        include: { activity: true },
      }),
    ]);

    // Sessions store programDayId as a plain string (no FK relation) — the
    // display name for a program-based workout (e.g. "Street Workout -
    // Calisthenics") lives on the program day, not session.name, which is
    // only a user-set override. Resolve it the same way the main session
    // list does (see routes/sessions.ts's attachProgramDayLabels), or Trash
    // shows every un-renamed session as "Freeform Workout".
    const dayIds = Array.from(new Set(sessions.map((s) => s.programDayId).filter((id): id is string => !!id)));
    const labelById = new Map<string, string | null>();
    if (dayIds.length > 0) {
      const days = await prisma.programDay.findMany({
        where: { id: { in: dayIds } },
        include: { week: { include: { program: true } } },
      });
      days.forEach((d) => labelById.set(d.id, [d.week.program.name, d.label].filter(Boolean).join(" - ") || null));
    }

    res.json({
      programs: programs.map((p) => ({
        id: p.id,
        name: p.name,
        deletedAt: p.deletedAt,
        daysRemaining: daysRemaining(p.deletedAt!),
      })),
      sessions: sessions.map((s) => ({
        id: s.id,
        name: s.name ?? (s.programDayId ? labelById.get(s.programDayId) ?? null : null),
        date: s.date,
        deletedAt: s.deletedAt,
        daysRemaining: daysRemaining(s.deletedAt!),
      })),
      activityLogs: activityLogs.map((l) => ({
        id: l.id,
        activityName: l.activity.name,
        date: l.date,
        deletedAt: l.deletedAt,
        daysRemaining: daysRemaining(l.deletedAt!),
      })),
    });
  })
);

// POST /api/trash/:type/:id/restore
trashRouter.post(
  "/:type/:id/restore",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const { type, id } = req.params;

    if (type === "programs") {
      const owned = await prisma.program.findFirst({ where: { id, userId: user.id, deletedAt: { not: null } } });
      if (!owned) return res.status(404).json({ error: "Not found in trash" });
      await prisma.program.update({ where: { id }, data: { deletedAt: null } });
    } else if (type === "sessions") {
      const owned = await prisma.workoutSession.findFirst({ where: { id, userId: user.id, deletedAt: { not: null } } });
      if (!owned) return res.status(404).json({ error: "Not found in trash" });
      await prisma.workoutSession.update({ where: { id }, data: { deletedAt: null } });
    } else if (type === "activity-logs") {
      const owned = await prisma.activityLog.findFirst({ where: { id, userId: user.id, deletedAt: { not: null } } });
      if (!owned) return res.status(404).json({ error: "Not found in trash" });
      await prisma.activityLog.update({ where: { id }, data: { deletedAt: null } });
    } else {
      return res.status(400).json({ error: "Unknown trash type" });
    }

    res.status(204).send();
  })
);
