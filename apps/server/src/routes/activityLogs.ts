import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../lib/asyncHandler";
import { Owned } from "../lib/ownership";
import { canView } from "../lib/visibility";
import { persistDataUrl } from "../lib/mediaStorage";
import { batchSocialCounts } from "../lib/social";
import { awardXp, buildXpGainResult, getStreakBonus, XP, XpGainResult } from "../lib/rank";

export const activityLogsRouter = Router();

const logInclude = { activity: true };

interface MediaItem {
  url: string;
  type: "image" | "video";
}

// Both this log's own `media` (its finish photos/videos) and the nested
// `activity` relation's `imageUrls` are stored as raw JSON strings — parse
// both here so every response gives callers real arrays, not strings to
// re-parse themselves.
function toDto<T extends { activity: { imageUrls: string | null }; media: string | null }>(log: T) {
  return {
    ...log,
    activity: { ...log.activity, imageUrls: log.activity.imageUrls ? JSON.parse(log.activity.imageUrls) : null },
    media: (log.media ? JSON.parse(log.media) : null) as MediaItem[] | null,
  };
}

// GET /api/activity-logs — history
activityLogsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const logs = await prisma.activityLog.findMany({
      where: { userId: user.id, deletedAt: null },
      orderBy: { date: "desc" },
      include: logInclude,
    });
    res.json(logs.map(toDto));
  })
);

// GET /api/activity-logs/:id — also reachable for someone else's log, opened
// from the friends feed — same visibility rule as sessions.ts's own GET /:id.
activityLogsRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const log = await prisma.activityLog.findFirst({
      where: { id: req.params.id, deletedAt: null },
      include: logInclude,
    });
    if (!log) return res.status(404).json({ error: "Activity log not found" });
    const visible = log.userId === user.id || (await canView(user.id, log.userId));
    if (!visible) return res.status(404).json({ error: "Activity log not found" });

    const social = (await batchSocialCounts("activity", [log.id], user.id)).get(log.id) ?? { likeCount: 0, commentCount: 0, likedByMe: false, previewComment: null };
    res.json({ ...toDto(log), ...social });
  })
);

// POST /api/activity-logs — start an activity (e.g. "Start Running")
activityLogsRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const { id, activityId, sessionId, date, status, finishedAt, durationSec, distance, notes, targetDurationSec } = req.body as {
      // Client-supplied id — see sessions.ts's POST / for why.
      id?: string;
      activityId: string;
      sessionId?: string;
      targetDurationSec?: number | null;
      // Overrides below only exist for faithful CSV re-import of historical
      // activity logs — omit them for the normal "start an activity now" flow.
      date?: string;
      status?: "in_progress" | "completed";
      finishedAt?: string | null;
      durationSec?: number | null;
      distance?: number | null;
      notes?: string | null;
    };
    if (!activityId) return res.status(400).json({ error: "activityId is required" });

    const user = req.user!;
    const data = {
      userId: user.id,
      activityId,
      sessionId: sessionId ?? null,
      distanceUnit: user.distanceUnit,
      date: date ? new Date(date) : undefined,
      status: status ?? undefined,
      finishedAt: finishedAt ? new Date(finishedAt) : undefined,
      durationSec: durationSec ?? undefined,
      targetDurationSec: targetDurationSec ?? undefined,
      distance: distance ?? undefined,
      notes: notes ?? undefined,
    };
    let log;
    if (id) {
      const existing = await Owned.activityLog(id, user.id);
      const existingAny = existing ?? (await prisma.activityLog.findUnique({ where: { id } }));
      if (existingAny && !existing) {
        return res.status(409).json({ error: "Id already in use" });
      }
      log = existing
        ? await prisma.activityLog.update({ where: { id }, data: {}, include: logInclude })
        : await prisma.activityLog.create({ data: { id, ...data }, include: logInclude });
    } else {
      log = await prisma.activityLog.create({ data, include: logInclude });
    }
    res.status(201).json(toDto(log));
  })
);

