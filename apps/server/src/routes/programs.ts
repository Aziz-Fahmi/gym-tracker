import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../lib/asyncHandler";
import { Owned } from "../lib/ownership";
import { canView } from "../lib/visibility";

export const programsRouter = Router();

// Exercise `muscleGroups` is stored as a raw JSON string column (see
// exercises.ts's own JSON.parse on its own routes) — any route here that
// includes `exercise: true` needs the same treatment, or callers get a JSON
// string instead of a string[].
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function parseProgramMuscleGroups(program: any): any {
  return {
    ...program,
    weeks: program.weeks.map((week: any) => ({
      ...week,
      days: week.days.map((day: any) => ({
        ...day,
        exerciseSlots: day.exerciseSlots.map((slot: any) => ({
          ...slot,
          exercise: slot.exercise ? { ...slot.exercise, muscleGroups: JSON.parse(slot.exercise.muscleGroups) } : slot.exercise,
        })),
        activities: (day.activities ?? []).map((a: any) => ({
          ...a,
          activity: a.activity ? { ...a.activity, imageUrls: a.activity.imageUrls ? JSON.parse(a.activity.imageUrls) : null } : a.activity,
        })),
      })),
    })),
  };
}

async function findDuplicateProgramName(userId: string, name: string, excludeId?: string) {
  const matches = await prisma.program.findMany({ where: { userId, deletedAt: null } });
  return matches.find(
    (p) => p.id !== excludeId && p.name.toLowerCase() === name.trim().toLowerCase()
  );
}

interface CustomDayInput {
  label: string;
  exercises: Array<{
    exerciseId: string;
    notes?: string | null;
    // One entry per set, in order — each set can carry its own target reps
    // and (optionally) a fixed weight, rather than one value shared by every
    // set in the exercise.
    sets: Array<{
      targetReps: number;
      fixedWeight?: number | null;
      percentOfTM?: number | null;
      isWarmup?: boolean;
      isDropset?: boolean;
      isAmrap?: boolean;
      targetRpe?: number | null;
      targetRir?: number | null;
    }>;
  }>;
  // Planned cardio/activity work for this day (e.g. "Cycling, 20 min") —
  // separate from exercises since it's tracked by time, not sets/reps.
  activities?: Array<{ activityId: string; targetDurationSec?: number | null }>;
}

// No real custom routine day has anywhere near this many exercises/sets/
// activities — sanity ceiling against a malformed or malicious payload
// trying to insert an enormous number of rows in one request.
function customDayWithinLimits(day: Pick<CustomDayInput, "exercises" | "activities">): boolean {
  if (day.exercises.length > 100 || day.exercises.some((e) => e.sets.length > 100)) return false;
  if (day.activities && day.activities.length > 100) return false;
  return true;
}

// Inserts a day's exercise slots/sets/activities under an already-existing
// (empty) ProgramDay row — shared by creating a brand-new day and by
// re-populating an existing one after its old content was cleared (see
// updateDayContent below), so a day's content always gets built the same way
// regardless of whether the ProgramDay row itself is new or being reused.
async function populateDayContent(dayId: string, day: CustomDayInput) {
  for (const [slotIndex, ex] of day.exercises.entries()) {
    const slot = await prisma.programExerciseSlot.create({
      data: { dayId, orderIndex: slotIndex, exerciseId: ex.exerciseId, notes: ex.notes ?? null },
    });

    for (const [i, set] of ex.sets.entries()) {
      await prisma.programSet.create({
        data: {
          slotId: slot.id,
          setNumber: i + 1,
          targetReps: set.targetReps,
          fixedWeight: set.fixedWeight ?? null,
          percentOfTM: set.percentOfTM ?? null,
          isWarmup: set.isWarmup ?? false,
          isDropset: set.isDropset ?? false,
          isAmrap: set.isAmrap ?? false,
          targetRpe: set.targetRpe ?? null,
          targetRir: set.targetRir ?? null,
          exerciseId: ex.exerciseId,
        },
      });
    }
  }

  for (const [i, act] of (day.activities ?? []).entries()) {
    await prisma.programDayActivity.create({
      data: { dayId, activityId: act.activityId, orderIndex: i, targetDurationSec: act.targetDurationSec ?? null },
    });
  }
}

