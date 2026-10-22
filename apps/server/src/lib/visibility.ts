// Central "can this viewer see this user's stuff" check — every public-facing
// read (profile, sessions, feed) goes through this instead of re-deriving the
// same rule inline. True if viewing your own data, the target is public, or
// an accepted follow exists from viewer -> target.
import { prisma } from "./prisma";

export async function canView(viewerId: string, targetUserId: string): Promise<boolean> {
  if (viewerId === targetUserId) return true;
  if (await isBlockedEitherWay(viewerId, targetUserId)) return false;

  const target = await prisma.user.findUnique({ where: { id: targetUserId }, select: { visibility: true } });
  if (!target) return false;
  if (target.visibility === "public") return true;

  const follow = await prisma.follow.findUnique({
    where: { followerId_followingId: { followerId: viewerId, followingId: targetUserId } },
  });
  return follow?.status === "accepted";
}

// A full mutual block — doesn't matter who blocked whom, neither side can
// see the other once either direction exists. Callers that list/search
// users (not just single-profile reads) should also filter with this so a
// blocked account doesn't show up to be viewed in the first place.
export async function isBlockedEitherWay(userId: string, otherUserId: string): Promise<boolean> {
  const block = await prisma.block.findFirst({
    where: {
      OR: [
        { blockerId: userId, blockedId: otherUserId },
        { blockerId: otherUserId, blockedId: userId },
      ],
    },
    select: { id: true },
  });
  return block !== null;
}
