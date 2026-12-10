import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Barbell, CaretRight, Crown, Eye, Globe, Lock, Star } from "@phosphor-icons/react";
import { AdminUserDto, getAdminUsers, getUser, impersonateUser, setUserAdmin, UserDto } from "../api";
import { BackButton } from "../components/BackButton";
import { DropdownMenu } from "../components/DropdownMenu";
import { Nav } from "../components/Nav";
import { formatDateEU } from "../lib/dateFormat";
import { useConfirm } from "../components/ConfirmDialog";
import { TranslationKey, useT } from "../i18n/I18nContext";

// Moved out of AccountSettings' inline "User directory" section — its own
// page now, reached from the admin dashboard instead of a collapsible
// buried in the regular Account settings screen.
export default function AdminUsers() {
  const navigate = useNavigate();
  const { t } = useT();
  const { confirm, dialog } = useConfirm();
  const [me, setMe] = useState<UserDto | null>(null);
  const [users, setUsers] = useState<AdminUserDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  useEffect(() => {
    getUser()
      .then(setMe)
      .catch(() => {});
    getAdminUsers()
      .then(setUsers)
      .catch((e) => setError((e as Error).message));
  }, []);

  // Premium clients (the ones being actively coached) grouped first — most
  // recently active one first within that group, since that's who's most
  // likely to have new numbers worth checking in on. Everyone else keeps the
  // original (join-date) order below them.
  const { premiumUsers, otherUsers } = useMemo(() => {
    const premium = (users ?? []).filter((u) => u.isPremium);
    const other = (users ?? []).filter((u) => !u.isPremium);
    premium.sort((a, b) => {
      const at = a.lastWorkoutAt ? new Date(a.lastWorkoutAt).getTime() : 0;
      const bt = b.lastWorkoutAt ? new Date(b.lastWorkoutAt).getTime() : 0;
      return bt - at;
    });
    return { premiumUsers: premium, otherUsers: other };
  }, [users]);

  async function handleToggleAdmin(target: AdminUserDto) {
    const next = !target.isAdmin;
    const name = target.name || target.handle || target.email;
    const ok = await confirm(next ? t("account.confirmGrantAdmin").replace("{name}", name) : t("account.confirmRevokeAdmin").replace("{name}", name));
    if (!ok) return;
    setTogglingId(target.id);
    try {
      await setUserAdmin(target.id, next);
      setUsers((list) => list && list.map((u) => (u.id === target.id ? { ...u, isAdmin: next } : u)));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setTogglingId(null);
    }
  }

  async function handleImpersonate(target: AdminUserDto) {
    try {
      await impersonateUser(target.id);
      window.location.hash = "#/";
      window.location.reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className="min-h-screen px-4 pb-28 max-w-lg mx-auto flex flex-col gap-4" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <Nav />
      <div className="flex items-center gap-3 pt-3">
        <BackButton variant="plain" />
        <div className="text-2xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          {t("account.usersTitle")}
        </div>
        {users && (
          <span className="text-sm ml-auto" style={{ color: "var(--color-neutral-500)" }}>
            {users.length}
          </span>
        )}
      </div>

      {error && (
        <p className="text-sm" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      {!users && !error && (
        <p className="text-sm" style={{ color: "var(--color-neutral-500)" }}>
          {t("common.loading")}
        </p>
      )}

      {premiumUsers.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className="text-xs font-semibold px-0.5 flex items-center gap-1.5" style={{ color: "var(--color-neutral-400)" }}>
            <Star size={12} weight="fill" color="var(--neon)" />
            Premium · {premiumUsers.length}
          </span>
          <div className="flex flex-col gap-2">
            {premiumUsers.map((u) => (
              <UserRow
                key={u.id}
                u={u}
                me={me}
                togglingId={togglingId}
                onOpen={() => navigate(`/settings/admin/users/${u.id}`)}
                onToggleAdmin={() => handleToggleAdmin(u)}
                onImpersonate={() => handleImpersonate(u)}
                t={t}
              />
            ))}
          </div>
        </div>
      )}

      {otherUsers.length > 0 && (
        <div className="flex flex-col gap-2">
          {premiumUsers.length > 0 && (
            <span className="text-xs font-semibold px-0.5" style={{ color: "var(--color-neutral-400)" }}>
              Everyone else · {otherUsers.length}
            </span>
          )}
          <div className="flex flex-col gap-2">
            {otherUsers.map((u) => (
              <UserRow
                key={u.id}
                u={u}
                me={me}
                togglingId={togglingId}
                onOpen={() => navigate(`/settings/admin/users/${u.id}`)}
                onToggleAdmin={() => handleToggleAdmin(u)}
                onImpersonate={() => handleImpersonate(u)}
                t={t}
              />
            ))}
          </div>
        </div>
      )}
      {dialog}
    </div>
  );
}

const TRACK_LABEL: Record<string, string> = { bodybuilding: "Bodybuilding", powerlifting: "Powerlifting", both: "Both tracks" };

function UserRow({
  u,
  me,
  togglingId,
  onOpen,
  onToggleAdmin,
  onImpersonate,
  t,
}: {
  u: AdminUserDto;
  me: UserDto | null;
  togglingId: string | null;
  onOpen: () => void;
  onToggleAdmin: () => void;
  onImpersonate: () => void;
  t: (key: TranslationKey) => string;
}) {
  const initial = (u.name || u.handle || u.email)[0]?.toUpperCase() ?? "?";
  const isSelf = me?.id === u.id;
  const statusLabel = u.isPremium ? (u.premiumTrack ? (TRACK_LABEL[u.premiumTrack] ?? u.premiumTrack) : "Premium") : "Free";
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onOpen()}
      className="flex items-center gap-2.5 rounded-[14px] px-3.5 py-2.5 cursor-pointer"
      style={{ background: "var(--color-surface)" }}
    >
      {u.pictureUrl ? (
        <img src={u.pictureUrl} alt="" className="w-9 h-9 rounded-full object-cover shrink-0" />
      ) : (
        <span className="w-9 h-9 rounded-full flex items-center justify-center font-bold text-sm shrink-0" style={{ background: "var(--neon)", color: "#0a0a0a" }}>
          {initial}
        </span>
      )}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="text-sm font-semibold truncate">{u.name || u.handle || u.email}</span>
          {u.isAdmin && <Crown size={13} weight="fill" color="var(--neon)" />}
          {u.visibility === "public" ? <Globe size={12} color="var(--color-neutral-500)" /> : <Lock size={12} color="var(--color-neutral-500)" />}
        </div>
        <div className="text-[12px] truncate" style={{ color: "var(--color-neutral-500)" }}>
          {u.email}
          {u.handle && ` · @${u.handle}`}
        </div>
        <div className="flex items-center gap-2.5 mt-0.5 text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
          <span className="flex items-center gap-0.5">
            <Barbell size={11} weight="fill" /> {u.workoutCount}
          </span>
          <span>
            {u.followerCount} {t("account.followersShort")}
          </span>
          <span>{t("account.joinedOn").replace("{date}", formatDateEU(u.createdAt))}</span>
        </div>
        <span
          className="inline-block mt-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-full"
          style={
            u.isPremium
              ? { background: "color-mix(in oklab, var(--neon) 18%, transparent)", color: "var(--neon)" }
              : { background: "var(--color-neutral-800)", color: "var(--color-neutral-500)" }
          }
        >
          {statusLabel}
        </span>
      </div>
      {!isSelf && (
        <DropdownMenu
          items={[
            { label: "Open", icon: <CaretRight size={16} />, onSelect: onOpen },
            {
              label: u.isAdmin ? t("account.revokeAdmin") : t("account.makeAdmin"),
              icon: <Crown size={16} />,
              onSelect: onToggleAdmin,
            },
            ...(u.isAdmin
              ? []
              : [{ label: "View as this user", icon: <Eye size={16} />, onSelect: onImpersonate }]),
          ]}
          triggerClassName="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
          triggerStyle={{ background: "var(--color-neutral-900)", color: togglingId === u.id ? "var(--color-neutral-600)" : "var(--color-neutral-400)" }}
        />
      )}
    </div>
  );
}
