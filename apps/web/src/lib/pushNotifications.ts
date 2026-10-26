import { getVapidPublicKey, subscribePush, scheduleRestEndPush as apiScheduleRestEndPush, cancelRestEndPush as apiCancelRestEndPush } from "../api";

// pushManager.subscribe() needs the VAPID key as a raw Uint8Array, not the
// base64url string the server hands back.
function urlBase64ToUint8Array(base64Url: string): Uint8Array {
  const padding = "=".repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

let subscribeAttempted = false;

// Ensures this device has a live push subscription registered against the
// logged-in user — idempotent (browsers return the existing subscription if
// one's already active) and safe to call repeatedly; only actually does
// network work once per page load via `subscribeAttempted`. Requires
// Notification permission to already be granted (see
// workoutNotification.ts's requestNotificationPermission, called alongside
// this) — pushManager.subscribe() throws without it.
export async function ensurePushSubscribed(): Promise<void> {
  if (subscribeAttempted) return;
  subscribeAttempted = true;
  try {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;
    if (Notification.permission !== "granted") return;
    const registration = await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      const { publicKey } = await getVapidPublicKey();
      if (!publicKey) return;
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource,
      });
    }
    const json = subscription.toJSON();
    if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) return;
    await subscribePush({ endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } });
  } catch (e) {
    console.error("Push subscribe failed", e);
  }
}

// (Re)schedules the rest-end push for `key` (the rest timer's owner entry
// id) — fire-and-forget from the caller's perspective; a failure here just
// means the in-app sound/local-notification fallback is all that fires.
export function scheduleRestEndPush(key: string, delaySeconds: number, exerciseName: string | null) {
  apiScheduleRestEndPush(key, delaySeconds, exerciseName).catch((e) => console.error("Schedule rest-end push failed", e));
}

export function cancelRestEndPush(key: string) {
  apiCancelRestEndPush(key).catch((e) => console.error("Cancel rest-end push failed", e));
}
