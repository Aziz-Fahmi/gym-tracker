import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../lib/asyncHandler";

export const trainingMaxesRouter = Router();

// GET /api/training-maxes — latest TM per exercise, plus full history
trainingMaxesRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const history = await prisma.trainingMax.findMany({
      where: { userId: user.id },
      orderBy: { effectiveDate: "asc" },
      include: { exercise: true },
    });

    const latestByExercise = new Map<string, (typeof history)[number]>();
    for (const tm of history) latestByExercise.set(tm.exerciseId, tm);

    res.json({
      current: Array.from(latestByExercise.values()),
      history,
    });
  })
);

// POST /api/training-maxes — record a new TM value (append-only; never overwrites)
trainingMaxesRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const { exerciseId, value, note } = req.body as {
      exerciseId: string;
      value: number;
      note?: string;
    };

    if (!exerciseId || typeof value !== "number") {
      return res.status(400).json({ error: "exerciseId and numeric value are required" });
    }

    const user = req.user!;
    const tm = await prisma.trainingMax.create({
      data: { userId: user.id, exerciseId, value, note },
    });

    res.status(201).json(tm);
  })
);
