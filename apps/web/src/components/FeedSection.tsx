import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowElbowDownRight, Barbell, CaretLeft, CaretRight, Check, Stack, Bookmark, Timer, Path, Trophy } from "@phosphor-icons/react";
import { getActivityIcon } from "../lib/activityIcons";
import {
  ActivityLogDto,
  CommentAuthor,
  CommentDto,
  FeedAuthor,
  getFeed,
  getProgram,
  getPublicUserSessions,
  getUser,
  listPowerSplitBlocks,
  listSessions,
  PostTarget,
  SessionDto,
  SessionMediaItem,
} from "../api";
import { assignBodybuildingWeeks } from "../lib/bodybuildingWeeks";
import { MediaViewer } from "./MediaViewer";
import { SegmentBar } from "./SegmentBar";
import { CommentsSheet, SocialBar } from "./SocialActions";
import { dayKey } from "./RangeCalendar";
import { getActivityName, getWorkoutName, parsePowerSplitSessionName, saveSessionAsRoutine, workoutHierarchyLines } from "../lib/workoutActions";
import { saveReturnScroll } from "../lib/returnScroll";
import { formatCompactWeight, toDisplayDistance, toDisplayWeight, useUserUnits, WeightUnit, DistanceUnit } from "../lib/units";
import { LOCALE, useT } from "../i18n/I18nContext";

export type FeedSession = SessionDto & { author: FeedAuthor | null };
type FeedActivityLog = ActivityLogDto & { author: FeedAuthor | null };

type FeedItem =
  | { kind: "session"; date: string; data: FeedSession }
  | { kind: "activity"; date: string; data: FeedActivityLog };

function hm(minutes: number): string {
  const m = Math.round(minutes);
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
}

