// Three jobs:
// 1. Keep the "workout in progress" notification interactive (Complete/Skip
//    action buttons) even when the app tab is backgrounded — a plain
//    page-level Notification can't have action buttons, only a
//    ServiceWorkerRegistration-issued one can.
// 2. Cache the app shell (JS/CSS/HTML/fonts) as it's fetched, so the app
//    still loads with zero signal — it just won't have anything newer than
//    the last successful load. API calls are deliberately NOT cached here;
//    that's handled at the app layer (see src/lib/offline.ts), which
//    understands response shapes well enough to apply queued writes
//    optimistically instead of just serving a stale blob.
// 3. Show the rest-end alert pushed from the server (lib/webPush.ts) — this
//    is the one path that still runs when the page/tab isn't, since the
//    push event itself is what wakes this service worker up.

const SHELL_CACHE = "gt-shell-v1";

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== SHELL_CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })()
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;

  event.respondWith(
    (async () => {
      try {
        const res = await fetch(req);
        if (res.ok) {
          const cache = await caches.open(SHELL_CACHE);
          cache.put(req, res.clone());
        }
        return res;
      } catch {
        const cached = await caches.match(req, { ignoreSearch: true });
        if (cached) return cached;
        if (req.mode === "navigate") {
          const shell = await caches.match("/index.html");
          if (shell) return shell;
        }
        throw new Error("offline and not cached");
      }
    })()
  );
});

self.addEventListener("notificationclick", (event) => {
  const action = event.action; // "complete", "skip", or "" for a plain tap
  const data = event.notification.data || {};
  event.notification.close();

  event.waitUntil(
    (async () => {
      const allClients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });

      if (allClients.length > 0) {
        // App is open somewhere (foreground or backgrounded tab) — let it
        // handle the action with its real React state (this is what actually
        // starts the visual rest timer, advances the focused exercise, etc.)
        // rather than duplicating that logic here.
        for (const client of allClients) {
          client.postMessage({ type: "gym-tracker-action", action, data });
        }
        if ("focus" in allClients[0]) allClients[0].focus();
        return;
      }

      // No open tab/window at all — best-effort fallback so the tap isn't
      // silently lost. Only "complete" has a meaningful server-side action
      // without a page to run the real UI logic; "skip" is purely a UI
      // navigation concept with nothing to do server-side.
      if (action === "complete" && data.setId) {
        try {
          await fetch(`/api/sessions/sets/${data.setId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ isDone: true }),
            credentials: "include",
          });
        } catch (e) {
          console.error("Service worker: failed to mark set done", e);
        }
      }

      if (self.clients.openWindow) {
        await self.clients.openWindow("/");
      }
    })()
  );
});

self.addEventListener("push", (event) => {
  let payload = { title: "Gym Tracker", body: "" };
  try {
    if (event.data) payload = { ...payload, ...event.data.json() };
  } catch {
    // malformed/empty push payload — fall back to the generic title/body
  }
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: "/icon.svg",
      badge: "/icon.svg",
      vibrate: [80, 60, 80],
      tag: "gym-tracker-rest-end",
    })
  );
});
