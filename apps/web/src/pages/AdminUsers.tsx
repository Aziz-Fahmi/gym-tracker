import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Barbell, Crown, Globe, Lock } from "@phosphor-icons/react";
import { AdminUserDto, getAdminUsers, getUser, setUserAdmin, UserDto } from "../api";
import { BackButton } from "../components/BackButton";
import { formatDateEU } from "../lib/dateFormat";
import { useConfirm } from "../components/ConfirmDialog";
import { useT } from "../i18n/I18nContext";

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

  return (
    <div className="min-h-screen px-4 pb-10 max-w-lg mx-auto flex flex-col gap-4" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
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

      <div className="flex flex-col gap-2">
        {users?.map((u) => {
          const initial = (u.name || u.handle || u.email)[0]?.toUpperCase() ?? "?";
          return (
            <div
              key={u.id}
              onClick={() => navigate(`/settings/admin/users/${u.id}`)}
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
              </div>
              {me && u.id !== me.id && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleToggleAdmin(u);
                  }}
                  disabled={togglingId === u.id}
                  aria-label={u.isAdmin ? t("account.revokeAdmin") : t("account.makeAdmin")}
                  className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
                  style={{ background: "var(--color-neutral-900)" }}
                >
                  <Crown size={15} weight={u.isAdmin ? "fill" : "regular"} color={u.isAdmin ? "var(--neon)" : "var(--color-neutral-400)"} />
                </button>
              )}
            </div>
          );
        })}
      </div>
      {dialog}
    </div>
  );
}
