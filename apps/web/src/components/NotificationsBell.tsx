import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell } from "@phosphor-icons/react";
import { getFollowRequests, getFollowers, getUnreadNotificationCount } from "../api";
import { getFollowersLastSeen } from "../lib/notifications";
import { useT } from "../i18n/I18nContext";

// Pending follow requests (private account owner has to approve) and new
// followers (public accounts auto-accept, so they'd otherwise have zero
// visibility) used to only surface buried inside Account Settings. This bell
// lives next to Home's search/filter buttons so a badge count is the first
// thing seen on open, per the user's "it looks hidden" feedback.
export function NotificationsBell() {
  const navigate = useNavigate();
  const { t } = useT();
  const [count, setCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    // 200 is just "big enough to not undercount the badge" — the actual
    // Notifications page paginates these lists 10 at a time.
    Promise.all([getFollowRequests(0, 200), getFollowers(0, 200), getUnreadNotificationCount()])
      .then(([requests, followers, unread]) => {
        if (cancelled) return;
        const lastSeen = getFollowersLastSeen();
        const newFollowers = followers.items.filter((f) => new Date(f.createdAt) > lastSeen).length;
        setCount(requests.items.length + newFollowers + unread.count);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <button
      onClick={() => navigate("/notifications")}
      aria-label={t("notifications.title")}
      className="relative w-12 h-12 shrink-0 rounded-full flex items-center justify-center"
      style={{ background: "var(--color-surface)", color: "var(--color-text)" }}
    >
      <Bell size={22} weight={count > 0 ? "fill" : "regular"} />
      {count > 0 && (
        <span
          className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full text-[11px] font-bold flex items-center justify-center"
          style={{ background: "var(--neon)", color: "#0a0a0a" }}
        >
          {count > 9 ? "9+" : count}
        </span>
      )}
    </button>
  );
}
