import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../lib/asyncHandler";
import {
  createSessionToken,
  hashPassword,
  IMPERSONATOR_COOKIE_NAME,
  readCookie,
  resolveSessionUserId,
  SESSION_COOKIE_NAME,
  verifyPassword,
} from "../lib/auth";

export const authRouter = Router();

function setSessionCookie(res: import("express").Response, userId: string) {
  res.cookie(SESSION_COOKIE_NAME, createSessionToken(userId), {
    httpOnly: true,
    sameSite: "lax",
    // Always https — Tailscale's own cert locally, a real public cert via Funnel.
    secure: true,
    maxAge: 30 * 24 * 60 * 60 * 1000,
  });
}

// GET /api/auth/me — lets the frontend check "am I logged in, and as whom?" on load.
authRouter.get(
  "/me",
  asyncHandler(async (req, res) => {
    const token = readCookie(req.headers.cookie, SESSION_COOKIE_NAME);
    const userId = resolveSessionUserId(token);
    if (!userId) return res.json({ authenticated: false });

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) return res.json({ authenticated: false });

    // Present (and still valid) only while an admin is actively viewing the
    // app as this account — lets the client show a "Viewing as X — Return
    // to admin" banner instead of the admin silently losing their own
    // session with no way back short of logging in again.
    const impersonatorToken = readCookie(req.headers.cookie, IMPERSONATOR_COOKIE_NAME);
    const impersonatorId = impersonatorToken ? resolveSessionUserId(impersonatorToken) : null;
    const impersonatorUser = impersonatorId ? await prisma.user.findUnique({ where: { id: impersonatorId } }) : null;

    res.json({
      authenticated: true,
      user: { id: user.id, email: user.email, handle: user.handle, name: user.name, isAdmin: user.isAdmin },
      impersonatedBy: impersonatorUser ? { name: impersonatorUser.name, handle: impersonatorUser.handle, email: impersonatorUser.email } : null,
    });
  })
);

// POST /api/auth/signup — { email, password, inviteCode } -> creates the
// account (burning the invite) and logs in immediately. `handle` is left
// null here on purpose: the username/name/birthday profile step (age is
// derived from birthday, never collected directly) happens on the client's
// dedicated Onboarding screen (PATCH /api/users/me) the first time this
// account opens the app, not during signup itself.
authRouter.post(
  "/signup",
  asyncHandler(async (req, res) => {
    const { email, password, inviteCode, timezone } = req.body as {
      email?: string;
      password?: string;
      inviteCode?: string;
      timezone?: string;
    };

    if (!email || !password || !inviteCode) {
      return res.status(400).json({ error: "Email, password, and an invite code are all required" });
    }
    if (password.length < 8) {
      return res.status(400).json({ error: "Password must be at least 8 characters" });
    }

    const invite = await prisma.invite.findUnique({ where: { code: inviteCode.trim() } });
    if (!invite || invite.usedById || (invite.expiresAt && invite.expiresAt < new Date())) {
      return res.status(400).json({ error: "Invite code is invalid, already used, or expired" });
    }

    // No self-service password reset exists (no email-sending service is
    // configured) — pointing at an admin reset is the real available option,
    // not a dead end. The exact wording is matched verbatim by Login.tsx to
    // show a "Log in instead" action, since the generic `request()` helper
    // only ever surfaces `error.message`, not a separate structured code.
    const existingEmail = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
    if (existingEmail) {
      return res
        .status(409)
        .json({ error: "An account with that email already exists. Log in instead, or ask an admin to reset your password." });
    }

    const user = await prisma.user.create({
      data: {
        email: email.trim().toLowerCase(),
        passwordHash: hashPassword(password),
        timezone: timezone || null,
        unit: "kg",
      },
    });
    await prisma.invite.update({ where: { id: invite.id }, data: { usedById: user.id, usedAt: new Date() } });

    setSessionCookie(res, user.id);
    res.json({ authenticated: true, user: { id: user.id, email: user.email, handle: user.handle, name: user.name, isAdmin: user.isAdmin } });
  })
);

// POST /api/auth/login — { email, password } -> sets a signed session cookie.
authRouter.post(
  "/login",
  asyncHandler(async (req, res) => {
    const { email, password } = req.body as { email?: string; password?: string };
    if (!email || !password) {
      return res.status(401).json({ error: "Wrong email or password" });
    }

    const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
    if (!user || !user.passwordHash || !verifyPassword(password, user.passwordHash)) {
      return res.status(401).json({ error: "Wrong email or password" });
    }

    setSessionCookie(res, user.id);
    res.json({ authenticated: true, user: { id: user.id, email: user.email, handle: user.handle, name: user.name, isAdmin: user.isAdmin } });
  })
);

// POST /api/auth/logout
authRouter.post(
  "/logout",
  asyncHandler(async (_req, res) => {
    res.clearCookie(SESSION_COOKIE_NAME);
    res.clearCookie(IMPERSONATOR_COOKIE_NAME);
    res.json({ authenticated: false });
  })
);

// POST /api/auth/return-to-admin — the other half of admin.ts's
// /users/:id/impersonate: swaps the main session cookie back to whoever's
// token is sitting in the impersonator cookie (still the admin's own,
// untouched session the whole time) and clears it. Not admin-gated on
// purpose — the caller's *current* session is the impersonated account at
// this point, not the admin's; the impersonator cookie itself is what's
// actually being trusted here.
authRouter.post(
  "/return-to-admin",
  asyncHandler(async (req, res) => {
    const impersonatorToken = readCookie(req.headers.cookie, IMPERSONATOR_COOKIE_NAME);
    const adminId = impersonatorToken ? resolveSessionUserId(impersonatorToken) : null;
    if (!adminId || !impersonatorToken) {
      return res.status(400).json({ error: "Not currently viewing as another user" });
    }
    const admin = await prisma.user.findUnique({ where: { id: adminId } });
    if (!admin || !admin.isAdmin) {
      return res.status(400).json({ error: "Admin session is no longer valid" });
    }
    res.cookie(SESSION_COOKIE_NAME, impersonatorToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: true,
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });
    res.clearCookie(IMPERSONATOR_COOKIE_NAME);
    res.json({ authenticated: true, user: { id: admin.id, email: admin.email, handle: admin.handle, name: admin.name, isAdmin: admin.isAdmin } });
  })
);