// Creates one day (with its exercise slots and sets) under an existing week —
// shared by routine creation/replacement and the "append a day" endpoint.
async function createDay(weekId: string, dayNumber: number, day: CustomDayInput) {
  const createdDay = await prisma.programDay.create({
    data: { weekId, dayNumber, label: day.label },
  });
  await populateDayContent(createdDay.id, day);
  return createdDay;
}

// Replaces an existing day's exercises/sets/activities in place, keeping its
// ProgramDay.id (and dayNumber/weekId) stable. This is what lets an already-
// completed WorkoutSession.programDayId — a bare, un-related string, see
// schema.prisma — stay valid after a coach edits the split: the day a client
// already logged against keeps the same id even though its content changed,
// instead of silently turning into an orphaned reference that makes the
// logged session look "freeform" (see computeBodybuildingHealth /
// computePowerSplitHealth, which match sessions to days by this id).
async function updateDayContent(dayId: string, dayNumber: number, day: CustomDayInput) {
  const slots = await prisma.programExerciseSlot.findMany({ where: { dayId }, select: { id: true } });
  await prisma.programSet.deleteMany({ where: { slotId: { in: slots.map((s) => s.id) } } });
  await prisma.programExerciseSlot.deleteMany({ where: { dayId } });
  await prisma.programDayActivity.deleteMany({ where: { dayId } });
  await populateDayContent(dayId, day);
  await prisma.programDay.update({ where: { id: dayId }, data: { dayNumber, label: day.label } });
}

// Creates week 1 plus all its days/slots/sets for a custom routine — shared by
// both the "create" and "replace" (edit) endpoints below.
async function createCustomWeek(programId: string, days: CustomDayInput[]) {
  const week = await prisma.programWeek.create({
    data: { programId, weekNumber: 1, isDeload: false, label: null },
  });

  for (const [dayIndex, day] of days.entries()) {
    await createDay(week.id, dayIndex + 1, day);
  }
}

interface BlockWeekInput {
  weekNumber: number;
  isDeload: boolean;
  label?: string | null;
  days: CustomDayInput[];
}

// Creates an arbitrary week (any weekNumber/isDeload/label) plus its days —
// generalizes createCustomWeek (which is hardcoded to week 1) for the
// multi-week block builder below.
async function createWeek(programId: string, week: BlockWeekInput) {
  const createdWeek = await prisma.programWeek.create({
    data: { programId, weekNumber: week.weekNumber, isDeload: week.isDeload, label: week.label ?? null },
  });
  for (const [dayIndex, day] of week.days.entries()) {
    await createDay(createdWeek.id, dayIndex + 1, day);
  }
}

// GET /api/programs
programsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const programs = await prisma.program.findMany({
      where: { userId: user.id, deletedAt: null },
      orderBy: { createdAt: "desc" },
    });
    const favoriteRows = await prisma.programFavorite.findMany({ where: { userId: user.id }, select: { programId: true } });
    const favoriteIds = new Set(favoriteRows.map((r) => r.programId));
    const dtos = programs.map((p) => ({ ...p, isFavorite: favoriteIds.has(p.id) }));
    // Stable sort — starred routines bubble to the top, same as exercises/activities.
    dtos.sort((a, b) => Number(b.isFavorite) - Number(a.isFavorite));
    res.json(dtos);
  })
);

// POST /api/programs/:id/favorite — star a routine (idempotent)
programsRouter.post(
  "/:id/favorite",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const program = await prisma.program.findFirst({ where: { id: req.params.id, userId: user.id, deletedAt: null } });
    if (!program) return res.status(404).json({ error: "Routine not found" });

    await prisma.programFavorite.upsert({
      where: { userId_programId: { userId: user.id, programId: program.id } },
      create: { userId: user.id, programId: program.id },
      update: {},
    });
    res.status(204).send();
  })
);

// DELETE /api/programs/:id/favorite — unstar
programsRouter.delete(
  "/:id/favorite",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    await prisma.programFavorite.deleteMany({ where: { userId: user.id, programId: req.params.id } });
    res.status(204).send();
  })
);

