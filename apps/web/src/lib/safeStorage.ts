// A raw `localStorage.setItem` throws synchronously once the origin's quota
// is full (seen in practice on phones after enough workout history/offline
// cache has piled up: "Failed to execute 'setItem' on 'Storage': Setting the
// value of '...' exceeded the quota"). Thrown from inside a render-adjacent
// effect, that's an uncaught exception that takes the whole app down via the
// nearest error boundary — for state that's just a local convenience
// (resume a rest timer, remember a scroll position, etc.), losing the write
// is far better than crashing the page over it.
// The cache key offline.ts's own writeJson() evicts first when it hits this
// same quota — duplicated here (rather than imported) to avoid a dependency
// from this low-level helper back onto the offline-cache module. Small,
// important flags written through this function (a snoozed nudge, a resumed
// rest timer) matter far more than that bulky, regenerable cache entry, so
// it's always the first thing to sacrifice to make room.
const SESSIONS_CACHE_KEY = "gt-cache:/sessions";
const CACHE_PREFIX = "gt-cache";

// Evicting just the one bulky `/sessions` list cache turned out to not
// always be enough — a phone that's viewed many individual workouts also
// has one `gt-cache:/sessions/<id>` entry per session ever opened (see
// offline.ts's setCachedResponse), which adds up just as fast and isn't
// covered by removing the single list key. Every `gt-cache*`-prefixed key is
// regenerable (just a GET response cache, refetched from network next time
// it's needed) — if the targeted single-key eviction isn't enough, clear all
// of them as a last resort before giving up on the write entirely.
function evictAllResponseCache() {
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith(CACHE_PREFIX)) keys.push(k);
  }
  keys.forEach((k) => localStorage.removeItem(k));
}

export function safeSetItem(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (e) {
    try {
      localStorage.removeItem(SESSIONS_CACHE_KEY);
      localStorage.setItem(key, value);
      return true;
    } catch (e2) {
      try {
        evictAllResponseCache();
        localStorage.setItem(key, value);
        return true;
      } catch (e3) {
        console.warn(`localStorage.setItem("${key}") failed — continuing without it`, e3);
        return false;
      }
    }
  }
}
