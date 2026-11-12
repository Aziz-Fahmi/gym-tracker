import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ThumbsUp, ChatCircle, Trash } from "@phosphor-icons/react";
import { CommentAuthor, CommentDto, deleteComment, getComments, PostTarget, postComment, toggleLike } from "../api";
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

  async function handlePost() {
    const trimmed = text.trim();
    if (!trimmed || posting) return;
    setPosting(true);
    setError(null);
    try {
      const comment = await postComment(target, id, trimmed);
      setComments((prev) => {
        if (prev.length === 0) onFirstComment?.(comment);
        const next = [...prev, comment];
        onCommentCountChange(next.length);
        return next;
      });
      setText("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPosting(false);
    }
  }

  async function handleDelete(commentId: string) {
    const ok = await confirm("Delete this comment?");
    if (!ok) return;
    try {
      await deleteComment(commentId);
      setComments((prev) => {
        const next = prev.filter((c) => c.id !== commentId);
        onCommentCountChange(next.length);
        return next;
      });
    } catch (e) {
      setError((e as Error).message);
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
            <div key={c.id} className="flex items-start gap-2.5">
              <Avatar user={c.user} size={32} />
              <div className="flex-1 min-w-0">
                <div className="flex items-baseline gap-1.5 flex-wrap">
                  <span className="text-sm font-semibold">{c.user.name || (c.user.handle ? `@${c.user.handle}` : "User")}</span>
                  <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                    {timeAgo(c.createdAt)}
                  </span>
                </div>
                <p className="text-sm leading-snug break-words">{c.text}</p>
              </div>
              {(c.userId === selfId || isOwner) && (
                <button
                  onClick={() => handleDelete(c.id)}
                  aria-label="Delete comment"
                  className="shrink-0 w-7 h-7 rounded-full flex items-center justify-center"
                  style={{ color: "var(--color-neutral-500)" }}
                >
                  <Trash size={13} />
                </button>
              )}
            </div>
          ))
        )}
        {error && (
          <p className="text-xs" style={{ color: "var(--danger)" }}>
            {error}
          </p>
        )}
      </div>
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
