// Shared helpers for likes/comments/notifications on feed posts — a "post"
// is either a WorkoutSession or a standalone ActivityLog, picked via the
// `target` query/body param every routes/social.ts endpoint takes.
import { prisma } from "./prisma";
import { canView } from "./visibility";

export type PostTarget = "session" | "activity";

// Resolves a target id to its owning userId, scoped the same way the feed
// itself is (not soft-deleted) — null means "doesn't exist," distinct from
// "exists but not visible," which callers check separately via canView.
export async function getPostOwner(target: PostTarget, id: string): Promise<string | null> {
  if (target === "session") {
    const session = await prisma.workoutSession.findFirst({ where: { id, deletedAt: null }, select: { userId: true } });
    return session?.userId ?? null;
  }
  const log = await prisma.activityLog.findFirst({ where: { id, deletedAt: null }, select: { userId: true } });
  return log?.userId ?? null;
}

// Every social.ts route starts with this: 404 if the post doesn't exist,
// 404 (not 403 — don't leak existence) if the viewer can't see its owner's
// content. Returns the owner id on success so callers don't have to look it
// up a second time (e.g. to skip self-notifications).
export async function requireVisiblePost(
  target: PostTarget,
  id: string,
  viewerId: string
): Promise<{ ok: true; ownerId: string } | { ok: false; status: number; error: string }> {
  const ownerId = await getPostOwner(target, id);
  if (!ownerId) return { ok: false, status: 404, error: "Not found" };
  const visible = ownerId === viewerId || (await canView(viewerId, ownerId));
  if (!visible) return { ok: false, status: 404, error: "Not found" };
  return { ok: true, ownerId };
}

export function targetWhere(target: PostTarget, id: string) {
  return target === "session" ? { sessionId: id } : { activityLogId: id };
}

export const authorSelect = { id: true, handle: true, name: true, pictureUrl: true } as const;

// Batched like/comment counts + "did I like this" for a list of posts of one
// target type — used by GET /api/feed so rendering 60 feed cards doesn't
// fire 180 individual count queries.
export interface PreviewComment {
  id: string;
  text: string;
  user: { id: string; handle: string | null; name: string | null; pictureUrl: string | null };
}

export async function batchSocialCounts(target: PostTarget, ids: string[], viewerId: string) {
  const out = new Map<string, { likeCount: number; commentCount: number; likedByMe: boolean; previewComment: PreviewComment | null }>();
  if (ids.length === 0) return out;

  if (target === "session") {
    const [likeGroups, commentGroups, myLikes, firstComments] = await Promise.all([
      prisma.like.groupBy({ by: ["sessionId"], where: { sessionId: { in: ids } }, _count: { id: true } }),
      prisma.comment.groupBy({ by: ["sessionId"], where: { sessionId: { in: ids } }, _count: { id: true } }),
      prisma.like.findMany({ where: { sessionId: { in: ids }, userId: viewerId }, select: { sessionId: true } }),
      prisma.comment.findMany({ where: { sessionId: { in: ids } }, orderBy: { createdAt: "asc" }, select: { id: true, text: true, sessionId: true, user: { select: authorSelect } } }),
    ]);
    const likeCountById = new Map(likeGroups.map((g) => [g.sessionId as string, g._count.id]));
    const commentCountById = new Map(commentGroups.map((g) => [g.sessionId as string, g._count.id]));
    const likedSet = new Set(myLikes.map((l) => l.sessionId as string));
    const previewById = new Map<string, PreviewComment>();
    for (const c of firstComments) {
      const id = c.sessionId as string;
      if (!previewById.has(id)) previewById.set(id, { id: c.id, text: c.text, user: c.user });
    }
    for (const id of ids)
      out.set(id, {
        likeCount: likeCountById.get(id) ?? 0,
        commentCount: commentCountById.get(id) ?? 0,
        likedByMe: likedSet.has(id),
        previewComment: previewById.get(id) ?? null,
      });
  } else {
    const [likeGroups, commentGroups, myLikes, firstComments] = await Promise.all([
      prisma.like.groupBy({ by: ["activityLogId"], where: { activityLogId: { in: ids } }, _count: { id: true } }),
      prisma.comment.groupBy({ by: ["activityLogId"], where: { activityLogId: { in: ids } }, _count: { id: true } }),
      prisma.like.findMany({ where: { activityLogId: { in: ids }, userId: viewerId }, select: { activityLogId: true } }),
      prisma.comment.findMany({ where: { activityLogId: { in: ids } }, orderBy: { createdAt: "asc" }, select: { id: true, text: true, activityLogId: true, user: { select: authorSelect } } }),
    ]);
    const likeCountById = new Map(likeGroups.map((g) => [g.activityLogId as string, g._count.id]));
    const commentCountById = new Map(commentGroups.map((g) => [g.activityLogId as string, g._count.id]));
    const likedSet = new Set(myLikes.map((l) => l.activityLogId as string));
    const previewById = new Map<string, PreviewComment>();
    for (const c of firstComments) {
      const id = c.activityLogId as string;
      if (!previewById.has(id)) previewById.set(id, { id: c.id, text: c.text, user: c.user });
    }
    for (const id of ids)
      out.set(id, {
        likeCount: likeCountById.get(id) ?? 0,
        commentCount: commentCountById.get(id) ?? 0,
        likedByMe: likedSet.has(id),
        previewComment: previewById.get(id) ?? null,
      });
  }
  return out;
}