// PATCH /api/activity-logs/:id — update distance/notes, and/or finish
activityLogsRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const { distance, durationSec, notes, status, media, targetDurationSec, date, finishedAt, name, activityId } = req.body as {
      distance?: number | null;
      durationSec?: number | null;
      notes?: string | null;
      status?: "in_progress" | "completed";
      media?: MediaItem[] | null;
      targetDurationSec?: number | null;
      date?: string;
      finishedAt?: string;
      name?: string | null;
      activityId?: string;
    };

    // Sanity ceiling against a payload trying to force a huge number of
    // concurrent disk writes (each item gets persisted to disk below) — same
    // reasoning as sessions.ts's PATCH /:id.
    if (media && media.length > 20) {
      return res.status(400).json({ error: "Too many media items in one request" });
    }

    const user = req.user!;
    const owned = await Owned.activityLog(req.params.id, user.id);
    if (!owned) return res.status(404).json({ error: "Activity log not found" });

    // Moving the logged date of a past activity (same fix as sessions.ts) —
    // shift `finishedAt` by the same delta so the activity doesn't jump to
    // showing as unfinished-looking or get a stale completed timestamp.
    let finishedAtUpdate = finishedAt ? new Date(finishedAt) : status === "completed" ? new Date() : undefined;
    if (date && !finishedAt) {
      const existing = await prisma.activityLog.findUnique({ where: { id: req.params.id }, select: { date: true, finishedAt: true } });
      if (existing?.finishedAt) {
        const deltaMs = new Date(date).getTime() - existing.date.getTime();
        finishedAtUpdate = new Date(existing.finishedAt.getTime() + deltaMs);
      }
    }

    const persistedMedia =
      media !== undefined
        ? media?.length
          ? await Promise.all(media.map(async (m) => ({ ...m, url: (await persistDataUrl(user.id, m.url)) as string })))
          : null
        : undefined;

    // Switching which Activity this log is logged against (e.g. "Running" ->
    // "Trail Running") rather than just overriding the display name — only
    // allow swapping onto a real activity in the library, never a dangling id.
    if (activityId !== undefined) {
      const target = await prisma.activity.findUnique({ where: { id: activityId }, select: { id: true } });
      if (!target) return res.status(400).json({ error: "Activity not found" });
    }

    const log = await prisma.activityLog.update({
      where: { id: req.params.id },
      data: {
        distance,
        durationSec,
        notes,
        status,
        name,
        activityId,
        targetDurationSec,
        date: date ? new Date(date) : undefined,
        finishedAt: finishedAtUpdate,
        media: persistedMedia !== undefined ? (persistedMedia?.length ? JSON.stringify(persistedMedia) : null) : undefined,
      },
      include: logInclude,
    });

    // Only on the actual in_progress → completed transition — same guard as
    // sessions.ts's own finish-XP award, so re-patching an already-completed
    // log (e.g. editing its notes) never double-awards.
    let xpGain: XpGainResult | null = null;
    if (status === "completed" && owned.status !== "completed") {
      const beforeUser = await prisma.user.findUnique({ where: { id: user.id }, select: { xp: true } });
      const xpBeforeFinishBonus = beforeUser!.xp;
      const streak = await getStreakBonus(user.id);
      const finishActivityXp = Math.round(XP.finishActivity * streak.multiplier);
      await awardXp(user.id, finishActivityXp);
      xpGain = buildXpGainResult(
        xpBeforeFinishBonus,
        xpBeforeFinishBonus + finishActivityXp,
        [{ label: "Activity finished", amount: finishActivityXp, kind: "activity" }],
        streak
      );
    }

    res.json({ ...toDto(log), xpGain });
  })
);

// DELETE /api/activity-logs/:id — soft-delete (see lib/trash.ts — restorable
// from Settings > Trash for 30 days, then purged for good).
activityLogsRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const owned = await Owned.activityLog(req.params.id, user.id);
    if (!owned) return res.status(404).json({ error: "Activity log not found" });

    await prisma.activityLog.update({ where: { id: req.params.id }, data: { deletedAt: new Date() } });
    res.status(204).send();
  })
);
