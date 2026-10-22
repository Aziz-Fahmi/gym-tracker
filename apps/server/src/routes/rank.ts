import { Router } from "express";
import { asyncHandler } from "../lib/asyncHandler";
import { getRankSnapshot } from "../lib/rank";

export const rankRouter = Router();

// GET /api/rank — XP/level + per-main-lift strength tier, for the Profile
// page's rank card. See lib/rank.ts for the level curve and tier tables.
rankRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const snapshot = await getRankSnapshot(req.user!.id);
    res.json(snapshot);
  })
);
