import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell, CaretDown, CaretRight, ChatCircle, Check, Lightning, LockSimple, ThumbsUp, UserCircle, UserCircleCheck, UserCircleMinus, UsersThree, UserPlus } from "@phosphor-icons/react";
import { DropdownMenu } from "../components/DropdownMenu";
import {
  acceptFollowRequest,
  CommentAuthor,
  deleteNotification,
  followUser,
  FollowerEntry,
  FollowRequest,
  getCoachingActors,
  getFollowers,
  getFollowRequests,
  getNotifications,
  getUser,
  markNotificationsRead,
  NotificationDto,
  rejectFollowRequest,
  resolveWeekNotification,
  UserDto,
} from "../api";
import { BackButton } from "../components/BackButton";
import { EmptyState } from "../components/FeedSection";
import { SwipeToDelete } from "../components/SwipeToDelete";
import { formatDateEU } from "../lib/dateFormat";
import { dismissFollowerEntry, getDismissedFollowerIds, getFollowersLastSeen, markFollowersSeen } from "../lib/notifications";
import { consumeReturnScroll, saveReturnScroll } from "../lib/returnScroll";
import { useT } from "../i18n/I18nContext";

const PAGE_SIZE = 10;

function NotifAvatar({ pictureUrl, name }: { pictureUrl: string | null; name: string | null }) {
  return pictureUrl ? (
    <img src={pictureUrl} alt="" className="w-11 h-11 rounded-full object-cover shrink-0" />
  ) : (
    <span
      className="w-11 h-11 rounded-full flex items-center justify-center font-bold text-base shrink-0"
      style={{ background: "var(--neon)", color: "#0a0a0a" }}
    >
      {(name || "?")[0]?.toUpperCase()}
    </span>
  );
}

function LoadMoreButton({ onClick, loading }: { onClick: () => void; loading: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={loading}
      className="h-10 rounded-full text-sm font-semibold"
      style={{ background: "var(--color-surface)", color: "var(--color-neutral-400)" }}
    >
      {loading ? "Loading…" : "Load more"}
    </button>
  );
}

