import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../lib/asyncHandler";
import { createSessionToken, hashPassword, IMPERSONATOR_COOKIE_NAME, readCookie, SESSION_COOKIE_NAME } from "../lib/auth";
import { computeDuplicateClusters } from "../lib/exerciseDedupe";
import { parseMaxes, PowerSplitBlockRow } from "../lib/powerSplit";
import { computeExerciseHistory, computeRepMaxes } from "./progress";
import { listUserSessions, notifyAdminsOfBodybuildingWeekCompletion, POWER_SPLIT_DAY_NAME } from "./sessions";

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
        premiumTrack: true,
        createdAt: true,
        passwordHash: true,
        bodybuildingProgram: { select: { id: true, name: true } },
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
        premiumTrack: u.premiumTrack,
        createdAt: u.createdAt,
        hasPassword: u.passwordHash != null,
        bodybuildingProgram: u.bodybuildingProgram,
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
        bodybuildingProgram: { select: { id: true, name: true, createdAt: true } },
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
        select: { id: true, date: true, finishedAt: true, name: true, programDayId: true, _count: { select: { entries: true } } },
      }),
    ]);
    const workoutCount = sessionCount + activityCount;

    // Sessions store programDayId as a plain string (no FK relation) — same
    // lookup sessions.ts's attachProgramDayLabels does, just scoped to this
    // admin list. Power Split sessions have no programDayId at all (they key
    // off the session name instead), so that's checked separately.
    const dayIds = Array.from(new Set(recentSessions.map((s) => s.programDayId).filter((id): id is string => !!id)));
    const splitLabelByDayId = new Map<string, string>();
    if (dayIds.length > 0) {
      const days = await prisma.programDay.findMany({ where: { id: { in: dayIds } }, include: { week: { include: { program: true } } } });
      days.forEach((d) => splitLabelByDayId.set(d.id, d.week.program.name));
    }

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
      premiumTrack: user.premiumTrack,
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
      bodybuildingProgram: user.bodybuildingProgram,
      recentSessions: recentSessions.map((s) => ({
        id: s.id,
        date: s.date,
        finishedAt: s.finishedAt,
        name: s.name,
        entryCount: s._count.entries,
        splitLabel: POWER_SPLIT_DAY_NAME.test(s.name ?? "")
          ? "Powerlifting Split"
          : s.programDayId
            ? (splitLabelByDayId.get(s.programDayId) ?? null)
            : null,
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

const PREMIUM_TRACKS = ["bodybuilding", "powerlifting", "both"] as const;

// PATCH /api/admin/users/:id/premium — { isPremium, track? }. There's no
// payment flow yet, so this is the only way an account becomes premium right
// now — an admin grants it by hand, and has to decide which single Plan
// Builder program the account gets at the same time (gates WorkoutHub's Plan
// Builder sheet — see premiumTrack's schema comment). `track` is required
// when turning premium ON for an account that doesn't already have one;
// optional otherwise, which lets this same route also just change an
// existing premium user's track without touching isPremium.
adminRouter.patch(
  "/users/:id/premium",
  asyncHandler(async (req, res) => {
    const { isPremium, track } = req.body as { isPremium?: boolean; track?: string };
    if (typeof isPremium !== "boolean") return res.status(400).json({ error: "isPremium must be a boolean" });
    if (track !== undefined && !PREMIUM_TRACKS.includes(track as (typeof PREMIUM_TRACKS)[number])) {
      return res.status(400).json({ error: `track must be one of ${PREMIUM_TRACKS.join(", ")}` });
    }

    const target = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!target) return res.status(404).json({ error: "User not found" });

    if (isPremium && !track && !target.premiumTrack) {
      return res.status(400).json({ error: "track is required when granting premium for the first time" });
    }

    const user = await prisma.user.update({
      where: { id: req.params.id },
      data: { isPremium, premiumTrack: track ?? target.premiumTrack },
    });
    if (target.isPremium !== user.isPremium || target.premiumTrack !== user.premiumTrack) {
      await prisma.adminAuditLog.create({
        data: {
          adminId: req.user!.id,
          targetUserId: target.id,
          field: "premiumTrack",
          oldValue: target.isPremium ? target.premiumTrack : null,
          newValue: user.isPremium ? user.premiumTrack : null,
        },
      });
    }
    res.json({ id: user.id, isPremium: user.isPremium, premiumTrack: user.premiumTrack });
  })
);

// POST /api/admin/users/:id/bodybuilding-program — { programId } assigns (or,
// with programId: null, clears) this user's active Bodybuilding coaching
// split. One at a time, "replace" semantics (same as Power Split's single
// open block) — the Program itself isn't touched or deleted, just pointed
// to or un-pointed from the User row, so whatever was previously assigned
// still exists as a normal (now unassigned) routine on that account.
adminRouter.post(
  "/users/:id/bodybuilding-program",
  asyncHandler(async (req, res) => {
    const { programId } = req.body as { programId?: string | null };
    const target = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!target) return res.status(404).json({ error: "User not found" });

    if (programId) {
      const program = await prisma.program.findUnique({ where: { id: programId } });
      if (!program || program.userId !== target.id) {
        return res.status(400).json({ error: "Program not found for this user" });
      }
      // The block's clock starts the moment it actually becomes someone's
      // active plan, not at creation time — re-assigning the same program
      // (e.g. a no-op save) never resets it once it's already running.
      if (program.blockWeeks != null && program.blockStartedAt == null) {
        await prisma.program.update({ where: { id: program.id }, data: { blockStartedAt: new Date() } });
      }
    }

    const oldValue = target.bodybuildingProgramId;
    const updated = await prisma.user.update({
      where: { id: target.id },
      data: { bodybuildingProgramId: programId ?? null },
      include: { bodybuildingProgram: { select: { id: true, name: true, createdAt: true } } },
    });
    if (oldValue !== updated.bodybuildingProgramId) {
      await prisma.adminAuditLog.create({
        data: {
          adminId: req.user!.id,
          targetUserId: target.id,
          field: "bodybuildingProgramId",
          oldValue,
          newValue: updated.bodybuildingProgramId,
        },
      });
    }

    res.json({ id: updated.id, bodybuildingProgram: updated.bodybuildingProgram });
  })
);

// POST /api/admin/users/:id/resend-bodybuilding-notification — re-evaluates
// this client's most recent completed session against their active
// Bodybuilding program and (re-)notifies every admin if it closed a week.
// Exists because notifyAdminsOfBodybuildingWeekCompletion used to silently
// skip flat/indefinite programs (fixed), so a week that closed before that
// fix shipped never notified anyone and can't retroactively fire on its own
// — this replays the same check manually against the session that actually
// closed it.
adminRouter.post(
  "/users/:id/resend-bodybuilding-notification",
  asyncHandler(async (req, res) => {
    const target = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!target) return res.status(404).json({ error: "User not found" });
    if (!target.bodybuildingProgramId) return res.status(400).json({ error: "This client has no active Bodybuilding program" });

    const lastSession = await prisma.workoutSession.findFirst({
      where: { userId: target.id, programId: target.bodybuildingProgramId, status: "completed", programDayId: { not: null } },
      orderBy: { date: "desc" },
      select: { id: true, programId: true, programDayId: true },
    });
    if (!lastSession) return res.status(400).json({ error: "No completed session found for this program" });

    await notifyAdminsOfBodybuildingWeekCompletion(target.id, lastSession);
    res.json({ ok: true });
  })
);

