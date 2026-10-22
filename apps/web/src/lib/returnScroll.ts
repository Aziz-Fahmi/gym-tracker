// Lets a page remember exactly where the user was scrolled to before they tap
// away to an exercise's library detail page (a real route change, so the
// page unmounts) — restored once on return via `consumeReturnScroll`, keyed
// by pathname since several pages (ActiveSession, CreateRoutine) use this.
const PREFIX = "gt-return-scroll:";

export function saveReturnScroll() {
  try {
    sessionStorage.setItem(PREFIX + window.location.pathname, String(window.scrollY));
  } catch {
    // storage unavailable — the return just won't restore scroll
  }
}

export function consumeReturnScroll(pathname: string): number | null {
  try {
    const key = PREFIX + pathname;
    const raw = sessionStorage.getItem(key);
    if (raw == null) return null;
    sessionStorage.removeItem(key);
    return Number(raw);
  } catch {
    return null;
  }
}