// POST /api/programs/custom — build a simple custom routine in one shot
// (one week containing the given days, each with exercises and fixed set/rep targets)
programsRouter.post(
  "/custom",
  asyncHandler(async (req, res) => {
    const { name, description, days, userId: targetUserId, blockWeeks } = req.body as {
      name: string;
      description?: string;
      days: CustomDayInput[];
      // Admin-only: build this routine under a different user's account
      // instead of the caller's own — the Bodybuilding coaching flow (an
      // admin building a client's split from CreateRoutine). Silently
      // ignored for a non-admin caller rather than erroring, since the
      // regular routine-creation flow never sends this field at all.
      userId?: string;
      // Coaching "block" option — see Program.blockWeeks's schema comment.
      // null/undefined = flat/indefinite (today's behavior).
      blockWeeks?: number | null;
    };

    if (!name || !Array.isArray(days) || days.length === 0) {
      return res.status(400).json({ error: "name and at least one day are required" });
    }
    if (days.some((d) => !Array.isArray(d.exercises) || d.exercises.length === 0)) {
      return res.status(400).json({ error: "every day needs at least one exercise" });
    }
    if (days.some((d) => d.exercises.some((ex) => !Array.isArray(ex.sets) || ex.sets.length === 0))) {
      return res.status(400).json({ error: "every exercise needs at least one set" });
    }
    if (days.length > 50 || days.some((d) => !customDayWithinLimits(d))) {
      return res.status(400).json({ error: "Too many days, exercises, or sets in one request" });
    }
    if (blockWeeks != null && (!Number.isInteger(blockWeeks) || blockWeeks < 1 || blockWeeks > 52)) {
      return res.status(400).json({ error: "blockWeeks must be an integer between 1 and 52" });
    }

    const caller = req.user!;
    let ownerId = caller.id;
    if (targetUserId && caller.isAdmin) {
      const target = await prisma.user.findUnique({ where: { id: targetUserId } });
      if (!target) return res.status(404).json({ error: "Target user not found" });
      ownerId = target.id;
    }

    if (await findDuplicateProgramName(ownerId, name)) {
      return res.status(409).json({ error: `A routine named "${name.trim()}" already exists` });
    }

    const program = await prisma.program.create({
      data: { userId: ownerId, name: name.trim(), type: "custom", description: description ?? null, blockWeeks: blockWeeks ?? null },
    });

    await createCustomWeek(program.id, days);

    const full = await prisma.program.findUnique({
      where: { id: program.id },
      include: {
        weeks: {
          include: {
            days: {
              include: {
                exerciseSlots: { include: { sets: true } },
                activities: { orderBy: { orderIndex: "asc" }, include: { activity: true } },
              },
            },
          },
        },
      },
    });

    res.status(201).json(parseProgramMuscleGroups(full!));
  })
);

// POST /api/programs/block — premium multi-week periodized block (percent-of-
// training-max sets across several weeks/mesocycles). Same split as /custom:
// the client (lib/generateBlock.ts) decides the full content from a fixed
// preset, this just persists it as a type:"531" program.
programsRouter.post(
  "/block",
  asyncHandler(async (req, res) => {
    const { name, description, weeks } = req.body as {
      name: string;
      description?: string;
      weeks: BlockWeekInput[];
    };

    if (!name || !Array.isArray(weeks) || weeks.length === 0) {
      return res.status(400).json({ error: "name and at least one week are required" });
    }
    if (
      weeks.length > 52 ||
      weeks.some((w) => !Array.isArray(w.days) || w.days.length > 50 || w.days.some((d) => !customDayWithinLimits(d)))
    ) {
      return res.status(400).json({ error: "Too many weeks, days, exercises, or sets in one request" });
    }

    const user = req.user!;
    if (await findDuplicateProgramName(user.id, name)) {
      return res.status(409).json({ error: `A split named "${name.trim()}" already exists` });
    }

    const program = await prisma.program.create({
      data: { userId: user.id, name: name.trim(), type: "531", description: description ?? null },
    });

    for (const week of weeks) {
      await createWeek(program.id, week);
    }

    const full = await prisma.program.findUnique({
      where: { id: program.id },
      include: {
        weeks: {
          include: {
            days: {
              include: {
                exerciseSlots: { include: { sets: true } },
                activities: { orderBy: { orderIndex: "asc" }, include: { activity: true } },
              },
            },
          },
        },
      },
    });

    res.status(201).json(parseProgramMuscleGroups(full!));
  })
);

