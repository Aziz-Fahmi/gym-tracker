import { ReactNode, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { Trophy, X } from "@phosphor-icons/react";

const AUTO_DISMISS_MS = 4500;

const CONFETTI_COLORS = ["var(--neon)", "var(--color-accent)", "#f4f4f0"];
const CONFETTI_COUNT = 16;

function badgeLabel(badges: number[]): string {
  // Sorted descending so "New 5RM & 1RM PR" reads heaviest-first.
  const sorted = [...badges].sort((a, b) => b - a);
  return sorted.map((n) => `${n}RM`).join(" & ");
}

// Full-screen, momentary celebration overlay — the confetti-burst + popping
// badge card shared by every "you did a thing" moment in the app (a new PR,
// finishing a Power Split week, closing a block). Portaled to <body> like
// every other full-screen overlay here (see WeightPicker/ImageCropper notes
// on why Collapsible's overflow:hidden ancestor breaks `position: fixed`
// otherwise). `autoDismissMs: null` disables the timer for moments worth
// lingering on (e.g. a block-close summary with numbers to actually read).
export function CelebrationOverlay({
  icon,
  title,
  subtitle,
  children,
  onDone,
  autoDismissMs = AUTO_DISMISS_MS,
}: {
  icon: ReactNode;
  title: string;
  subtitle?: string;
  children?: ReactNode;
  onDone: () => void;
  autoDismissMs?: number | null;
}) {
  useEffect(() => {
    if (autoDismissMs == null) return;
    const t = setTimeout(onDone, autoDismissMs);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const confetti = useMemo(
    () =>
      Array.from({ length: CONFETTI_COUNT }, (_, i) => {
        const angle = (i / CONFETTI_COUNT) * Math.PI * 2 + Math.random() * 0.4;
        const dist = 90 + Math.random() * 70;
        return {
          id: i,
          color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
          tx: Math.cos(angle) * dist,
          ty: Math.sin(angle) * dist,
          rot: Math.round((Math.random() - 0.5) * 360),
          delay: Math.random() * 0.08,
        };
      }),
    []
  );

  return createPortal(
    <div
      className={`fixed inset-0 z-[60] flex items-center justify-center p-4 ${children ? "" : "pointer-events-none"}`}
      style={{ background: children ? "rgba(0,0,0,.6)" : undefined }}
      onClick={children ? onDone : undefined}
    >
      <div className="relative flex items-center justify-center" onClick={(e) => children && e.stopPropagation()}>
        {confetti.map((c) => (
          <span
            key={c.id}
            className="absolute w-2 h-2 rounded-sm animate-gt-confetti"
            style={
              {
                background: c.color,
                "--tx": `${c.tx}px`,
                "--ty": `${c.ty}px`,
                "--rot": `${c.rot}deg`,
                animationDelay: `${c.delay}s`,
              } as React.CSSProperties
            }
          />
        ))}
        <div
          className="relative animate-gt-celebrate-badge flex flex-col items-center gap-2 rounded-[28px] px-7 py-6 text-center pointer-events-auto max-w-sm"
          style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-md)", border: "1px solid var(--color-neutral-800)" }}
        >
          <button
            onClick={onDone}
            aria-label="Dismiss"
            className="absolute top-2.5 right-2.5 w-7 h-7 rounded-full flex items-center justify-center"
            style={{ background: "var(--color-neutral-900)", color: "var(--color-neutral-400)" }}
          >
            <X size={13} weight="bold" />
          </button>
          <span className="w-14 h-14 rounded-full flex items-center justify-center" style={{ background: "var(--neon)" }}>
            {icon}
          </span>
          <span className="text-[20px] font-semibold leading-tight" style={{ fontFamily: "var(--font-display)", color: "var(--color-text)" }}>
            {title}
          </span>
          {subtitle && (
            <span className="text-[13px] leading-snug" style={{ color: "var(--color-neutral-400)" }}>
              {subtitle}
            </span>
          )}
          {children}
        </div>
      </div>
    </div>,
    document.body
  );
}

export function PRCelebration({ badges, exerciseName, onDone }: { badges: number[]; exerciseName: string; onDone: () => void }) {
  return (
    <CelebrationOverlay icon={<Trophy size={28} weight="fill" color="#0a0a0a" />} title={`New ${badgeLabel(badges)} PR!`} subtitle={exerciseName} onDone={onDone} />
  );
}
