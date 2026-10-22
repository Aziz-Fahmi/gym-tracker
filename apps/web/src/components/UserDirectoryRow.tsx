import { UserCirclePlus, UserCircleMinus, Clock, Lock, Globe } from "@phosphor-icons/react";
import { UserSearchResult } from "../api";
import { useT } from "../i18n/I18nContext";

// Shared row for anywhere a user appears in a pick-list — Find Friends' full
// directory/search results and Home's "People you may know" suggestions —
// so follow/unfollow/pending always look and behave the same.
export function UserDirectoryRow({
  user,
  busy,
  onOpen,
  onFollow,
  onUnfollow,
}: {
  user: UserSearchResult;
  busy: boolean;
  onOpen: () => void;
  onFollow: () => void;
  onUnfollow: () => void;
}) {
  const { t } = useT();
  return (
    <div className="flex items-center gap-3 px-3.5 py-2.5 rounded-[18px]" style={{ background: "var(--color-surface)" }}>
      <button onClick={onOpen} className="flex items-center gap-3 flex-1 min-w-0 text-left">
        {user.pictureUrl ? (
          <img src={user.pictureUrl} alt="" className="w-11 h-11 rounded-full object-cover shrink-0" />
        ) : (
          <span
            className="w-11 h-11 rounded-full flex items-center justify-center font-bold text-base shrink-0"
            style={{ background: "var(--neon)", color: "#0a0a0a" }}
          >
            {(user.name || user.handle)[0]?.toUpperCase()}
          </span>
        )}
        <div className="flex-1 min-w-0">
          <div className="text-[15px] font-medium truncate">{user.name || `@${user.handle}`}</div>
          <div className="text-xs flex items-center gap-1" style={{ color: "var(--color-neutral-500)" }}>
            @{user.handle} · {user.visibility === "public" ? <Globe size={11} weight="bold" /> : <Lock size={11} weight="bold" />}
          </div>
        </div>
      </button>
      {user.followStatus === "none" && (
        <button
          disabled={busy}
          onClick={onFollow}
          aria-label={t("friends.follow")}
          className="shrink-0 h-9 px-3.5 rounded-full text-[13px] btn-primary flex items-center gap-1.5"
        >
          <UserCirclePlus size={15} weight="bold" /> {t("friends.follow")}
        </button>
      )}
      {user.followStatus === "pending" && (
        <button
          disabled={busy}
          onClick={onUnfollow}
          aria-label={t("friends.pending")}
          className="shrink-0 h-9 px-3.5 rounded-full text-[13px] flex items-center gap-1.5"
          style={{ background: "var(--color-neutral-900)", color: "var(--color-neutral-400)" }}
        >
          <Clock size={15} weight="bold" /> {t("friends.pending")}
        </button>
      )}
      {user.followStatus === "accepted" && (
        <button
          disabled={busy}
          onClick={onUnfollow}
          aria-label={t("friends.following")}
          className="shrink-0 h-9 px-3.5 rounded-full text-[13px] flex items-center gap-1.5"
          style={{ background: "var(--color-neutral-900)" }}
        >
          <UserCircleMinus size={15} weight="bold" /> {t("friends.following")}
        </button>
      )}
    </div>
  );
}
