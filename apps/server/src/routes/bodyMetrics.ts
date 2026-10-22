import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../lib/asyncHandler";
import { Owned } from "../lib/ownership";
import { persistDataUrl } from "../lib/mediaStorage";

export const bodyMetricsRouter = Router();

// GET /api/body-metrics
bodyMetricsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const logs = await prisma.bodyMetricLog.findMany({
      where: { userId: user.id },
      orderBy: { date: "asc" },
    });

    res.json(
      logs.map((l) => ({
        ...l,
        measurements: l.measurements ? JSON.parse(l.measurements) : null,
      }))
    );
  })
);

// POST /api/body-metrics
bodyMetricsRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const { id, date, weight, bodyFatPct, measurements, imageUrl } = req.body as {
      // Client-supplied id — see sessions.ts's POST / for why (offline-queued
      // writes generate their own id so a replayed request upserts instead of
      // duplicating).
      id?: string;
      date?: string;
      weight?: number;
      bodyFatPct?: number;
      measurements?: Record<string, number>;
      imageUrl?: string | null;
    };

    const user = req.user!;
    const data = {
      userId: user.id,
      date: date ? new Date(date) : undefined,
      weight: weight ?? null,
      bodyFatPct: bodyFatPct ?? null,
      measurements: measurements ? JSON.stringify(measurements) : null,
      imageUrl: (await persistDataUrl(user.id, imageUrl)) ?? null,
    };
    let log;
    if (id) {
      const existing = await Owned.bodyMetric(id, user.id);
      const existingAny = existing ?? (await prisma.bodyMetricLog.findUnique({ where: { id } }));
      if (existingAny && !existing) {
        return res.status(409).json({ error: "Id already in use" });
      }
      log = existing
        ? await prisma.bodyMetricLog.update({ where: { id }, data: {} })
        : await prisma.bodyMetricLog.create({ data: { id, ...data } });
    } else {
      log = await prisma.bodyMetricLog.create({ data });
    }

    res.status(201).json({
      ...log,
      measurements: measurements ?? null,
    });
  })
);

// PATCH /api/body-metrics/:id
bodyMetricsRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const { date, weight, bodyFatPct, measurements, imageUrl } = req.body as {
      date?: string;
      weight?: number | null;
      bodyFatPct?: number | null;
      measurements?: Record<string, number> | null;
      imageUrl?: string | null;
    };

    const user = req.user!;
    const owned = await Owned.bodyMetric(req.params.id, user.id);
    if (!owned) return res.status(404).json({ error: "Body metric log not found" });

    const log = await prisma.bodyMetricLog.update({
      where: { id: req.params.id },
      data: {
        date: date ? new Date(date) : undefined,
        weight,
        bodyFatPct,
        measurements:
          measurements === undefined ? undefined : measurements ? JSON.stringify(measurements) : null,
        imageUrl: await persistDataUrl(user.id, imageUrl),
      },
    });

    res.json({
      ...log,
      measurements: log.measurements ? JSON.parse(log.measurements) : null,
    });
  })
);

// DELETE /api/body-metrics/:id
bodyMetricsRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const owned = await Owned.bodyMetric(req.params.id, user.id);
    if (!owned) return res.status(404).json({ error: "Body metric log not found" });

    await prisma.bodyMetricLog.delete({ where: { id: req.params.id } });
    res.status(204).send();
  })
);
