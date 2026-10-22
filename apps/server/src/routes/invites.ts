import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../lib/asyncHandler";
import { generateInviteCode } from "../lib/auth";

export const invitesRouter = Router();

// Every handler here additionally requires isAdmin — invite-only signup
// means only someone you've already made an admin can mint new codes.
invitesRouter.use((req, res, next) => {
  if (!req.user?.isAdmin) return res.status(403).json({ error: "Admin only" });
  next();
});

// GET /api/invites — every invite you've created, used or not.
invitesRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const invites = await prisma.invite.findMany({
      where: { createdById: req.user!.id },
      orderBy: { id: "desc" },
      include: { usedBy: { select: { id: true, email: true, handle: true } } },
    });
    res.json(invites);
  })
);

// POST /api/invites — { note?, expiresInDays? } -> mints one unused code.
invitesRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const { note, expiresInDays } = req.body as { note?: string; expiresInDays?: number };
    const invite = await prisma.invite.create({
      data: {
        code: generateInviteCode(),
        createdById: req.user!.id,
        note: note || null,
        expiresAt: expiresInDays ? new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000) : null,
      },
    });
    res.status(201).json(invite);
  })
);

// DELETE /api/invites/:id — revoke an unused code.
invitesRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const result = await prisma.invite.deleteMany({
      where: { id: req.params.id, createdById: req.user!.id, usedById: null },
    });
    if (result.count === 0) return res.status(404).json({ error: "Invite not found or already used" });
    res.status(204).send();
  })
);