// Nocturne-styled feed — ported from the design handoff's `V.feed` (Gym
// Tracker App.dc.html ~L1196). Embedded in Home.tsx below the muscle
// recovery card and search/filter row.
export function FeedSection({
  query = "",
  muscles = [],
  rangeStart = null,
  rangeEnd = null,
  scope = "everyone",
}: {
  query?: string;
  muscles?: string[];
  rangeStart?: number | null;
  rangeEnd?: number | null;
  // "mine" shows only this user's own workouts; "everyone" mixes in
  // accepted-follows' too (see GET /api/feed).
  scope?: "mine" | "everyone";
}) {
  const { weightUnit, distanceUnit } = useUserUnits();
  const { t } = useT();
  const [sessions, setSessions] = useState<FeedSession[]>([]);
  const [activityLogs, setActivityLogs] = useState<FeedActivityLog[]>([]);
  const [selfId, setSelfId] = useState<string | null>(null);
  // Power Split block weeks-total by blockNumber, for the "Week X of Y"
  // progress shown on the viewer's own Power Split sessions in the feed.
  // `listPowerSplitBlocks` only ever returns the signed-in user's own
  // blocks, so this is naturally scoped to self — WorkoutFeedRow only
  // consults it for sessions where `isSelf` is true.
  const [psBlockWeeksTotal, setPsBlockWeeksTotal] = useState<Map<number, number>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<{ items: SessionMediaItem[]; index: number } | null>(null);
  function openMedia(items: SessionMediaItem[], index: number) {
    setLightbox({ items, index });
  }

  useEffect(() => {
    getUser()
      .then((u) => setSelfId(u.id))
      .catch(() => {});
    getFeed()
      .then((feed) => {
        setSessions(feed.sessions);
        setActivityLogs(feed.activityLogs);
      })
      .catch((e) => setError(e.message));
    listPowerSplitBlocks()
      // generateBlock always produces 5 base weeks (4 wave weeks + 1 built-in
      // deload, see engine.ts's weeks.push({ weekNumber: 5, type: "deload" })) —
      // extensionWeeksTaken only counts "Add week" presses on top of that.
      .then((blocks) => setPsBlockWeeksTotal(new Map(blocks.map((b) => [b.blockNumber, 5 + b.extensionWeeksTaken]))))
      .catch(() => {});
  }, []);

  const q = query.trim().toLowerCase();
  function inRange(iso: string): boolean {
    if (rangeStart == null) return true;
    const k = dayKey(new Date(iso));
    return rangeEnd != null ? k >= rangeStart && k <= rangeEnd : k === rangeStart;
  }
  function matchesSession(s: SessionDto): boolean {
    if (!inRange(s.date)) return false;
    const musclesInSession = s.entries.flatMap((e) => e.exercise.muscleGroups);
    if (muscles.length && !muscles.some((m) => musclesInSession.includes(m))) return false;
    if (!q) return true;
    return getWorkoutName(s).toLowerCase().includes(q) || s.entries.some((e) => e.exercise.name.toLowerCase().includes(q));
  }
  function matchesActivity(l: ActivityLogDto): boolean {
    if (!inRange(l.date)) return false;
    if (muscles.length) return false; // activities have no muscle groups
    if (!q) return true;
    return l.activity.name.toLowerCase().includes(q);
  }

  function matchesScope(authorId: string | undefined) {
    return scope === "everyone" || authorId === selfId;
  }

  const items: FeedItem[] = [
    ...sessions
      .filter((s) => s.status === "completed" && matchesScope(s.author?.id) && matchesSession(s))
      .map((s): FeedItem => ({ kind: "session", date: s.date, data: s })),
    ...activityLogs
      .filter((l) => l.status === "completed" && !l.sessionId && matchesScope(l.author?.id) && matchesActivity(l))
      .map((l): FeedItem => ({ kind: "activity", date: l.date, data: l })),
  ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  const hasFilters = Boolean(q || muscles.length || rangeStart != null);

  return (
    <div className="flex flex-col gap-2">
      {error && (
        <p className="text-sm" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}
      {items.length === 0 ? (
        hasFilters ? (
          <EmptyState icon={Barbell} title={t("feed.noMatches")} message={t("feed.noMatchesDesc")} />
        ) : (
          <EmptyState icon={Barbell} title={t("feed.emptyTitle")} message={t("feed.emptyDesc")} />
        )
      ) : (
        items.map((item) =>
          item.kind === "session" ? (
            <WorkoutFeedRow
              key={`s-${item.data.id}`}
              session={item.data}
              selfId={selfId}
              weightUnit={weightUnit}
              onOpenMedia={openMedia}
              psBlockWeeksTotal={psBlockWeeksTotal}
            />
          ) : (
            <ActivityFeedRow
              key={`a-${item.data.id}`}
              log={item.data}
              selfId={selfId}
              distanceUnit={distanceUnit}
              onOpenMedia={openMedia}
            />
          )
        )
      )}
      {lightbox && <MediaViewer items={lightbox.items} initialIndex={lightbox.index} onClose={() => setLightbox(null)} />}
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  message,
  action,
}: {
  icon: typeof Barbell;
  title: string;
  message: string;
  action?: { label: string; onClick: () => void };
}) {
  return (
    <div
      className="flex flex-col items-center text-center gap-2.5 py-8 px-5 rounded-[24px] animate-gt-rise"
      style={{ border: "1px dashed var(--color-neutral-800)" }}
    >
      {/* A small "spot illustration" scene — an organic blob plus a few
          scattered accent shapes behind the icon — rather than a flat
          icon-in-a-circle, so empty states read as friendlier/designed
          without pulling in external illustration assets. */}
      <span className="relative w-[108px] h-[108px] flex items-center justify-center animate-gt-pop">
        <span
          className="absolute w-[92px] h-[92px]"
          style={{ background: "color-mix(in oklab, var(--neon) 12%, var(--color-neutral-900))", borderRadius: "42% 58% 54% 46% / 48% 42% 58% 52%" }}
        />
        <span className="absolute top-1 right-2 w-3 h-3 rounded-full" style={{ background: "color-mix(in oklab, var(--neon) 40%, var(--color-neutral-900))" }} />
        <span className="absolute bottom-2 left-1 w-2.5 h-2.5 rounded-full" style={{ background: "var(--color-neutral-700)" }} />
        <span className="absolute bottom-4 right-1 w-2 h-2 rotate-45 rounded-[3px]" style={{ background: "color-mix(in oklab, var(--neon) 26%, var(--color-neutral-900))" }} />
        <span
          className="relative w-16 h-16 rounded-full flex items-center justify-center"
          style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-md)" }}
        >
          <Icon size={32} weight="duotone" color="var(--color-accent)" />
        </span>
      </span>
      <span className="text-base font-semibold">{title}</span>
      <span className="text-[13px] leading-snug max-w-[260px] text-balance" style={{ color: "var(--color-neutral-400)" }}>
        {message}
      </span>
      {action && (
        <button onClick={action.onClick} className="btn-primary h-[42px] px-[18px] text-sm mt-1">
          {action.label}
        </button>
      )}
    </div>
  );
}

function FeedCardShell({
  onClick,
  who,
  pictureUrl,
  onOpenProfile,
  when,
  title,
  titleHierarchy,
  weekSegments,
  daySegments,
  titleIcon,
  chips,
  prHighlights,
  onOpenHighlight,
  mediaUrls,
  onOpenMedia,
  onCopy,
  copied,
  target,
  postId,
  selfId,
  isOwner,
  likeCount,
  commentCount,
  likedByMe,
  previewComment,
  onLikeChange,
  onCommentCountChange,
  onFirstComment,
}: {
  onClick: () => void;
  who: string;
  pictureUrl?: string | null;
  // Tapping the avatar/name opens that person's profile instead of this
  // post — separate from the card's own onClick (which opens the workout),
  // stopPropagation'd so tapping the picture doesn't also open the post.
  onOpenProfile?: () => void;
  when: string;
  title: string;
  // A Power Split block or custom-routine day gets the same "Block · Week"
  // on top / "↳ Day" below treatment as the live-workout header pill —
  // `workoutHierarchyLines` in lib/workoutActions.ts, same accent-tinted
  // pill — instead of the flat (and previously em-dash-joined) `title`
  // string. Null/undefined falls back to plain `title` text (activity logs,
  // freeform workouts, a user-typed custom name).
  titleHierarchy?: [string, string] | null;
  // Fraction (0-1) of a Power Split block's weeks completed through this
  // session's week — drawn as a thin bar under the pill so block progress
  // reads at a glance instead of needing "Week 3 of 5" spelled out twice.
  // Same segmented-bar style as the Power Split plan builder's own week
  // progress (PowerSplitHub) — only meaningful alongside titleHierarchy.
  weekSegments?: { total: number; filled: number } | null;
  // Same style as the plan builder's day progress (PowerSplitWeeks), nested
  // under the "Day X of 4" line.
  daySegments?: { total: number; filled: number } | null;
  // An activity log's own icon (Running, Cycling, ...) shown to the left of
  // its title — a lift session has no single equivalent icon, so this stays
  // optional rather than every card getting one.
  titleIcon?: React.ReactNode;
  chips: Array<{ icon: React.ReactNode; value: string }>;
  // New personal records set during this workout — shown as its own
  // gold/neon achievement strip rather than folded into the plain stat
  // chips, so a PR actually reads as a moment worth noticing in the feed.
  prHighlights?: Array<{ name: string; badges: number[]; exerciseId: string }>;
  onOpenHighlight?: (exerciseId: string) => void;
  mediaUrls: SessionMediaItem[];
  onOpenMedia: (items: SessionMediaItem[], index: number) => void;
  // Shown only for someone else's workout — "save a copy of this as my own
  // routine" (reuses saveSessionAsRoutine, same action Profile.tsx offers on
  // your own past workouts).
  onCopy?: () => void;
  copied?: boolean;
  // Like/comment — see SocialBar/CommentsSheet. `selfId`/`isOwner` decide
  // who can delete a given comment (its own author, or this post's owner).
  target: PostTarget;
  postId: string;
  selfId: string | null;
  isOwner: boolean;
  likeCount: number;
  commentCount: number;
  likedByMe: boolean;
  // The earliest comment on this post — shown as a one-line preview under
  // the card itself (Instagram-style), separate from the full thread that
  // only opens in CommentsSheet. Null once there are no comments at all.
  previewComment: { id: string; text: string; user: CommentAuthor } | null;
  onLikeChange: (liked: boolean, count: number) => void;
  onCommentCountChange: (count: number) => void;
  onFirstComment: (comment: CommentDto) => void;
}) {
  const [showComments, setShowComments] = useState(false);
  const initial = (who[0] ?? "Y").toUpperCase();
  return (
    <div
      onClick={onClick}
      className="rounded-[24px] p-3.5 flex flex-col gap-3 cursor-pointer transition-colors animate-gt-rise"
      style={{ background: "var(--color-surface)" }}
    >
      <div className="flex items-center gap-2.5">
        <span
          className="flex items-center gap-2.5 flex-1 min-w-0"
          onClick={
            onOpenProfile
              ? (e) => {
                  e.stopPropagation();
                  onOpenProfile();
                }
              : undefined
          }
          style={onOpenProfile ? { cursor: "pointer" } : undefined}
        >
          {pictureUrl ? (
            <img src={pictureUrl} alt="" className="w-11 h-11 rounded-full object-cover shrink-0" />
          ) : (
            <span
              className="w-11 h-11 rounded-full flex items-center justify-center font-bold text-base shrink-0"
              style={{ background: "var(--neon)", color: "#0a0a0a" }}
            >
              {initial}
            </span>
          )}
          {/* Name and date share this column so the date is always flush
              under the name regardless of avatar size — a separate row below
              with a hardcoded left-padding guessed at "avatar width + gap"
              and drifted out of sync with the actual rendered avatar size. */}
          <span className="flex-1 min-w-0 flex flex-col">
            <span className="text-[13px] font-medium truncate" style={{ color: "var(--color-neutral-300)" }}>
              {who}
            </span>
            <span className="text-xs leading-none" style={{ color: "var(--color-neutral-500)" }}>
              {when}
            </span>
          </span>
        </span>
        {onCopy && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onCopy();
            }}
            aria-label="Save as my split"
            title="Save as my split"
            className="shrink-0 w-7 h-7 rounded-full flex items-center justify-center"
            style={{ background: "var(--color-neutral-900)" }}
          >
            {copied ? <Check size={13} weight="bold" color="var(--neon)" /> : <Bookmark size={13} />}
          </button>
        )}
      </div>
      <div className="flex items-center gap-3">
        {titleIcon && (
          <span
            className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
            style={{ background: "var(--color-neutral-900)" }}
          >
            {titleIcon}
          </span>
        )}
        {titleHierarchy ? (
          <div
            className="flex-1 min-w-0 flex flex-col rounded-xl px-3 py-1.5 overflow-hidden"
            style={{ background: "color-mix(in oklab, var(--neon) 10%, var(--color-neutral-900))" }}
          >
            <span className="truncate text-[15px] font-semibold leading-tight" style={{ fontFamily: "var(--font-display)", color: "var(--color-accent)" }}>
              {titleHierarchy[0]}
            </span>
            {weekSegments && (
              <span className="mt-1.5">
                <SegmentBar total={weekSegments.total} filled={weekSegments.filled} dimCurrent />
              </span>
            )}
            <span className="flex items-center gap-1 pl-2 truncate text-[11px] font-medium mt-1.5" style={{ color: "var(--color-accent-200)" }}>
              <ArrowElbowDownRight size={9} className="shrink-0" />
              {titleHierarchy[1]}
            </span>
            {daySegments && (
              <span className="mt-1.5 ml-2" style={{ width: "calc(100% - 0.5rem)" }}>
                <SegmentBar total={daySegments.total} filled={daySegments.filled} dimCurrent />
              </span>
            )}
          </div>
        ) : (
          <div className="flex-1 min-w-0 flex flex-col gap-0.5">
            <span className="text-[17px] font-semibold leading-snug line-clamp-2">{title}</span>
          </div>
        )}
        <CaretRight size={14} color="var(--color-neutral-600)" />
      </div>
      {prHighlights && prHighlights.length > 0 && (
        <div className="flex flex-col gap-1.5 animate-gt-pop">
          {prHighlights.map((h, i) => (
            <button
              key={i}
              onClick={(e) => {
                e.stopPropagation();
                onOpenHighlight?.(h.exerciseId);
              }}
              className="flex items-center gap-1.5 py-1.5 pl-2.5 pr-3 rounded-2xl text-xs font-semibold text-left leading-snug"
              style={{
                background: "linear-gradient(90deg, color-mix(in oklab, var(--neon) 30%, transparent), color-mix(in oklab, var(--neon) 10%, transparent))",
                color: "var(--color-accent)",
                boxShadow: "inset 0 0 0 1px color-mix(in oklab, var(--neon) 35%, transparent)",
              }}
            >
              <Trophy size={14} weight="fill" className="shrink-0" />
              <span>
                {h.name} · New {[...h.badges].sort((a, b) => b - a).map((n) => `${n}RM`).join(" & ")} PR
              </span>
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-1.5">
        {chips.map((c, i) => (
          <span
            key={i}
            className="flex items-center gap-1.5 h-[30px] px-3 rounded-full text-xs"
            style={{ background: "var(--color-neutral-900)", color: "var(--color-neutral-200)" }}
          >
            {c.icon}
            {c.value}
          </span>
        ))}
      </div>
      {mediaUrls.length > 0 && <FeedMediaCarousel items={mediaUrls} onOpenMedia={onOpenMedia} />}
      <SocialBar
        target={target}
        id={postId}
        likeCount={likeCount}
        commentCount={commentCount}
        likedByMe={likedByMe}
        onLikeChange={onLikeChange}
        onOpenComments={() => setShowComments(true)}
      />
      {previewComment && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            setShowComments(true);
          }}
          className="flex flex-col items-start gap-0.5 text-left -mt-1.5"
        >
          <p className="text-sm leading-snug line-clamp-3">
            <span className="font-semibold">{previewComment.user.name || (previewComment.user.handle ? `@${previewComment.user.handle}` : "User")}</span>{" "}
            <span style={{ color: "var(--color-neutral-300)" }}>{previewComment.text}</span>
          </p>
          {commentCount > 1 && (
            <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
              View all {commentCount} comments
            </span>
          )}
        </button>
      )}
      {showComments && (
        <div onClick={(e) => e.stopPropagation()}>
          <CommentsSheet
            target={target}
            id={postId}
            selfId={selfId}
            isOwner={isOwner}
            onClose={() => setShowComments(false)}
            onCommentCountChange={onCommentCountChange}
            onFirstComment={onFirstComment}
          />
        </div>
      )}
    </div>
  );
}

