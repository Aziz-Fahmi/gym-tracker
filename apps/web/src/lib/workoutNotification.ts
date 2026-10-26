// Wraps the browser Notification/ServiceWorker APIs used to show a live,
// interactive "workout in progress" notification in the phone's notification
// shade. A plain `new Notification(...)` can't have action buttons — only a
// notification shown via a ServiceWorkerRegistration can — which is why this
// needs a registered service worker (see public/sw.js) rather than just the
// Notification constructor.
//
// This is Android/Chrome territory: iOS Safari doesn't support actionable web
// notifications from home-screen PWAs at all, and even on Android the OS may
// kill a backgrounded tab under aggressive battery optimization, in which case
// only the service worker's direct-fetch fallback (see sw.js) still works.

// Disabled per request — the persistent, continuously-updating live
// workout/activity notification (set details, rest countdown, action
// buttons) was unwanted, not just buggy (the silent+vibrate crash happened
// to also suppress it entirely, which is why fixing that crash made it
// reappear). Flip back to `true` to re-enable it. This does NOT gate
// showRestEndNotification below — that's a single one-shot "rest's over"
// alert, scoped much narrower than what got turned off here.
const NOTIFICATIONS_ENABLED = false;

const WORKOUT_TAG = "gym-tracker-workout";
const ACTIVITY_TAG = "gym-tracker-activity";
const REST_END_TAG = "gym-tracker-rest-end";
const INACTIVITY_TAG = "gym-tracker-inactivity";

export type WorkoutNotificationAction = "complete" | "skip" | "skip-rest";

export interface WorkoutNotificationMessage {
  type: "gym-tracker-action";
  action: WorkoutNotificationAction | "";
  data: Record<string, unknown>;
}

export function isNotificationSupported(): boolean {
  return "serviceWorker" in navigator && "Notification" in window;
}

export async function registerWorkoutServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null;
  try {
    return await navigator.serviceWorker.register("/sw.js");
  } catch (e) {
    console.error("Failed to register service worker", e);
    return null;
  }
}

// Not gated by NOTIFICATIONS_ENABLED — permission is needed for the
// rest-end alert even while the full live-notification system stays off.
export async function requestNotificationPermission(): Promise<boolean> {
  if (!("Notification" in window)) return false;
  if (Notification.permission === "granted") return true;
  if (Notification.permission === "denied") return false;
  const result = await Notification.requestPermission();
  return result === "granted";
}

async function getRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null;
  return (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.ready);
}

