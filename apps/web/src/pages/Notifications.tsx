import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell, CaretRight, ChatCircle, Lightning, ThumbsUp, UserCircleCheck, UserCircleMinus, UserPlus } from "@phosphor-icons/react";
import {
  acceptFollowRequest,
  deleteNotification,
  followUser,
  FollowerEntry,
  FollowRequest,
  getFollowers,
  getFollowRequests,
  getNotifications,
  markNotificationsRead,
  NotificationDto,
  rejectFollowRequest,
} from "../api";
import { BackButton } from "../components/BackButton";
import { EmptyState } from "../components/FeedSection";
import { SwipeToDelete } from "../components/SwipeToDelete";
import { formatDateEU } from "../lib/dateFormat";
import { dismissFollowerEntry, getDismissedFollowerIds, markFollowersSeen } from "../lib/notifications";
import { consumeReturnScroll, saveReturnScroll } from "../lib/returnScroll";
import { useT } from "../i18n/I18nContext";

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

// The dedicated home for everything the Settings-buried follow-requests card
// used to hide: pending requests to approve/reject, plus (new) a feed of
// who's recently started following you — the latter previously had zero
// visibility for public accounts, since those follows auto-accept silently.
export default function Notifications() {
  const navigate = useNavigate();
  const { t } = useT();
  const [requests, setRequests] = useState<FollowRequest[]>([]);
  const [followers, setFollowers] = useState<FollowerEntry[]>([]);
  const [notifications, setNotifications] = useState<NotificationDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const scrollRestoredRef = useRef(false);

  function handleDeleteNotification(id: string) {
    const prev = notifications;
    setNotifications((list) => list.filter((n) => n.id !== id));
    deleteNotification(id).catch(() => setNotifications(prev));
  }

  function handleDismissFollower(id: string) {
    dismissFollowerEntry(id);
    setFollowers((list) => list.filter((f) => f.id !== id));
  }

  useEffect(() => {
    Promise.all([getFollowRequests(), getFollowers(), getNotifications()])
      .then(([r, f, n]) => {
        const dismissed = getDismissedFollowerIds();
        setRequests(r);
        setFollowers(f.filter((entry) => !dismissed.has(entry.id)));
        setNotifications(n);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
    // Opening this page is the "read" action — clears the bell badge for
    // both halves: the local "last seen" marker for followers, and the
    // server-persisted `read` flag for like/comment notifications.
    markFollowersSeen();
    markNotificationsRead().catch(() => {});
  }, []);

  // Restores scroll position after returning from a follower/requester's
  // profile — a real route change, so this page unmounts.
  useEffect(() => {
    if (scrollRestoredRef.current || loading) return;
    scrollRestoredRef.current = true;
    const y = consumeReturnScroll();
    if (y) requestAnimationFrame(() => window.scrollTo(0, y));
  }, [loading]);

  async function handleAccept(id: string) {
    setBusyId(id);
    try {
      await acceptFollowRequest(id);
      const accepted = requests.find((r) => r.id === id);
      setRequests((list) => list.filter((r) => r.id !== id));
      if (accepted)
        setFollowers((list) => [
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
      setRequests((list) => list.filter((r) => r.id !== id));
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
      if (scope === "requests") setRequests((list) => list.map((r) => (r.id === id ? { ...r, isFollowingBack: true } : r)));
      else setFollowers((list) => list.map((f) => (f.id === id ? { ...f, isFollowingBack: true } : f)));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyId(null);
    }
  }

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

      {!loading && requests.length > 0 && (
        <div className="flex flex-col gap-2">
          <div className="text-[13px] font-semibold px-1" style={{ color: "var(--color-neutral-400)" }}>
            {t("notifications.requests")}
          </div>
          {requests.map((r) => (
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
        </div>
      )}

      {!loading && notifications.length > 0 && (
        <div className="flex flex-col gap-2">
          <div className="text-[13px] font-semibold px-1" style={{ color: "var(--color-neutral-400)" }}>
            Activity
          </div>
          {notifications.map((n) => {
            const who = n.actor.name || (n.actor.handle ? `@${n.actor.handle}` : "Someone");
            if (n.type === "bodybuildingSplitUpdated") {
              return (
                <SwipeToDelete key={n.id} onDelete={() => handleDeleteNotification(n.id)} onClick={() => navigate("/workout/bodybuilding")}>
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
            if (n.type === "powerSplitWeekCompleted" || n.type === "bodybuildingWeekCompleted") {
              // Power Split's numbers (next week's %TM-derived weights) are
              // edited right from its own hub — same place AdminPowerSplitSection's
              // "Open in Powerlifting Hub" link goes. Bodybuilding has no
              // per-week numbers of its own to edit there (every week shows
              // the same template) — the actual place to change what's
              // prescribed going forward is the split editor itself, the
              // same "Edit" action AdminSplitsSection's own list uses.
              const coachPath =
                n.type === "powerSplitWeekCompleted"
                  ? `/workout/power-split?forUserId=${n.actor.id}`
                  : `/routines/${n.bodybuildingProgramId}/edit?forUserId=${n.actor.id}`;
              const splitLabel = n.type === "powerSplitWeekCompleted" ? "Powerlifting Split" : "Bodybuilding Split";
              return (
                <SwipeToDelete
                  key={n.id}
                  onDelete={() => handleDeleteNotification(n.id)}
                  onClick={() => navigate(coachPath, { state: { forUserName: who } })}
                >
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
                        <span className="font-medium">{who}</span> completed Week {n.powerSplitWeekNumber} of their {splitLabel}
                      </div>
                      <div className="text-xs flex items-center gap-1 mt-0.5 font-semibold" style={{ color: "var(--color-accent)" }}>
                        Update their next week <CaretRight size={11} weight="bold" />
                      </div>
                    </div>
                  </div>
                </SwipeToDelete>
              );
            }
            const postPath = n.sessionId ? `/session/${n.sessionId}?readonly=1` : `/activity/${n.activityLogId}?readonly=1`;
            return (
              <SwipeToDelete
                key={n.id}
                onDelete={() => handleDeleteNotification(n.id)}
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
                      <span className="font-medium">{who}</span> {n.type === "like" ? "liked your workout" : "commented on your workout"}
                    </div>
                    {n.type === "comment" && n.commentText && (
                      <div className="text-xs truncate" style={{ color: "var(--color-neutral-500)" }}>
                        "{n.commentText}"
                      </div>
                    )}
                    <div className="text-xs flex items-center gap-1 mt-0.5" style={{ color: "var(--color-neutral-500)" }}>
                      {n.type === "like" ? <ThumbsUp size={11} weight="bold" /> : <ChatCircle size={11} weight="bold" />} {formatDateEU(n.createdAt)}
                    </div>
                  </div>
                </div>
              </SwipeToDelete>
            );
          })}
        </div>
      )}

      <div className="flex flex-col gap-2">
        <div className="text-[13px] font-semibold px-1" style={{ color: "var(--color-neutral-400)" }}>
          {t("notifications.followers")}
        </div>
        {!loading && followers.length === 0 && requests.length === 0 && notifications.length === 0 && (
          <EmptyState icon={Bell} title={t("notifications.emptyTitle")} message={t("notifications.emptyDesc")} />
        )}
        {followers.map((f) => (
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
      </div>
    </div>
  );
}