// A single photo/video at a time, swiped between — not a grid showing
// several at once — matching how Instagram actually presents a multi-photo
// post. Object-contain (not cover) so the whole shot is visible rather than
// cropped; a plain neutral backdrop fills any leftover space instead of
// stretching/zooming the image to cover it.
function FeedMediaCarousel({ items, onOpenMedia }: { items: SessionMediaItem[]; onOpenMedia: (items: SessionMediaItem[], index: number) => void }) {
  const [index, setIndex] = useState(0);
  // Live drag offset (px) — the whole slide track follows the finger 1:1
  // while dragging (no CSS transition), then snaps to whichever slide is
  // nearest with an eased transition on release. The previous version just
  // swapped the image on a swipe with no in-between motion at all, which is
  // what read as un-smooth/non-Instagram-like.
  const [dragPx, setDragPx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const touchStartX = useRef<number | null>(null);
  const touchStartTime = useRef(0);
  const trackRef = useRef<HTMLDivElement>(null);

  function handleTouchStart(e: React.TouchEvent) {
    touchStartX.current = e.touches[0].clientX;
    touchStartTime.current = Date.now();
    setDragging(true);
  }
  function handleTouchMove(e: React.TouchEvent) {
    if (touchStartX.current == null) return;
    setDragPx(e.touches[0].clientX - touchStartX.current);
  }
  function handleTouchEnd(e: React.TouchEvent) {
    const start = touchStartX.current;
    const elapsedMs = Math.max(1, Date.now() - touchStartTime.current);
    touchStartX.current = null;
    setDragging(false);
    setDragPx(0);
    if (start == null) return;
    const dx = e.changedTouches[0].clientX - start;
    const width = trackRef.current?.clientWidth ?? 300;
    // A fast flick advances the slide even on a short drag — only a slow
    // drag needs to cross the much larger distance threshold.
    const velocity = Math.abs(dx) / elapsedMs;
    const isQuickFlick = velocity > 0.5 && Math.abs(dx) > 24;
    const isLongDrag = Math.abs(dx) > width * 0.18;
    if (isQuickFlick || isLongDrag) setIndex((i) => Math.min(items.length - 1, Math.max(0, i + (dx < 0 ? 1 : -1))));
  }

  return (
    <div
      className="relative rounded-2xl overflow-hidden"
      style={{ aspectRatio: "4 / 5", background: "var(--color-neutral-900)" }}
      data-swipe-exempt
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      <div
        ref={trackRef}
        className="flex h-full"
        style={{
          width: `${items.length * 100}%`,
          transform: `translateX(calc(${(-index * 100) / items.length}% + ${dragPx}px))`,
          transition: dragging ? "none" : "transform 0.3s cubic-bezier(0.2, 0.8, 0.2, 1)",
        }}
      >
        {items.map((item, i) => (
          <button
            key={i}
            onClick={(e) => {
              e.stopPropagation();
              onOpenMedia(items, index);
            }}
            aria-label="View media"
            className="h-full shrink-0"
            style={{ width: `${100 / items.length}%` }}
          >
            {item.type === "video" ? (
              <video src={item.url} className="w-full h-full object-contain" muted />
            ) : (
              <img src={item.url} alt="" className="w-full h-full object-contain" draggable={false} />
            )}
          </button>
        ))}
      </div>
      {items.length > 1 && (
        <>
          <div className="absolute bottom-2.5 left-0 right-0 flex items-center justify-center gap-1 pointer-events-none">
            {items.map((_, i) => (
              <span key={i} className="h-1 rounded-full" style={{ width: i === index ? 14 : 6, background: i === index ? "#fff" : "rgba(255,255,255,.4)", transition: "width .2s" }} />
            ))}
          </div>
          {index > 0 && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                setIndex((i) => i - 1);
              }}
              aria-label="Previous photo"
              className="absolute left-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center"
              style={{ background: "rgba(10,10,10,.6)", color: "#fff" }}
            >
              <CaretLeft size={14} weight="bold" />
            </button>
          )}
          {index < items.length - 1 && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                setIndex((i) => i + 1);
              }}
              aria-label="Next photo"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center"
              style={{ background: "rgba(10,10,10,.6)", color: "#fff" }}
            >
              <CaretRight size={14} weight="bold" />
            </button>
          )}
        </>
      )}
    </div>
  );
}

