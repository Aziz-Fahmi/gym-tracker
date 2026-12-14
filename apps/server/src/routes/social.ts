import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../lib/asyncHandler";
import { authorSelect, PostTarget, requireVisiblePost, targetWhere } from "../lib/social";

export const socialRouter = Router();

function parseTarget(raw: unknown): PostTarget | null {
  return raw === "session" || raw === "activity" ? raw : null;
}

// Fires once per like/comment aimed at someone else's post — never for your
// own, there's no reason to notify yourself. `commentText` is a snapshot so
// the notification still reads sensibly after the comment itself is deleted.
async function notify(params: { recipientId: string; actorId: string; type: "like" | "comment" | "commentReply" | "commentLike"; target: PostTarget; id: string; commentText?: string }) {
  if (params.recipientId === params.actorId) return;
  await prisma.notification.create({
    data: {
      recipientId: params.recipientId,
      actorId: params.actorId,
      type: params.type,
      ...(params.target === "session" ? { sessionId: params.id } : { activityLogId: params.id }),
      commentText: params.commentText,
    },
  });
}

// POST /api/social/like { target, id } — toggles: creates the Like if none
// exists for this user+post, deletes it otherwise. A single toggling
// endpoint (rather than separate POST/DELETE) matches how the button itself
// works — one tap, no client-side "am I currently liked" race to get wrong.
socialRouter.post(
  "/like",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const target = parseTarget(req.body?.target);
    const id = req.body?.id as string | undefined;
    if (!target || !id) return res.status(400).json({ error: "target and id are required" });

    const visible = await requireVisiblePost(target, id, user.id);
    if (!visible.ok) return res.status(visible.status).json({ error: visible.error });

    const where = target === "session" ? { userId_sessionId: { userId: user.id, sessionId: id } } : { userId_activityLogId: { userId: user.id, activityLogId: id } };
    const existing = await prisma.like.findUnique({ where: where as never });

    if (existing) {
      await prisma.like.delete({ where: { id: existing.id } });
    } else {
      await prisma.like.create({ data: { userId: user.id, ...targetWhere(target, id) } });
      await notify({ recipientId: visible.ownerId, actorId: user.id, type: "like", target, id });
    }

    const count = await prisma.like.count({ where: targetWhere(target, id) });
    res.json({ liked: !existing, count });
  })
);

// GET /api/social/likes?target=&id= — count + who (for the "Liked by X and
// others" avatar stack), capped at 20 avatars since a popular post could
// have hundreds.
socialRouter.get(
  "/likes",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const target = parseTarget(req.query.target);
    const id = req.query.id as string | undefined;
    if (!target || !id) return res.status(400).json({ error: "target and id are required" });

    const visible = await requireVisiblePost(target, id, user.id);
    if (!visible.ok) return res.status(visible.status).json({ error: visible.error });

    const [count, likers, mine] = await Promise.all([
      prisma.like.count({ where: targetWhere(target, id) }),
      prisma.like.findMany({ where: targetWhere(target, id), orderBy: { createdAt: "desc" }, take: 20, include: { user: { select: authorSelect } } }),
      prisma.like.findFirst({ where: { ...targetWhere(target, id), userId: user.id } }),
    ]);

    res.json({ count, likedByMe: !!mine, likers: likers.map((l) => l.user) });
  })
);

const commentInclude = {
  user: { select: authorSelect },
  likes: { select: { userId: true } },
  replies: {
    orderBy: { createdAt: "asc" as const },
    include: { user: { select: authorSelect }, likes: { select: { userId: true } } },
  },
};

type RawComment = { likes: { userId: string }[]; replies?: RawComment[] } & Record<string, unknown>;

function shapeComment(c: RawComment, viewerId: string): Record<string, unknown> {
  const { likes, replies, ...rest } = c;
  return {
    ...rest,
    likeCount: likes.length,
    likedByMe: likes.some((l) => l.userId === viewerId),
    ...(replies ? { replies: replies.map((r) => shapeComment(r, viewerId)) } : {}),
  };
}