// PUT /api/programs/:id/custom — replace a custom routine's days/exercises in one shot
// (used by the "edit routine" flow). Only works on type === "custom" programs.
programsRouter.put(
  "/:id/custom",
  asyncHandler(async (req, res) => {
    const { name, description, days, blockWeeks } = req.body as {
      name: string;
      description?: string;
      days: CustomDayInput[];
      blockWeeks?: number | null;
    };

    if (!name || !Array.isArray(days) || days.length === 0) {
      return res.status(400).json({ error: "name and at least one day are required" });
    }
    if (days.some((d) => !Array.isArray(d.exercises) || d.exercises.length === 0)) {
      return res.status(400).json({ error: "every day needs at least one exercise" });
    }
    if (days.some((d) => d.exercises.some((ex) => !Array.isArray(ex.sets) || ex.sets.length === 0))) {
      return res.status(400).json({ error: "every exercise needs at least one set" });
    }
    if (days.length > 50 || days.some((d) => !customDayWithinLimits(d))) {
      return res.status(400).json({ error: "Too many days, exercises, or sets in one request" });
    }
    if (blockWeeks != null && (!Number.isInteger(blockWeeks) || blockWeeks < 1 || blockWeeks > 52)) {
      return res.status(400).json({ error: "blockWeeks must be an integer between 1 and 52" });
    }

    const user = req.user!;
    // Admin override — same reasoning as GET /:id: an admin building/editing
    // a client's coaching split from the admin panel isn't the program's
    // owner, but needs to be able to save over it, not just view it.
    let existing = await Owned.program(req.params.id, user.id);
    if (!existing && user.isAdmin) {
      existing = await prisma.program.findFirst({ where: { id: req.params.id, deletedAt: null } });
    }
    if (!existing) return res.status(404).json({ error: "Program not found" });
    if (existing.type !== "custom") {
      return res.status(400).json({ error: "Only custom routines can be edited" });
    }

    if (await findDuplicateProgramName(existing.userId, name, existing.id)) {
      return res.status(409).json({ error: `A routine named "${name.trim()}" already exists` });
    }

    await prisma.program.update({
      where: { id: req.params.id },
      data: { name: name.trim(), description: description ?? null, blockWeeks: blockWeeks ?? null },
    });

    // Upsert week 1's days in place by dayNumber instead of deleting and
    // recreating the whole structure — a full delete+recreate used to hand
    // out fresh ids to every day, including ones the edit never touched,
    // which silently orphaned any already-completed WorkoutSession pointing
    // at the old day (see updateDayContent's comment for the full story).
    let week = await prisma.programWeek.findFirst({ where: { programId: req.params.id, weekNumber: 1 } });
    if (!week) {
      week = await prisma.programWeek.create({ data: { programId: req.params.id, weekNumber: 1, isDeload: false, label: null } });
    }
    const existingDays = await prisma.programDay.findMany({ where: { weekId: week.id } });

    for (const [i, day] of days.entries()) {
      const dayNumber = i + 1;
      const match = existingDays.find((d) => d.dayNumber === dayNumber);
      if (match) {
        await updateDayContent(match.id, dayNumber, day);
      } else {
        await createDay(week.id, dayNumber, day);
      }
    }

    // Any existing day beyond the new day count was dropped by this edit —
    // delete it (and its nested slots/sets/activities) same as a full
    // structure wipe would have.
    const removedDays = existingDays.filter((d) => d.dayNumber > days.length);
    if (removedDays.length) {
      const removedIds = removedDays.map((d) => d.id);
      const removedSlots = await prisma.programExerciseSlot.findMany({ where: { dayId: { in: removedIds } }, select: { id: true } });
      await prisma.programSet.deleteMany({ where: { slotId: { in: removedSlots.map((s) => s.id) } } });
      await prisma.programExerciseSlot.deleteMany({ where: { dayId: { in: removedIds } } });
      await prisma.programDayActivity.deleteMany({ where: { dayId: { in: removedIds } } });
      await prisma.programDay.deleteMany({ where: { id: { in: removedIds } } });
    }

    // Tells the lifter their coach just updated what's prescribed going
    // forward — only when this is actually their currently-assigned split
    // (editing an unassigned/old one shouldn't ping them about nothing) and
    // the edit wasn't made by the lifter themselves (an admin can also own
    // their own split, which goes through Owned.program above without
    // needing this override path at all).
    if (user.isAdmin && existing.userId !== user.id) {
      const client = await prisma.user.findUnique({ where: { id: existing.userId }, select: { bodybuildingProgramId: true } });
      if (client?.bodybuildingProgramId === existing.id) {
        await prisma.notification.create({
          data: {
            recipientId: existing.userId,
            actorId: user.id,
            type: "bodybuildingSplitUpdated",
            bodybuildingProgramId: existing.id,
          },
        });
      }
    }

    const full = await prisma.program.findUnique({
      where: { id: req.params.id },
      include: {
        weeks: {
          include: {
            days: {
              include: {
                exerciseSlots: { include: { sets: true } },
                activities: { orderBy: { orderIndex: "asc" }, include: { activity: true } },
              },
            },
          },
        },
      },
    });

    res.json(parseProgramMuscleGroups(full!));
  })
);