function formatMmSs(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export async function showWorkoutNotification(params: {
  exerciseName: string;
  entryId: string;
  sessionId: string;
  // Exactly one of these describes what to show — set details, a rest
  // countdown, or "nothing left to do here, move on" once every set in the
  // focused exercise is done. Keeping this to a single always-alive
  // notification (rather than closing it when there's nothing to show, then
  // re-opening it later) matters: closing and re-creating a tag'd
  // notification counts as "new" to Android and can alert again even with
  // `silent: true`, whereas updating an existing one never does.
  status:
    | { kind: "set"; setLabel: string; weight: number; weightUnit: string; reps: number; setId: string }
    | { kind: "resting"; remainingSeconds: number }
    | { kind: "done" };
}): Promise<void> {
  if (!NOTIFICATIONS_ENABLED) return;
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const registration = await getRegistration();
  if (!registration) return;

  const body =
    params.status.kind === "resting"
      ? `Resting: ${formatMmSs(params.status.remainingSeconds)} left`
      : params.status.kind === "done"
        ? "All sets done, tap Skip to move on"
        : `Set ${params.status.setLabel} · ${params.status.weight}${params.status.weightUnit} × ${params.status.reps} reps`;

  const actions: { action: WorkoutNotificationAction; title: string }[] =
    params.status.kind === "resting"
      ? [{ action: "skip-rest", title: "Skip rest" }]
      : params.status.kind === "done"
        ? [{ action: "skip", title: "Next exercise" }]
        : [
            { action: "complete", title: "Complete set" },
            { action: "skip", title: "Skip" },
          ];

  await registration.showNotification("Gym Tracker", {
    tag: WORKOUT_TAG,
    body: `${params.exerciseName}\n${body}`,
    icon: "/icon.svg",
    badge: "/icon.svg",
    // `requireInteraction` has no real effect on Android (there's no
    // auto-dismiss timer to prevent like there is on desktop) and dropping it
    // is a cheap hedge against it nudging the notification into a
    // higher-priority/alerting channel category on some OEM browsers.
    renotify: false,
    // `vibrate` must be omitted (not even `[]`) when `silent: true` — Chrome
    // throws synchronously ("Silent notifications are not allowed to specify
    // vibration patterns") otherwise. That threw on literally every call here
    // (every single "Complete set" tap fires this effect), which is almost
    // certainly the crash this was built to be defensive against.
    silent: true,
    data: {
      kind: "workout",
      setId: params.status.kind === "set" ? params.status.setId : null,
      entryId: params.entryId,
      sessionId: params.sessionId,
    },
    actions,
  } as NotificationOptions);
}

export async function showActivityNotification(params: {
  activityName: string;
  elapsedSeconds: number;
  activityLogId: string;
}): Promise<void> {
  if (!NOTIFICATIONS_ENABLED) return;
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const registration = await getRegistration();
  if (!registration) return;

  const h = Math.floor(params.elapsedSeconds / 3600);
  const m = Math.floor((params.elapsedSeconds % 3600) / 60);
  const s = params.elapsedSeconds % 60;
  const elapsed = h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
    : `${m}:${String(s).padStart(2, "0")}`;

  await registration.showNotification("Gym Tracker", {
    tag: ACTIVITY_TAG,
    body: `${params.activityName}\n${elapsed} elapsed`,
    icon: "/icon.svg",
    badge: "/icon.svg",
    renotify: false,
    silent: true, // no `vibrate` alongside `silent: true` — see showWorkoutNotification's note
    data: { kind: "activity", activityLogId: params.activityLogId },
    actions: [{ action: "complete", title: "Finish" }],
  } as NotificationOptions);
}

// A single one-shot "rest's over" alert — not gated by NOTIFICATIONS_ENABLED
// (see the comment on that flag), no action buttons, and left to
// auto-dismiss rather than persisting/updating like the full live
// notification does. This is what reaches you if you've left the app/locked
// the phone while resting, which the in-app sound (sound.ts) can't.
export async function showRestEndNotification(exerciseName?: string): Promise<void> {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const registration = await getRegistration();
  if (!registration) return;
  await registration.showNotification("Rest's over", {
    tag: REST_END_TAG,
    body: exerciseName ? `Back to ${exerciseName}` : "Time for your next set",
    icon: "/icon.svg",
    badge: "/icon.svg",
    vibrate: [80, 60, 80],
    data: { kind: "rest-end" },
  } as NotificationOptions);
}

// One-shot "you've gone quiet" alert — same un-gated, no-action-buttons shape
// as showRestEndNotification, so it still reaches you if the tab is
// backgrounded or the phone is locked when the 10-minute inactivity window
// elapses (see the timestamp-based check in ActiveSession.tsx).
export async function showInactivityReminderNotification(): Promise<void> {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const registration = await getRegistration();
  if (!registration) return;
  await registration.showNotification("Still training?", {
    tag: INACTIVITY_TAG,
    body: "No update in 10 minutes",
    icon: "/icon.svg",
    badge: "/icon.svg",
    vibrate: [80, 60, 80],
    data: { kind: "inactivity" },
  } as NotificationOptions);
}

export async function clearWorkoutNotification(): Promise<void> {
  const registration = await getRegistration();
  if (!registration) return;
  const notifications = await registration.getNotifications({ tag: WORKOUT_TAG });
  notifications.forEach((n) => n.close());
}

export async function clearActivityNotification(): Promise<void> {
  const registration = await getRegistration();
  if (!registration) return;
  const notifications = await registration.getNotifications({ tag: ACTIVITY_TAG });
  notifications.forEach((n) => n.close());
}

export function onWorkoutNotificationAction(callback: (message: WorkoutNotificationMessage) => void): () => void {
  if (!("serviceWorker" in navigator)) return () => {};
  const listener = (event: MessageEvent) => {
    if (event.data?.type === "gym-tracker-action") callback(event.data as WorkoutNotificationMessage);
  };
  navigator.serviceWorker.addEventListener("message", listener);
  return () => navigator.serviceWorker.removeEventListener("message", listener);
}