// POST /api/admin/users/:id/power-split-block/:blockId/deactivate — an
// admin-forced close, for when the admin (not the lifter) decides a block is
// done, with no lift-by-lift feedback to collect. Writes the exact same
// PowerSplitBlockHistory + PowerSplitAudit shape as the lifter's own
// POST /power-split/blocks/:id/close (powerSplit.ts) — just with an empty
// liftSummaries — so the already-existing POST /power-split/blocks/:id/undo
// (admin-callable via ?forUserId=) reverts this for free, no new undo logic.
adminRouter.post(
  "/users/:id/power-split-block/:blockId/deactivate",
  asyncHandler(async (req, res) => {
    const row = await prisma.powerSplitBlock.findFirst({ where: { id: req.params.blockId, userId: req.params.id } });
    if (!row) return res.status(404).json({ error: "Block not found" });
    if (row.closedAt) return res.status(400).json({ error: "Block already closed" });

    const updated = await prisma.powerSplitBlock.update({
      where: { id: row.id, version: row.version },
      data: { closedAt: new Date(), version: { increment: 1 } },
    });
    await prisma.powerSplitBlockHistory.create({
      data: { userId: req.params.id, blockId: row.id, blockNumber: row.blockNumber, liftSummaries: JSON.stringify([]) },
    });
    await prisma.powerSplitAudit.create({
      data: { blockId: row.id, action: "closeBlock", payload: JSON.stringify({ liftSummaries: [] }) },
    });
    res.json({ id: updated.id, closedAt: updated.closedAt });
  })
);