// POST /api/programs/:id/days — append a single day to an existing custom routine
// (used by "add this workout as a day to a routine"). Only works on custom programs.
programsRouter.post(
  "/:id/days",
  asyncHandler(async (req, res) => {
    const { label, exercises } = req.body as { label: string; exercises: CustomDayInput["exercises"] };

    if (!label || !Array.isArray(exercises) || exercises.length === 0) {
      return res.status(400).json({ error: "label and at least one exercise are required" });
    }
    if (!customDayWithinLimits({ exercises })) {
      return res.status(400).json({ error: "Too many exercises or sets in one request" });
    }

    const user = req.user!;
    const ownedProgram = await Owned.program(req.params.id, user.id);
    if (!ownedProgram) return res.status(404).json({ error: "Program not found" });

    const program = await prisma.program.findUnique({
      where: { id: req.params.id },
      include: { weeks: { include: { days: true } } },
    });
    if (!program) return res.status(404).json({ error: "Program not found" });
    if (program.type !== "custom") {
      return res.status(400).json({ error: "Only custom routines support adding days" });
    }

    const week = program.weeks[0] ?? (await prisma.programWeek.create({
      data: { programId: program.id, weekNumber: 1, isDeload: false, label: null },
    }));
    const nextDayNumber = week.days?.length ? Math.max(...week.days.map((d) => d.dayNumber)) + 1 : 1;

    await createDay(week.id, nextDayNumber, { label, exercises });

    const full = await prisma.program.findUnique({
      where: { id: program.id },
      include: {
        weeks: {
          include: {
            days: {
              include: {
                exerciseSlots: { include: { sets: true } },
                activities: { orderBy: { orderIndex: "asc" }, include: { activity: true } },
              },
            },
          },
        },
      },
    });

    res.status(201).json(parseProgramMuscleGroups(full!));
  })
);

// PUT /api/programs/days/:dayId — replace one custom-routine day's exercises/
// sets/activities in place (same dayNumber/week, optional label change) —
// used by "apply today's changes to this day" when finishing a session
// started from a routine. Only works on custom programs; a 531/generated
// program's day keeps its %TM-based plan untouched.
programsRouter.put(
  "/days/:dayId",
  asyncHandler(async (req, res) => {
    const { label, exercises, activities } = req.body as {
      label?: string;
      exercises: CustomDayInput["exercises"];
      activities?: CustomDayInput["activities"];
    };
    if (!Array.isArray(exercises) || exercises.length === 0) {
      return res.status(400).json({ error: "at least one exercise is required" });
    }
    if (!customDayWithinLimits({ exercises, activities })) {
      return res.status(400).json({ error: "Too many exercises or sets in one request" });
    }

    const user = req.user!;
    const day = await prisma.programDay.findFirst({
      where: { id: req.params.dayId, week: { program: { userId: user.id, deletedAt: null } } },
      include: { week: { include: { program: true } } },
    });
    if (!day) return res.status(404).json({ error: "Day not found" });
    if (day.week.program.type !== "custom") {
      return res.status(400).json({ error: "Only custom routines support editing a day" });
    }

    const slots = await prisma.programExerciseSlot.findMany({ where: { dayId: day.id }, select: { id: true } });
    await prisma.programSet.deleteMany({ where: { slotId: { in: slots.map((s) => s.id) } } });
    await prisma.programExerciseSlot.deleteMany({ where: { dayId: day.id } });
    await prisma.programDayActivity.deleteMany({ where: { dayId: day.id } });

    for (const [slotIndex, ex] of exercises.entries()) {
      const slot = await prisma.programExerciseSlot.create({
        data: { dayId: day.id, orderIndex: slotIndex, exerciseId: ex.exerciseId, notes: ex.notes ?? null },
      });
      for (const [i, set] of ex.sets.entries()) {
        await prisma.programSet.create({
          data: {
            slotId: slot.id,
            setNumber: i + 1,
            targetReps: set.targetReps,
            fixedWeight: set.fixedWeight ?? null,
            percentOfTM: set.percentOfTM ?? null,
            isWarmup: set.isWarmup ?? false,
            isDropset: set.isDropset ?? false,
            isAmrap: set.isAmrap ?? false,
            targetRpe: set.targetRpe ?? null,
            targetRir: set.targetRir ?? null,
            exerciseId: ex.exerciseId,
          },
        });
      }
    }
    for (const [i, act] of (activities ?? []).entries()) {
      await prisma.programDayActivity.create({
        data: { dayId: day.id, activityId: act.activityId, orderIndex: i, targetDurationSec: act.targetDurationSec ?? null },
      });
    }
    if (label) {
      await prisma.programDay.update({ where: { id: day.id }, data: { label } });
    }

    const full = await prisma.programDay.findUnique({
      where: { id: day.id },
      include: {
        exerciseSlots: { orderBy: { orderIndex: "asc" }, include: { sets: true } },
        activities: { orderBy: { orderIndex: "asc" }, include: { activity: true } },
      },
    });

    res.json(full);
  })
);

