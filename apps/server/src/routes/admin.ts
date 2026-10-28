import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../lib/asyncHandler";
import { hashPassword } from "../lib/auth";
import { computeDuplicateClusters } from "../lib/exerciseDedupe";

export const adminRouter = Router();

// Every handler here additionally requires isAdmin — same gate invitesRouter uses.
adminRouter.use((req, res, next) => {
  if (!req.user?.isAdmin) return res.status(403).json({ error: "Admin only" });
  next();
});

// GET /api/admin/users — every account in the app, with just enough activity
// signal (workout/follower counts, last-active) to tell a real user from a
// dead invite at a glance. Admin-only directory, not the public find-friends
// list in routes/users.ts.
adminRouter.get(
  "/users",
  asyncHandler(async (_req, res) => {
    const users = await prisma.user.findMany({
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        email: true,
        handle: true,
        name: true,
        pictureUrl: true,
        visibility: true,
        isAdmin: true,
        isPremium: true,
        createdAt: true,
        passwordHash: true,
        _count: {
          select: {
            followers: true,
            following: true,
          },
        },
      },
    });

    // Raw `_count.sessions` counts every WorkoutSession row regardless of
    // status or soft-delete — abandoned in-progress sessions and trashed
    // ones were inflating this (one account showed 52 instead of its actual
    // 14 completed workouts). Scope to the same completed+not-deleted set
    // every other workout count in the app uses. Standalone activities (a
    // run, a swim — anything logged without being attached to a lift
    // session) count as workouts too; activities attached to a session
    // (sessionId set) are skipped here since that session is already
    // counted, and counting both would double-count the same workout.
    const [workoutCounts, activityCounts] = await Promise.all([
      prisma.workoutSession.groupBy({
        by: ["userId"],
        where: { status: "completed", deletedAt: null },
        _count: { _all: true },
      }),
      prisma.activityLog.groupBy({
        by: ["userId"],
        where: { status: "completed", deletedAt: null, sessionId: null },
        _count: { _all: true },
      }),
    ]);
    const workoutCountById = new Map(workoutCounts.map((w) => [w.userId, w._count._all]));
    for (const a of activityCounts) {
      workoutCountById.set(a.userId, (workoutCountById.get(a.userId) ?? 0) + a._count._all);
    }

    const [lastSessions, lastActivities] = await Promise.all([
      prisma.workoutSession.groupBy({
        by: ["userId"],
        where: { status: "completed", deletedAt: null },
        _max: { date: true },
      }),
      prisma.activityLog.groupBy({
        by: ["userId"],
        where: { status: "completed", deletedAt: null, sessionId: null },
        _max: { date: true },
      }),
    ]);
    const lastActiveById = new Map<string, Date>();
    for (const s of lastSessions) {
      if (s._max.date) lastActiveById.set(s.userId, s._max.date);
    }
    for (const a of lastActivities) {
      const existing = lastActiveById.get(a.userId);
      if (a._max.date && (!existing || a._max.date > existing)) lastActiveById.set(a.userId, a._max.date);
    }

    res.json(
      users.map((u) => ({
        id: u.id,
        email: u.email,
        handle: u.handle,
        name: u.name,
        pictureUrl: u.pictureUrl,
        visibility: u.visibility,
        isAdmin: u.isAdmin,
        isPremium: u.isPremium,
        createdAt: u.createdAt,
        hasPassword: u.passwordHash != null,
        workoutCount: workoutCountById.get(u.id) ?? 0,
        followerCount: u._count.followers,
        followingCount: u._count.following,
        lastWorkoutAt: lastActiveById.get(u.id) ?? null,
      }))
    );
  })
);

