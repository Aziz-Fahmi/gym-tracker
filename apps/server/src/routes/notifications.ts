import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../lib/asyncHandler";
import { authorSelect } from "../lib/social";

export const notificationsRouter = Router();

// Coaching-track notifications (a lifter just finished a week, waiting on the
// admin to prep the next one) are split into their own section — see
// GET / below — so they don't get lost in the like/comment activity feed,
// and so only admins (who are the only possible recipients of these two
// types) see a "Coaching" tab at all.
const COACHING_TYPES = ["powerSplitWeekCompleted", "bodybuildingWeekCompleted"];

// sessions.ts now dedupes unresolved notifications at creation time, but
// notifications created before that fix can still have more than one open
// (unresolved) row per (lifter, type) sitting in an admin's Coaching list —
// self-heal by collapsing down to just the newest unresolved one on every
// read, rather than needing a one-off migration. Already-resolved rows are
// locked history and never touched here.
async function dedupeCoachingNotifications(recipientId: string) {
  const rows = await prisma.notification.findMany({
    where: { recipientId, type: { in: COACHING_TYPES }, resolved: false },
    orderBy: { createdAt: "desc" },
    select: { id: true, actorId: true, type: true },
  });
  const seen = new Set<string>();
  const staleIds: string[] = [];
  for (const row of rows) {
    const key = `${row.actorId}:${row.type}`;
    if (seen.has(key)) staleIds.push(row.id);
    else seen.add(key);
  }
  if (staleIds.length > 0) await prisma.notification.deleteMany({ where: { id: { in: staleIds } } });
}

// GET /api/notifications?section=activity|coaching&offset=0&limit=10&actorId= —
// paginated 10-at-a-time with a "Load more" for older ones, same shape as
// GET /api/follows/requests|followers. `section` defaults to "activity" for
// any caller that hasn't been updated to pass it explicitly. `actorId` (only
// meaningful for "coaching") narrows the list down to one coached lifter —
// see GET /coaching-actors below for the dropdown that drives it.
notificationsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const section = req.query.section === "coaching" ? "coaching" : "activity";
    const offset = Math.max(0, Number(req.query.offset) || 0);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 10));
    const actorId = typeof req.query.actorId === "string" ? req.query.actorId : undefined;
    if (section === "coaching") await dedupeCoachingNotifications(user.id);

    const where = {
      recipientId: user.id,
      type: section === "coaching" ? { in: COACHING_TYPES } : { notIn: COACHING_TYPES },
      ...(section === "coaching" && actorId ? { actorId } : {}),
    };
    const rows = await prisma.notification.findMany({
      where,
      // Coaching mixes still-pending items with locked history — pending
      // ones always float to the top regardless of age, so the admin never
      // has to scroll past old resolved weeks to find who needs action.
      orderBy:
        section === "coaching" ? [{ resolved: "asc" }, { createdAt: "desc" }] : { createdAt: "desc" },
      skip: offset,
      take: limit + 1,
      include: { actor: { select: authorSelect } },
    });
    res.json({ items: rows.slice(0, limit), hasMore: rows.length > limit });
  })
);

// GET /api/notifications/coaching-actors — distinct lifters who currently
// have an UNRESOLVED Coaching notification, for the Coaching tab's user
// filter dropdown — this is "who still needs action", not everyone with
// any coaching history. Not paginated — this is a short list by
// construction, since resolve-week + the create-time dedup in sessions.ts
// guarantee at most one pending notification per lifter at a time.
notificationsRouter.get(
  "/coaching-actors",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    await dedupeCoachingNotifications(user.id);
    const rows = await prisma.notification.findMany({
      where: { recipientId: user.id, type: { in: COACHING_TYPES }, resolved: false },
      distinct: ["actorId"],
      orderBy: { createdAt: "desc" },
      select: { actor: { select: authorSelect } },
    });
    res.json(rows.map((r) => r.actor));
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

// POST /api/notifications/:id/resolve-week — the admin's "I've prepped their
// next week" action on a coaching notification: tells the lifter their new
// week is ready (a fresh "weekUpdated" notification, landing in THEIR
// regular activity section) and LOCKS this one — marked resolved rather
// than deleted, so it stays as a record of what was already updated and
// can't be tapped again to accidentally re-notify the lifter. Week number
// advances by one from the week that just closed — that's the week the
// admin was just updating.
notificationsRouter.post(
  "/:id/resolve-week",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const n = await prisma.notification.findFirst({
      where: { id: req.params.id, recipientId: user.id, type: { in: COACHING_TYPES }, resolved: false },
    });
    if (!n) return res.status(404).json({ error: "Notification not found" });

    await prisma.notification.create({
      data: {
        recipientId: n.actorId,
        actorId: user.id,
        type: "weekUpdated",
        powerSplitBlockId: n.powerSplitBlockId,
        bodybuildingProgramId: n.bodybuildingProgramId,
        powerSplitWeekNumber: n.powerSplitWeekNumber != null ? n.powerSplitWeekNumber + 1 : null,
      },
    });
    const updated = await prisma.notification.update({
      where: { id: n.id },
      data: { resolved: true, read: true },
      include: { actor: { select: authorSelect } },
    });
    res.json(updated);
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