// POST /api/programs/:id/duplicate — deep-copies a routine's full structure
// (weeks/days/slots/sets/activities) under a new "<name> (Copy)" program,
// auto-numbered if that name is already taken. Also doubles as "copy a
// friend's routine into mine": the source just needs to be visible to this
// viewer (their own program, or one belonging to someone they can view),
// not owned by them — the copy itself is always created under the viewer.
// Admins can instead pass `targetUserId` to copy the split onto a different
// account entirely (e.g. handing a coached split to a test user), which also
// carries over `blockWeeks` so the copy is a faithful stand-in for testing.
programsRouter.post(
  "/:id/duplicate",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const { targetUserId, name: nameOverride } = req.body as { targetUserId?: string; name?: string };
    if (targetUserId && !user.isAdmin) return res.status(403).json({ error: "Admin only" });

    const source = await prisma.program.findFirst({
      where: { id: req.params.id, deletedAt: null },
      include: { user: { select: { isPremium: true } } },
    });
    if (!source) return res.status(404).json({ error: "Program not found" });
    if (!targetUserId) {
      const visible = source.userId === user.id || (await canView(user.id, source.userId));
      if (!visible) return res.status(404).json({ error: "Program not found" });
      if (source.user.isPremium && source.userId !== user.id) {
        return res.status(403).json({ error: "This split belongs to a premium member and can't be copied" });
      }
    }

    const ownerId = targetUserId ?? user.id;
    if (targetUserId) {
      const target = await prisma.user.findUnique({ where: { id: targetUserId } });
      if (!target) return res.status(404).json({ error: "Target user not found" });
    }

    const base = nameOverride?.trim() || `${source.name} (Copy)`;
    let name = base;
    for (let n = 2; await findDuplicateProgramName(ownerId, name); n++) {
      name = `${base} ${n}`;
    }

    const full = await prisma.program.findUnique({
      where: { id: source.id },
      include: {
        weeks: {
          orderBy: { weekNumber: "asc" },
          include: {
            days: {
              orderBy: { dayNumber: "asc" },
              include: {
                exerciseSlots: { orderBy: { orderIndex: "asc" }, include: { sets: true } },
                activities: { orderBy: { orderIndex: "asc" } },
              },
            },
          },
        },
      },
    });
    if (!full) return res.status(404).json({ error: "Program not found" });

    const copy = await prisma.program.create({
      data: { userId: ownerId, name, type: full.type, description: full.description, blockWeeks: full.blockWeeks },
    });

    for (const week of full.weeks) {
      const copiedWeek = await prisma.programWeek.create({
        data: { programId: copy.id, weekNumber: week.weekNumber, isDeload: week.isDeload, label: week.label },
      });

      for (const day of week.days) {
        const copiedDay = await prisma.programDay.create({
          data: { weekId: copiedWeek.id, dayNumber: day.dayNumber, label: day.label },
        });

        for (const slot of day.exerciseSlots) {
          const copiedSlot = await prisma.programExerciseSlot.create({
            data: { dayId: copiedDay.id, orderIndex: slot.orderIndex, exerciseId: slot.exerciseId, notes: slot.notes },
          });
          for (const set of slot.sets) {
            await prisma.programSet.create({
              data: {
                slotId: copiedSlot.id,
                setNumber: set.setNumber,
                percentOfTM: set.percentOfTM,
                targetReps: set.targetReps,
                isAmrap: set.isAmrap,
                isWarmup: set.isWarmup,
                isDropset: set.isDropset,
                targetRpe: set.targetRpe,
                targetRir: set.targetRir,
                fixedWeight: set.fixedWeight,
                exerciseId: set.exerciseId,
              },
            });
          }
        }

        for (const act of day.activities) {
          await prisma.programDayActivity.create({
            data: { dayId: copiedDay.id, activityId: act.activityId, orderIndex: act.orderIndex, targetDurationSec: act.targetDurationSec },
          });
        }
      }
    }

    res.status(201).json(copy);
  })
);

