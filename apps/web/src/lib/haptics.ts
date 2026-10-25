// navigator.vibrate is Android Chrome/Firefox only — iOS Safari (including
// installed PWAs) has never implemented the Vibration API, so every call
// here silently no-ops on unsupported browsers instead of throwing.
function vibrate(pattern: number | number[]) {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return;
  try {
    navigator.vibrate(pattern);
  } catch {
    // some browsers throw if called outside a user gesture — ignore
  }
}

// Generic tap, wired to every <button> press app-wide (see installGlobalTapHaptics).
export function hapticTap() {
  vibrate(8);
}

// A set gets marked done during a live workout — stronger than the generic
// tap since this is the main feedback loop of an actual workout, often felt
// through a lifting glove or while gripping a bar, not just a bare fingertip.
export function hapticSetComplete() {
  vibrate(40);
}

// The workout finish is actually committed.
export function hapticFinishWorkout() {
  vibrate([40, 60, 40, 60, 40]);
}

// A set just set a new personal record.
export function hapticPR() {
  vibrate([40, 80, 40, 80, 80]);
}

// There's no single shared Button component in this app (every page renders
// its own raw <button>), so instead of migrating ~450 call sites, one capture-
// phase listener on the whole document covers every button press. It fires
// before the button's own onClick, so a more specific haptic called from that
// handler (hapticSetComplete/hapticFinishWorkout/hapticPR) simply overrides
// this generic tap an instant later — navigator.vibrate() replaces whatever
// pattern is currently running, so there's no double-buzz.
export function installGlobalTapHaptics() {
  document.addEventListener(
    "click",
    (e) => {
      if ((e.target as HTMLElement | null)?.closest("button")) hapticTap();
    },
    { capture: true }
  );
}
