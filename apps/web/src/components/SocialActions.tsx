import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ThumbsUp, ChatCircle, Trash, Heart, X } from "@phosphor-icons/react";
import { CommentAuthor, CommentDto, deleteComment, getComments, PostTarget, postComment, toggleCommentLike, toggleLike } from "../api";
import { useConfirm } from "./ConfirmDialog";
import { resizeTextarea } from "../pages/ActiveSession";
import { COMMENT_MAX_LENGTH, isAtCharLimit } from "../lib/inputLimits";
import { InlineFieldWarning } from "./Toast";

function timeAgo(iso: string): string {
  const sec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (sec < 60) return "now";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day}d`;
  return `${Math.floor(day / 7)}w`;
}

function Avatar({ user, size = 28 }: { user: CommentAuthor; size?: number }) {
  const initial = (user.name || user.handle || "?")[0]?.toUpperCase();
  return user.pictureUrl ? (
    <img src={user.pictureUrl} alt="" style={{ width: size, height: size }} className="rounded-full object-cover shrink-0" />
  ) : (
    <span
      style={{ width: size, height: size, background: "var(--neon)", color: "#0a0a0a" }}
      className="rounded-full flex items-center justify-center font-bold text-xs shrink-0"
    >
      {initial}
    </span>
  );
}

// The compact like/comment row shown on both the feed card and the workout/
// activity detail page — a thumbs-up toggle and a comment bubble that opens
// the full thread below (CommentsSheet). Counts/liked state are owned by the
// caller (feed row or detail page) since both need to react to the result
// (e.g. updating a card mid-scroll without refetching the whole feed).
export function SocialBar({
  target,
  id,
  likeCount,
  commentCount,
  likedByMe,
  onLikeChange,
  onOpenComments,
}: {
  target: PostTarget;
  id: string;
  likeCount: number;
  commentCount: number;
  likedByMe: boolean;
  onLikeChange: (liked: boolean, count: number) => void;
  onOpenComments: () => void;
}) {
  const [busy, setBusy] = useState(false);

  async function handleLike(e: React.MouseEvent) {
    e.stopPropagation();
    if (busy) return;
    setBusy(true);
    const optimisticLiked = !likedByMe;
    const optimisticCount = likedByMe ? Math.max(0, likeCount - 1) : likeCount + 1;
    onLikeChange(optimisticLiked, optimisticCount);
    try {
      const res = await toggleLike(target, id);
      onLikeChange(res.liked, res.count);
    } catch {
      onLikeChange(likedByMe, likeCount);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-4">
      <button onClick={handleLike} className="flex items-center gap-1.5 text-sm font-medium" style={{ color: likedByMe ? "var(--color-accent)" : "var(--color-neutral-300)" }}>
        <ThumbsUp size={17} weight={likedByMe ? "fill" : "regular"} />
        {likeCount > 0 ? likeCount : ""}
      </button>
      <button
        onClick={(e) => {
          e.stopPropagation();
          onOpenComments();
        }}
        className="flex items-center gap-1.5 text-sm font-medium"
        style={{ color: "var(--color-neutral-300)" }}
      >
        <ChatCircle size={17} />
        {commentCount > 0 ? commentCount : ""}
      </button>
    </div>
  );
}

// One comment or reply row — Reply + heart-like actions under the text,
// shared between top-level comments and their (one level of) replies.
function CommentRow({
  c,
  selfId,
  isOwner,
  onReply,
  onDelete,
  onToggleLike,
}: {
  c: CommentDto;
  selfId: string | null;
  isOwner: boolean;
  onReply: () => void;
  onDelete: () => void;
  onToggleLike: () => void;
}) {
  return (
    <div className="flex items-start gap-2.5">
      <Avatar user={c.user} size={32} />
      <div className="flex-1 min-w-0">
        <div className="flex items-baseline gap-1.5 flex-wrap">
          <span className="text-sm font-semibold">{c.user.name || (c.user.handle ? `@${c.user.handle}` : "User")}</span>
          <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
            {timeAgo(c.createdAt)}
          </span>
        </div>
        <p className="text-sm leading-snug break-words">{c.text}</p>
        <div className="flex items-center gap-3 mt-1">
          <button onClick={onReply} className="text-xs font-semibold" style={{ color: "var(--color-neutral-500)" }}>
            Reply
          </button>
          {c.likeCount > 0 && (
            <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
              {c.likeCount} like{c.likeCount === 1 ? "" : "s"}
            </span>
          )}
        </div>
      </div>
      <button
        onClick={onToggleLike}
        aria-label="Like comment"
        className="shrink-0 w-7 h-7 rounded-full flex items-center justify-center"
        style={{ color: c.likedByMe ? "var(--color-accent)" : "var(--color-neutral-500)" }}
      >
        <Heart size={15} weight={c.likedByMe ? "fill" : "regular"} />
      </button>
      {(c.userId === selfId || isOwner) && (
        <button onClick={onDelete} aria-label="Delete comment" className="shrink-0 w-7 h-7 rounded-full flex items-center justify-center" style={{ color: "var(--color-neutral-500)" }}>
          <Trash size={13} />
        </button>
      )}
    </div>
  );
}

// Bottom sheet with the full comment thread + composer — reachable from the
// feed card's comment icon or the detail page. Portaled to document.body so
// it always covers the true viewport instead of being clipped/positioned by
// an ancestor's overflow-hidden/transform (e.g. FeedCardShell's rounded card).
export function CommentsSheet({
  target,
  id,
  selfId,
  isOwner,
  onClose,
  onCommentCountChange,
  onFirstComment,
}: {
  target: PostTarget;
  id: string;
  selfId: string | null;
  isOwner: boolean;
  onClose: () => void;
  onCommentCountChange: (count: number) => void;
  // Fires once, the moment a post goes from zero comments to one — lets the
  // feed card's own preview line (outside this sheet) pick up the new first
  // comment without a refetch.
  onFirstComment?: (comment: CommentDto) => void;
}) {
  const { confirm, dialog } = useConfirm();
  const [comments, setComments] = useState<CommentDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState("");
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [commentWarning, setCommentWarning] = useState(false);
  // The top-level comment id the next post nests under, plus whose name to
  // show in the "Replying to" header (a reply-to-a-reply still nests under
  // the same top-level id — flattened to one level deep).
  const [replyingTo, setReplyingTo] = useState<{ topId: string; name: string } | null>(null);

  function totalCount(list: CommentDto[]) {
    return list.reduce((n, c) => n + 1 + (c.replies?.length ?? 0), 0);
  }

  useEffect(() => {
    document.body.style.overflow = "hidden";
    getComments(target, id)
      .then(setComments)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
    return () => {
      document.body.style.overflow = "";
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, id]);

  function startReply(topId: string, authorName: string, mention?: string) {
    setReplyingTo({ topId, name: authorName });
    setText(mention ? `@${mention} ` : "");
  }

  async function handlePost() {
    const trimmed = text.trim();
    if (!trimmed || posting) return;
    setPosting(true);
    setError(null);
    try {
      const comment = await postComment(target, id, trimmed, replyingTo?.topId);
      setComments((prev) => {
        let next: CommentDto[];
        if (replyingTo) {
          next = prev.map((c) => (c.id === replyingTo.topId ? { ...c, replies: [...(c.replies ?? []), comment] } : c));
        } else {
          if (prev.length === 0) onFirstComment?.(comment);
          next = [...prev, comment];
        }
        onCommentCountChange(totalCount(next));
        return next;
      });
      setText("");
      setReplyingTo(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPosting(false);
    }
  }

  async function handleDelete(commentId: string, topId?: string) {
    const ok = await confirm("Delete this comment?");
    if (!ok) return;
    try {
      await deleteComment(commentId);
      setComments((prev) => {
        let next: CommentDto[];
        if (topId) {
          next = prev.map((c) => (c.id === topId ? { ...c, replies: (c.replies ?? []).filter((r) => r.id !== commentId) } : c));
        } else {
          next = prev.filter((c) => c.id !== commentId);
        }
        onCommentCountChange(totalCount(next));
        return next;
      });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function handleToggleCommentLike(commentId: string, topId?: string) {
    setComments((prev) => {
      const flip = (c: CommentDto): CommentDto =>
        c.id === commentId ? { ...c, likedByMe: !c.likedByMe, likeCount: c.likedByMe ? Math.max(0, c.likeCount - 1) : c.likeCount + 1 } : c;
      if (topId) return prev.map((c) => (c.id === topId ? { ...c, replies: (c.replies ?? []).map(flip) } : c));
      return prev.map(flip);
    });
    try {
      const res = await toggleCommentLike(commentId);
      setComments((prev) => {
        const apply = (c: CommentDto): CommentDto => (c.id === commentId ? { ...c, likedByMe: res.liked, likeCount: res.count } : c);
        if (topId) return prev.map((c) => (c.id === topId ? { ...c, replies: (c.replies ?? []).map(apply) } : c));
        return prev.map(apply);
      });
    } catch {
      // best-effort — a transient failure just leaves the optimistic state, next fetch reconciles it
    }
  }

  const body = (
    <>
      <div className="flex-1 overflow-y-auto px-4 py-2 flex flex-col gap-3">
        {loading ? (
          <p className="text-sm text-center py-6" style={{ color: "var(--color-neutral-500)" }}>
            Loading…
          </p>
        ) : comments.length === 0 ? (
          <div className="flex flex-col items-center gap-1 text-center py-10">
            <span className="text-base font-semibold">No comments yet</span>
            <span className="text-sm" style={{ color: "var(--color-neutral-500)" }}>
              Start the conversation.
            </span>
          </div>
        ) : (
          comments.map((c) => (
            <div key={c.id} className="flex flex-col gap-2.5">
              <CommentRow
                c={c}
                selfId={selfId}
                isOwner={isOwner}
                onReply={() => startReply(c.id, c.user.name || c.user.handle || "User")}
                onDelete={() => handleDelete(c.id)}
                onToggleLike={() => handleToggleCommentLike(c.id)}
              />
              {(c.replies ?? []).map((r) => (
                <div key={r.id} className="ml-9">
                  <CommentRow
                    c={r}
                    selfId={selfId}
                    isOwner={isOwner}
                    onReply={() => startReply(c.id, r.user.name || r.user.handle || "User", r.user.handle || r.user.name || undefined)}
                    onDelete={() => handleDelete(r.id, c.id)}
                    onToggleLike={() => handleToggleCommentLike(r.id, c.id)}
                  />
                </div>
              ))}
            </div>
          ))
        )}
        {error && (
          <p className="text-xs" style={{ color: "var(--danger)" }}>
            {error}
          </p>
        )}
      </div>
      {replyingTo && (
        <div className="flex items-center justify-between px-4 py-1.5 shrink-0 text-xs" style={{ background: "var(--color-neutral-900)", color: "var(--color-neutral-400)" }}>
          <span>
            Replying to <span className="font-semibold">{replyingTo.name}</span>
          </span>
          <button
            onClick={() => {
              setReplyingTo(null);
              setText("");
            }}
            aria-label="Cancel reply"
            className="w-5 h-5 rounded-full flex items-center justify-center"
          >
            <X size={12} />
          </button>
        </div>
      )}
      <div
        className="flex items-center gap-2 p-3 shrink-0"
        style={{ borderTop: "1px solid var(--color-neutral-800)", paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}
      >
        {/* The rounded/overflow-hidden clip lives on an INNER wrapper, not
            this outer one — InlineFieldWarning is absolutely positioned
            above the field, and a clipping ancestor would crop it off
            entirely since it renders outside that ancestor's own bounds. */}
        <div className="relative flex-1 min-w-0">
          <div className="rounded-[20px] overflow-hidden" style={{ background: "var(--color-neutral-900)" }}>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                // Plain Enter posts (matches the old single-line input's
                // behavior); Shift+Enter inserts a real newline for a longer
                // comment instead of submitting early.
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handlePost();
                  return;
                }
                if (isAtCharLimit(text.length, COMMENT_MAX_LENGTH, e)) setCommentWarning(true);
              }}
              onInput={(e) => resizeTextarea(e.currentTarget)}
              ref={resizeTextarea}
              rows={1}
              maxLength={COMMENT_MAX_LENGTH}
              placeholder="Add a comment…"
              className="gt-plain-textarea w-full px-3.5 py-2.5 text-sm outline-none resize-none block"
              style={{ background: "transparent", color: "var(--color-text)", maxHeight: 88, overflowY: "auto", boxSizing: "border-box" }}
            />
          </div>
          {commentWarning && (
            <InlineFieldWarning message={`${COMMENT_MAX_LENGTH} character limit`} onDone={() => setCommentWarning(false)} />
          )}
        </div>
        <button onClick={handlePost} disabled={!text.trim() || posting} className="btn-primary h-10 px-4 text-sm disabled:opacity-40 shrink-0">
          Post
        </button>
      </div>
      {dialog}
    </>
  );

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end animate-gt-fade" style={{ background: "rgba(0,0,0,.6)" }} onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg mx-auto flex flex-col animate-gt-sheet"
        style={{ background: "var(--color-surface)", borderRadius: "24px 24px 0 0", maxHeight: "80vh" }}
      >
        <div className="w-9 h-1 rounded-full mx-auto shrink-0 mt-2.5" style={{ background: "var(--color-neutral-700)" }} />
        <div className="text-sm font-semibold text-center py-3 shrink-0" style={{ borderBottom: "1px solid var(--color-neutral-800)" }}>
          Comments
        </div>
        {body}
      </div>
    </div>,
    document.body
  );
}
