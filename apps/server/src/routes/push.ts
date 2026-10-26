import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../lib/asyncHandler";
import { scheduleRestEndPush, cancelRestEndPush } from "../lib/webPush";

export const pushRouter = Router();

// GET /api/push/vapid-public-key — the client needs this to call
// pushManager.subscribe({ applicationServerKey: ... }).
pushRouter.get(
  "/vapid-public-key",
  asyncHandler(async (_req, res) => {
    res.json({ publicKey: process.env.VAPID_PUBLIC_KEY ?? null });
  })
);

// POST /api/push/subscribe — upsert this device's push subscription against
// the logged-in user. `endpoint` is globally unique per browser
// installation, so it's the natural key (a user re-subscribing after
// clearing permission gets a new endpoint, not a conflict).
pushRouter.post(
  "/subscribe",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const { endpoint, keys } = req.body as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
    if (!endpoint || !keys?.p256dh || !keys?.auth) {
      res.status(400).json({ error: "endpoint and keys.p256dh/keys.auth are required" });
      return;
    }
    await prisma.pushSubscription.upsert({
      where: { endpoint },
      create: { userId: user.id, endpoint, p256dh: keys.p256dh, auth: keys.auth },
      // A subscription can only ever belong to one browser installation, but
      // re-running subscribe (e.g. after a permission re-grant) should still
      // re-point it at whichever user is logged in now rather than erroring.
      update: { userId: user.id, p256dh: keys.p256dh, auth: keys.auth },
    });
    res.status(204).end();
  })
);

// POST /api/push/schedule-rest-end — (re)schedules a one-shot push for when
// a rest timer ends. `key` scopes it (the client uses the rest timer's
// owner entry id) so starting a new rest / adjusting ±15 / changing the
// duration can just call this again — the lib clears whatever was pending
// for that key first.
pushRouter.post(
  "/schedule-rest-end",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const { key, delaySeconds, exerciseName } = req.body as { key?: string; delaySeconds?: number; exerciseName?: string | null };
    if (!key || typeof delaySeconds !== "number") {
      res.status(400).json({ error: "key and delaySeconds are required" });
      return;
    }
    scheduleRestEndPush(user.id, key, delaySeconds * 1000, {
      title: "Rest's over",
      body: exerciseName ? `Back to ${exerciseName}` : "Time for your next set",
    });
    res.status(204).end();
  })
);

// POST /api/push/cancel-rest-end — call on skip, or when the rest-owning
// exercise/workout no longer needs the alert (finished, discarded).
pushRouter.post(
  "/cancel-rest-end",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const { key } = req.body as { key?: string };
    if (!key) {
      res.status(400).json({ error: "key is required" });
      return;
    }
    cancelRestEndPush(user.id, key);
    res.status(204).end();
  })
);
