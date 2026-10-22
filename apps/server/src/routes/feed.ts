import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../lib/asyncHandler";
import { batchSocialCounts } from "../lib/social";

export const feedRouter = Router();

type Author = { id: string; handle: string | null; name: string | null; pictureUrl: string | null };

// GET /api/feed — the Home feed's data source: this user's own completed
// workouts/activities plus everyone they accepted-follow, each item tagged
// with its `author` so the frontend can render "who" without a second
// round trip. Deliberately simpler than GET /sessions: this list is capped
// and already scoped to a small, opt-in set of people (self + follows), so
// it skips that route's separate lazy-media fetch and just inlines
// mediaUrl/media directly.
feedRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const user = req.user!;

    const accepted = await prisma.follow.findMany({
      where: { followerId: user.id, status: "accepted" },
      select: { followingId: true },
    });
    const authorIds = [user.id, ...accepted.map((f) => f.followingId)];

    const authorRows = await prisma.user.findMany({
      where: { id: { in: authorIds } },
      select: { id: true, handle: true, name: true, pictureUrl: true },
    });
    const authorById = new Map<string, Author>(authorRows.map((a) => [a.id, a]));

    const sessions = await prisma.workoutSession.findMany({
      where: { userId: { in: authorIds }, status: "completed", deletedAt: null },
      orderBy: { date: "desc" },
      take: 60,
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

    const activityLogs = await prisma.activityLog.findMany({
      where: { userId: { in: authorIds }, status: "completed", sessionId: null, deletedAt: null },
      orderBy: { date: "desc" },
      take: 60,
      include: { activity: true },
    });

    const [sessionSocial, activitySocial] = await Promise.all([
      batchSocialCounts("session", sessions.map((s) => s.id), user.id),
      batchSocialCounts("activity", activityLogs.map((l) => l.id), user.id),
    ]);

    res.json({
      sessions: sessions.map((s) => ({
        ...s,
        media: s.media ? JSON.parse(s.media) : null,
        programDayLabel: s.programDayId ? labelById.get(s.programDayId) ?? null : null,
        author: authorById.get(s.userId) ?? null,
        entries: s.entries.map((e) => ({
          ...e,
          exercise: { ...e.exercise, muscleGroups: JSON.parse(e.exercise.muscleGroups) },
          sets: e.sets.map((set) => ({ ...set, prBadges: set.prBadges ? JSON.parse(set.prBadges) : [] })),
        })),
        ...(sessionSocial.get(s.id) ?? { likeCount: 0, commentCount: 0, likedByMe: false, previewComment: null }),
      })),
      activityLogs: activityLogs.map((l) => ({
        ...l,
        author: authorById.get(l.userId) ?? null,
        activity: { ...l.activity, imageUrls: l.activity.imageUrls ? JSON.parse(l.activity.imageUrls) : null },
        media: l.media ? JSON.parse(l.media) : null,
        ...(activitySocial.get(l.id) ?? { likeCount: 0, commentCount: 0, likedByMe: false, previewComment: null }),
      })),
    });
  })
);
