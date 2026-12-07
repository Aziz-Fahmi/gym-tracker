import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import express, { NextFunction, Request, Response } from "express";
import cors from "cors";
import rateLimit from "express-rate-limit";

// APP_ENV=development (set by launcher/dev-instance.js) loads
// .env.development instead of .env — same code, separate port/database/
// upload folder from production. Everything else about the dev instance
// (secrets, VAPID keys, etc.) is deliberately identical to keep this file
// small; only the three dev-isolation values actually differ between them.
dotenv.config({ path: path.resolve(__dirname, "..", process.env.APP_ENV === "development" ? ".env.development" : ".env") });
import compression from "compression";
import { Prisma } from "@prisma/client";
import { exercisesRouter } from "./routes/exercises";
import { trainingMaxesRouter } from "./routes/trainingMaxes";
import { programsRouter } from "./routes/programs";
import { sessionsRouter } from "./routes/sessions";
import { bodyMetricsRouter } from "./routes/bodyMetrics";
import { progressRouter } from "./routes/progress";
import { userRouter } from "./routes/user";
import { activitiesRouter } from "./routes/activities";
import { activityLogsRouter } from "./routes/activityLogs";
import { authRouter } from "./routes/auth";
import { invitesRouter } from "./routes/invites";
import { usersRouter } from "./routes/users";
import { followsRouter } from "./routes/follows";
import { trashRouter } from "./routes/trash";
import { feedRouter } from "./routes/feed";
import { socialRouter } from "./routes/social";
import { notificationsRouter } from "./routes/notifications";
import { rankRouter } from "./routes/rank";
import { adminRouter } from "./routes/admin";
import { powerSplitRouter } from "./routes/powerSplit";
import { pushRouter } from "./routes/push";
import { tipsRouter } from "./routes/tips";
import { requireAuth } from "./lib/requireAuth";
import { UPLOADS_ROOT } from "./lib/mediaStorage";

process.on("unhandledRejection", (reason) => {
  console.error("Unhandled rejection (not from a wrapped route):", reason);
});

const app = express();
app.use(cors());
// Matters a lot more than it would on a normal connection: these JSON
// responses are fetched over a phone's mobile data relayed through Tailscale,
// where every KB adds real latency — gzip shrinks the ~2MB exercise library
// response (plain-text instructions for 1300+ exercises) by 70-85%, and helps
// every other endpoint too. Base64 photo data barely compresses further
// (already-compressed JPEG bytes re-encoded as text), but it's free to try.
app.use(compression());
// Only the routes that actually accept a photo/video/profile-picture as a
// base64 data URL get the 50mb allowance — mounted first so they claim the
// body before the blanket 2mb parser below ever sees it (body-parser skips
// re-reading a request whose body was already parsed). Everything else
// (including the unauthenticated /api/auth routes) only ever needs to carry
// plain text/numbers, so a stray 50MB JSON blob there is pure attack surface
// with no legitimate use, not a real capability anyone needs.
const LARGE_JSON_LIMIT = "50mb";
for (const prefix of ["/api/sessions", "/api/body-metrics", "/api/activities", "/api/activity-logs", "/api/exercises", "/api/user"]) {
  app.use(prefix, express.json({ limit: LARGE_JSON_LIMIT }));
}
app.use(express.json({ limit: "2mb" }));

// Unprotected: a health check needs to work before login, and login/logout
// obviously can't require already being logged in. That also makes them the
// only routes an attacker can hit with no account at all — rate-limited per
// IP so a burst of fake logins (each one running a real scrypt hash check,
// see lib/auth.ts) can't be used to stall the server for everyone else, the
// way an unthrottled flood of them measurably did in testing.
const authLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many attempts. Wait a minute and try again." },
});
app.get("/api/health", (_req, res) => res.json({ ok: true }));
app.use("/api/auth", authLimiter, authRouter);

// Everything below requires a valid session — mounted after the two routes above.
app.use(requireAuth);

// Locally-cached exercise GIFs/thumbnails from `npm run setup:exercises`
// (hasaneyldrm/exercises-dataset) — served from disk, never hotlinked from
// GitHub/a CDN. Mounted after requireAuth so it inherits the same
// session-cookie gate as every other route.
app.use("/api/media/exercises", express.static(path.resolve(__dirname, "../media/exercises")));

// User-uploaded photos/videos (workout/body-metric progress pics, avatars,
// custom activity/exercise images) — moved out of the DB in Phase 4; see
// lib/mediaStorage.ts.
fs.mkdirSync(UPLOADS_ROOT, { recursive: true });
app.use("/api/media/uploads", express.static(UPLOADS_ROOT));

app.use("/api/exercises", exercisesRouter);
app.use("/api/training-maxes", trainingMaxesRouter);
app.use("/api/programs", programsRouter);
app.use("/api/sessions", sessionsRouter);
app.use("/api/body-metrics", bodyMetricsRouter);
app.use("/api/progress", progressRouter);
app.use("/api/user", userRouter);
app.use("/api/activities", activitiesRouter);
app.use("/api/activity-logs", activityLogsRouter);
app.use("/api/invites", invitesRouter);
app.use("/api/users", usersRouter);
app.use("/api/follows", followsRouter);
app.use("/api/trash", trashRouter);
app.use("/api/feed", feedRouter);
app.use("/api/social", socialRouter);
app.use("/api/notifications", notificationsRouter);
app.use("/api/rank", rankRouter);
app.use("/api/admin", adminRouter);
app.use("/api/power-split", powerSplitRouter);
app.use("/api/push", pushRouter);
app.use("/api/tips", tipsRouter);

// Central error handler — every route is wrapped in asyncHandler, so any
// thrown/rejected error (including Prisma errors) lands here instead of
// hanging the request or crashing the process on an unhandled rejection.
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error(err);

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2025") {
      return res.status(404).json({ error: "Record not found" });
    }
    if (err.code === "P2002") {
      return res.status(409).json({ error: "Conflicts with an existing record" });
    }
    if (err.code === "P2003") {
      return res.status(409).json({
        error: "This item is used by existing workouts or routines and can't be deleted",
      });
    }
  }

  const message = err instanceof Error ? err.message : "Internal server error";
  res.status(500).json({ error: message });
});

const PORT = Number(process.env.PORT ?? 4000);
app.listen(PORT, () => console.log(`Server listening on http://localhost:${PORT}`));