// PATCH /api/programs/:id — rename / update description
programsRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const { name, description } = req.body as { name?: string; description?: string | null };

    const user = req.user!;
    let existing = await Owned.program(req.params.id, user.id);
    if (!existing && user.isAdmin) {
      existing = await prisma.program.findFirst({ where: { id: req.params.id, deletedAt: null } });
    }
    if (!existing) return res.status(404).json({ error: "Program not found" });

    if (name && (await findDuplicateProgramName(existing.userId, name, existing.id))) {
      return res.status(409).json({ error: `A routine named "${name.trim()}" already exists` });
    }

    const program = await prisma.program.update({
      where: { id: req.params.id },
      data: { name: name?.trim(), description },
    });
    res.json(program);
  })
);

// DELETE /api/programs/:id — soft-delete (see lib/trash.ts — restorable from
// Settings > Trash for 30 days, then purged for good). Structure (weeks/
// days/slots/sets) is left intact so restore brings the routine back exactly
// as it was.
programsRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    let owned = await Owned.program(req.params.id, user.id);
    // Admin override — same reasoning as the custom-routine PATCH above: an
    // admin cleaning up a client's split from the admin panel isn't the
    // program's owner, but needs to be able to delete it, not just view it.
    if (!owned && user.isAdmin) {
      owned = await prisma.program.findFirst({ where: { id: req.params.id, deletedAt: null } });
    }
    if (!owned) return res.status(404).json({ error: "Program not found" });

    // If this was someone's active bodybuilding plan, un-assign it first —
    // leaving User.bodybuildingProgramId pointed at a soft-deleted program
    // would otherwise dangle (the Bodybuilding hub reads that pointer, not
    // a reverse query, so it wouldn't notice the program is gone).
    await prisma.user.updateMany({ where: { bodybuildingProgramId: owned.id }, data: { bodybuildingProgramId: null } });
    await prisma.program.update({ where: { id: req.params.id }, data: { deletedAt: new Date() } });
    res.status(204).send();
  })
);

