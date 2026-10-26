import webpush from "web-push";
import { prisma } from "./prisma";

// Real Web Push for the rest-end alert — unlike a plain client-side
// Notification call, a push sent through this can wake the service worker
// (and show a notification) even if the tab/PWA is fully backgrounded or
// the phone is locked, because the delivery is driven by the browser's push
// service, not by JS still running on the page.
//
// Scheduling is in-memory (a Map of setTimeout handles), not a persistent
// job queue — acceptable for a single self-hosted server that's expected to
// stay running, but a restart drops any pending rest-end alert. The
// client re-schedules on every rest-timer start/adjust anyway, so the
// window where this matters is just "server restarted mid-rest."
const pending = new Map<string, NodeJS.Timeout>();

let configured = false;
function ensureConfigured() {
  if (configured) return;
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY || !VAPID_SUBJECT) {
    console.warn("Web Push not configured — VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY/VAPID_SUBJECT missing from .env");
    return;
  }
  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  configured = true;
}

async function sendToUser(userId: string, payload: { title: string; body: string }) {
  ensureConfigured();
  if (!configured) return;
  const subs = await prisma.pushSubscription.findMany({ where: { userId } });
  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          JSON.stringify(payload)
        );
      } catch (e) {
        const statusCode = (e as { statusCode?: number }).statusCode;
        // 404/410 = the browser/OS has invalidated this subscription (app
        // uninstalled, permission revoked, etc.) — stop trying it.
        if (statusCode === 404 || statusCode === 410) {
          await prisma.pushSubscription.delete({ where: { id: sub.id } }).catch(() => {});
        } else {
          console.error("Web push send failed", e);
        }
      }
    })
  );
}

function scopedKey(userId: string, key: string): string {
  return `${userId}:${key}`;
}

// `key` is caller-chosen (e.g. the rest timer's owner entry id) — scoped
// internally per-user so two users' identical keys never collide.
// Re-scheduling the same key (start a new rest, adjust ±15, change the
// default duration) clears whatever was pending first.
export function scheduleRestEndPush(userId: string, key: string, delayMs: number, payload: { title: string; body: string }) {
  cancelRestEndPush(userId, key);
  const full = scopedKey(userId, key);
  const timeout = setTimeout(() => {
    pending.delete(full);
    sendToUser(userId, payload).catch((e) => console.error("Scheduled push failed", e));
  }, Math.max(0, delayMs));
  pending.set(full, timeout);
}

export function cancelRestEndPush(userId: string, key: string) {
  const full = scopedKey(userId, key);
  const existing = pending.get(full);
  if (existing) {
    clearTimeout(existing);
    pending.delete(full);
  }
}