// GET /api/social/comments?target=&id= — top-level comments oldest first
// (so the thread reads top-to-bottom like a conversation), each carrying its
// replies (one level deep) and like info.
socialRouter.get(
  "/comments",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const target = parseTarget(req.query.target);
    const id = req.query.id as string | undefined;
    if (!target || !id) return res.status(400).json({ error: "target and id are required" });

    const visible = await requireVisiblePost(target, id, user.id);
    if (!visible.ok) return res.status(visible.status).json({ error: visible.error });

    const comments = await prisma.comment.findMany({
      where: { ...targetWhere(target, id), parentId: null },
      orderBy: { createdAt: "asc" },
      include: commentInclude,
    });
    res.json(comments.map((c) => shapeComment(c, user.id)));
  })
);

// POST /api/social/comments { target, id, text, parentId? } — a reply to a
// reply flattens onto that reply's own parent, keeping the thread one level
// deep, and is notified to the comment being replied to (not re-notifying
// the post owner, who already got notified when the top-level comment was made).
socialRouter.post(
  "/comments",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const target = parseTarget(req.body?.target);
    const id = req.body?.id as string | undefined;
    const text = (req.body?.text as string | undefined)?.trim();
    const rawParentId = req.body?.parentId as string | undefined;
    if (!target || !id) return res.status(400).json({ error: "target and id are required" });
    if (!text) return res.status(400).json({ error: "Comment text is required" });
    if (text.length > 1000) return res.status(400).json({ error: "Comment is too long" });

    const visible = await requireVisiblePost(target, id, user.id);
    if (!visible.ok) return res.status(visible.status).json({ error: visible.error });

    let parentId: string | null = null;
    let notifyTarget = visible.ownerId;
    let notifyType: "comment" | "commentReply" = "comment";
    if (rawParentId) {
      const parent = await prisma.comment.findFirst({ where: { id: rawParentId, ...targetWhere(target, id) } });
      if (!parent) return res.status(404).json({ error: "Comment not found" });
      parentId = parent.parentId ?? parent.id;
      notifyTarget = parent.userId;
      notifyType = "commentReply";
    }

    const comment = await prisma.comment.create({
      data: { userId: user.id, text, parentId, ...targetWhere(target, id) },
      include: { user: { select: authorSelect } },
    });
    await notify({ recipientId: notifyTarget, actorId: user.id, type: notifyType, target, id, commentText: text });

    res.status(201).json({ ...comment, likeCount: 0, likedByMe: false, replies: [] });
  })
);

// POST /api/social/comments/:commentId/like — toggles a CommentLike.
socialRouter.post(
  "/comments/:commentId/like",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const comment = await prisma.comment.findUnique({ where: { id: req.params.commentId } });
    if (!comment) return res.status(404).json({ error: "Comment not found" });

    const target: PostTarget = comment.sessionId ? "session" : "activity";
    const postId = comment.sessionId ?? comment.activityLogId!;
    const visible = await requireVisiblePost(target, postId, user.id);
    if (!visible.ok) return res.status(visible.status).json({ error: visible.error });

    const existing = await prisma.commentLike.findUnique({ where: { userId_commentId: { userId: user.id, commentId: comment.id } } });
    if (existing) {
      await prisma.commentLike.delete({ where: { id: existing.id } });
    } else {
      await prisma.commentLike.create({ data: { userId: user.id, commentId: comment.id } });
      await notify({ recipientId: comment.userId, actorId: user.id, type: "commentLike", target, id: postId, commentText: comment.text });
    }

    const count = await prisma.commentLike.count({ where: { commentId: comment.id } });
    res.json({ liked: !existing, count });
  })
);

// DELETE /api/social/comments/:commentId — the comment's own author, or the
// post's owner (moderating their own post), can remove it. Cascades to its
// replies and likes via the FK's onDelete: Cascade.
socialRouter.delete(
  "/comments/:commentId",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const comment = await prisma.comment.findUnique({ where: { id: req.params.commentId } });
    if (!comment) return res.status(404).json({ error: "Comment not found" });

    const target: PostTarget = comment.sessionId ? "session" : "activity";
    const postId = comment.sessionId ?? comment.activityLogId!;
    const ownerId = await requireVisiblePost(target, postId, user.id);
    const isOwner = ownerId.ok && ownerId.ownerId === user.id;

    if (comment.userId !== user.id && !isOwner) return res.status(404).json({ error: "Comment not found" });

    await prisma.comment.delete({ where: { id: comment.id } });
    res.status(204).send();
  })
);
