import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../lib/asyncHandler";
import { canView, isBlockedEitherWay } from "../lib/visibility";
import { getRankSnapshot } from "../lib/rank";
import { batchSocialCounts } from "../lib/social";

export const usersRouter = Router();

const publicFields = {
  id: true,
  handle: true,
  name: true,
  bio: true,
  age: true,
  sex: true,
  birthday: true,
  heightCm: true,
  pictureUrl: true,
  visibility: true,
  cardExerciseIds: true,
  cardBackground: true,
  cardColor: true,
  prTableExerciseIds: true,
  isPremium: true,
} as const;

function toPublicDto(user: {
  prTableExerciseIds: string | null;
  cardExerciseIds: string | null;
  [key: string]: unknown;
}) {
  return {
    ...user,
    prTableExerciseIds: user.prTableExerciseIds ? (JSON.parse(user.prTableExerciseIds) as string[]) : null,
    cardExerciseIds: user.cardExerciseIds ? (JSON.parse(user.cardExerciseIds) as string[]) : null,
  };
}

// GET /api/users?search=&limit= — find-friends directory. With a search
// term, filters by handle/name; with none, lists every other user (both
// public and private — existence/handle/name/picture aren't secret, only a
// private account's actual content is, same posture as GET /:handle) so
// Find Friends has something to show before typing anything. Either way,
// each row carries this viewer's own follow status so the frontend can
// render the right button, and not-yet-followed accounts sort first (the
// ones actually useful to act on) followed by pending, then accepted.
usersRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const viewer = req.user!;
    const q = ((req.query.search as string | undefined) ?? "").trim();
    const limit = Math.min(Number(req.query.limit) || 50, 100);

    // A block (either direction) removes that person from this list entirely
    // — not just "can't view them," they shouldn't be findable/suggestable
    // at all once blocked.
    const blocks = await prisma.block.findMany({
      where: { OR: [{ blockerId: viewer.id }, { blockedId: viewer.id }] },
      select: { blockerId: true, blockedId: true },
    });
    const blockedIds = new Set(blocks.flatMap((b) => [b.blockerId, b.blockedId]).filter((id) => id !== viewer.id));

    const matches = await prisma.user.findMany({
      where: {
        id: { not: viewer.id, notIn: [...blockedIds] },
        handle: { not: null },
        ...(q ? { OR: [{ handle: { contains: q, mode: "insensitive" } }, { name: { contains: q, mode: "insensitive" } }] } : {}),
      },
      select: { id: true, handle: true, name: true, pictureUrl: true, visibility: true },
      orderBy: { handle: "asc" },
      take: q ? 25 : limit,
    });

    const follows = await prisma.follow.findMany({
      where: { followerId: viewer.id, followingId: { in: matches.map((m) => m.id) } },
    });
    const statusById = new Map(follows.map((f) => [f.followingId, f.status]));

    const rank = { none: 0, pending: 1, accepted: 2 } as const;
    const withStatus = matches.map((m) => ({ ...m, followStatus: statusById.get(m.id) ?? ("none" as const) }));
    withStatus.sort((a, b) => rank[a.followStatus as keyof typeof rank] - rank[b.followStatus as keyof typeof rank]);

    res.json(withStatus);
  })
);

// GET /api/users/me/friends — accounts the viewer has an *accepted* follow
// of (the "Friends" tab) — pending requests don't count as a friend yet.
usersRouter.get(
  "/me/friends",
  asyncHandler(async (req, res) => {
    const viewer = req.user!;
    const follows = await prisma.follow.findMany({
      where: { followerId: viewer.id, status: "accepted" },
      include: { following: { select: { id: true, handle: true, name: true, pictureUrl: true, visibility: true } } },
      orderBy: { createdAt: "desc" },
    });
    res.json(follows.map((f) => f.following));
  })
);

// GET /api/users/me/blocked — accounts the viewer has blocked (for the
// "Blocked accounts" settings list, so blocks are reversible).
usersRouter.get(
  "/me/blocked",
  asyncHandler(async (req, res) => {
    const viewer = req.user!;
    const blocks = await prisma.block.findMany({
      where: { blockerId: viewer.id },
      include: { blocked: { select: { id: true, handle: true, name: true, pictureUrl: true } } },
      orderBy: { createdAt: "desc" },
    });
    res.json(blocks.map((b) => b.blocked));
  })
);

