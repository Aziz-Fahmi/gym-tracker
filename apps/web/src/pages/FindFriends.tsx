import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Check, MagnifyingGlass, PaperPlaneTilt, Prohibit, UserCircleMinus, UsersThree } from "@phosphor-icons/react";
import { blockUser, createInvite, FriendEntry, followUser, getFriends, searchUsers, unfollowUser, UserSearchResult } from "../api";
import { BackButton } from "../components/BackButton";
import { ClearButton } from "../components/ClearButton";
import { useConfirm } from "../components/ConfirmDialog";
import { DropdownMenu } from "../components/DropdownMenu";
import { EmptyState } from "../components/FeedSection";
import { UserDirectoryRow } from "../components/UserDirectoryRow";
import { shareInviteLink } from "../lib/inviteShare";
import { consumeReturnScroll, saveReturnScroll } from "../lib/returnScroll";
import { useT } from "../i18n/I18nContext";

const TAB_KEY = "gt-find-friends-tab";

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// The search icon on Home used to open an inline feed-content search; it now
// opens here instead — a dedicated "find/manage people" page with two sides,
// matching the reference layout: Suggested (people you don't yet follow, to
// grow your network) and Friends (people you do, to manage the relationship —
// view, remove, or block). Both tabs share one search bar since they're both
// just views over the same user directory, filtered differently.
export default function FindFriends() {
  const navigate = useNavigate();
  const { t } = useT();
  const { confirm, dialog } = useConfirm();
  // Persisted (not just local state) so that tapping into someone's profile
  // from either tab and then hitting back doesn't dump the user onto
  // "Suggested" — this page fully unmounts/remounts on that round trip (a
  // real route change), so plain useState would otherwise always reset.
  const [tab, setTab] = useState<"suggested" | "friends">(() => {
    try {
      return sessionStorage.getItem(TAB_KEY) === "friends" ? "friends" : "suggested";
    } catch {
      return "suggested";
    }
  });
  const [query, setQuery] = useState("");
  const [suggested, setSuggested] = useState<UserSearchResult[]>([]);
  const [friends, setFriends] = useState<FriendEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);
  const [invited, setInvited] = useState(false);
  const scrollRestoredRef = useRef(false);

  async function handleInvite() {
    setInviting(true);
    setError(null);
    try {
      const invite = await createInvite({});
      const { copied } = await shareInviteLink(invite.code, t("friends.inviteShareTitle"));
      if (copied) {
        setInvited(true);
        setTimeout(() => setInvited(false), 1500);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setInviting(false);
    }
  }

  // The full directory loads immediately (no query required) so there's
  // always something to browse; typing re-runs the same call with a search
  // term, debounced like the exercise library's own query-driven refresh.
  useEffect(() => {
    let cancelled = false;
    const q = query.trim();
    const run = () =>
      searchUsers(q || undefined)
        .then((r) => !cancelled && setSuggested(r.filter((u) => u.followStatus !== "accepted")))
        .catch((e) => !cancelled && setError(e.message))
        .finally(() => !cancelled && setLoading(false));

    if (!q) {
      run();
      return () => {
        cancelled = true;
      };
    }
    setLoading(true);
    sleep(300).then(() => !cancelled && run());
    return () => {
      cancelled = true;
    };
  }, [query]);

  useEffect(() => {
    if (tab !== "friends") return;
    getFriends()
      .then(setFriends)
      .catch((e) => setError(e.message));
  }, [tab]);

  useEffect(() => {
    try {
      sessionStorage.setItem(TAB_KEY, tab);
    } catch {
      // ignore — worst case the tab just doesn't survive a remount
    }
  }, [tab]);

  // Restores scroll position after returning from a profile opened from
  // either tab — a real route change, so this page unmounts.
  useEffect(() => {
    if (scrollRestoredRef.current || loading) return;
    scrollRestoredRef.current = true;
    const y = consumeReturnScroll(window.location.pathname);
    if (y) requestAnimationFrame(() => window.scrollTo(0, y));
  }, [loading]);

  async function handleFollow(user: UserSearchResult) {
    setBusyId(user.id);
    try {
      const res = await followUser(user.handle);
      setSuggested((list) => list.map((u) => (u.id === user.id ? { ...u, followStatus: res.status } : u)));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleUnfollow(user: UserSearchResult) {
    setBusyId(user.id);
    try {
      await unfollowUser(user.handle);
      setSuggested((list) => list.map((u) => (u.id === user.id ? { ...u, followStatus: "none" } : u)));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleRemoveFriend(friend: FriendEntry) {
    if (!friend.handle) return;
    const ok = await confirm(t("friends.confirmRemove"), t("friends.remove"));
    if (!ok) return;
    setBusyId(friend.id);
    try {
      await unfollowUser(friend.handle);
      setFriends((list) => list.filter((f) => f.id !== friend.id));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleBlockFriend(friend: FriendEntry) {
    if (!friend.handle) return;
    const ok = await confirm(t("friends.confirmBlock"), t("friends.block"));
    if (!ok) return;
    setBusyId(friend.id);
    try {
      await blockUser(friend.handle);
      setFriends((list) => list.filter((f) => f.id !== friend.id));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  const q = query.trim().toLowerCase();
  const visibleFriends = q
    ? friends.filter((f) => f.name?.toLowerCase().includes(q) || f.handle?.toLowerCase().includes(q))
    : friends;

  return (
    <div className="min-h-screen px-4 pb-10 max-w-lg mx-auto flex flex-col gap-4" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <div className="flex items-center gap-3 pt-3">
        <BackButton variant="plain" />
        <div className="text-2xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          {t("friends.title")}
        </div>
      </div>

      <div className="relative">
        <MagnifyingGlass size={16} style={{ position: "absolute", left: 16, top: 15, color: "var(--color-neutral-500)" }} />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("friends.searchPlaceholder")}
          className="w-full h-[46px] pl-[42px] pr-9 rounded-full text-[15px] outline-none"
          style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-surface)", color: "var(--color-text)" }}
        />
        {query && <ClearButton onClear={() => setQuery("")} style={{ right: 14 }} />}
      </div>

      <div className="grid grid-cols-2 gap-2 p-1 rounded-full" style={{ background: "var(--color-surface)" }}>
        {(["suggested", "friends"] as const).map((key) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className="h-10 rounded-full text-sm font-semibold"
            style={{
              background: tab === key ? "var(--neon)" : "transparent",
              color: tab === key ? "#0a0a0a" : "var(--color-neutral-400)",
            }}
          >
            {key === "suggested" ? t("friends.tabSuggested") : t("friends.tabFriends")}
          </button>
        ))}
      </div>

      {error && (
        <p className="text-sm" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      {tab === "suggested" ? (
        <div className="flex flex-col gap-1.5">
          <button
            onClick={handleInvite}
            disabled={inviting}
            className="flex items-center gap-3 px-3.5 py-2.5 rounded-[18px] text-left"
            style={{ background: "var(--color-surface)" }}
          >
            <span className="w-11 h-11 rounded-full flex items-center justify-center shrink-0" style={{ background: "var(--color-neutral-800)" }}>
              {invited ? <Check size={18} weight="bold" color="var(--neon)" /> : <PaperPlaneTilt size={18} weight="fill" color="var(--color-accent)" />}
            </span>
            <span className="flex-1 flex flex-col">
              <span className="text-[15px] font-medium">{t("friends.inviteFriend")}</span>
              <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                {inviting ? t("common.loading") : invited ? t("friends.inviteCopied") : t("friends.inviteSubtitle")}
              </span>
            </span>
          </button>

          {!loading && suggested.length === 0 && (
            <EmptyState icon={UsersThree} title={t("friends.noResults")} message={t("friends.noResultsDesc")} />
          )}

          {suggested.map((user) => (
            <UserDirectoryRow
              key={user.id}
              user={user}
              busy={busyId === user.id}
              onOpen={() => {
                saveReturnScroll();
                navigate(`/u/${user.handle}`);
              }}
              onFollow={() => handleFollow(user)}
              onUnfollow={() => handleUnfollow(user)}
            />
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          {visibleFriends.length === 0 && (
            <EmptyState icon={UsersThree} title={t("friends.noFriendsYet")} message={t("friends.noFriendsYetDesc")} />
          )}
          {visibleFriends.map((friend) => (
            <div key={friend.id} className="flex items-center gap-3 px-3.5 py-2.5 rounded-[18px]" style={{ background: "var(--color-surface)" }}>
              <button
                onClick={() => {
                  saveReturnScroll();
                  navigate(`/u/${friend.handle}`);
                }}
                className="flex items-center gap-3 flex-1 min-w-0 text-left"
              >
                {friend.pictureUrl ? (
                  <img src={friend.pictureUrl} alt="" className="w-11 h-11 rounded-full object-cover shrink-0" />
                ) : (
                  <span
                    className="w-11 h-11 rounded-full flex items-center justify-center font-bold text-base shrink-0"
                    style={{ background: "var(--neon)", color: "#0a0a0a" }}
                  >
                    {(friend.name || friend.handle || "?")[0]?.toUpperCase()}
                  </span>
                )}
                <div className="flex-1 min-w-0">
                  <div className="text-[15px] font-medium truncate">{friend.name || `@${friend.handle}`}</div>
                  <div className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                    @{friend.handle}
                  </div>
                </div>
              </button>
              <DropdownMenu
                items={[
                  { label: t("friends.remove"), icon: <UserCircleMinus size={16} />, onSelect: () => handleRemoveFriend(friend) },
                  { label: t("friends.block"), icon: <Prohibit size={16} />, onSelect: () => handleBlockFriend(friend), danger: true },
                ]}
              />
            </div>
          ))}
        </div>
      )}
      {dialog}
    </div>
  );
}
