import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CaretRight, UserCircle, UsersThree, Moon, FileCsv, SlidersHorizontal, Trash, BookOpen, Info, ShieldCheck } from "@phosphor-icons/react";
import { BackButton } from "../components/BackButton";
import { getUser, logout } from "../api";
import { useT } from "../i18n/I18nContext";
import { useConfirm } from "../components/ConfirmDialog";

const ITEMS = [
  { to: "/settings/account", labelKey: "settings.account", descKey: "settings.accountDesc", icon: UserCircle },
  { to: "/friends", labelKey: "friends.title", descKey: "settings.friendsDesc", icon: UsersThree },
  { to: "/settings/theme", labelKey: "settings.theme", descKey: "settings.themeDesc", icon: Moon },
  { to: "/settings/data", labelKey: "settings.data", descKey: "settings.dataDesc", icon: FileCsv },
  { to: "/settings/parameters", labelKey: "settings.parameters", descKey: "settings.parametersDesc", icon: SlidersHorizontal },
  { to: "/settings/trash", labelKey: "settings.trash", descKey: "settings.trashDesc", icon: Trash },
  { to: "/settings/readme", labelKey: "settings.readme", descKey: "settings.readmeDesc", icon: BookOpen },
  { to: "/settings/about", labelKey: "settings.about", descKey: "settings.aboutDesc", icon: Info },
] as const;

export default function Settings() {
  const { t } = useT();
  const { confirm, dialog } = useConfirm();
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    getUser()
      .then((u) => setIsAdmin(u.isAdmin))
      .catch(() => {});
  }, []);

  async function handleLogout() {
    const ok = await confirm(t("settings.confirmLogout"), t("settings.logout"));
    if (!ok) return;
    try {
      await logout();
    } finally {
      window.location.reload();
    }
  }

  return (
    <div className="min-h-screen px-4 pb-10 max-w-lg mx-auto flex flex-col gap-4" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <div className="flex items-center gap-3 pt-3">
        <BackButton variant="plain" />
        <div className="text-2xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          {t("settings.title")}
        </div>
      </div>

      <div className="rounded-[20px] overflow-hidden" style={{ background: "var(--color-surface)" }}>
        {ITEMS.map((item, i) => (
          <Link
            key={item.to}
            to={item.to}
            className="flex items-center gap-3.5 px-4 py-3.5"
            style={{ borderTop: i > 0 ? "1px solid var(--color-neutral-800)" : undefined }}
          >
            <item.icon size={20} color="var(--color-accent)" />
            <div className="flex-1 flex flex-col gap-0.5">
              <span className="text-[15px]">{t(item.labelKey)}</span>
              <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                {t(item.descKey)}
              </span>
            </div>
            <CaretRight size={14} color="var(--color-neutral-600)" />
          </Link>
        ))}
      </div>

      {isAdmin && (
        <Link
          to="/settings/admin"
          className="rounded-[20px] flex items-center gap-3.5 px-4 py-3.5"
          style={{ background: "var(--color-surface)" }}
        >
          <ShieldCheck size={20} color="var(--color-accent)" />
          <div className="flex-1 flex flex-col gap-0.5">
            <span className="text-[15px]">Admin</span>
            <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
              Users, invites, exercise cleanup, audit log
            </span>
          </div>
          <CaretRight size={14} color="var(--color-neutral-600)" />
        </Link>
      )}

      <button onClick={handleLogout} className="w-full h-[50px] rounded-full text-[15px] font-semibold" style={{ border: "1px solid var(--color-neutral-800)", color: "var(--danger)" }}>
        {t("settings.logout")}
      </button>
      {dialog}
    </div>
  );
}