// GET /api/programs/days/:dayId/resolved — resolves %TM sets into actual weights
// for the user's current training maxes. This is what the "start workout" flow calls.
// Registered before "/:id" so "days" is never captured as a program id.
programsRouter.get(
  "/days/:dayId/resolved",
  asyncHandler(async (req, res) => {
    const user = req.user!;

    const ownedDay = await Owned.programDay(req.params.dayId, user.id);
    if (!ownedDay) return res.status(404).json({ error: "Program day not found" });

    const day = await prisma.programDay.findUnique({
      where: { id: req.params.dayId },
      include: {
        week: true,
        exerciseSlots: {
          orderBy: { orderIndex: "asc" },
          include: {
            exercise: true,
            sets: { orderBy: { setNumber: "asc" }, include: { exercise: true } },
          },
        },
        activities: { orderBy: { orderIndex: "asc" }, include: { activity: true } },
      },
    });

    if (!day) return res.status(404).json({ error: "Program day not found" });

    const tmHistory = await prisma.trainingMax.findMany({
      where: { userId: user.id },
      orderBy: { effectiveDate: "asc" },
    });
    const latestTmByExercise = new Map<string, number>();
    for (const tm of tmHistory) latestTmByExercise.set(tm.exerciseId, tm.value);

    const resolvedSlots = day.exerciseSlots.map((slot) => ({
      id: slot.id,
      notes: slot.notes,
      supersetGroup: slot.supersetGroup,
      exercise: slot.exercise ? { ...slot.exercise, muscleGroups: JSON.parse(slot.exercise.muscleGroups) } : slot.exercise,
      sets: slot.sets.map((set) => {
        const tmExerciseId = set.exerciseId ?? slot.exerciseId;
        const tm = tmExerciseId ? latestTmByExercise.get(tmExerciseId) : undefined;
        const weight =
          set.percentOfTM != null && tm != null
            ? Math.round(tm * set.percentOfTM * 2) / 2 // round to nearest 0.5
            : set.fixedWeight ?? null;

        return {
          id: set.id,
          setNumber: set.setNumber,
          percentOfTM: set.percentOfTM,
          targetReps: set.targetReps,
          isAmrap: set.isAmrap,
          isWarmup: set.isWarmup,
          isDropset: set.isDropset,
          targetRpe: set.targetRpe,
          targetRir: set.targetRir,
          resolvedWeight: weight,
        };
      }),
    }));

    const resolvedActivities = day.activities.map((a) => ({
      id: a.id,
      activity: { ...a.activity, imageUrls: a.activity.imageUrls ? JSON.parse(a.activity.imageUrls) : null },
      targetDurationSec: a.targetDurationSec,
    }));

    res.json({
      dayId: day.id,
      dayNumber: day.dayNumber,
      label: day.label,
      week: { weekNumber: day.week.weekNumber, isDeload: day.week.isDeload, label: day.week.label },
      slots: resolvedSlots,
      activities: resolvedActivities,
    });
  })
);

// PATCH /api/programs/days/:dayId/superset-groups — persists a live
// workout's superset pairing back onto the routine day it was started from,
// keyed by exerciseId (not slot id, since the caller only has the resolved
// exercise ids in hand). `groups` maps exerciseId -> groupId | null; any
// exerciseId not present is left untouched. Registered before "/:id" for
// the same reason the resolved-day route above is.
programsRouter.patch(
  "/days/:dayId/superset-groups",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const ownedDay = await Owned.programDay(req.params.dayId, user.id);
    if (!ownedDay) return res.status(404).json({ error: "Program day not found" });

    const { groups } = req.body as { groups?: Record<string, string | null> };
    if (!groups || typeof groups !== "object") return res.status(400).json({ error: "groups is required" });

    const slots = await prisma.programExerciseSlot.findMany({
      where: { dayId: req.params.dayId },
      select: { id: true, exerciseId: true },
    });
    const toUpdate = slots.filter((s) => s.exerciseId && s.exerciseId in groups);

    await prisma.$transaction(
      toUpdate.map((s) => prisma.programExerciseSlot.update({ where: { id: s.id }, data: { supersetGroup: groups[s.exerciseId!] } }))
    );

    res.json({ ok: true });
  })
);

// GET /api/programs/:id — full nested structure (weeks > days > slots > sets).
// Also reachable for someone else's routine — visible if it's this viewer's
// own, or the owner is visible to them (public / accepted follow) — same
// rule GET /sessions/:id uses, so a routine tapped from someone's public
// profile or copied-from-feed source actually opens instead of 404ing.
programsRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const owner = await prisma.program.findFirst({ where: { id: req.params.id, deletedAt: null }, select: { userId: true } });
    if (!owner) return res.status(404).json({ error: "Program not found" });
    // Admin override — needed for the coaching "Create split" flow's import
    // step, which fetches a CLIENT's full program to copy into the builder
    // and otherwise has no reason to follow/be visible to every client.
    const visible = owner.userId === user.id || user.isAdmin || (await canView(user.id, owner.userId));
    if (!visible) return res.status(404).json({ error: "Program not found" });

    const program = await prisma.program.findUnique({
      where: { id: req.params.id },
      include: {
        weeks: {
          orderBy: { weekNumber: "asc" },
          include: {
            days: {
              orderBy: { dayNumber: "asc" },
              include: {
                exerciseSlots: {
                  orderBy: { orderIndex: "asc" },
                  include: {
                    exercise: true,
                    sets: { orderBy: { setNumber: "asc" } },
                  },
                },
                activities: { orderBy: { orderIndex: "asc" }, include: { activity: true } },
              },
            },
          },
        },
      },
    });

    if (!program) return res.status(404).json({ error: "Program not found" });
    res.json(parseProgramMuscleGroups(program));
  })
);