// GET /api/admin/users/:id — the detail view behind tapping a row in the
// directory above: full profile fields plus a short list of their most
// recent completed workouts and who invited them, so an admin can actually
// tell who someone is without opening a DB client.
adminRouter.get(
  "/users/:id",
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({
      where: { id: req.params.id },
      include: {
        inviteUsed: { include: { createdBy: { select: { id: true, email: true, handle: true, name: true } } } },
        _count: { select: { followers: true, following: true, bodyMetrics: true, invitesCreated: true } },
      },
    });
    if (!user) return res.status(404).json({ error: "User not found" });

    const [sessionCount, activityCount, recentSessions] = await Promise.all([
      prisma.workoutSession.count({ where: { userId: user.id, status: "completed", deletedAt: null } }),
      prisma.activityLog.count({ where: { userId: user.id, status: "completed", deletedAt: null, sessionId: null } }),
      prisma.workoutSession.findMany({
        where: { userId: user.id, status: "completed", deletedAt: null },
        orderBy: { date: "desc" },
        take: 10,
        select: { id: true, date: true, finishedAt: true, name: true, _count: { select: { entries: true } } },
      }),
    ]);
    const workoutCount = sessionCount + activityCount;

    res.json({
      id: user.id,
      email: user.email,
      handle: user.handle,
      name: user.name,
      pictureUrl: user.pictureUrl,
      bio: user.bio,
      age: user.age,
      sex: user.sex,
      birthday: user.birthday,
      heightCm: user.heightCm,
      visibility: user.visibility,
      isAdmin: user.isAdmin,
      isPremium: user.isPremium,
      experienceLevel: user.experienceLevel,
      createdAt: user.createdAt,
      hasPassword: user.passwordHash != null,
      unit: user.unit,
      language: user.language,
      timezone: user.timezone,
      workoutCount,
      followerCount: user._count.followers,
      followingCount: user._count.following,
      bodyMetricCount: user._count.bodyMetrics,
      invitesCreatedCount: user._count.invitesCreated,
      invitedBy: user.inviteUsed?.createdBy ?? null,
      recentSessions: recentSessions.map((s) => ({
        id: s.id,
        date: s.date,
        finishedAt: s.finishedAt,
        name: s.name,
        entryCount: s._count.entries,
      })),
    });
  })
);

// PATCH /api/admin/users/:id/admin — { isAdmin } only, kept as its own tiny
// route separate from the general editor below since it's a privilege grant
// (and self-demotion is blocked), not a "fix someone's broken account" edit.
adminRouter.patch(
  "/users/:id/admin",
  asyncHandler(async (req, res) => {
    const { isAdmin } = req.body as { isAdmin?: boolean };
    if (typeof isAdmin !== "boolean") return res.status(400).json({ error: "isAdmin must be a boolean" });
    if (req.params.id === req.user!.id) return res.status(400).json({ error: "Can't change your own admin status" });

    const user = await prisma.user.update({ where: { id: req.params.id }, data: { isAdmin } });
    res.json({ id: user.id, isAdmin: user.isAdmin });
  })
);

// PATCH /api/admin/users/:id/premium — { isPremium } only, same shape as the
// /admin toggle above. There's no payment flow yet, so this is the only way
// an account becomes premium right now — an admin grants it by hand.
adminRouter.patch(
  "/users/:id/premium",
  asyncHandler(async (req, res) => {
    const { isPremium } = req.body as { isPremium?: boolean };
    if (typeof isPremium !== "boolean") return res.status(400).json({ error: "isPremium must be a boolean" });

    const user = await prisma.user.update({ where: { id: req.params.id }, data: { isPremium } });
    res.json({ id: user.id, isPremium: user.isPremium });
  })
);

// The "control unit" — lets an admin fix a broken/locked-out account (wrong
// visibility set by mistake, a typo'd handle, stale bio/age after someone
// loses access to the device they'd normally edit from) without touching the
// DB directly. Deliberately excludes email/password — those go through the
// real auth flow, not a text field here. Every field actually changed gets
// its own AdminAuditLog row (old -> new) since this is someone else's
// private data being edited by a third party.
const EDITABLE_FIELDS = ["name", "handle", "bio", "visibility", "age", "sex", "birthday"] as const;
type EditableField = (typeof EDITABLE_FIELDS)[number];

