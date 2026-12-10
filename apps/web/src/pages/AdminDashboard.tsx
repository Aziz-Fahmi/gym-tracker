import { ReactNode, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Barbell, CaretRight, ClockCounterClockwise, Lightbulb, Stack, Ticket, UsersThree } from "@phosphor-icons/react";
import { getAdminUsers, getInvites, getMarkedExercises } from "../api";
import { BackButton } from "../components/BackButton";
import { Nav } from "../components/Nav";

interface Stats {
  userCount: number;
  workoutCount: number;
  pendingInvites: number;
  flaggedExercises: number;
}

const CARDS = [
  { to: "/settings/admin/users", icon: UsersThree, title: "Users", desc: "Directory, grant/revoke admin, view any account" },
  { to: "/settings/admin/invites", icon: Ticket, title: "Invites", desc: "Mint invite codes, track who's used one" },
  { to: "/settings/admin/exercise-cleanup", icon: Stack, title: "Exercise cleanup", desc: "Review duplicates, bulk-delete unused flagged exercises" },
  { to: "/settings/admin/audit", icon: ClockCounterClockwise, title: "Audit log", desc: "Every admin edit across every account" },
  { to: "/settings/admin/tips", icon: Lightbulb, title: "Tips", desc: "Manage tip categories and the tips library" },
] as const;

// Single landing page for everything admin-only — previously these four
// areas were separate sections buried inside the regular Account settings
// page (Invites/Users/Exercise-duplicates) or not reachable from anywhere in
// the UI at all (the global audit feed). One place now, gated by AdminGuard
// in App.tsx rather than an inline `user.isAdmin` check per section.
export default function AdminDashboard() {
  const navigate = useNavigate();
  const [stats, setStats] = useState<Stats | null>(null);

  useEffect(() => {
    Promise.all([getAdminUsers(), getInvites(), getMarkedExercises()])
      .then(([users, invites, marked]) => {
        setStats({
          userCount: users.length,
          workoutCount: users.reduce((sum, u) => sum + u.workoutCount, 0),
          pendingInvites: invites.filter((i) => !i.usedAt).length,
          flaggedExercises: marked.length,
        });
      })
      .catch(() => {});
  }, []);

  return (
    <div className="min-h-screen px-4 pb-28 max-w-lg mx-auto flex flex-col gap-4" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <Nav />
      <div className="flex items-center gap-3 pt-3">
        <BackButton variant="plain" />
        <div className="text-2xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          Admin
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <StatTile icon={<UsersThree size={16} weight="fill" />} value={stats?.userCount} label="Users" />
        <StatTile icon={<Barbell size={16} weight="fill" />} value={stats?.workoutCount} label="Workouts logged" />
        <StatTile icon={<Ticket size={16} weight="fill" />} value={stats?.pendingInvites} label="Unused invites" />
        <StatTile icon={<Stack size={16} weight="fill" />} value={stats?.flaggedExercises} label="Flagged exercises" />
      </div>

      <div className="rounded-[20px] overflow-hidden" style={{ background: "var(--color-surface)" }}>
        {CARDS.map((card, i) => (
          <button
            key={card.to}
            onClick={() => navigate(card.to)}
            className="w-full flex items-center gap-3.5 px-4 py-3.5 text-left"
            style={{ borderTop: i > 0 ? "1px solid var(--color-neutral-800)" : undefined }}
          >
            <span className="w-9 h-9 rounded-full flex items-center justify-center shrink-0" style={{ background: "var(--color-accent-900)" }}>
              <card.icon size={18} color="var(--color-accent)" />
            </span>
            <div className="flex-1 flex flex-col gap-0.5">
              <span className="text-[15px] font-semibold">{card.title}</span>
              <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                {card.desc}
              </span>
            </div>
            <CaretRight size={14} color="var(--color-neutral-600)" />
          </button>
        ))}
      </div>
    </div>
  );
}

function StatTile({ icon, value, label }: { icon: ReactNode; value: number | undefined; label: string }) {
  return (
    <div className="rounded-2xl p-3 flex flex-col gap-1.5" style={{ background: "var(--color-surface)" }}>
      <span className="w-7 h-7 rounded-full flex items-center justify-center" style={{ background: "var(--color-accent-900)", color: "var(--color-accent)" }}>
        {icon}
      </span>
      <span className="text-xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
        {value ?? "—"}
      </span>
      <span className="text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
        {label}
      </span>
    </div>
  );
}
