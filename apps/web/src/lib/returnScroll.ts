// Lets a page remember exactly where the user was scrolled to before they tap
// away to an exercise's library detail page (a real route change, so the
// page unmounts) — restored once on return via `consumeReturnScroll`. Keyed
// by `location.hash`, NOT `location.pathname` — the app uses HashRouter, so
// every route lives under the hash (`#/exercise/123`) while the real
// `window.location.pathname` is the same literal string ("/" or similar) on
// every single page. Keying by pathname meant every page's save/restore
// shared ONE slot: navigating away from page A clobbered whatever page B had
// just saved, and the page you landed on could restore a totally unrelated
// scroll offset left behind by a previous page.
const PREFIX = "gt-return-scroll:";

export function saveReturnScroll() {
  try {
    sessionStorage.setItem(PREFIX + window.location.hash, String(window.scrollY));
  } catch {
    // storage unavailable — the return just won't restore scroll
  }
}

export function consumeReturnScroll(): number | null {
  try {
    const key = PREFIX + window.location.hash;
    const raw = sessionStorage.getItem(key);
    if (raw == null) return null;
    sessionStorage.removeItem(key);
    return Number(raw);
  } catch {
    return null;
  }
}

// Non-consuming check for "will this mount restore a scroll position" —
// used to skip per-card entrance animations on a return visit, since
// animating dozens of cards in while something else is simultaneously
// forcing window.scrollTo() in a loop is what reads as "laggy": the browser
// is fighting the scroll target against elements still growing/fading in.
export function hasPendingReturnScroll(): boolean {
  try {
    return sessionStorage.getItem(PREFIX + window.location.hash) != null;
  } catch {
    return false;
  }
}
