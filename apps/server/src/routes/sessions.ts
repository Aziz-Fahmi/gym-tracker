import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../lib/asyncHandler";
import { Owned } from "../lib/ownership";
import { canView } from "../lib/visibility";
import { persistDataUrl } from "../lib/mediaStorage";
import { batchSocialCounts } from "../lib/social";
import { awardXp, buildXpGainResult, getStreakBonus, XP, XpGainBreakdownItem, XpGainResult } from "../lib/rank";

// Power Split day sessions are only ever linked back to their block/week/day
// by this exact name (startPowerSplitDayWorkout, apps/web/src/lib/
// powerSplitStart.ts) — same string this whole feature already keys off of
// (PowerSplitBlock.tsx's doneDays scan, etc.).
export const POWER_SPLIT_DAY_NAME = /^Day \d — Block (\d+), Week (\d+)$/;

// Notifies every admin once a lifter finishes all 4 days of a Power Split
// week, with a button straight into coach mode for that lifter — this is
// the fix for a lifter completing a week out of order (BOK completing Week
// 2 Day 4 while Week 1 was still untouched) going unnoticed until they were
// already further into the block than their actual numbers supported.
async function notifyAdminsOfWeekCompletion(userId: string, session: { id: string; name: string | null }) {
  const match = session.name?.match(POWER_SPLIT_DAY_NAME);
  if (!match) return;
  const blockNumber = Number(match[1]);
  const weekNumber = Number(match[2]);
  const dayNames = ([1, 2, 3, 4] as const).map((d) => `Day ${d} — Block ${blockNumber}, Week ${weekNumber}`);
  const doneCount = await prisma.workoutSession.count({
    where: { userId, name: { in: dayNames }, status: "completed" },
  });
  if (doneCount < 4) return;

  const [block, admins] = await Promise.all([
    prisma.powerSplitBlock.findFirst({ where: { userId, blockNumber }, select: { id: true } }),
    prisma.user.findMany({ where: { isAdmin: true, id: { not: userId } }, select: { id: true } }),
  ]);
  if (!block || admins.length === 0) return;

  // Only the most recently finished week matters to the admin — if they
  // haven't gotten to last week's notification yet and the lifter finishes
  // this week too, replace it rather than stacking both (the "mark updated"
  // action for the newer one already covers the older, now-stale week).
  // Already-resolved ones are left alone — they're locked history, not
  // pending duplicates.
  await prisma.notification.deleteMany({
    where: { recipientId: { in: admins.map((a) => a.id) }, actorId: userId, type: "powerSplitWeekCompleted", resolved: false },
  });
  await prisma.notification.createMany({
    data: admins.map((admin) => ({
      recipientId: admin.id,
      actorId: userId,
      type: "powerSplitWeekCompleted",
      sessionId: session.id,
      powerSplitBlockId: block.id,
      powerSplitWeekNumber: weekNumber,
    })),
  });
}

// Same idea for a coached Bodybuilding split, whose sessions link to their
// week structurally (programId/programDayId) rather than by name. Weeks are
// completion-driven (see apps/web/src/lib/bodybuildingWeeks.ts's
// assignBodybuildingWeeks, which this mirrors) — a week only closes once
// every one of its days has been completed, never on a calendar cutoff.
export async function notifyAdminsOfBodybuildingWeekCompletion(
  userId: string,
  session: { id: string; programId: string | null; programDayId: string | null }
) {
  if (!session.programId || !session.programDayId) return;
  const program = await prisma.program.findUnique({
    where: { id: session.programId },
    select: { id: true, weeks: { orderBy: { weekNumber: "asc" }, select: { days: { select: { id: true } } } } },
  });
  if (!program) return;
  const dayIds = program.weeks[0]?.days.map((d) => d.id) ?? [];
  if (dayIds.length === 0 || !dayIds.includes(session.programDayId)) return;

  const completed = await prisma.workoutSession.findMany({
    where: { userId, programId: program.id, programDayId: { in: dayIds }, status: "completed" },
    select: { id: true, programDayId: true },
    orderBy: { date: "asc" },
  });

  let weekNumber = 1;
  let current = new Set<string>();
  let closedWeekNumber: number | null = null;
  for (const s of completed) {
    if (!s.programDayId || current.has(s.programDayId)) continue;
    current.add(s.programDayId);
    if (current.size >= dayIds.length) {
      if (s.id === session.id) closedWeekNumber = weekNumber;
      weekNumber += 1;
      current = new Set();
    }
  }
  if (closedWeekNumber == null) return;

  const admins = await prisma.user.findMany({ where: { isAdmin: true, id: { not: userId } }, select: { id: true } });
  if (admins.length === 0) return;

  // Same reasoning as the Power Split side above — only the latest
  // unresolved week per lifter should ever be pending; resolved ones stay
  // as locked history.
  await prisma.notification.deleteMany({
    where: { recipientId: { in: admins.map((a) => a.id) }, actorId: userId, type: "bodybuildingWeekCompleted", resolved: false },
  });
  await prisma.notification.createMany({
    data: admins.map((admin) => ({
      recipientId: admin.id,
      actorId: userId,
      type: "bodybuildingWeekCompleted",
      sessionId: session.id,
      bodybuildingProgramId: program.id,
      powerSplitWeekNumber: closedWeekNumber,
    })),
  });
}