export function WorkoutFeedRow({
  session,
  selfId,
  weightUnit,
  onOpenMedia,
  psBlockWeeksTotal,
}: {
  session: FeedSession;
  selfId: string | null;
  weightUnit: WeightUnit;
  onOpenMedia: (items: SessionMediaItem[], index: number) => void;
  // Block-number -> total-weeks lookup for the viewer's own Power Split
  // blocks (see FeedSection's fetch) — omitted entirely on PublicProfile's
  // read-only usage, where `selfId` is always null anyway so `isSelf` below
  // is always false and this is never consulted.
  psBlockWeeksTotal?: Map<number, number>;
}) {
  const navigate = useNavigate();
  const { t, language } = useT();
  const [copied, setCopied] = useState(false);
  const isSelf = session.author == null || session.author.id === selfId;
  const psParsed = isSelf ? parsePowerSplitSessionName(session) : null;
  const psWeeksTotal = psParsed ? psBlockWeeksTotal?.get(psParsed.blockNumber) : undefined;

  // Bodybuilding's equivalent of psParsed/psWeeksTotal above — but unlike
  // Power Split, a Bodybuilding session's week number isn't baked into its
  // name (see assignBodybuildingWeeks's own comment: weeks are completion-
  // driven, derived by replaying the whole program's session history in
  // order). So this needs two real fetches instead of one cheap parse:
  // the program itself (for blockWeeks + its day list/order) and whoever
  // posted this session's OWN session history for that program (self:
  // the self-service list; anyone else: the same visibility-gated handle
  // route PublicProfile already uses — a 404/private author just leaves
  // this null, same as any other feed fetch failure). Both are ordinary
  // cached GETs (see api.ts's request()), so the same program/author
  // showing up in several visible rows only really fetches once.
  const [bbInfo, setBbInfo] = useState<{ programName: string; weekNumber: number | null; totalWeeks: number | null; dayPos: number; totalDays: number } | null>(null);
  useEffect(() => {
    setBbInfo(null);
    if (psParsed || !session.programId || !session.programDayId) return;
    let cancelled = false;
    const programId = session.programId;
    const programDayId = session.programDayId;
    (async () => {
      const program = await getProgram(programId);
      const days = program.weeks[0]?.days ?? [];
      const dayIds = days.map((d) => d.id);
      const dayIndex = days.findIndex((d) => d.id === programDayId);
      if (dayIndex < 0 || cancelled) return;
      if (program.blockWeeks == null) {
        // Indefinite split — no week concept, but the day-of-N bar still applies.
        setBbInfo({ programName: program.name, weekNumber: null, totalWeeks: null, dayPos: dayIndex + 1, totalDays: days.length });
        return;
      }
      const authorSessions = isSelf ? await listSessions({ programId }) : session.author?.handle ? await getPublicUserSessions(session.author.handle) : [];
      const assignment = assignBodybuildingWeeks(authorSessions, programId, dayIds);
      const weekEntry = assignment.find((w) => w.sessionByDay.get(programDayId)?.id === session.id);
      if (!weekEntry || cancelled) return;
      setBbInfo({ programName: program.name, weekNumber: weekEntry.weekNumber, totalWeeks: program.blockWeeks, dayPos: dayIndex + 1, totalDays: days.length });
    })().catch(() => {}); // leaves bbInfo null — falls back to the plain title, same as any other feed fetch failure
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.id, session.programId, session.programDayId, isSelf, !!psParsed]);

  const titleHierarchy =
    psParsed && psWeeksTotal
      ? ([`Block ${psParsed.blockNumber} · Week ${psParsed.weekNumber} of ${psWeeksTotal}`, `Day ${psParsed.dayId} of 4`] as [string, string])
      : bbInfo
        ? ([
            bbInfo.totalWeeks != null ? `${bbInfo.programName} · Week ${bbInfo.weekNumber} of ${bbInfo.totalWeeks}` : bbInfo.programName,
            `Day ${bbInfo.dayPos} of ${bbInfo.totalDays}`,
          ] as [string, string])
        : workoutHierarchyLines(session);
  const weekSegments =
    psParsed && psWeeksTotal
      ? { total: psWeeksTotal, filled: psParsed.weekNumber }
      : bbInfo && bbInfo.totalWeeks != null && bbInfo.weekNumber != null
        ? { total: bbInfo.totalWeeks, filled: bbInfo.weekNumber }
        : null;
  const daySegments = psParsed && psWeeksTotal ? { total: 4, filled: psParsed.dayId } : bbInfo ? { total: bbInfo.totalDays, filled: bbInfo.dayPos } : null;
  const [likeCount, setLikeCount] = useState(session.likeCount ?? 0);
  const [commentCount, setCommentCount] = useState(session.commentCount ?? 0);
  const [likedByMe, setLikedByMe] = useState(session.likedByMe ?? false);
  const [previewComment, setPreviewComment] = useState(session.previewComment ?? null);

  async function handleCopy() {
    await saveSessionAsRoutine(session, getWorkoutName(session));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  const durationMin = session.finishedAt
    ? Math.max(0, Math.round((new Date(session.finishedAt).getTime() - new Date(session.date).getTime()) / 60000))
    : 0;
  const totalSetsCount = session.entries.reduce((sum, e) => sum + e.sets.length, 0);
  const doneSetsCount = session.entries.reduce((sum, e) => sum + e.sets.filter((s) => s.isDone).length, 0);
  const setsCount = doneSetsCount < totalSetsCount ? `${doneSetsCount}/${totalSetsCount}` : totalSetsCount;
  const volume = session.entries.reduce(
    (sum, e) => sum + e.sets.reduce((s, set) => (set.isWarmup ? s : s + toDisplayWeight(set.weight, weightUnit) * set.reps), 0),
    0
  );
  const sorted = session.entries.slice().sort((a, b) => a.orderIndex - b.orderIndex);
  const prHighlights = sorted
    .map((e) => ({ name: e.exercise.name, exerciseId: e.exercise.id, badges: Array.from(new Set(e.sets.flatMap((s) => s.prBadges))) }))
    .filter((h) => h.badges.length > 0);

  return (
    <FeedCardShell
      onClick={() => navigate(`/session/${session.id}?readonly=1`)}
      who={session.author?.id === selfId ? t("card.you") : session.author?.name || (session.author?.handle ? `@${session.author.handle}` : t("card.you"))}
      pictureUrl={session.author?.pictureUrl}
      onOpenProfile={
        isSelf
          ? () => navigate("/profile")
          : session.author?.handle
            ? () => {
                saveReturnScroll();
                navigate(`/u/${session.author!.handle}`);
              }
            : undefined
      }
      when={`${new Date(session.date).toLocaleDateString(LOCALE[language], { weekday: "short", month: "short", day: "numeric" })} · ${new Date(
        session.date
      ).toLocaleTimeString(LOCALE[language], { hour: "numeric", minute: "2-digit" })}`}
      title={getWorkoutName(session)}
      titleHierarchy={titleHierarchy}
      weekSegments={weekSegments}
      daySegments={daySegments}
      chips={[
        { icon: <Timer size={14} color="var(--color-accent)" />, value: hm(durationMin) },
        { icon: <Barbell size={14} color="var(--color-accent)" />, value: `${formatCompactWeight(volume)} ${weightUnit}` },
        { icon: <Stack size={14} color="var(--color-accent)" />, value: `${setsCount} ${t("feed.sets")}` },
      ]}
      prHighlights={prHighlights}
      onOpenHighlight={(exerciseId) => navigate(`/session/${session.id}?readonly=1&highlightExercise=${exerciseId}`)}
      mediaUrls={session.media ?? (session.mediaUrl ? [{ url: session.mediaUrl, type: session.mediaType ?? "image" }] : [])}
      onOpenMedia={onOpenMedia}
      onCopy={isSelf ? undefined : handleCopy}
      copied={copied}
      target="session"
      postId={session.id}
      selfId={selfId}
      isOwner={isSelf}
      likeCount={likeCount}
      commentCount={commentCount}
      likedByMe={likedByMe}
      previewComment={previewComment}
      onLikeChange={(liked, count) => {
        setLikedByMe(liked);
        setLikeCount(count);
      }}
      onCommentCountChange={setCommentCount}
      onFirstComment={(c) => setPreviewComment({ id: c.id, text: c.text, user: c.user })}
    />
  );
}

function ActivityFeedRow({
  log,
  selfId,
  distanceUnit,
  onOpenMedia,
}: {
  log: FeedActivityLog;
  selfId: string | null;
  distanceUnit: DistanceUnit;
  onOpenMedia: (items: SessionMediaItem[], index: number) => void;
}) {
  const navigate = useNavigate();
  const { t, language } = useT();
  const isSelf = log.author == null || log.author.id === selfId;
  const [likeCount, setLikeCount] = useState(log.likeCount ?? 0);
  const [commentCount, setCommentCount] = useState(log.commentCount ?? 0);
  const [likedByMe, setLikedByMe] = useState(log.likedByMe ?? false);
  const [previewComment, setPreviewComment] = useState(log.previewComment ?? null);
  const durationMin = (log.durationSec ?? 0) / 60;
  const chips = [{ icon: <Timer size={14} color="var(--color-accent)" />, value: hm(durationMin) }];
  if (log.distance != null) {
    chips.push({ icon: <Path size={14} color="var(--color-accent)" />, value: `${toDisplayDistance(log.distance, distanceUnit)}${distanceUnit}` });
  }
  const Icon = getActivityIcon(log.activity);

  return (
    <FeedCardShell
      onClick={() => navigate(`/activity/${log.id}?readonly=1`)}
      who={log.author?.id === selfId ? t("card.you") : log.author?.name || (log.author?.handle ? `@${log.author.handle}` : t("card.you"))}
      pictureUrl={log.author?.pictureUrl}
      onOpenProfile={
        isSelf
          ? () => navigate("/profile")
          : log.author?.handle
            ? () => {
                saveReturnScroll();
                navigate(`/u/${log.author!.handle}`);
              }
            : undefined
      }
      when={`${new Date(log.date).toLocaleDateString(LOCALE[language], { weekday: "short", month: "short", day: "numeric" })} · ${new Date(
        log.date
      ).toLocaleTimeString(LOCALE[language], { hour: "numeric", minute: "2-digit" })}`}
      title={getActivityName(log)}
      titleIcon={<Icon size={18} color="var(--color-accent)" />}
      chips={chips}
      mediaUrls={(log.media ?? []).map((m) => ({ url: m.url, type: m.type }))}
      onOpenMedia={onOpenMedia}
      target="activity"
      postId={log.id}
      selfId={selfId}
      isOwner={isSelf}
      likeCount={likeCount}
      commentCount={commentCount}
      likedByMe={likedByMe}
      previewComment={previewComment}
      onLikeChange={(liked, count) => {
        setLikedByMe(liked);
        setLikeCount(count);
      }}
      onCommentCountChange={setCommentCount}
      onFirstComment={(c) => setPreviewComment({ id: c.id, text: c.text, user: c.user })}
    />
  );
}
