import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../lib/asyncHandler";
import { persistDataUrl } from "../lib/mediaStorage";
import { matchesSearch } from "../lib/search";

export const exercisesRouter = Router();

function toDto(
  e: {
    id: string;
    name: string;
    category: string;
    muscleGroups: string;
    primaryMuscleGroups: string | null;
    equipment: string | null;
    isTimed: boolean;
    imageUrl: string | null;
    externalId: string | null;
    demoImageUrl: string | null;
    lastSynced: Date | null;
    isCustom: boolean;
    createdById: string | null;
    gymvisualId: string | null;
    mediaSource: string | null;
    mediaLicense: string | null;
    gifPath: string | null;
    thumbPath: string | null;
    primaryMuscles: string | null;
    secondaryMuscles: string | null;
    instructions: string | null;
    instructionSteps: string | null;
    starredMuscles?: string | null;
    markedForRemoval?: boolean;
  },
  favoriteIds?: Set<string>
) {
  return {
    ...e,
    muscleGroups: JSON.parse(e.muscleGroups) as string[],
    primaryMuscleGroups: e.primaryMuscleGroups ? (JSON.parse(e.primaryMuscleGroups) as string[]) : null,
    primaryMuscles: e.primaryMuscles ? (JSON.parse(e.primaryMuscles) as string[]) : null,
    secondaryMuscles: e.secondaryMuscles ? (JSON.parse(e.secondaryMuscles) as string[]) : null,
    instructions: e.instructions ? (JSON.parse(e.instructions) as Record<string, string>) : null,
    instructionSteps: e.instructionSteps ? (JSON.parse(e.instructionSteps) as Record<string, string[]>) : null,
    starredMuscles: e.starredMuscles ? (JSON.parse(e.starredMuscles) as string[]) : [],
    isFavorite: favoriteIds?.has(e.id) ?? false,
  };
}

async function getFavoriteIds(userId: string): Promise<Set<string>> {
  const rows = await prisma.exerciseFavorite.findMany({ where: { userId }, select: { exerciseId: true } });
  return new Set(rows.map((r) => r.exerciseId));
}

// A custom exercise is normally only visible to whoever created it — except
// an admin's custom exercises are global (admins build the shared library,
// so anything they add belongs in it for everyone, same as the seeded set).
// For a non-admin's custom exercise, a coach typically builds a client's
// custom exercise under the coach's OWN account and then assigns it into
// the client's program (there's no coach-mode variant of POST /exercises),
// so the client's own lookup of it (e.g. tapping "view in library" mid-
// workout) must still succeed: treat it as visible if it's actually used in
// one of the user's own programs or workout history, even though they
// didn't create it.
async function isExerciseVisibleToUser(userId: string, exercise: { isCustom: boolean; createdById: string | null; id: string }) {
  if (!exercise.isCustom || exercise.createdById === userId) return true;
  if (exercise.createdById) {
    const creator = await prisma.user.findUnique({ where: { id: exercise.createdById }, select: { isAdmin: true } });
    if (creator?.isAdmin) return true;
  }
  const [inProgram, inSession] = await Promise.all([
    prisma.programExerciseSlot.findFirst({
      where: { exerciseId: exercise.id, day: { week: { program: { userId } } } },
      select: { id: true },
    }),
    prisma.workoutExerciseEntry.findFirst({
      where: { exerciseId: exercise.id, session: { userId } },
      select: { id: true },
    }),
  ]);
  return !!inProgram || !!inSession;
}

// Only compares against the shared library plus this user's own custom rows
// (and any admin's custom rows, since those are global too) — scanning every
// user's custom exercises would let one person's chosen name block everyone
// else's (names only need to be unique within what a user can actually see).
async function findDuplicateName(userId: string, name: string, excludeId?: string) {
  // SQLite's default collation is case-sensitive, so a `where: { name: { equals } }`
  // filter would never even fetch a differently-cased duplicate to compare — fetch
  // everything and compare case-insensitively in JS instead.
  const visible = await prisma.exercise.findMany({
    where: { OR: [{ isCustom: false }, { createdById: userId }, { createdBy: { isAdmin: true } }] },
  });
  return visible.find((e) => e.id !== excludeId && e.name.toLowerCase() === name.trim().toLowerCase());
}