adminRouter.patch(
  "/users/:id",
  asyncHandler(async (req, res) => {
    const body = req.body as Record<string, unknown>;
    const target = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!target) return res.status(404).json({ error: "User not found" });

    const data: Record<string, unknown> = {};
    const changes: { field: EditableField; oldValue: string | null; newValue: string | null }[] = [];

    for (const field of EDITABLE_FIELDS) {
      if (!(field in body)) continue;
      let value = body[field];

      if (field === "visibility" && value !== "public" && value !== "private") {
        return res.status(400).json({ error: "visibility must be \"public\" or \"private\"" });
      }
      if (field === "age" && value !== null && typeof value !== "number") {
        return res.status(400).json({ error: "age must be a number or null" });
      }
      if (field === "birthday") {
        value = value ? new Date(value as string) : null;
        if (value && isNaN((value as Date).getTime())) return res.status(400).json({ error: "Invalid birthday" });
      }
      if (field === "handle" && typeof value === "string") {
        const normalized = value.trim().toLowerCase();
        if (!normalized) return res.status(400).json({ error: "handle can't be empty" });
        const collision = await prisma.user.findFirst({ where: { handle: normalized, id: { not: target.id } } });
        if (collision) return res.status(409).json({ error: "That handle is already taken" });
        value = normalized;
      }

      const oldRaw = (target as Record<string, unknown>)[field];
      const oldValue = oldRaw instanceof Date ? oldRaw.toISOString() : oldRaw == null ? null : String(oldRaw);
      const newValue = value instanceof Date ? value.toISOString() : value == null ? null : String(value);
      if (oldValue !== newValue) changes.push({ field, oldValue, newValue });

      data[field] = value;
    }

    if (Object.keys(data).length === 0) return res.status(400).json({ error: "No editable fields provided" });

    const updated = await prisma.user.update({ where: { id: target.id }, data });
    if (changes.length > 0) {
      await prisma.adminAuditLog.createMany({
        data: changes.map((c) => ({ adminId: req.user!.id, targetUserId: target.id, field: c.field, oldValue: c.oldValue, newValue: c.newValue })),
      });
    }

    res.json({
      id: updated.id,
      name: updated.name,
      handle: updated.handle,
      bio: updated.bio,
      visibility: updated.visibility,
      age: updated.age,
      sex: updated.sex,
      birthday: updated.birthday,
    });
  })
);

// POST /api/admin/users/:id/reset-password — the only "password reset"
// mechanism in the app: there's no email-sending service configured, so a
// locked-out user contacts an admin instead of a self-service email link.
// Logs that a reset happened (not the password itself — old/new values in
// AdminAuditLog are meant to be readable, and a hash isn't).
adminRouter.post(
  "/users/:id/reset-password",
  asyncHandler(async (req, res) => {
    const { newPassword } = req.body as { newPassword?: string };
    if (!newPassword || newPassword.length < 8) {
      return res.status(400).json({ error: "Password must be at least 8 characters" });
    }
    const target = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!target) return res.status(404).json({ error: "User not found" });

    await prisma.user.update({ where: { id: target.id }, data: { passwordHash: hashPassword(newPassword) } });
    await prisma.adminAuditLog.create({
      data: { adminId: req.user!.id, targetUserId: target.id, field: "password", oldValue: null, newValue: "(reset by admin)" },
    });

    res.json({ ok: true });
  })
);