// Shared "10 at a time, Load more for older" pagination behind every section
// of this page — requests, followers, activity, and (admin-only) coaching
// each keep their own independent instance of this.
function usePaginatedSection<T extends { id: string }>(fetchPage: (offset: number, limit: number) => Promise<{ items: T[]; hasMore: boolean }>) {
  const [items, setItems] = useState<T[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const fetchPageRef = useRef(fetchPage);
  fetchPageRef.current = fetchPage;

  const load = useCallback(() => {
    setLoading(true);
    return fetchPageRef
      .current(0, PAGE_SIZE)
      .then((res) => {
        setItems(res.items);
        setHasMore(res.hasMore);
        return res;
      })
      .finally(() => setLoading(false));
  }, []);

  const loadMore = useCallback(() => {
    setLoadingMore(true);
    fetchPageRef
      .current(items.length, PAGE_SIZE)
      .then((res) => {
        setItems((prev) => [...prev, ...res.items]);
        setHasMore(res.hasMore);
      })
      .finally(() => setLoadingMore(false));
  }, [items.length]);

  return { items, setItems, hasMore, loading, loadingMore, load, loadMore };
}

// The dedicated home for everything the Settings-buried follow-requests card
// used to hide: pending requests to approve/reject, a feed of who's recently
// started following you (public accounts auto-accept, so they'd otherwise
// have zero visibility), the regular like/comment activity feed, and — admin
// only — a Coaching section for lifters finishing a Power Split/Bodybuilding
// week, with a "mark updated" action that lets the client know their next
// week is ready (landing in their own Activity section as "weekUpdated").
export default function Notifications() {
  const navigate = useNavigate();
  const { t } = useT();
  const [user, setUser] = useState<UserDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"activity" | "followers" | "coaching">("activity");
  const [coachingActors, setCoachingActors] = useState<CommentAuthor[]>([]);
  const [coachingActorFilter, setCoachingActorFilter] = useState<string | null>(null);
  const scrollRestoredRef = useRef(false);
  // Snapshotted once, BEFORE markFollowersSeen() below bumps it to now — the
  // Followers tab badge needs "how many arrived since my last visit", which
  // would always read as zero if it read the marker after that same mount
  // effect already updated it.
  const followersLastSeenRef = useRef(getFollowersLastSeen());

  const requests = usePaginatedSection<FollowRequest>(getFollowRequests);
  const followers = usePaginatedSection<FollowerEntry>(getFollowers);
  const activity = usePaginatedSection<NotificationDto>((offset, limit) => getNotifications("activity", offset, limit));
  const coaching = usePaginatedSection<NotificationDto>((offset, limit) =>
    getNotifications("coaching", offset, limit, coachingActorFilter ?? undefined)
  );

  const loading = requests.loading || followers.loading || activity.loading;

  useEffect(() => {
    getUser()
      .then(setUser)
      .catch(() => {});
    Promise.all([requests.load(), followers.load(), activity.load()])
      .then(([, f]) => {
        const dismissed = getDismissedFollowerIds();
        followers.setItems((list) => list.filter((entry) => !dismissed.has(entry.id)));
      })
      .catch((e) => setError(e.message));
    // Opening this page is the "read" action — clears the bell badge for
    // both halves: the local "last seen" marker for followers, and the
    // server-persisted `read` flag for like/comment/coaching notifications.
    markFollowersSeen();
    markNotificationsRead().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Coaching is admin-only, and `user` loads a tick after everything else —
  // fire it off as soon as we know.
  useEffect(() => {
    if (!user?.isAdmin) return;
    coaching.load().catch((e) => setError(e.message));
    getCoachingActors()
      .then(setCoachingActors)
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.isAdmin]);

  // Re-fetch (from the top) whenever the user filter changes — skipped on
  // first mount since the effect above already loads the unfiltered list.
  const isFirstCoachingLoad = useRef(true);
  useEffect(() => {
    if (isFirstCoachingLoad.current) {
      isFirstCoachingLoad.current = false;
      return;
    }
    coaching.load().catch((e) => setError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coachingActorFilter]);

  // Restores scroll position after returning from a follower/requester's
  // profile — a real route change, so this page unmounts.
  useEffect(() => {
    if (scrollRestoredRef.current || loading) return;
    scrollRestoredRef.current = true;
    const y = consumeReturnScroll();
    if (y) requestAnimationFrame(() => window.scrollTo(0, y));
  }, [loading]);

  function handleDeleteNotification(section: "activity" | "coaching", id: string) {
    const target = section === "activity" ? activity : coaching;
    const prev = target.items;
    target.setItems((list) => list.filter((n) => n.id !== id));
    deleteNotification(id).catch(() => target.setItems(prev));
  }

  function handleDismissFollower(id: string) {
    dismissFollowerEntry(id);
    followers.setItems((list) => list.filter((f) => f.id !== id));
  }

  async function handleAccept(id: string) {
    setBusyId(id);
    try {
      await acceptFollowRequest(id);
      const accepted = requests.items.find((r) => r.id === id);
      requests.setItems((list) => list.filter((r) => r.id !== id));
      if (accepted)
        followers.setItems((list) => [
          { id, createdAt: new Date().toISOString(), follower: accepted.follower, isFollowingBack: accepted.isFollowingBack },
          ...list,
        ]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleReject(id: string) {
    setBusyId(id);
    try {
      await rejectFollowRequest(id);
      requests.setItems((list) => list.filter((r) => r.id !== id));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleFollowBack(id: string, handle: string, scope: "requests" | "followers") {
    setBusyId(id);
    try {
      await followUser(handle);
      const target = scope === "requests" ? requests : followers;
      target.setItems((list) => list.map((entry) => (entry.id === id ? { ...entry, isFollowingBack: true } : entry)));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleResolveWeek(id: string) {
    setBusyId(id);
    try {
      const updated = await resolveWeekNotification(id);
      // Locked, not removed — stays in the list as history, just without
      // the Mark updated button (see renderNotification's resolved branch).
      coaching.setItems((list) => list.map((n) => (n.id === id ? updated : n)));
      // Create-time dedup guarantees at most one pending notification per
      // lifter, so resolving it also means they drop out of the filter
      // dropdown — clear the filter if it was pinned to them.
      setCoachingActors((list) => list.filter((a) => a.id !== updated.actor.id));
      setCoachingActorFilter((f) => (f === updated.actor.id ? null : f));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  function renderNotification(n: NotificationDto, section: "activity" | "coaching") {
    const who = n.actor.name || (n.actor.handle ? `@${n.actor.handle}` : "Someone");

    if (n.type === "bodybuildingSplitUpdated") {
      return (
        <SwipeToDelete key={n.id} onDelete={() => handleDeleteNotification(section, n.id)} onClick={() => navigate("/workout/bodybuilding")}>
          <div
            className="flex items-center gap-3 px-3.5 py-2.5 text-left cursor-pointer"
            style={{ background: n.read ? "var(--color-surface)" : "color-mix(in oklab, var(--neon) 8%, var(--color-surface))" }}
          >
            <span
              className="w-11 h-11 rounded-full flex items-center justify-center shrink-0"
              style={{ background: "color-mix(in oklab, var(--neon) 18%, transparent)", color: "var(--neon)" }}
            >
              <Lightning size={20} weight="fill" />
            </span>
            <div className="flex-1 min-w-0">
              <div className="text-[15px] leading-snug">
                <span className="font-medium">{who}</span> updated your Bodybuilding Split
              </div>
              <div className="text-xs flex items-center gap-1 mt-0.5 font-semibold" style={{ color: "var(--color-accent)" }}>
                View your split <CaretRight size={11} weight="bold" />
              </div>
            </div>
          </div>
        </SwipeToDelete>
      );
    }

    if (n.type === "weekUpdated") {
      const isBodybuilding = n.bodybuildingProgramId != null;
      const selfPath = isBodybuilding ? "/workout/bodybuilding" : "/workout/power-split";
      const splitLabel = isBodybuilding ? "Bodybuilding Split" : "Powerlifting Split";
      return (
        <SwipeToDelete key={n.id} onDelete={() => handleDeleteNotification(section, n.id)} onClick={() => navigate(selfPath)}>
          <div
            className="flex items-center gap-3 px-3.5 py-2.5 text-left cursor-pointer"
            style={{ background: n.read ? "var(--color-surface)" : "color-mix(in oklab, var(--neon) 8%, var(--color-surface))" }}
          >
            <span
              className="w-11 h-11 rounded-full flex items-center justify-center shrink-0"
              style={{ background: "color-mix(in oklab, var(--neon) 18%, transparent)", color: "var(--neon)" }}
            >
              <Lightning size={20} weight="fill" />
            </span>
            <div className="flex-1 min-w-0">
              <div className="text-[15px] leading-snug">
                <span className="font-medium">{who}</span> prepped Week {n.powerSplitWeekNumber} of your {splitLabel}
              </div>
              <div className="text-xs flex items-center gap-1 mt-0.5 font-semibold" style={{ color: "var(--color-accent)" }}>
                Your new week is ready <CaretRight size={11} weight="bold" />
              </div>
            </div>
          </div>
        </SwipeToDelete>
      );
    }

    if (n.type === "powerSplitWeekCompleted" || n.type === "bodybuildingWeekCompleted") {
      // Power Split's numbers (next week's %TM-derived weights) are edited
      // right from its own hub — same place AdminPowerSplitSection's "Open
      // in Powerlifting Hub" link goes. Bodybuilding has no per-week numbers
      // of its own to edit there (every week shows the same template) — the
      // actual place to change what's prescribed going forward is the split
      // editor itself, the same "Edit" action AdminSplitsSection's own list
      // uses.
      const coachPath =
        n.type === "powerSplitWeekCompleted"
          ? `/workout/power-split?forUserId=${n.actor.id}`
          : `/routines/${n.bodybuildingProgramId}/edit?forUserId=${n.actor.id}`;
      const splitLabel = n.type === "powerSplitWeekCompleted" ? "Powerlifting Split" : "Bodybuilding Split";
      return (
        <SwipeToDelete key={n.id} onDelete={() => handleDeleteNotification(section, n.id)} onClick={() => navigate(coachPath, { state: { forUserName: who } })}>
          <div
            className="flex items-center gap-3 px-3.5 py-2.5 text-left cursor-pointer"
            style={{
              background: n.resolved ? "var(--color-surface)" : n.read ? "var(--color-surface)" : "color-mix(in oklab, var(--neon) 8%, var(--color-surface))",
              opacity: n.resolved ? 0.55 : 1,
            }}
          >
            <span
              className="w-11 h-11 rounded-full flex items-center justify-center shrink-0"
              style={{ background: "color-mix(in oklab, var(--neon) 18%, transparent)", color: "var(--neon)" }}
            >
              <Lightning size={20} weight="fill" />
            </span>
            <div className="flex-1 min-w-0">
              <div className="text-[15px] leading-snug">
                <span className="font-medium">{who}</span> completed Week {n.powerSplitWeekNumber} of their {splitLabel}
              </div>
              {!n.resolved && (
                <div className="text-xs flex items-center gap-1 mt-0.5 font-semibold" style={{ color: "var(--color-accent)" }}>
                  Update their next week <CaretRight size={11} weight="bold" />
                </div>
              )}
            </div>
            {n.resolved ? (
              <span className="shrink-0 flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold" style={{ color: "var(--color-neutral-500)" }}>
                <LockSimple size={12} weight="bold" /> Updated
              </span>
            ) : (
              <button
                disabled={busyId === n.id}
                onClick={(e) => {
                  e.stopPropagation();
                  handleResolveWeek(n.id);
                }}
                className="shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold"
                style={{ background: "var(--neon)", color: "#0a0a0a" }}
              >
                Mark updated
              </button>
            )}
          </div>
        </SwipeToDelete>
      );
    }

    const postPath = n.sessionId ? `/session/${n.sessionId}?readonly=1` : `/activity/${n.activityLogId}?readonly=1`;
    return (
      <SwipeToDelete
        key={n.id}
        onDelete={() => handleDeleteNotification(section, n.id)}
        onClick={() => {
          saveReturnScroll();
          navigate(postPath);
        }}
      >
        <div
          className="flex items-center gap-3 px-3.5 py-2.5 text-left cursor-pointer"
          style={{ background: n.read ? "var(--color-surface)" : "color-mix(in oklab, var(--neon) 8%, var(--color-surface))" }}
        >
          <NotifAvatar pictureUrl={n.actor.pictureUrl} name={n.actor.name} />
          <div className="flex-1 min-w-0">
            <div className="text-[15px] leading-snug">
              <span className="font-medium">{who}</span>{" "}
              {n.type === "like"
                ? "liked your workout"
                : n.type === "commentLike"
                ? "liked your comment"
                : n.type === "commentReply"
                ? "replied to your comment"
                : "commented on your workout"}
            </div>
            {(n.type === "comment" || n.type === "commentReply") && n.commentText && (
              <div className="text-xs truncate" style={{ color: "var(--color-neutral-500)" }}>
                "{n.commentText}"
              </div>
            )}
            <div className="text-xs flex items-center gap-1 mt-0.5" style={{ color: "var(--color-neutral-500)" }}>
              {n.type === "like" || n.type === "commentLike" ? <ThumbsUp size={11} weight="bold" /> : <ChatCircle size={11} weight="bold" />} {formatDateEU(n.createdAt)}
            </div>
          </div>
        </div>
      </SwipeToDelete>
    );
  }

  const nothingAtAll =
    !loading &&
    requests.items.length === 0 &&
    followers.items.length === 0 &&
    activity.items.length === 0 &&
    coaching.items.length === 0;

  return (
    <div className="min-h-screen px-4 pb-10 max-w-lg mx-auto flex flex-col gap-4" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <div className="flex items-center gap-3 pt-3">
        <BackButton variant="plain" />
        <div className="text-2xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          {t("notifications.title")}
        </div>
      </div>

      {error && (
        <p className="text-sm" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      {nothingAtAll ? (
        <EmptyState icon={Bell} title={t("notifications.emptyTitle")} message={t("notifications.emptyDesc")} />
      ) : (
        <>
          <div className="flex gap-1.5 p-1 rounded-full" style={{ background: "rgba(0,0,0,.18)" }}>
            {(
              [
                ["activity", "Activity", 0] as const,
                [
                  "followers",
                  t("notifications.followers"),
                  requests.items.length + followers.items.filter((f) => new Date(f.createdAt) > followersLastSeenRef.current).length,
                ] as const,
                ...(user?.isAdmin ? [["coaching", "Coaching", coachingActors.length] as const] : []),
              ]
            ).map(([key, label, badge]) => (
              <button
                key={key}
                onClick={() => setActiveTab(key)}
                className="flex-1 min-w-0 h-9 px-1.5 rounded-full text-[13px] font-semibold truncate flex items-center justify-center gap-1.5"
                style={{
                  background: activeTab === key ? "var(--neon)" : "transparent",
                  color: activeTab === key ? "#0a0a0a" : "var(--color-neutral-400)",
                }}
              >
                {label}
                {badge > 0 && (
                  <span
                    className="min-w-[16px] h-4 px-1 rounded-full text-[10px] font-bold flex items-center justify-center"
                    style={{
                      background: activeTab === key ? "#0a0a0a" : "var(--neon)",
                      color: activeTab === key ? "var(--neon)" : "#0a0a0a",
                    }}
                  >
                    {badge > 9 ? "9+" : badge}
                  </span>
                )}
              </button>
            ))}
          </div>

          {activeTab === "coaching" && user?.isAdmin && (
            <div className="flex flex-col gap-2">
              {coachingActors.length > 0 && (
                <DropdownMenu
                  trigger={
                    <span className="flex-1 min-w-0 flex items-center justify-between">
                      <span className="truncate">
                        {coachingActorFilter
                          ? coachingActors.find((a) => a.id === coachingActorFilter)?.name ||
                            `@${coachingActors.find((a) => a.id === coachingActorFilter)?.handle}`
                          : "All lifters"}
                      </span>
                      <CaretDown size={12} weight="bold" />
                    </span>
                  }
                  triggerClassName="w-full h-11 px-4 rounded-full text-sm font-semibold flex items-center"
                  triggerStyle={{ background: "var(--color-surface)", color: "var(--color-text)" }}
                  items={[
                    {
                      label: "All lifters",
                      icon: coachingActorFilter == null ? <Check size={16} weight="bold" color="var(--color-accent)" /> : <UsersThree size={16} />,
                      onSelect: () => setCoachingActorFilter(null),
                    },
                    ...coachingActors.map((a) => ({
                      label: a.name || `@${a.handle}`,
                      icon:
                        coachingActorFilter === a.id ? (
                          <Check size={16} weight="bold" color="var(--color-accent)" />
                        ) : (
                          <UserCircle size={16} />
                        ),
                      onSelect: () => setCoachingActorFilter(a.id),
                    })),
                  ]}
                />
              )}
              {!coaching.loading && coaching.items.length === 0 && (
                <EmptyState icon={Bell} title="No coaching updates" message="Finished weeks from your lifters will show up here." />
              )}
              {coaching.items.map((n) => renderNotification(n, "coaching"))}
              {coaching.hasMore && <LoadMoreButton onClick={coaching.loadMore} loading={coaching.loadingMore} />}
            </div>
          )}

          {activeTab === "activity" && (
            <div className="flex flex-col gap-2">
              {!activity.loading && activity.items.length === 0 && (
                <EmptyState icon={Bell} title={t("notifications.emptyTitle")} message={t("notifications.emptyDesc")} />
              )}
              {activity.items.map((n) => renderNotification(n, "activity"))}
              {activity.hasMore && <LoadMoreButton onClick={activity.loadMore} loading={activity.loadingMore} />}
            </div>
          )}

          {activeTab === "followers" && (
            <div className="flex flex-col gap-2">
              {!loading && requests.items.length === 0 && followers.items.length === 0 && (
                <EmptyState icon={Bell} title="No followers yet" message="Follow requests and new followers will show up here." />
              )}
              {requests.items.map((r) => (
            <div key={r.id} className="flex items-center gap-3 px-3.5 py-2.5 rounded-[18px]" style={{ background: "var(--color-surface)" }}>
              <NotifAvatar pictureUrl={r.follower.pictureUrl} name={r.follower.name} />
              <button
                onClick={() => {
                  if (!r.follower.handle) return;
                  saveReturnScroll();
                  navigate(`/u/${r.follower.handle}`);
                }}
                className="flex-1 min-w-0 text-left"
              >
                <div className="text-[15px] font-medium truncate">{r.follower.name || `@${r.follower.handle}`}</div>
                <div className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                  {t("notifications.wantsToFollow")}
                </div>
              </button>
              {!r.isFollowingBack && r.follower.handle && (
                <button
                  disabled={busyId === r.id}
                  onClick={() => handleFollowBack(r.id, r.follower.handle!, "requests")}
                  aria-label={t("notifications.followBack")}
                  className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
                  style={{ background: "var(--color-neutral-900)" }}
                >
                  <UserPlus size={18} weight="bold" color="var(--color-neutral-400)" />
                </button>
              )}
              <button
                disabled={busyId === r.id}
                onClick={() => handleAccept(r.id)}
                aria-label={t("notifications.accept")}
                className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
                style={{ background: "color-mix(in oklab, var(--neon) 16%, transparent)" }}
              >
                <UserCircleCheck size={18} weight="bold" color="var(--color-accent)" />
              </button>
              <button
                disabled={busyId === r.id}
                onClick={() => handleReject(r.id)}
                aria-label={t("notifications.reject")}
                className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
                style={{ background: "var(--color-neutral-900)" }}
              >
                <UserCircleMinus size={18} weight="bold" color="var(--color-neutral-500)" />
              </button>
            </div>
          ))}
          {requests.hasMore && <LoadMoreButton onClick={requests.loadMore} loading={requests.loadingMore} />}

          {followers.items.map((f) => (
            <SwipeToDelete
              key={f.id}
              onDelete={() => handleDismissFollower(f.id)}
              onClick={() => {
                if (!f.follower.handle) return;
                saveReturnScroll();
                navigate(`/u/${f.follower.handle}`);
              }}
            >
              <div className="flex items-center gap-3 px-3.5 py-2.5 text-left cursor-pointer" style={{ background: "var(--color-surface)" }}>
                <NotifAvatar pictureUrl={f.follower.pictureUrl} name={f.follower.name} />
                <div className="flex-1 min-w-0">
                  <div className="text-[15px] font-medium truncate">{f.follower.name || `@${f.follower.handle}`}</div>
                  <div className="text-xs flex items-center gap-1" style={{ color: "var(--color-neutral-500)" }}>
                    <UserPlus size={11} weight="bold" /> {t("notifications.startedFollowing")} · {formatDateEU(f.createdAt)}
                  </div>
                </div>
                {!f.isFollowingBack && f.follower.handle && (
                  <button
                    disabled={busyId === f.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleFollowBack(f.id, f.follower.handle!, "followers");
                    }}
                    className="shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold"
                    style={{ background: "var(--neon)", color: "#0a0a0a" }}
                  >
                    {t("notifications.followBack")}
                  </button>
                )}
              </div>
            </SwipeToDelete>
          ))}
          {followers.hasMore && <LoadMoreButton onClick={followers.loadMore} loading={followers.loadingMore} />}
            </div>
          )}
        </>
      )}
    </div>
  );
}
