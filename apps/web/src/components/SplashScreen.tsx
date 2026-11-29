import { useEffect, useState } from "react";

// Shown briefly on every fresh page load — a minimal logo mark, fading out
// into the app rather than a hard cut. Purely cosmetic, no data loading gate.
const FADE_START_MS = 700;
const UNMOUNT_MS = 1000;

export function SplashScreen({ onDone }: { onDone: () => void }) {
  const [fadingOut, setFadingOut] = useState(false);

  useEffect(() => {
    const fadeTimer = window.setTimeout(() => setFadingOut(true), FADE_START_MS);
    const doneTimer = window.setTimeout(onDone, UNMOUNT_MS);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(doneTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      // `h-dvh` (not `inset-0`, which sizes to the full layout viewport) tracks
      // the browser's actually-visible area — on a fresh reload the address
      // bar is showing, so a layout-viewport-sized box is taller than what's
      // visible and its centered content renders below the real middle.
      className={`fixed top-0 left-0 w-full h-dvh z-[100] flex flex-col items-center justify-center gap-3 transition-opacity duration-300 ${
        fadingOut ? "opacity-0" : "opacity-100"
      }`}
      style={{ background: "var(--color-bg)" }}
    >
      <div className="w-16 h-16 rounded-[20px] flex items-center justify-center" style={{ background: "var(--color-surface)" }}>
        <svg viewBox="0 0 24 24" fill="none" stroke="var(--color-accent)" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="w-8 h-8">
          <path d="M6.5 6.5v11M17.5 6.5v11M3 9v6M21 9v6M6.5 12h11" />
        </svg>
      </div>
      <div className="text-lg font-semibold tracking-wide" style={{ fontFamily: "var(--font-display)", color: "var(--color-text)" }}>
        Gym Tracker
      </div>
    </div>
  );
}
