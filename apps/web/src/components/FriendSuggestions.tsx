import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CaretRight, Lock, Globe, UserCirclePlus, UsersThree } from "@phosphor-icons/react";
import { followUser, searchUsers, UserSearchResult } from "../api";
import { saveReturnScroll } from "../lib/returnScroll";
import { useT } from "../i18n/I18nContext";

// Home's "People you may know" row — a handful of accounts not yet followed,
// so growing your friends list doesn't require remembering to go find Find
// Friends. Quietly disappears once there's no one left to suggest (e.g. a
// brand-new, still-empty instance, or everyone's already followed).
export function FriendSuggestions() {
  const navigate = useNavigate();
  const { t } = useT();
  const [suggestions, setSuggestions] = useState<UserSearchResult[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    searchUsers(undefined, 12)
      .then((users) => setSuggestions(users.filter((u) => u.followStatus === "none").slice(0, 8)))
      .catch(() => {});
  }, []);

  async function handleFollow(user: UserSearchResult) {
    setBusyId(user.id);
    try {
      await followUser(user.handle);
      setSuggestions((list) => list.filter((u) => u.id !== user.id));
    } catch {
      // leave it in the list — tapping Follow again just retries
    } finally {
      setBusyId(null);
    }
  }

  if (suggestions.length === 0) return null;

  return (
    <div className="flex flex-col gap-2.5 px-4 mb-6">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-[15px] font-semibold">
          <UsersThree size={17} weight="bold" color="var(--color-accent)" />
          {t("home.friendSuggestions")}
        </span>
        <button onClick={() => navigate("/friends")} className="flex items-center gap-0.5 text-xs font-semibold" style={{ color: "var(--color-accent)" }}>
          {t("home.seeAll")} <CaretRight size={11} weight="bold" />
        </button>
      </div>
      <div className="flex gap-2.5 overflow-x-auto pb-1 -mx-4 px-4">
        {suggestions.map((user) => (
          <div
            key={user.id}
            className="shrink-0 w-[136px] flex flex-col items-center gap-2 p-3 rounded-[20px] text-center"
            style={{ background: "var(--color-surface)" }}
          >
            <button
              onClick={() => {
                saveReturnScroll();
                navigate(`/u/${user.handle}`);
              }}
              className="flex flex-col items-center gap-2"
            >
              {user.pictureUrl ? (
                <img src={user.pictureUrl} alt="" className="w-14 h-14 rounded-full object-cover" />
              ) : (
                <span className="w-14 h-14 rounded-full flex items-center justify-center font-bold text-lg" style={{ background: "var(--neon)", color: "#0a0a0a" }}>
                  {(user.name || user.handle)[0]?.toUpperCase()}
                </span>
              )}
              <span className="flex flex-col gap-0.5">
                <span className="text-[13px] font-medium leading-tight truncate max-w-[110px]">{user.name || `@${user.handle}`}</span>
                <span className="text-[11px] flex items-center justify-center gap-1" style={{ color: "var(--color-neutral-500)" }}>
                  @{user.handle} {user.visibility === "public" ? <Globe size={10} weight="bold" /> : <Lock size={10} weight="bold" />}
                </span>
              </span>
            </button>
            <button
              disabled={busyId === user.id}
              onClick={() => handleFollow(user)}
              className="w-full h-8 rounded-full text-xs font-semibold btn-primary flex items-center justify-center gap-1"
            >
              <UserCirclePlus size={13} weight="bold" /> {t("friends.follow")}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