// GET /api/admin/users/:id/power-split-block — the status the admin panel
// couldn't show before this feature existed: whether this user has an open
// Powerlifting Split block right now (Power Split has no User-row FK like
// bodybuildingProgramId — "current" is just the one open-closedAt-null row —
// so this is the read admin.ts needs to surface it at all).
adminRouter.get(
  "/users/:id/power-split-block",
  asyncHandler(async (req, res) => {
    const row = await prisma.powerSplitBlock.findFirst({ where: { userId: req.params.id, closedAt: null }, orderBy: { blockNumber: "desc" } });
    if (!row) return res.json(null);
    res.json({ id: row.id, blockNumber: row.blockNumber, maxes: parseMaxes(row as PowerSplitBlockRow), startedAt: row.startedAt });
  })
);

// GET /api/admin/users/:id/programs — this user's own custom routines, for
// the "Create split" flow's "choose one of their existing splits" option.
// Only "custom" type — "531"/block programs are %TM-based and don't map onto
// the plain days/exercises/sets editor CreateRoutine's import uses.
adminRouter.get(
  "/users/:id/programs",
  asyncHandler(async (req, res) => {
    const programs = await prisma.program.findMany({
      where: { userId: req.params.id, type: "custom", deletedAt: null },
      orderBy: { createdAt: "desc" },
      select: { id: true, name: true, description: true, createdAt: true, blockWeeks: true },
    });
    res.json(programs);
  })
);

// GET /api/admin/users/:id/programs/trash — this user's own soft-deleted
// splits, admin-scoped equivalent of the self-service GET /trash (which is
// hardcoded to req.user.id and can't see another account's trash). Powers
// the admin Splits list's "Deleted" section so a coach can undo their own
// mistaken delete without the client needing to do it themselves.
adminRouter.get(
  "/users/:id/programs/trash",
  asyncHandler(async (req, res) => {
    const programs = await prisma.program.findMany({
      where: { userId: req.params.id, type: "custom", deletedAt: { not: null } },
      orderBy: { deletedAt: "desc" },
      select: { id: true, name: true, description: true, createdAt: true, deletedAt: true },
    });
    res.json(programs);
  })
);

// POST /api/admin/users/:id/programs/:programId/restore
adminRouter.post(
  "/users/:id/programs/:programId/restore",
  asyncHandler(async (req, res) => {
    const program = await prisma.program.findFirst({
      where: { id: req.params.programId, userId: req.params.id, deletedAt: { not: null } },
    });
    if (!program) return res.status(404).json({ error: "Not found in trash" });
    await prisma.program.update({ where: { id: program.id }, data: { deletedAt: null } });
    res.status(204).send();
  })
);

// GET /api/admin/users/:id/rep-maxes?exerciseIds=a,b,c — this user's own
// PRs (same shape as the self-service /progress/rep-maxes), for the
// coaching split builder's RPE display: a coach typing a weight/reps for a
// client needs that client's own e1RM for the exercise, not their own.
adminRouter.get(
  "/users/:id/rep-maxes",
  asyncHandler(async (req, res) => {
    const idsParam = typeof req.query.exerciseIds === "string" ? req.query.exerciseIds : "";
    const exerciseIds = idsParam.split(",").map((s) => s.trim()).filter(Boolean);
    res.json(await computeRepMaxes(req.params.id, exerciseIds));
  })
);

