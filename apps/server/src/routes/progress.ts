import { Router } from "express";
import { prisma } from "../lib/prisma";
import { estimate1RM } from "../lib/e1rm";
import { asyncHandler } from "../lib/asyncHandler";

export const progressRouter = Router();

// GET /api/progress/e1rm/:exerciseId — e1RM over time for a lift, from logged sets
progressRouter.get("/e1rm/:exerciseId", asyncHandler(async (req, res) => {
  const user = req.user!;

  const sets = await prisma.setLog.findMany({
    where: {
      isWarmup: false,
      entry: {
        exerciseId: req.params.exerciseId,
        session: { userId: user.id, deletedAt: null },
      },
    },
    include: { entry: { include: { session: true } } },
    orderBy: { completedAt: "asc" },
  });

  const points = sets.map((s) => ({
    date: s.entry.session.date,
    weight: s.weight,
    reps: s.reps,
    e1rm: Math.round(estimate1RM(s.weight, s.reps) * 10) / 10,
  }));

  res.json(points);
}));

// GET /api/progress/last-timed-set/:exerciseId?excludeSessionId= — most recent
// logged duration for a timed exercise (e.g. Plank), used as the "previous record"
// shown while logging a new timed set. Excludes the current in-progress session
// so a workout's own earlier sets don't show up as "previous."
progressRouter.get("/last-timed-set/:exerciseId", asyncHandler(async (req, res) => {
  const user = req.user!;
  const { excludeSessionId } = req.query as Record<string, string | undefined>;

  const set = await prisma.setLog.findFirst({
    where: {
      reps: { gt: 0 },
      entry: {
        exerciseId: req.params.exerciseId,
        session: {
          userId: user.id,
          id: excludeSessionId ? { not: excludeSessionId } : undefined,
        },
      },
    },
    include: { entry: { include: { session: true } } },
    orderBy: { completedAt: "desc" },
  });

  if (!set) return res.json({ seconds: null, date: null });
  res.json({ seconds: set.reps, date: set.entry.session.date });
}));

// GET /api/progress/last-best-set/:exerciseId?excludeSessionId= — the best
// (heaviest, tie-broken by reps) logged set from the most recent OTHER
// session that included this exercise. Powers the "Last time · X, Try Y"
// progressive-overload hint shown while logging a new weighted exercise.
// Excludes the current in-progress session for the same reason last-timed-set does.
progressRouter.get("/last-best-set/:exerciseId", asyncHandler(async (req, res) => {
  const user = req.user!;
  const { excludeSessionId } = req.query as Record<string, string | undefined>;

  const entry = await prisma.workoutExerciseEntry.findFirst({
    where: {
      exerciseId: req.params.exerciseId,
      session: {
        userId: user.id,
        id: excludeSessionId ? { not: excludeSessionId } : undefined,
      },
    },
    include: { sets: true },
    orderBy: { session: { date: "desc" } },
  });

  const candidates = (entry?.sets ?? []).filter((s) => !s.isWarmup && s.weight > 0);
  if (!candidates.length) return res.json({ weight: null, reps: null });
  const top = candidates.reduce((a, x) => (!a || x.weight > a.weight || (x.weight === a.weight && x.reps > a.reps) ? x : a));
  res.json({ weight: top.weight, reps: top.reps });
}));