export const sessionsRouter = Router();

// Which rep-max PRs (a subset of [1, 3, 5]) a just-completed set earns,
// compared against every qualifying set from the user's OTHER completed
// sessions for the same exercise — a set can set more than one at once (e.g.
// a heavy single also beats the old 5RM if reps >= 5). Mirrors the "first
// logged best counts as a PR" convention already used by
// /api/progress/exercise-history (baseline of 0 when there's no history yet).
async function computePrBadges(exerciseId: string, sessionId: string, weight: number, reps: number): Promise<number[]> {
  const session = await prisma.workoutSession.findUnique({ where: { id: sessionId } });
  if (!session) return [];

  // "Prior" includes sets already done earlier in *this* still-in-progress
  // session, not just other completed sessions — otherwise repeating (or
  // merely tying) the same weight/reps on set 2 and set 3 of one exercise
  // each independently out-"PR"s a history that never saw today's set 1,
  // and the same badge gets celebrated once per set instead of once per PR.
  const priorSets = await prisma.setLog.findMany({
    where: {
      isWarmup: false,
      isDone: true,
      weight: { gt: 0 },
      entry: {
        exerciseId,
        session: {
          userId: session.userId,
          OR: [{ status: "completed", id: { not: sessionId } }, { id: sessionId }],
        },
      },
    },
  });

  const badges: number[] = [];
  // Badge 1 is a true 1-rep-max PR — only awarded when this set actually was
  // a single, compared against the best single ever actually logged. It used
  // to compare *estimated* 1RM (extrapolated from any rep range) against the
  // prior best estimate, which meant a heavy set of 5 could claim a "1RM PR"
  // the user never actually attempted, let alone realized.
  if (reps === 1) {
    const best1RM = priorSets.filter((s) => s.reps === 1).reduce((m, s) => Math.max(m, s.weight), 0);
    if (weight > best1RM) badges.push(1);
  }
  if (reps >= 3) {
    const best3 = priorSets.filter((s) => s.reps >= 3).reduce((m, s) => Math.max(m, s.weight), 0);
    if (weight > best3) badges.push(3);
  }
  if (reps >= 5) {
    const best5 = priorSets.filter((s) => s.reps >= 5).reduce((m, s) => Math.max(m, s.weight), 0);
    if (weight > best5) badges.push(5);
  }
  return badges;
}

const sessionInclude = {
  entries: {
    // Tie-break by id when two entries share an orderIndex (can happen if a
    // slow/overloaded server let two "add exercise" requests both read the
    // same stale count before either committed) — without a secondary key,
    // Postgres doesn't guarantee a stable order for ties, so the pair could
    // flip position between one fetch and the next. That reshuffle is what
    // made the exercise-navigation arrows look like they'd gone backward:
    // the "next" exercise's actual position had silently swapped under it.
    orderBy: [{ orderIndex: "asc" as const }, { id: "asc" as const }],
    include: {
      exercise: true,
      sets: { orderBy: { setNumber: "asc" as const } },
    },
  },
  activityLogs: {
    where: { deletedAt: null },
    orderBy: { date: "asc" as const },
    include: { activity: true },
  },
};

