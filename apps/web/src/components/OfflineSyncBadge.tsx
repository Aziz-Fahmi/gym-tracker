import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { CloudSlash, CloudCheck } from "@phosphor-icons/react";
import { getQueueLength, onQueueChange, flushQueue } from "../lib/offline";

// A small top-of-screen pill that appears only when there's something to say:
// either the device is offline, or there are queued changes (sets/sessions
// logged while offline) still waiting to sync. Silent and invisible the rest
// of the time — this isn't a permanent status bar.
export function OfflineSyncBadge() {
  const [pending, setPending] = useState(getQueueLength());
  const [online, setOnline] = useState(navigator.onLine);
  const [justSynced, setJustSynced] = useState(false);

  useEffect(() => {
    const unsub = onQueueChange(() => setPending(getQueueLength()));
    return () => unsub();
  }, []);

  // `navigator.onLine`/the browser's online/offline events only reflect
  // whether the OS network interface is up — over Tailscale (or any VPN),
  // that can stay "up" through a drop, or flip without ever firing the
  // corresponding event, which left this badge stuck reading "Offline" long
  // after the connection (and every other part of the app) was working fine
  // again. Actively probing the real API instead of trusting that flag is
  // what `flushQueue`'s own poll loop already does for the same reason — this
  // does the equivalent for the badge's online/offline read.
  useEffect(() => {
    let cancelled = false;
    async function probe() {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 5000);
        const res = await fetch("/api/health", { cache: "no-store", signal: controller.signal });
        clearTimeout(timeout);
        if (!cancelled) setOnline(res.ok);
      } catch {
        if (!cancelled) setOnline(false);
      }
    }
    void probe();
    const interval = setInterval(probe, 10000);
    // Browser events still trigger an immediate re-probe — they're not
    // trusted on their own, but a prompt check right when one fires (instead
    // of waiting up to 10s for the next poll) makes recovery feel instant
    // when the event does happen to be accurate.
    window.addEventListener("online", probe);
    window.addEventListener("offline", probe);
    return () => {
      cancelled = true;
      clearInterval(interval);
      window.removeEventListener("online", probe);
      window.removeEventListener("offline", probe);
    };
  }, []);

  useEffect(() => {
    if (online && pending > 0) void flushQueue();
  }, [online, pending]);

  // Flash a brief "synced" confirmation the moment the queue drains back to
  // zero after having had something in it, instead of just silently vanishing.
  const [hadPending, setHadPending] = useState(false);
  useEffect(() => {
    if (pending > 0) setHadPending(true);
    else if (hadPending) {
      setJustSynced(true);
      setHadPending(false);
      const t = setTimeout(() => setJustSynced(false), 2500);
      return () => clearTimeout(t);
    }
  }, [pending, hadPending]);

  if (online && pending === 0 && !justSynced) return null;

  const label = !online
    ? pending > 0
      ? `Offline: ${pending} change${pending === 1 ? "" : "s"} saved locally`
      : "Offline, showing last-seen data"
    : justSynced
      ? "Synced"
      : `Syncing ${pending} change${pending === 1 ? "" : "s"}…`;

  return createPortal(
    <div
      className="fixed top-0 left-0 right-0 z-40 flex justify-center pointer-events-none"
      style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 8px)" }}
    >
      <div
        className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold pointer-events-auto"
        style={{
          background: "var(--color-surface)",
          border: "1px solid var(--color-neutral-800)",
          color: justSynced ? "var(--neon)" : "var(--color-neutral-300)",
        }}
      >
        {justSynced ? <CloudCheck size={14} weight="bold" /> : <CloudSlash size={14} weight="bold" />}
        {label}
      </div>
    </div>,
    document.body
  );
}
