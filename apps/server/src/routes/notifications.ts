import { Router } from "express";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../lib/asyncHandler";
import { authorSelect } from "../lib/social";

export const notificationsRouter = Router();

// GET /api/notifications — likes/comments aimed at this user's posts, newest
// first. Separate from GET /api/follows/requests|followers (those stay
// derived + locally-seen the way they already worked) — this is the
// server-persisted half of the same Notifications page.
notificationsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const notifications = await prisma.notification.findMany({
      where: { recipientId: user.id },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: { actor: { select: authorSelect } },
    });
    // powerSplitBlockId/powerSplitWeekNumber were added via a hand-written
    // migration (see routes/sessions.ts's "powerSplitWeekCompleted" comment)
    // whose columns aren't in the generated Prisma Client yet — a running
    // `PrismaClient` instance elsewhere (the launcher's control server) has
    // held the query-engine binary locked since this session started, which
    // blocks `prisma generate`. Fetched by raw query and merged in until
    // that's regenerated; delete this once it is.
    const ids = notifications.map((n) => n.id);
    const extra = ids.length
      ? await prisma.$queryRaw<{ id: string; powerSplitBlockId: string | null; powerSplitWeekNumber: number | null }[]>`
          SELECT id, "powerSplitBlockId", "powerSplitWeekNumber" FROM "Notification" WHERE id IN (${Prisma.join(ids)})
        `
      : [];
    const extraById = new Map(extra.map((e) => [e.id, e]));
    res.json(
      notifications.map((n) => ({
        ...n,
        powerSplitBlockId: extraById.get(n.id)?.powerSplitBlockId ?? null,
        powerSplitWeekNumber: extraById.get(n.id)?.powerSplitWeekNumber ?? null,
      }))
    );
  })
);

// GET /api/notifications/unread-count — cheap poll for the bell badge.
notificationsRouter.get(
  "/unread-count",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const count = await prisma.notification.count({ where: { recipientId: user.id, read: false } });
    res.json({ count });
  })
);

// POST /api/notifications/read — marks every unread notification seen, the
// same "opening the page clears the badge" behavior markFollowersSeen()
// already gives the follow-request/follower half of this page, just
// server-persisted so it's consistent across devices.
notificationsRouter.post(
  "/read",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    await prisma.notification.updateMany({ where: { recipientId: user.id, read: false }, data: { read: true } });
    res.status(204).send();
  })
);

// DELETE /api/notifications/:id — swipe-to-delete on the Notifications page.
// Scoped to the recipient so one user can't delete another's notification by
// guessing an id; deleting someone else's or a nonexistent one 404s instead
// of silently succeeding.
notificationsRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const result = await prisma.notification.deleteMany({ where: { id: req.params.id, recipientId: user.id } });
    if (result.count === 0) return res.status(404).json({ error: "Notification not found" });
    res.status(204).send();
  })
);