// GET /api/admin/users/:id/audit — every admin edit ever made to this
// account, newest first, with who made each change.
adminRouter.get(
  "/users/:id/audit",
  asyncHandler(async (req, res) => {
    const logs = await prisma.adminAuditLog.findMany({
      where: { targetUserId: req.params.id },
      include: { admin: { select: { id: true, handle: true, name: true, email: true } } },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    res.json(logs);
  })
);

// GET /api/admin/audit — every admin edit across every account, newest
// first, for the dashboard's audit log (the per-user one above only shows a
// single account's history; this is the global feed).
adminRouter.get(
  "/audit",
  asyncHandler(async (_req, res) => {
    const logs = await prisma.adminAuditLog.findMany({
      include: {
        admin: { select: { id: true, handle: true, name: true, email: true } },
        target: { select: { id: true, handle: true, name: true, email: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    res.json(logs);
  })
);

// Shared by the duplicates review and the marked-for-removal review below:
// how many times each of these exercise ids is actually referenced anywhere
// a hard delete would break — favorites, training maxes, program slots/sets,
// logged workout entries, plus the one non-FK reference (`User.prTableExerciseIds`,
// a JSON string[] column, not a relation).
async function computeUsage(ids: string[]): Promise<Map<string, number>> {
  const idSet = new Set(ids);
  const [favoriteCounts, tmCounts, slotCounts, setCounts, entryCounts, usersWithPrTable] = await Promise.all([
    prisma.exerciseFavorite.groupBy({ by: ["exerciseId"], where: { exerciseId: { in: ids } }, _count: { _all: true } }),
    prisma.trainingMax.groupBy({ by: ["exerciseId"], where: { exerciseId: { in: ids } }, _count: { _all: true } }),
    prisma.programExerciseSlot.groupBy({ by: ["exerciseId"], where: { exerciseId: { in: ids } }, _count: { _all: true } }),
    prisma.programSet.groupBy({ by: ["exerciseId"], where: { exerciseId: { in: ids } }, _count: { _all: true } }),
    prisma.workoutExerciseEntry.groupBy({ by: ["exerciseId"], where: { exerciseId: { in: ids } }, _count: { _all: true } }),
    prisma.user.findMany({ select: { prTableExerciseIds: true } }),
  ]);

  const usage = new Map<string, number>();
  function tally(rows: Array<{ exerciseId: string | null; _count: { _all: number } }>) {
    for (const r of rows) {
      if (!r.exerciseId) continue;
      usage.set(r.exerciseId, (usage.get(r.exerciseId) ?? 0) + r._count._all);
    }
  }
  tally(favoriteCounts);
  tally(tmCounts);
  tally(slotCounts);
  tally(setCounts);
  tally(entryCounts);
  for (const u of usersWithPrTable) {
    if (!u.prTableExerciseIds) continue;
    try {
      const prIds = JSON.parse(u.prTableExerciseIds) as string[];
      for (const id of prIds) {
        if (idSet.has(id)) usage.set(id, (usage.get(id) ?? 0) + 1);
      }
    } catch {
      // malformed JSON on an old row — skip
    }
  }
  return usage;
}

// GET /api/admin/exercise-duplicates — proposes groups of likely-duplicate
// library exercises (same primary muscle + equipment, similar name) for a
// human to review before deciding what, if anything, to hide or delete.
// Purely advisory: nothing here mutates data. Custom (user-created)
// exercises are excluded — only the shipped ~1.3k-row library is noisy
// enough to need this.
adminRouter.get(
  "/exercise-duplicates",
  asyncHandler(async (_req, res) => {
    const exercises = await prisma.exercise.findMany({
      where: { isCustom: false },
      select: {
        id: true,
        name: true,
        category: true,
        muscleGroups: true,
        equipment: true,
        imageUrl: true,
        thumbPath: true,
        demoImageUrl: true,
      },
    });

    const clusters = computeDuplicateClusters(exercises);
    const allIds = [...new Set(clusters.flat().map((e) => e.id))];
    const usage = await computeUsage(allIds);

    res.json(
      clusters.map((group) => ({
        exercises: group.map((e) => ({
          id: e.id,
          name: e.name,
          category: e.category,
          equipment: e.equipment,
          imageUrl: e.imageUrl,
          thumbPath: e.thumbPath,
          demoImageUrl: e.demoImageUrl,
          usageCount: usage.get(e.id) ?? 0,
        })),
      }))
    );
  })
);

// GET /api/admin/marked-exercises — everything currently tagged via the
// Exercise Library's mark-mode multi-select, with real usage counts, so an
// admin can see what's safe to delete before anything is removed.
adminRouter.get(
  "/marked-exercises",
  asyncHandler(async (_req, res) => {
    const exercises = await prisma.exercise.findMany({
      where: { markedForRemoval: true },
      select: { id: true, name: true, category: true, equipment: true, imageUrl: true, thumbPath: true, demoImageUrl: true, isCustom: true },
      orderBy: { name: "asc" },
    });
    const usage = await computeUsage(exercises.map((e) => e.id));

    res.json(
      exercises.map((e) => ({
        id: e.id,
        name: e.name,
        category: e.category,
        equipment: e.equipment,
        imageUrl: e.imageUrl,
        thumbPath: e.thumbPath,
        demoImageUrl: e.demoImageUrl,
        isCustom: e.isCustom,
        usageCount: usage.get(e.id) ?? 0,
      }))
    );
  })
);

// POST /api/admin/marked-exercises/delete-unused — hard-deletes every
// marked exercise with zero real usage. There is no soft-delete/Trash for
// Exercise (unlike Program/WorkoutSession), so this is NOT recoverable from
// within the app — the frontend must confirm with the admin before calling
// this. Marked exercises that ARE still in use are left untouched (deleting
// them would violate FK constraints anyway) and reported back so the admin
// can go swap them out of whatever's using them first.
adminRouter.post(
  "/marked-exercises/delete-unused",
  asyncHandler(async (_req, res) => {
    const exercises = await prisma.exercise.findMany({
      where: { markedForRemoval: true },
      select: { id: true, name: true },
    });
    const usage = await computeUsage(exercises.map((e) => e.id));

    const unused = exercises.filter((e) => (usage.get(e.id) ?? 0) === 0);
    const stillUsed = exercises
      .filter((e) => (usage.get(e.id) ?? 0) > 0)
      .map((e) => ({ id: e.id, name: e.name, usageCount: usage.get(e.id)! }));

    if (unused.length > 0) {
      await prisma.exercise.deleteMany({ where: { id: { in: unused.map((e) => e.id) } } });
    }

    res.json({
      deleted: unused.map((e) => ({ id: e.id, name: e.name })),
      keptInUse: stillUsed,
    });
  })
);