// GET /api/exercises?search=&muscleGroup=&equipment=
exercisesRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const { search, muscleGroup, equipment } = req.query as Record<string, string | undefined>;

    const exercises = await prisma.exercise.findMany({
      where: {
        OR: [{ isCustom: false }, { createdById: user.id }, { createdBy: { isAdmin: true } }],
        equipment: equipment || undefined,
      },
      orderBy: { name: "asc" },
    });

    // Matched in JS, not a DB `contains`, so punctuation/casing differences
    // ("pullups" vs "Pull-Up") don't prevent a match — see lib/search.ts.
    const searched = search ? exercises.filter((e) => matchesSearch(e.name, search)) : exercises;
    const filtered = muscleGroup
      ? searched.filter((e) => JSON.parse(e.muscleGroups).includes(muscleGroup))
      : searched;

    const favoriteIds = await getFavoriteIds(user.id);
    // Stable sort — favorites bubble to the top, everything else keeps its
    // existing (alphabetical) order underneath.
    const dtos = filtered.map((e) => toDto(e, favoriteIds));
    dtos.sort((a, b) => Number(b.isFavorite) - Number(a.isFavorite));
    res.json(dtos);
  })
);

// GET /api/exercises/rest-defaults — { [exerciseId]: seconds } for the
// current user, fetched once per live workout to seed each exercise's rest
// timer with whatever was last explicitly set for it (any routine, any past
// session), instead of always falling back to the one global default.
// Must be registered before the "/:id" route below or Express would treat
// "rest-defaults" as an id.
exercisesRouter.get(
  "/rest-defaults",
  asyncHandler(async (req, res) => {
    const rows = await prisma.exerciseRestDefault.findMany({
      where: { userId: req.user!.id },
      select: { exerciseId: true, seconds: true },
    });
    res.json(Object.fromEntries(rows.map((r) => [r.exerciseId, r.seconds])));
  })
);

// PUT /api/exercises/:id/rest-default — upsert this exercise's remembered
// rest duration for the current user.
exercisesRouter.put(
  "/:id/rest-default",
  asyncHandler(async (req, res) => {
    const { seconds } = req.body as { seconds?: number };
    if (typeof seconds !== "number" || seconds <= 0) {
      return res.status(400).json({ error: "seconds must be a positive number" });
    }
    const user = req.user!;
    await prisma.exerciseRestDefault.upsert({
      where: { userId_exerciseId: { userId: user.id, exerciseId: req.params.id } },
      create: { userId: user.id, exerciseId: req.params.id, seconds },
      update: { seconds },
    });
    res.json({ exerciseId: req.params.id, seconds });
  })
);

// GET /api/exercises/:id
exercisesRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const exercise = await prisma.exercise.findUnique({ where: { id: req.params.id } });
    if (!exercise || !(await isExerciseVisibleToUser(user.id, exercise))) {
      return res.status(404).json({ error: "Exercise not found" });
    }
    res.json(toDto(exercise, await getFavoriteIds(user.id)));
  })
);

// POST /api/exercises/:id/favorite — star an exercise (idempotent)
exercisesRouter.post(
  "/:id/favorite",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const exercise = await prisma.exercise.findUnique({ where: { id: req.params.id } });
    if (!exercise || !(await isExerciseVisibleToUser(user.id, exercise))) {
      return res.status(404).json({ error: "Exercise not found" });
    }

    await prisma.exerciseFavorite.upsert({
      where: { userId_exerciseId: { userId: user.id, exerciseId: exercise.id } },
      create: { userId: user.id, exerciseId: exercise.id },
      update: {},
    });
    res.status(204).send();
  })
);

// DELETE /api/exercises/:id/favorite — unstar
exercisesRouter.delete(
  "/:id/favorite",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    await prisma.exerciseFavorite.deleteMany({ where: { userId: user.id, exerciseId: req.params.id } });
    res.status(204).send();
  })
);