// Both the activityLog's own `media` and its nested `activity.imageUrls` are
// stored as raw JSON strings (see activityLogs.ts's own toDto) — parse both
// here too so responses that embed an activity log give callers real arrays,
// not strings to re-parse. Exercise `muscleGroups` is the same story (see
// exercises.ts's own JSON.parse on its own routes) — entries here include the
// raw Prisma row, so it needs the same treatment or callers get a JSON string
// instead of a string[].
function parseActivityLogImages<
  T extends {
    activityLogs: Array<{ activity: { imageUrls: string | null }; media: string | null }>;
    entries: Array<{ exercise: { muscleGroups: string; primaryMuscleGroups: string | null }; sets?: Array<{ prBadges: string | null }> }>;
  }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
>(session: T): any {
  return {
    ...session,
    entries: session.entries.map((entry) => ({
      ...entry,
      exercise: {
        ...entry.exercise,
        muscleGroups: JSON.parse(entry.exercise.muscleGroups),
        primaryMuscleGroups: entry.exercise.primaryMuscleGroups ? JSON.parse(entry.exercise.primaryMuscleGroups) : null,
      },
      sets: entry.sets?.map((s) => ({ ...s, prBadges: s.prBadges ? JSON.parse(s.prBadges) : [] })),
    })),
    activityLogs: session.activityLogs.map((log) => ({
      ...log,
      activity: { ...log.activity, imageUrls: log.activity.imageUrls ? JSON.parse(log.activity.imageUrls) : null },
      media: log.media ? JSON.parse(log.media) : null,
    })),
  };
}

// Sessions store programDayId as a plain string (no FK relation), so the
// display name for a program-based workout has to be looked up separately.
async function attachProgramDayLabels<
  T extends {
    programDayId: string | null;
    activityLogs: Array<{ activity: { imageUrls: string | null }; media: string | null }>;
    entries: Array<{ exercise: { muscleGroups: string; primaryMuscleGroups: string | null } }>;
  }
>(
  sessions: T[]
// eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<any[]> {
  const dayIds = Array.from(new Set(sessions.map((s) => s.programDayId).filter((id): id is string => !!id)));
  const labelById = new Map<string, string | null>();
  if (dayIds.length > 0) {
    // Include the routine's own name so a workout started from a day reads
    // "Push Pull Legs - Push Day", not just "Push Day" (ambiguous once you
    // have several routines that reuse the same day label).
    const days = await prisma.programDay.findMany({
      where: { id: { in: dayIds } },
      include: { week: { include: { program: true } } },
    });
    days.forEach((d) => labelById.set(d.id, [d.week.program.name, d.label].filter(Boolean).join(" - ") || null));
  }
  return sessions.map((s) => ({
    ...parseActivityLogImages(s),
    programDayLabel: s.programDayId ? labelById.get(s.programDayId) ?? null : null,
  }));
}

// GET /api/sessions — history/calendar view (?from=&to= ISO dates)
//
// Deliberately strips mediaUrl/mediaType here: a workout photo is stored as a
// raw base64 data URL (hundreds of KB to a few MB each, see api.ts's
// saveMedia), and embedding every session's photo in this one list response
// turned it into a multi-megabyte payload that worked fine locally but was
// unusably slow (or just timed out) over a phone's mobile-data connection to
// Tailscale. `hasMedia` tells the client which sessions have a photo worth
// fetching; GET /sessions/media fetches the actual bytes separately, lazily,
// off the critical path of the main list rendering.
// Shared by the self-service list route below and admin.ts's read-only
// "view a client's bodybuilding weeks/sheet/health without impersonating"
// endpoint — same shape, just scoped to an arbitrary userId instead of
// always req.user.id, with an optional programId filter (used to pull only
// the sessions linked to one coaching split instead of someone's whole
// history).
export async function listUserSessions(
  userId: string,
  opts?: { from?: string; to?: string; programId?: string }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<any[]> {
  const sessions = await prisma.workoutSession.findMany({
    where: {
      userId,
      deletedAt: null,
      programId: opts?.programId,
      date: {
        gte: opts?.from ? new Date(opts.from) : undefined,
        lte: opts?.to ? new Date(opts.to) : undefined,
      },
    },
    orderBy: { date: "desc" },
    include: sessionInclude,
  });

  const withLabels = await attachProgramDayLabels(sessions);
  return withLabels.map((s) => ({ ...s, hasMedia: s.mediaUrl != null, mediaUrl: null, mediaType: null, media: null }));
}

sessionsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const { from, to, programId } = req.query as Record<string, string | undefined>;
    res.json(await listUserSessions(user.id, { from, to, programId }));
  })
);

