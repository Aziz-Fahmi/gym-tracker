import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../lib/asyncHandler";

export const followsRouter = Router();

// Which of these users am I (userId) already following (pending or
// accepted — either means "no need to show a Follow back button")? Used by
// both routes below so the notifications screen can offer a one-tap follow
// back without the viewer having to open each person's profile first.
async function followingBackIds(userId: string, otherIds: string[]): Promise<Set<string>> {
  if (otherIds.length === 0) return new Set();
  const rows = await prisma.follow.findMany({
    where: { followerId: userId, followingId: { in: otherIds } },
    select: { followingId: true },
  });
  return new Set(rows.map((r) => r.followingId));
}

// GET /api/follows/requests — pending incoming follow requests (private
// account owner reviewing who wants in).
followsRouter.get(
  "/requests",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const requests = await prisma.follow.findMany({
      where: { followingId: user.id, status: "pending" },
      orderBy: { createdAt: "desc" },
      include: { follower: { select: { id: true, handle: true, name: true, pictureUrl: true } } },
    });
    const followingBack = await followingBackIds(user.id, requests.map((r) => r.followerId));
    res.json(requests.map((r) => ({ ...r, isFollowingBack: followingBack.has(r.followerId) })));
  })
);

// GET /api/follows/followers — everyone currently following this user
// (accepted only) — used for the "X started following you" in-app
// notification, which a pending-request badge alone doesn't cover (a public
// account's followers are auto-accepted, so they'd otherwise be invisible).
followsRouter.get(
  "/followers",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const followers = await prisma.follow.findMany({
      where: { followingId: user.id, status: "accepted" },
      orderBy: { createdAt: "desc" },
      include: { follower: { select: { id: true, handle: true, name: true, pictureUrl: true } } },
    });
    const followingBack = await followingBackIds(user.id, followers.map((f) => f.followerId));
    res.json(followers.map((f) => ({ ...f, isFollowingBack: followingBack.has(f.followerId) })));
  })
);

// POST /api/follows/requests/:id/accept
followsRouter.post(
  "/requests/:id/accept",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const request = await prisma.follow.findFirst({ where: { id: req.params.id, followingId: user.id, status: "pending" } });
    if (!request) return res.status(404).json({ error: "Follow request not found" });

    const updated = await prisma.follow.update({ where: { id: request.id }, data: { status: "accepted" } });
    res.json(updated);
  })
);

// POST /api/follows/requests/:id/reject
followsRouter.post(
  "/requests/:id/reject",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const request = await prisma.follow.findFirst({ where: { id: req.params.id, followingId: user.id, status: "pending" } });
    if (!request) return res.status(404).json({ error: "Follow request not found" });

    await prisma.follow.delete({ where: { id: request.id } });
    res.status(204).send();
  })
);

// DELETE /api/follows/followers/:followerId — remove someone who currently
// follows you (an accepted follow), revoking their access immediately.
followsRouter.delete(
  "/followers/:followerId",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const follow = await prisma.follow.findFirst({
      where: { followerId: req.params.followerId, followingId: user.id },
    });
    if (!follow) return res.status(404).json({ error: "Not a follower" });

    await prisma.follow.delete({ where: { id: follow.id } });
    res.status(204).send();
  })
);