// GET /api/exercises/:id/media — cached ExerciseDB demo image only; never
// calls RapidAPI live (see scripts/sync-exercise-media.ts for that).
exercisesRouter.get(
  "/:id/media",
  asyncHandler(async (req, res) => {
    const exercise = await prisma.exercise.findUnique({
      where: { id: req.params.id },
      select: { id: true, demoImageUrl: true, externalId: true, lastSynced: true },
    });
    if (!exercise) return res.status(404).json({ error: "Exercise not found" });
    res.json({
      imageUrl: exercise.demoImageUrl,
      externalId: exercise.externalId,
      lastSynced: exercise.lastSynced,
    });
  })
);

// POST /api/exercises  (custom exercise)
exercisesRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const { name, category, muscleGroups, equipment, isTimed, imageUrl } = req.body as {
      name: string;
      category: string;
      muscleGroups: string[];
      equipment?: string;
      isTimed?: boolean;
      imageUrl?: string | null;
    };

    if (!name || !category || !Array.isArray(muscleGroups)) {
      return res.status(400).json({ error: "name, category, and muscleGroups[] are required" });
    }

    const user = req.user!;
    if (await findDuplicateName(user.id, name)) {
      return res.status(409).json({ error: `An exercise named "${name.trim()}" already exists` });
    }

    const exercise = await prisma.exercise.create({
      data: {
        name: name.trim(),
        category,
        muscleGroups: JSON.stringify(muscleGroups),
        equipment: equipment ?? null,
        isTimed: isTimed ?? false,
        imageUrl: (await persistDataUrl(user.id, imageUrl)) ?? null,
        isCustom: true,
        createdById: user.id,
      },
    });

    res.status(201).json(toDto(exercise));
  })
);

// PATCH /api/exercises/:id  (edit a custom exercise)
exercisesRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const { name, category, muscleGroups, equipment, isTimed, imageUrl } = req.body as {
      name?: string;
      category?: string;
      muscleGroups?: string[];
      equipment?: string | null;
      isTimed?: boolean;
      imageUrl?: string | null;
    };

    const user = req.user!;
    const existing = await prisma.exercise.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: "Exercise not found" });
    // The shared library (isCustom === false) is immutable for everyone
    // except an admin; a custom exercise is only editable by whoever created
    // it, admin or not — one user's custom exercise is still theirs.
    const isOwnCustom = existing.isCustom && existing.createdById === user.id;
    if (!isOwnCustom && !user.isAdmin) {
      return res.status(404).json({ error: "Exercise not found" });
    }

    if (name) {
      const dupe = await findDuplicateName(user.id, name, req.params.id);
      if (dupe) {
        return res.status(409).json({ error: `An exercise named "${name.trim()}" already exists` });
      }
    }

    const exercise = await prisma.exercise.update({
      where: { id: req.params.id },
      data: {
        name: name?.trim(),
        category,
        muscleGroups: muscleGroups ? JSON.stringify(muscleGroups) : undefined,
        equipment: equipment === undefined ? undefined : equipment,
        isTimed,
        imageUrl: await persistDataUrl(user.id, imageUrl),
      },
    });

    res.json(toDto(exercise));
  })
);

// PATCH /api/exercises/:id/mark-removal — admin-only "tag for cleanup review"
// toggle, set via the Exercise Library page's multi-select mode. Separate
// from the general edit route above since it's an admin curation flag on
// the shared library, not something a custom exercise's owner ever touches.
exercisesRouter.patch(
  "/:id/mark-removal",
  asyncHandler(async (req, res) => {
    if (!req.user!.isAdmin) return res.status(403).json({ error: "Admin only" });
    const { marked } = req.body as { marked?: boolean };
    if (typeof marked !== "boolean") return res.status(400).json({ error: "marked must be a boolean" });

    const existing = await prisma.exercise.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: "Exercise not found" });

    const exercise = await prisma.exercise.update({ where: { id: req.params.id }, data: { markedForRemoval: marked } });
    res.json({ id: exercise.id, markedForRemoval: exercise.markedForRemoval });
  })
);

// DELETE /api/exercises/:id
exercisesRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const existing = await prisma.exercise.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: "Exercise not found" });
    const isOwnCustom = existing.isCustom && existing.createdById === user.id;
    if (!isOwnCustom && !user.isAdmin) {
      return res.status(404).json({ error: "Exercise not found" });
    }

    await prisma.exercise.delete({ where: { id: req.params.id } });
    res.status(204).send();
  })
);