// GET /api/admin/users/:id/exercise-history/:exerciseId — this user's own
// per-session history for one exercise (same shape as the self-service
// /progress/exercise-history/:exerciseId), for the coaching split builder's
// "View in library" menu item: a coach looking at an exercise from a
// client's split wants THEIR history/chart, not the coach's own.
adminRouter.get(
  "/users/:id/exercise-history/:exerciseId",
  asyncHandler(async (req, res) => {
    res.json(await computeExerciseHistory(req.params.id, req.params.exerciseId));
  })
);

// GET /api/admin/users/:id/exercises/rest-defaults — the admin side of
// GET /exercises/rest-defaults, so the split builder can show a client's
// current rest time on each exercise (not just let the coach blindly set
// one) while in coach mode.
adminRouter.get(
  "/users/:id/exercises/rest-defaults",
  asyncHandler(async (req, res) => {
    const rows = await prisma.exerciseRestDefault.findMany({
      where: { userId: req.params.id },
      select: { exerciseId: true, seconds: true },
    });
    res.json(Object.fromEntries(rows.map((r) => [r.exerciseId, r.seconds])));
  })
);

// PUT /api/admin/users/:id/exercises/:exerciseId/rest-default — the admin
// side of PUT /exercises/:id/rest-default: lets a coach set a client's
// remembered rest time for an exercise while building their split, since the
// self-service route always scopes to the caller's own account and would
// otherwise set the ADMIN's rest default, not the client's.
adminRouter.put(
  "/users/:id/exercises/:exerciseId/rest-default",
  asyncHandler(async (req, res) => {
    const { seconds } = req.body as { seconds?: number };
    if (typeof seconds !== "number" || seconds <= 0) {
      return res.status(400).json({ error: "seconds must be a positive number" });
    }
    await prisma.exerciseRestDefault.upsert({
      where: { userId_exerciseId: { userId: req.params.id, exerciseId: req.params.exerciseId } },
      create: { userId: req.params.id, exerciseId: req.params.exerciseId, seconds },
      update: { seconds },
    });
    res.json({ exerciseId: req.params.exerciseId, seconds });
  })
);

// GET /api/admin/users/:id/sessions?programId= — lets an admin view a
// client's logged workouts for one coaching split (weeks-done counts, Block
// Health completion) without impersonating them. Same shape as the
// self-service GET /sessions, just scoped to the target user.
adminRouter.get(
  "/users/:id/sessions",
  asyncHandler(async (req, res) => {
    const { programId } = req.query as { programId?: string };
    res.json(await listUserSessions(req.params.id, { programId }));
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

// POST /api/admin/users/:id/impersonate — "view as this user": lets an admin
// see the app exactly as a client sees it (e.g. to check a newly-assigned
// split renders correctly) without knowing or resetting their password.
// Stashes the admin's own current session token in a second cookie so
// /api/auth/return-to-admin can restore it later, then swaps the main
// session cookie to a freshly-minted token for the target user.
adminRouter.post(
  "/users/:id/impersonate",
  asyncHandler(async (req, res) => {
    const target = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!target) return res.status(404).json({ error: "User not found" });
    if (target.isAdmin) return res.status(400).json({ error: "Can't impersonate another admin" });

    const adminToken = readCookie(req.headers.cookie, SESSION_COOKIE_NAME);
    if (!adminToken) return res.status(401).json({ error: "Not logged in" });

    await prisma.adminAuditLog.create({
      data: { adminId: req.user!.id, targetUserId: target.id, field: "impersonate", oldValue: null, newValue: "(viewed as this user)" },
    });

    res.cookie(IMPERSONATOR_COOKIE_NAME, adminToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: true,
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });
    res.cookie(SESSION_COOKIE_NAME, createSessionToken(target.id), {
      httpOnly: true,
      sameSite: "lax",
      secure: true,
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });

    res.json({ authenticated: true, user: { id: target.id, email: target.email, handle: target.handle, name: target.name, isAdmin: target.isAdmin } });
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
