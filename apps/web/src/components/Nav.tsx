import { createPortal } from "react-dom";
import { NavLink, useLocation } from "react-router-dom";
import { Barbell, ChartLineUp, House, User } from "@phosphor-icons/react";
import { useT } from "../i18n/I18nContext";

const links: Array<{ to: string; key: "nav.home" | "nav.workout" | "nav.progress" | "nav.profile"; end?: boolean; Icon: typeof House }> = [
  { to: "/", key: "nav.home", end: true, Icon: House },
  { to: "/workout", key: "nav.workout", Icon: Barbell },
  { to: "/progress", key: "nav.progress", Icon: ChartLineUp },
  { to: "/profile", key: "nav.profile", Icon: User },
];

// Floating pill tab bar — Nocturne design. The active tab grows (flex 1.8 vs
// 1), gets a solid neon-accent pill behind it, and reveals its label; inactive
// tabs stay icon-only. See design-handoff .../Gym Tracker App.dc.html ~L664.
// Portaled straight to <body> — a page whose root has any active CSS
// transform (e.g. the `animate-gt-page` entrance animation on
// ExerciseLibraryPage/ExerciseDetail/etc.) becomes the containing block for
// any `position: fixed` descendant for as long as that transform is active,
// which made this bar render pinned to the bottom of that specific page's
// box instead of the viewport — scrolling away with the page instead of
// staying docked. Same fix as every other full-screen overlay in this app
// (WeightPicker, ImageCropper, PRCelebration, ...).
export function Nav() {
  const location = useLocation();
  const { t } = useT();
  return createPortal(
    <nav
      className="fixed left-4 right-4 bottom-3.5 z-30 flex items-center justify-between gap-1.5 p-1.5 rounded-full max-w-lg mx-auto"
      style={{
        background: "color-mix(in oklab, var(--color-neutral-900) 72%, transparent)",
        backdropFilter: "blur(14px)",
        WebkitBackdropFilter: "blur(14px)",
        boxShadow: "0 8px 24px rgba(0,0,0,.45), inset 0 0 0 1px color-mix(in oklab, var(--color-neutral-600) 35%, transparent)",
      }}
    >
      {links.map(({ to, key, end, Icon }) => {
        const isActive = end ? location.pathname === to : location.pathname.startsWith(to);
        const label = t(key);
        return (
          <NavLink
            key={to}
            to={to}
            end={end}
            className="flex items-center justify-center gap-2 h-[50px] rounded-full font-semibold text-sm transition-[flex,background] duration-200"
            style={{
              flex: isActive ? "1.8 1 0" : "1 1 0",
              background: isActive ? "var(--neon)" : "transparent",
              color: isActive ? "#0a0a0a" : "var(--color-neutral-400)",
            }}
            aria-label={label}
          >
            <Icon size={21} weight={isActive ? "fill" : "regular"} />
            {isActive && <span>{label}</span>}
          </NavLink>
        );
      })}
    </nav>,
    document.body
  );
}