// GET /api/sessions/media — the photo/video bytes GET /sessions strips out,
// fetched separately so a slow/flaky connection only delays thumbnails
// filling in, not the whole history list from rendering at all. Registered
// before "/:id" so "media" is never captured as a session id.
sessionsRouter.get(
  "/media",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const sessions = await prisma.workoutSession.findMany({
      where: { userId: user.id, deletedAt: null, mediaUrl: { not: null } },
      select: { id: true, mediaUrl: true, mediaType: true, media: true },
    });
    res.json(sessions.map((s) => ({ ...s, media: s.media ? JSON.parse(s.media) : null })));
  })
);

// GET /api/sessions/:id — also reachable for someone else's session (opened
// from the friends feed, which includes accepted-follows' workouts): visible
// if it's this viewer's own, or the owner is visible to them (public /
// accepted follow) — same rule as GET /users/:handle/sessions, just reached
// by session id instead of handle, since that's what the feed card has.
sessionsRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const session = await prisma.workoutSession.findFirst({
      where: { id: req.params.id, deletedAt: null },
      include: sessionInclude,
    });
    if (!session) return res.status(404).json({ error: "Session not found" });
    const visible = session.userId === user.id || (await canView(user.id, session.userId));
    if (!visible) return res.status(404).json({ error: "Session not found" });

    const [withLabel] = await attachProgramDayLabels([session]);
    const social = (await batchSocialCounts("session", [session.id], user.id)).get(session.id) ?? { likeCount: 0, commentCount: 0, likedByMe: false, previewComment: null };
    res.json({ ...withLabel, media: session.media ? JSON.parse(session.media) : null, ...social });
  })
);

// POST /api/sessions — start a workout (optionally from a program day)
sessionsRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const { id, programId, programDayId, notes, date, status, finishedAt, name } = req.body as {
      // Client-supplied id (offline-queued writes generate their own so
      // dependent calls — add an entry, log a set — can reference it before
      // the create has synced). Upserting on it makes a replayed/duplicated
      // request harmless instead of creating a second session.
      id?: string;
      programId?: string;
      programDayId?: string;
      notes?: string;
      // Overrides below only exist for faithful CSV re-import of historical
      // sessions — omit them for the normal "start a workout now" flow.
      date?: string;
      status?: "in_progress" | "completed";
      finishedAt?: string | null;
      name?: string;
    };

    const user = req.user!;
    const data = {
      userId: user.id,
      programId: programId ?? null,
      programDayId: programDayId ?? null,
      notes: notes ?? null,
      date: date ? new Date(date) : undefined,
      status: status ?? undefined,
      finishedAt: finishedAt ? new Date(finishedAt) : undefined,
      name: name ?? undefined,
    };
    let session;
    if (id) {
      const existing = await prisma.workoutSession.findUnique({ where: { id } });
      if (existing && existing.userId !== user.id) {
        return res.status(409).json({ error: "Id already in use" });
      }
      session = existing
        ? await prisma.workoutSession.update({ where: { id }, data: {}, include: sessionInclude })
        : await prisma.workoutSession.create({ data: { id, ...data }, include: sessionInclude });
    } else {
      session = await prisma.workoutSession.create({ data, include: sessionInclude });
    }

    const [withLabel] = await attachProgramDayLabels([session]);
    res.status(201).json(withLabel);
  })
);