// GET /api/progress/exercise-history/:exerciseId — one row per completed
// session that logged this exercise, with the stats the Exercise Detail page
// needs (estimated 1RM, heaviest set, volume) plus a running PR flag —
// ported from the design's `xd` view-model (Gym Tracker App.dc.html
// ~L1117-1136). A session is a PR if its best estimated 1RM beats every
// session before it chronologically (not just the previous one), matching
// `x.pr = x.best > run + .01; if (x.pr) run = x.best`.
// Shared by the self-service /exercise-history route below and admin.ts's
// coaching-flow equivalent (GET /admin/users/:id/exercise-history/:exerciseId)
// — same per-session history rows, just computed for whichever userId the
// caller is allowed to ask about.
export async function computeExerciseHistory(userId: string, exerciseId: string) {
  const entries = await prisma.workoutExerciseEntry.findMany({
    where: {
      exerciseId,
      session: { userId, status: "completed", deletedAt: null },
    },
    include: { sets: true, session: true },
    orderBy: { session: { date: "asc" } },
  });

  const dayIds = Array.from(new Set(entries.map((e) => e.session.programDayId).filter((id): id is string => !!id)));
  // Includes the split's own name — a bare day label ("Day 2") read as dull
  // on its own; "<Split name> · Day 2" at least says which plan it's from.
  const labelById = new Map<string, string | null>();
  if (dayIds.length > 0) {
    const days = await prisma.programDay.findMany({
      where: { id: { in: dayIds } },
      include: { week: { include: { program: { select: { name: true } } } } },
    });
    days.forEach((d) => labelById.set(d.id, [d.week.program.name, d.label].filter(Boolean).join(" · ")));
  }

  const rows = entries
    .map((entry) => {
      // Gated on `isDone` — a set the user entered numbers for but never
      // actually completed (e.g. attempted and failed a heavy single)
      // shouldn't count toward "best"/PR, or it can show as a PR for a lift
      // that was never actually made.
      const qualifying = entry.sets.filter((s) => !s.isWarmup && s.reps > 0 && s.isDone);
      if (!qualifying.length) return null;

      const best = Math.max(...qualifying.map((s) => estimate1RM(s.weight, s.reps)));
      const topSet = qualifying.reduce((a, x) => (!a || x.weight > a.weight || (x.weight === a.weight && x.reps > a.reps) ? x : a));
      const bestSet = qualifying.reduce((a, x) => (!a || x.weight * x.reps > a.weight * a.reps ? x : a));
      const volume = qualifying.reduce((sum, s) => sum + s.weight * s.reps, 0);

      // Union of every qualifying set's own stored rep-max badges (set once,
      // at logging time, against the lifter's full history) — lets the
      // history row show exactly which of 1/3/5RM actually happened in this
      // session, instead of only a generic "new best e1RM" flag.
      const prBadges = Array.from(
        new Set(
          qualifying.flatMap((s) => {
            if (!s.prBadges) return [];
            try {
              return JSON.parse(s.prBadges) as number[];
            } catch {
              return [];
            }
          })
        )
      ).sort((a, b) => a - b);

      return {
        sessionId: entry.session.id,
        sessionName: entry.session.name ?? labelById.get(entry.session.programDayId ?? "") ?? null,
        date: entry.session.date,
        best: Math.round(best * 10) / 10,
        topWeight: topSet.weight,
        topReps: topSet.reps,
        bestSetWeight: bestSet.weight,
        bestSetReps: bestSet.reps,
        bestSetVolume: bestSet.weight * bestSet.reps,
        volume,
        prBadges,
        sets: qualifying.map((s) => ({ weight: s.weight, reps: s.reps })),
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  let run = 0;
  const withPR = rows.map((r) => {
    const isPR = r.best > run + 0.01;
    if (isPR) run = r.best;
    return { ...r, isPR };
  });

  return withPR;
}

progressRouter.get("/exercise-history/:exerciseId", asyncHandler(async (req, res) => {
  const user = req.user!;
  res.json(await computeExerciseHistory(user.id, req.params.exerciseId));
}));

// Shared by the self-service /rep-maxes route below and admin.ts's
// coaching-flow equivalent (GET /admin/users/:id/rep-maxes) — same PRs,
// just computed for whichever userId the caller is allowed to ask about.
export async function computeRepMaxes(userId: string, exerciseIds: string[]) {
  if (!exerciseIds.length) return [];

  const sets = await prisma.setLog.findMany({
    where: {
      isWarmup: false,
      isDone: true, // a logged-but-not-completed attempt (e.g. a missed heavy single) shouldn't count as a PR
      weight: { gt: 0 },
      entry: { exerciseId: { in: exerciseIds }, session: { userId, status: "completed", deletedAt: null } },
    },
    include: { entry: true },
  });

  const byExercise = new Map<string, typeof sets>();
  for (const s of sets) {
    const list = byExercise.get(s.entry.exerciseId) ?? [];
    list.push(s);
    byExercise.set(s.entry.exerciseId, list);
  }

  return exerciseIds.map((exerciseId) => {
    const list = byExercise.get(exerciseId) ?? [];
    // A logged `reps: 0` row (e.g. a mis-tapped AMRAP, or a set edited down
    // to nothing) feeds Epley's formula as if it were a true single — the
    // reps term just drops out, so the raw weight comes back as the
    // "estimate" unchanged, happily sitting above sets that were real
    // attempts. Exclude anything below 1 rep from ever being a candidate.
    const epleyCandidates = list.filter((s) => s.reps >= 1);
    const oneRM = epleyCandidates.length ? Math.max(...epleyCandidates.map((s) => estimate1RM(s.weight, s.reps))) : null;
    const oneRMActualCandidates = list.filter((s) => s.reps === 1);
    const threeRMCandidates = list.filter((s) => s.reps >= 3);
    const fiveRMCandidates = list.filter((s) => s.reps >= 5);
    // The actual heaviest single rep ever lifted — not an Epley estimate.
    // Null until the user has actually logged a true 1-rep set, unlike
    // `oneRM` above which is always derivable from any rep range.
    const oneRMActual = oneRMActualCandidates.length ? Math.max(...oneRMActualCandidates.map((s) => s.weight)) : null;
    const threeRM = threeRMCandidates.length ? Math.max(...threeRMCandidates.map((s) => s.weight)) : null;
    const fiveRM = fiveRMCandidates.length ? Math.max(...fiveRMCandidates.map((s) => s.weight)) : null;
    return {
      exerciseId,
      oneRM: oneRM != null ? Math.round(oneRM * 10) / 10 : null,
      oneRMActual,
      threeRM,
      fiveRM,
    };
  });
}

// GET /api/progress/rep-maxes?exerciseIds=a,b,c — per-exercise PRs for the
// Profile page's PR table: an estimated 1RM (Epley, best across all logged
// sets) plus *actual* 3RM/5RM — the heaviest weight ever lifted for a set of
// at least 3 (or 5) reps, not a formula estimate, since those numbers are
// meant to be literally "what you can load for a triple/five" rather than a
// theoretical single-rep max.
progressRouter.get("/rep-maxes", asyncHandler(async (req, res) => {
  const user = req.user!;
  const idsParam = typeof req.query.exerciseIds === "string" ? req.query.exerciseIds : "";
  const exerciseIds = idsParam.split(",").map((s) => s.trim()).filter(Boolean);
  res.json(await computeRepMaxes(user.id, exerciseIds));
}));

// GET /api/progress/strength-growth?days=90 — per-exercise estimated-1RM
// change over a window, for the Progress page's "Overall Strength" metric and
// its top-3 "most improved" list. For each exercise, `baseline` is the best
// e1RM from any set logged strictly BEFORE the window started (the most
// recent known-good number at that point in time) and `current` is the best
// e1RM from sets logged DURING the window — an exercise only counts if both
// exist, since there's nothing meaningful to compare growth against without
// a real "before" and "after" in this specific window.
progressRouter.get(
  "/strength-growth",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    // `from`/`to` (explicit calendar range) take priority over `days` (period
    // preset) when both are present — the client only ever sends one or the
    // other, but `days` stays a sane fallback either way.
    const { from, to } = req.query as { from?: string; to?: string };
    const days = Math.max(1, Number(req.query.days) || 90);
    const windowStart = from ? new Date(from) : new Date();
    if (!from) windowStart.setDate(windowStart.getDate() - days);
    const windowEnd = to ? new Date(to) : null;

    const sets = await prisma.setLog.findMany({
      where: {
        isWarmup: false,
        weight: { gt: 0 },
        entry: { session: { userId: user.id, status: "completed", deletedAt: null } },
      },
      include: { entry: { include: { exercise: true, session: true } } },
    });

    const byExercise = new Map<string, { name: string; before: number[]; during: number[] }>();
    for (const s of sets) {
      if (windowEnd && s.entry.session.date > windowEnd) continue;
      const exerciseId = s.entry.exerciseId;
      const bucket = byExercise.get(exerciseId) ?? { name: s.entry.exercise.name, before: [], during: [] };
      const e1rm = estimate1RM(s.weight, s.reps);
      if (s.entry.session.date < windowStart) bucket.before.push(e1rm);
      else bucket.during.push(e1rm);
      byExercise.set(exerciseId, bucket);
    }

    const exercises = Array.from(byExercise.entries())
      .map(([exerciseId, { name, before, during }]) => {
        if (!before.length || !during.length) return null;
        const baseline = Math.max(...before);
        const current = Math.max(...during);
        const growthPct = ((current - baseline) / baseline) * 100;
        return {
          exerciseId,
          name,
          baseline: Math.round(baseline * 10) / 10,
          current: Math.round(current * 10) / 10,
          growthPct: Math.round(growthPct * 10) / 10,
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null)
      .sort((a, b) => b.growthPct - a.growthPct);

    const overallGrowthPct = exercises.length
      ? Math.round((exercises.reduce((sum, e) => sum + e.growthPct, 0) / exercises.length) * 10) / 10
      : null;

    res.json({ overallGrowthPct, exercises });
  })
);

// GET /api/progress/volume?weeks=12 — weekly volume (sets x reps x weight) per muscle group
progressRouter.get("/volume", asyncHandler(async (req, res) => {
  const user = req.user!;
  const weeksBack = Number(req.query.weeks ?? 12);
  const since = new Date();
  since.setDate(since.getDate() - weeksBack * 7);

  const sets = await prisma.setLog.findMany({
    where: {
      isWarmup: false,
      entry: { session: { userId: user.id, date: { gte: since }, deletedAt: null } },
    },
    include: { entry: { include: { exercise: true, session: true } } },
  });

  // key: "isoWeekStart|muscleGroup" -> total volume (weight * reps summed)
  const volumeByWeekAndMuscle = new Map<string, number>();

  for (const s of sets) {
    const weekStart = getIsoWeekStart(s.entry.session.date);
    const muscleGroups: string[] = JSON.parse(s.entry.exercise.muscleGroups);
    const volume = s.weight * s.reps;

    for (const muscle of muscleGroups) {
      const key = `${weekStart}|${muscle}`;
      volumeByWeekAndMuscle.set(key, (volumeByWeekAndMuscle.get(key) ?? 0) + volume);
    }
  }

  const result = Array.from(volumeByWeekAndMuscle.entries()).map(([key, volume]) => {
    const [weekStart, muscleGroup] = key.split("|");
    return { weekStart, muscleGroup, volume: Math.round(volume) };
  });

  result.sort((a, b) => a.weekStart.localeCompare(b.weekStart));
  res.json(result);
}));

function getIsoWeekStart(date: Date): string {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7; // Sunday -> 7
  d.setUTCDate(d.getUTCDate() - day + 1); // back to Monday
  return d.toISOString().slice(0, 10);
}