// GET /api/users/:handle — a read-only profile. Always tells the caller
// *whether* the account exists and its visibility/follow state, but only
// includes `profile` data when canView() passes — so a private account's
// existence isn't hidden (handles aren't secret), just its content.
usersRouter.get(
  "/:handle",
  asyncHandler(async (req, res) => {
    const viewer = req.user!;
    const target = await prisma.user.findUnique({
      where: { handle: req.params.handle.toLowerCase() },
      select: publicFields,
    });
    if (!target) return res.status(404).json({ error: "User not found" });

    const isSelf = target.id === viewer.id;
    const visible = isSelf || (await canView(viewer.id, target.id));

    const follow = isSelf
      ? null
      : await prisma.follow.findUnique({
          where: { followerId_followingId: { followerId: viewer.id, followingId: target.id } },
        });

    res.json({
      handle: target.handle,
      name: target.name,
      pictureUrl: target.pictureUrl,
      visibility: target.visibility,
      isSelf,
      followStatus: follow?.status ?? "none",
      profile: visible ? toPublicDto(target) : null,
    });
  })
);

// GET /api/users/:handle/sessions — the target's completed workout history,
// same shape as GET /api/sessions but for someone else's profile.
usersRouter.get(
  "/:handle/sessions",
  asyncHandler(async (req, res) => {
    const viewer = req.user!;
    const target = await prisma.user.findUnique({ where: { handle: req.params.handle.toLowerCase() } });
    if (!target) return res.status(404).json({ error: "User not found" });

    const visible = target.id === viewer.id || (await canView(viewer.id, target.id));
    if (!visible) return res.status(404).json({ error: "User not found" });

    const sessions = await prisma.workoutSession.findMany({
      where: { userId: target.id, status: "completed" },
      orderBy: { date: "desc" },
      include: {
        entries: {
          orderBy: { orderIndex: "asc" },
          include: { exercise: true, sets: { orderBy: { setNumber: "asc" } } },
        },
      },
    });

    const dayIds = Array.from(new Set(sessions.map((s) => s.programDayId).filter((id): id is string => !!id)));
    const labelById = new Map<string, string | null>();
    if (dayIds.length > 0) {
      const days = await prisma.programDay.findMany({
        where: { id: { in: dayIds } },
        include: { week: { include: { program: true } } },
      });
      days.forEach((d) => labelById.set(d.id, [d.week.program.name, d.label].filter(Boolean).join(" - ") || null));
    }

    const social = await batchSocialCounts("session", sessions.map((s) => s.id), viewer.id);
    const author = { id: target.id, name: target.name, handle: target.handle, pictureUrl: target.pictureUrl };

    res.json(
      sessions.map((s) => ({
        ...s,
        media: s.media ? JSON.parse(s.media) : null,
        programDayLabel: s.programDayId ? labelById.get(s.programDayId) ?? null : null,
        author,
        entries: s.entries.map((e) => ({
          ...e,
          exercise: {
            ...e.exercise,
            muscleGroups: JSON.parse(e.exercise.muscleGroups),
            primaryMuscleGroups: e.exercise.primaryMuscleGroups ? JSON.parse(e.exercise.primaryMuscleGroups) : null,
          },
          sets: e.sets.map((set) => ({ ...set, prBadges: set.prBadges ? JSON.parse(set.prBadges) : [] })),
        })),
        ...(social.get(s.id) ?? { likeCount: 0, commentCount: 0, likedByMe: false, previewComment: null }),
      }))
    );
  })
);

// GET /api/users/:handle/programs — the target's routines, visible under the
// same rule as their sessions (own account, public, or accepted-follow) —
// used by the public profile's "copy this routine" list.
usersRouter.get(
  "/:handle/programs",
  asyncHandler(async (req, res) => {
    const viewer = req.user!;
    const target = await prisma.user.findUnique({ where: { handle: req.params.handle.toLowerCase() } });
    if (!target) return res.status(404).json({ error: "User not found" });

    const visible = target.id === viewer.id || (await canView(viewer.id, target.id));
    if (!visible) return res.status(404).json({ error: "User not found" });

    const programs = await prisma.program.findMany({
      where: { userId: target.id, deletedAt: null },
      orderBy: { createdAt: "desc" },
    });
    res.json(programs);
  })
);