// PATCH /api/sessions/:id — update notes / mark finished
sessionsRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const { notes, status, name, mediaUrl, mediaType, media, finishedAt, date } = req.body as {
      notes?: string;
      status?: "in_progress" | "completed";
      name?: string | null;
      mediaUrl?: string | null;
      mediaType?: "image" | "video" | null;
      // The finish-workout gallery — an ordered list of photos/videos (each
      // possibly a fresh base64 data URL to persist, or an already-stored
      // path passing through unchanged). `mediaUrl`/`mediaType` above stay in
      // sync with item 0 so every other consumer (feed/gallery cover,
      // hasMedia) keeps working unmodified.
      media?: Array<{ url: string; type: "image" | "video" }> | null;
      // Lets a completed workout's duration be corrected after the fact.
      finishedAt?: string;
      // Moving the logged date of a past workout (e.g. forgot to log it the
      // day it happened). When the caller isn't also setting `finishedAt`
      // explicitly, shift it by the same delta as the date change so the
      // workout's duration stays what it was instead of silently changing.
      date?: string;
    };

    // No real finish-workout gallery has anywhere near this many items —
    // sanity ceiling against a payload trying to force a huge number of
    // concurrent disk writes (each item gets persisted to disk below).
    if (media && media.length > 20) {
      return res.status(400).json({ error: "Too many media items in one request" });
    }

    const user = req.user!;
    const owned = await Owned.session(req.params.id, user.id);
    if (!owned) return res.status(404).json({ error: "Session not found" });

    let finishedAtUpdate = finishedAt ? new Date(finishedAt) : status === "completed" ? new Date() : undefined;

    if (date && !finishedAt) {
      const existing = await prisma.workoutSession.findUnique({
        where: { id: req.params.id },
        select: { date: true, finishedAt: true },
      });
      if (existing?.finishedAt) {
        const deltaMs = new Date(date).getTime() - existing.date.getTime();
        finishedAtUpdate = new Date(existing.finishedAt.getTime() + deltaMs);
      }
    }

    // `media: null` (clear the whole gallery) must stay distinct from
    // `media` not being sent at all — a falsy check here treats "deleted the
    // last photo" the same as "didn't touch media", silently keeping the old
    // photo in the DB despite the client showing it gone.
    const persistedMedia =
      media !== undefined
        ? media
          ? await Promise.all(media.map(async (item) => ({ url: (await persistDataUrl(user.id, item.url)) as string, type: item.type })))
          : []
        : undefined;
    const cover = persistedMedia !== undefined ? persistedMedia[0] ?? null : undefined;
    const persistedMediaUrl = persistedMedia !== undefined ? cover?.url ?? null : await persistDataUrl(user.id, mediaUrl);

    const session = await prisma.workoutSession.update({
      where: { id: req.params.id },
      data: {
        notes,
        status,
        name,
        mediaUrl: persistedMediaUrl,
        mediaType: persistedMedia !== undefined ? cover?.type ?? null : mediaType,
        media: persistedMedia !== undefined ? (persistedMedia.length ? JSON.stringify(persistedMedia) : null) : undefined,
        date: date ? new Date(date) : undefined,
        finishedAt: finishedAtUpdate,
      },
      include: sessionInclude,
    });

    // Only on the actual in_progress → completed transition, not every PATCH
    // that happens to resend status: "completed" (e.g. editing duration
    // afterward) — otherwise finishing XP would be awarded repeatedly for
    // one workout.
    let xpGain: XpGainResult | null = null;
    if (status === "completed" && owned.status !== "completed") {
      const beforeUser = await prisma.user.findUnique({ where: { id: user.id }, select: { xp: true } });
      const xpBeforeFinishBonus = beforeUser!.xp;
      const streak = await getStreakBonus(user.id);
      const finishWorkoutXp = Math.round(XP.finishWorkout * streak.multiplier);
      await awardXp(user.id, finishWorkoutXp);

      // PR badges and activity completions earned earlier in *this same*
      // session were already awarded XP (with the same streak multiplier, at
      // their own call sites — per-set, per-activity-finish) — they're
      // already baked into xpBeforeFinishBonus. Subtracting them back out
      // reconstructs "XP at session start" for the level-bar animation,
      // without a dedicated snapshot column.
      const prBadgeCount = session.entries
        .flatMap((e) => e.sets)
        .reduce((sum, s) => sum + (s.prBadges ? (JSON.parse(s.prBadges) as number[]).length : 0), 0);
      const activityCount = session.activityLogs.filter((l) => l.status === "completed").length;

      const breakdown: XpGainBreakdownItem[] = [{ label: "Workout finished", amount: finishWorkoutXp, kind: "workout" }];
      if (prBadgeCount > 0) {
        breakdown.push({
          label: `${prBadgeCount} new PR${prBadgeCount > 1 ? "s" : ""}`,
          amount: Math.round(prBadgeCount * XP.prBadge * streak.multiplier),
          kind: "pr",
        });
      }
      if (activityCount > 0) {
        breakdown.push({
          label: `${activityCount} activit${activityCount > 1 ? "ies" : "y"} logged`,
          amount: Math.round(activityCount * XP.finishActivity * streak.multiplier),
          kind: "activity",
        });
      }

      const xpAfterAll = xpBeforeFinishBonus + finishWorkoutXp;
      const totalGained = breakdown.reduce((sum, b) => sum + b.amount, 0);
      const xpAtStart = xpAfterAll - totalGained;
      xpGain = buildXpGainResult(xpAtStart, xpAfterAll, breakdown, streak);

      await notifyAdminsOfWeekCompletion(user.id, session);
      await notifyAdminsOfBodybuildingWeekCompletion(user.id, session);
    }

    const [withLabel] = await attachProgramDayLabels([session]);
    res.json({ ...withLabel, media: session.media ? JSON.parse(session.media) : null, xpGain });
  })
);

