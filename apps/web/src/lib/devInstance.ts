// Dev and prod share the exact same bundle — the only thing that actually
// differs at runtime is which port served it (see launcher/dev-instance.js:
// prod is 5173, dev is 5174). Used to gate features that aren't ready for
// real users yet (see DevBadge.tsx, WorkoutHub's Stretches card,
// ActiveSession's warm-up/cooldown cards).
const DEV_WEB_PORT = "5174";

export function isDevInstance(): boolean {
  return typeof window !== "undefined" && window.location.port === DEV_WEB_PORT;
}
