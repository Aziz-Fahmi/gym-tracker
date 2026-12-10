import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { AdminUserDetailDto, getAdminUser } from "../api";
import { AdminPowerSplitSection } from "../components/AdminPowerSplitSection";
import { AdminSplitsSection } from "../components/AdminSplitsSection";
import { BackButton } from "../components/BackButton";
import { Nav } from "../components/Nav";

// The dedicated home for everything about a premium account's actual plan —
// split off from AdminUserDetail.tsx (which stays "basic controls": edit
// account, reset password, view-as, make admin, grant/revoke premium +
// track) once that page got too crowded carrying both. Reached from there
// via a "Manage premium features" link, shown only once the user is
// premium — which track(s) are on decides which section(s) render below.
export default function AdminUserPremium() {
  const { id } = useParams<{ id: string }>();
  const [user, setUser] = useState<AdminUserDetailDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    getAdminUser(id)
      .then(setUser)
      .catch((e) => setError((e as Error).message));
  }, [id]);

  const showBodybuilding = user?.premiumTrack === "bodybuilding" || user?.premiumTrack === "both";
  const showPowerlifting = user?.premiumTrack === "powerlifting" || user?.premiumTrack === "both";

  return (
    <div className="min-h-screen px-4 pb-28 max-w-lg mx-auto flex flex-col gap-4" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <Nav />
      <div className="flex items-center gap-3 pt-3">
        {/* Plain history-back, not a fixed `to` — this page is only ever
            reached by a real push from AdminUserDetail's "Manage premium
            features" link, so AdminUserDetail is always the entry right
            behind it in history. A fixed `to` here used navigate() (a push,
            not a pop) every time, which — combined with the Powerlifting
            Hub/Day views popping straight back to this page — turned into an
            infinite Premium<->Detail ping-pong: each push truncated forward
            history and planted a fresh Detail entry, so "back" from Detail
            always landed on this exact Premium page again instead of ever
            reaching the user list behind it. */}
        <BackButton variant="plain" />
        <div className="flex-1 flex flex-col min-w-0">
          <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: "var(--color-accent)" }}>
            Premium
          </span>
          <span className="text-xl font-semibold truncate" style={{ fontFamily: "var(--font-display)" }}>
            {user ? user.name || user.handle || user.email : "Loading…"}
          </span>
        </div>
      </div>

      {error && (
        <p className="text-sm" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      {!user ? (
        <div className="rounded-[20px] h-32 animate-pulse" style={{ background: "var(--color-surface)" }} />
      ) : !user.isPremium ? (
        <p className="text-sm" style={{ color: "var(--color-neutral-500)" }}>
          This account isn't premium — grant it from their account page first.
        </p>
      ) : (
        <>
          {showBodybuilding && <AdminSplitsSection user={user} setUser={setUser} />}
          {showPowerlifting && <AdminPowerSplitSection user={user} />}
        </>
      )}
    </div>
  );
}