// DELETE /api/sessions/:id — soft-delete a whole workout session (see
// lib/trash.ts — it's restorable from Settings > Trash for 30 days, then
// purged for good).
sessionsRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const owned = await Owned.session(req.params.id, user.id);
    if (!owned) return res.status(404).json({ error: "Session not found" });

    await prisma.workoutSession.update({ where: { id: req.params.id }, data: { deletedAt: new Date() } });
    res.status(204).send();
  })
);

// POST /api/sessions/:id/entries — add an exercise to the session
sessionsRouter.post(
  "/:id/entries",
  asyncHandler(async (req, res) => {
    const { id, exerciseId, orderIndex, injuryFlag, notes } = req.body as {
      id?: string;
      exerciseId: string;
      orderIndex?: number;
      injuryFlag?: boolean;
      notes?: string;
    };

    if (!exerciseId) return res.status(400).json({ error: "exerciseId is required" });

    const user = req.user!;
    const ownedSession = await Owned.session(req.params.id, user.id);
    if (!ownedSession) return res.status(404).json({ error: "Session not found" });

    // `_max` instead of a row count — count() undercounts (and reuses an
    // already-taken index) once any earlier entry in this session has been
    // removed, since the remaining rows no longer span 0..count-1.
    const maxOrderIndex = await prisma.workoutExerciseEntry.aggregate({
      where: { sessionId: req.params.id },
      _max: { orderIndex: true },
    });

    const data = {
      sessionId: req.params.id,
      exerciseId,
      orderIndex: orderIndex ?? (maxOrderIndex._max.orderIndex ?? -1) + 1,
      injuryFlag: injuryFlag ?? false,
      notes: notes ?? null,
    };
    let entry;
    if (id) {
      const existing = await Owned.entry(id, user.id);
      const existingAny = existing ?? (await prisma.workoutExerciseEntry.findUnique({ where: { id } }));
      if (existingAny && !existing) {
        return res.status(409).json({ error: "Id already in use" });
      }
      entry = existing
        ? await prisma.workoutExerciseEntry.update({ where: { id }, data: {}, include: { exercise: true, sets: true } })
        : await prisma.workoutExerciseEntry.create({ data: { id, ...data }, include: { exercise: true, sets: true } });
    } else {
      entry = await prisma.workoutExerciseEntry.create({ data, include: { exercise: true, sets: true } });
    }

    res.status(201).json({ ...entry, exercise: { ...entry.exercise, muscleGroups: JSON.parse(entry.exercise.muscleGroups) } });
  })
);

// POST /api/sessions/:id/entries/bulk — add several exercises (each with its
// default sets already resolved client-side from the routine day) in one
// request. Starting a routine workout used to auto-add its exercises one at
// a time — one POST per exercise, then one more POST per set inside it,
// fully sequential (`for (...) await ...`) — which meant ~5 seconds of dead
// time on an 8-exercise day (~30+ serialized round trips) before anything
// was even visible, vs. a standalone activity's single POST landing
// instantly. One transaction replaces the whole chain of round trips.
sessionsRouter.post(
  "/:id/entries/bulk",
  asyncHandler(async (req, res) => {
    const { entries } = req.body as {
      entries: Array<{
        exerciseId: string;
        supersetGroup?: string | null;
        sets: Array<{
          weight: number;
          reps: number;
          isAmrap?: boolean;
          isWarmup?: boolean;
          isDropset?: boolean;
          plannedReps?: number | null;
          plannedWeight?: number | null;
        }>;
      }>;
    };
    if (!Array.isArray(entries) || entries.length === 0) {
      return res.status(400).json({ error: "entries must be a non-empty array" });
    }
    // No real workout day has anywhere near this many exercises/sets — this
    // is a sanity ceiling against a malformed or malicious payload trying to
    // insert an enormous number of rows in one request, not a real limit
    // anyone would ever hit.
    if (entries.length > 100 || entries.some((e) => !Array.isArray(e.sets) || e.sets.length > 100)) {
      return res.status(400).json({ error: "Too many entries or sets in one request" });
    }

    const user = req.user!;
    const ownedSession = await Owned.session(req.params.id, user.id);
    if (!ownedSession) return res.status(404).json({ error: "Session not found" });

    const maxOrderIndex = await prisma.workoutExerciseEntry.aggregate({
      where: { sessionId: req.params.id },
      _max: { orderIndex: true },
    });
    let nextOrderIndex = (maxOrderIndex._max.orderIndex ?? -1) + 1;

    await prisma.$transaction(
      entries.map((e) =>
        prisma.workoutExerciseEntry.create({
          data: {
            sessionId: req.params.id,
            exerciseId: e.exerciseId,
            orderIndex: nextOrderIndex++,
            supersetGroup: e.supersetGroup ?? null,
            sets: {
              create: e.sets.map((s, i) => ({
                setNumber: i + 1,
                weight: s.weight,
                reps: s.reps,
                isAmrap: s.isAmrap ?? false,
                isWarmup: s.isWarmup ?? false,
                isDropset: s.isDropset ?? false,
                plannedReps: s.plannedReps ?? null,
                plannedWeight: s.plannedWeight ?? null,
              })),
            },
          },
        })
      )
    );

    res.status(201).json({ ok: true });
  })
);

