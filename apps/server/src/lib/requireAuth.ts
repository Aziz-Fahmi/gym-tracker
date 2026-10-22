import { prisma } from "./prisma";
import { readCookie, resolveSessionUserId, SESSION_COOKIE_NAME } from "./auth";
import { asyncHandler } from "./asyncHandler";

// Gates every route mounted after this in index.ts (everything except
// /api/health and /api/auth/*) behind a valid session cookie, and attaches
// the resolved user as req.user for every route to use directly instead of
// each one re-deriving "who is this" itself. Wrapped in asyncHandler since
// this now does a DB lookup — Express 4 doesn't catch rejections from a bare
// async middleware any more than it does from a route handler.
export const requireAuth = asyncHandler(async (req, res, next) => {
  const token = readCookie(req.headers.cookie, SESSION_COOKIE_NAME);
  const userId = resolveSessionUserId(token);
  if (!userId) {
    res.status(401).json({ error: "Not logged in" });
    return;
  }

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) {
    res.status(401).json({ error: "Not logged in" });
    return;
  }

  req.user = user;
  next();
});