// GET /api/users/:handle/rank — level + badge only (not the full strength
// breakdown by lift, which is more than a profile-card chip needs), for the
// level/badge pill shown on someone else's UserCard — same visibility rule
// as their sessions/programs.
usersRouter.get(
  "/:handle/rank",
  asyncHandler(async (req, res) => {
    const viewer = req.user!;
    const target = await prisma.user.findUnique({ where: { handle: req.params.handle.toLowerCase() } });
    if (!target) return res.status(404).json({ error: "User not found" });

    const visible = target.id === viewer.id || (await canView(viewer.id, target.id));
    if (!visible) return res.status(404).json({ error: "User not found" });

    const snapshot = await getRankSnapshot(target.id);
    res.json({ level: snapshot.level, badge: snapshot.badge });
  })
);

// POST /api/users/:handle/follow — follow a user. Immediately "accepted" if
// they're public; stays "pending" until they approve it if private.
usersRouter.post(
  "/:handle/follow",
  asyncHandler(async (req, res) => {
    const viewer = req.user!;
    const target = await prisma.user.findUnique({ where: { handle: req.params.handle.toLowerCase() } });
    if (!target) return res.status(404).json({ error: "User not found" });
    if (target.id === viewer.id) return res.status(400).json({ error: "Can't follow yourself" });
    if (await isBlockedEitherWay(viewer.id, target.id)) return res.status(404).json({ error: "User not found" });

    const existing = await prisma.follow.findUnique({
      where: { followerId_followingId: { followerId: viewer.id, followingId: target.id } },
    });
    if (existing) return res.json(existing);

    const follow = await prisma.follow.create({
      data: {
        followerId: viewer.id,
        followingId: target.id,
        status: target.visibility === "public" ? "accepted" : "pending",
      },
    });
    res.status(201).json(follow);
  })
);

// DELETE /api/users/:handle/follow — unfollow (or cancel a pending request).
usersRouter.delete(
  "/:handle/follow",
  asyncHandler(async (req, res) => {
    const viewer = req.user!;
    const target = await prisma.user.findUnique({ where: { handle: req.params.handle.toLowerCase() } });
    if (!target) return res.status(404).json({ error: "User not found" });

    await prisma.follow.deleteMany({ where: { followerId: viewer.id, followingId: target.id } });
    res.status(204).send();
  })
);

// POST /api/users/:handle/block — full mutual block. Clears any existing
// follow between the pair in both directions first, so blocking always
// starts from a clean slate instead of leaving a dangling accepted/pending
// row that canView() would otherwise never look at again but still exists.
usersRouter.post(
  "/:handle/block",
  asyncHandler(async (req, res) => {
    const viewer = req.user!;
    const target = await prisma.user.findUnique({ where: { handle: req.params.handle.toLowerCase() } });
    if (!target) return res.status(404).json({ error: "User not found" });
    if (target.id === viewer.id) return res.status(400).json({ error: "Can't block yourself" });

    await prisma.follow.deleteMany({
      where: { OR: [{ followerId: viewer.id, followingId: target.id }, { followerId: target.id, followingId: viewer.id }] },
    });
    await prisma.block.upsert({
      where: { blockerId_blockedId: { blockerId: viewer.id, blockedId: target.id } },
      create: { blockerId: viewer.id, blockedId: target.id },
      update: {},
    });
    res.status(201).json({ blocked: true });
  })
);

// DELETE /api/users/:handle/block — unblock. Only removes the viewer's own
// block of the target — if the target separately blocked the viewer too,
// that direction stays in place and the pair is still hidden from each
// other, which is correct (unblocking is a one-sided decision).
usersRouter.delete(
  "/:handle/block",
  asyncHandler(async (req, res) => {
    const viewer = req.user!;
    const target = await prisma.user.findUnique({ where: { handle: req.params.handle.toLowerCase() } });
    if (!target) return res.status(404).json({ error: "User not found" });

    await prisma.block.deleteMany({ where: { blockerId: viewer.id, blockedId: target.id } });
    res.status(204).send();
  })
);