// PATCH /api/entries/:entryId — update injury flag / notes / superset grouping,
// or swap which exercise this entry logs (e.g. "I picked Cable Bench Press
// mid-workout but actually did Barbell Bench Press") — swapping only
// repoints `exerciseId`, so the entry's already-logged sets (weight/reps)
// carry over untouched onto the new exercise.
sessionsRouter.patch(
  "/entries/:entryId",
  asyncHandler(async (req, res) => {
    const { injuryFlag, notes, supersetGroup, exerciseId, orderIndex } = req.body as {
      injuryFlag?: boolean;
      notes?: string;
      supersetGroup?: string | null;
      exerciseId?: string;
      orderIndex?: number;
    };

    const user = req.user!;
    const owned = await Owned.entry(req.params.entryId, user.id);
    if (!owned) return res.status(404).json({ error: "Entry not found" });

    const entry = await prisma.workoutExerciseEntry.update({
      where: { id: req.params.entryId },
      data: { injuryFlag, notes, supersetGroup, exerciseId, orderIndex },
      include: { exercise: true, sets: true },
    });

    res.json({ ...entry, exercise: { ...entry.exercise, muscleGroups: JSON.parse(entry.exercise.muscleGroups) } });
  })
);

// DELETE /api/sessions/entries/:entryId — remove an exercise (and its sets) from a session
sessionsRouter.delete(
  "/entries/:entryId",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const owned = await Owned.entry(req.params.entryId, user.id);
    if (!owned) return res.status(404).json({ error: "Entry not found" });

    await prisma.setLog.deleteMany({ where: { entryId: req.params.entryId } });
    await prisma.workoutExerciseEntry.delete({ where: { id: req.params.entryId } });
    res.status(204).send();
  })
);

// POST /api/entries/:entryId/sets — log a set
sessionsRouter.post(
  "/entries/:entryId/sets",
  asyncHandler(async (req, res) => {
    const { id, weight, reps, rpe, rir, isWarmup, isAmrap, isDropset } = req.body as {
      id?: string;
      weight: number;
      reps: number;
      rpe?: number;
      rir?: number;
      isWarmup?: boolean;
      isAmrap?: boolean;
      isDropset?: boolean;
    };

    if (typeof weight !== "number" || typeof reps !== "number") {
      return res.status(400).json({ error: "weight and reps are required" });
    }

    const user = req.user!;
    const ownedEntry = await Owned.entry(req.params.entryId, user.id);
    if (!ownedEntry) return res.status(404).json({ error: "Entry not found" });

    // Max existing setNumber, not count — count drifts after any earlier set
    // in this entry was deleted (e.g. 2 sets logged, #1 deleted, 1 row left
    // but its number is 2; count+1 would then collide with that same #2).
    const maxSet = await prisma.setLog.aggregate({ where: { entryId: req.params.entryId }, _max: { setNumber: true } });

    const data = {
      entryId: req.params.entryId,
      setNumber: (maxSet._max.setNumber ?? 0) + 1,
      weight,
      reps,
      rpe: rpe ?? null,
      rir: rir ?? null,
      isWarmup: isWarmup ?? false,
      isAmrap: isAmrap ?? false,
      isDropset: isDropset ?? false,
    };
    let set;
    if (id) {
      const existing = await Owned.set(id, user.id);
      const existingAny = existing ?? (await prisma.setLog.findUnique({ where: { id } }));
      if (existingAny && !existing) {
        return res.status(409).json({ error: "Id already in use" });
      }
      set = existing
        ? await prisma.setLog.update({ where: { id }, data: {} })
        : await prisma.setLog.create({ data: { id, ...data } });
    } else {
      set = await prisma.setLog.create({ data });
    }

    res.status(201).json({ ...set, prBadges: [] });
  })
);

// POST /api/sessions/entries/:entryId/sets/reorder — { order: setId[] },
// every set on this entry in the desired new order. Reassigns `setNumber`
// (the real order column — array position alone doesn't drive display/
// logging order) to each set's index+1. Lets a set added mid-workout (which
// always lands at the end, see POST .../sets above) actually be moved to,
// say, "second set" instead of staying stuck last.
sessionsRouter.post(
  "/entries/:entryId/sets/reorder",
  asyncHandler(async (req, res) => {
    const { order } = req.body as { order?: string[] };
    if (!Array.isArray(order) || order.length === 0) return res.status(400).json({ error: "order is required" });

    const user = req.user!;
    const ownedEntry = await Owned.entry(req.params.entryId, user.id);
    if (!ownedEntry) return res.status(404).json({ error: "Entry not found" });

    const existing = await prisma.setLog.findMany({ where: { entryId: req.params.entryId }, select: { id: true } });
    const existingIds = new Set(existing.map((s) => s.id));
    if (order.length !== existingIds.size || !order.every((sid) => existingIds.has(sid))) {
      return res.status(400).json({ error: "order must contain exactly this entry's sets" });
    }

    await prisma.$transaction(order.map((setId, idx) => prisma.setLog.update({ where: { id: setId }, data: { setNumber: idx + 1 } })));
    const sets = await prisma.setLog.findMany({ where: { entryId: req.params.entryId }, orderBy: { setNumber: "asc" } });
    res.json(sets.map((s) => ({ ...s, prBadges: s.prBadges ? JSON.parse(s.prBadges) : [] })));
  })
);

// PATCH /api/sets/:setId — edit a logged set
sessionsRouter.patch(
  "/sets/:setId",
  asyncHandler(async (req, res) => {
    const { weight, reps, rpe, rir, isWarmup, isAmrap, isDropset, isDone } = req.body as Partial<{
      weight: number;
      reps: number;
      rpe: number | null;
      rir: number | null;
      isWarmup: boolean;
      isAmrap: boolean;
      isDropset: boolean;
      isDone: boolean;
    }>;

    const user = req.user!;
    const ownedSet = await Owned.set(req.params.setId, user.id);
    if (!ownedSet) return res.status(404).json({ error: "Set not found" });

    const existing = await prisma.setLog.findUnique({ where: { id: req.params.setId }, include: { entry: true } });
    if (!existing) return res.status(404).json({ error: "Set not found" });

    const finalWeight = weight ?? existing.weight;
    const finalReps = reps ?? existing.reps;
    const finalIsWarmup = isWarmup ?? existing.isWarmup;

    // Only (re-)compute on the transition into "done" — not on every field
    // edit — so nudging the weight/reps after the fact doesn't retroactively
    // flip the celebration on/off well after the set was logged.
    let prBadges: string | null | undefined = undefined;
    if (isDone === true && !existing.isDone && !finalIsWarmup && finalWeight > 0 && finalReps > 0) {
      const badges = await computePrBadges(existing.entry.exerciseId, existing.entry.sessionId, finalWeight, finalReps);
      prBadges = badges.length ? JSON.stringify(badges) : null;
      if (badges.length) {
        const streak = await getStreakBonus(user.id);
        await awardXp(user.id, Math.round(XP.prBadge * badges.length * streak.multiplier));
      }
    }

    const set = await prisma.setLog.update({
      where: { id: req.params.setId },
      data: { weight, reps, rpe, rir, isWarmup, isAmrap, isDropset, isDone, prBadges },
    });

    res.json({ ...set, prBadges: set.prBadges ? JSON.parse(set.prBadges) : [] });
  })
);

// DELETE /api/sets/:setId
sessionsRouter.delete(
  "/sets/:setId",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const owned = await Owned.set(req.params.setId, user.id);
    if (!owned) return res.status(404).json({ error: "Set not found" });

    await prisma.setLog.delete({ where: { id: req.params.setId } });
    res.status(204).send();
  })
);
