// Short synthesized chimes for live-workout feedback — generated via the Web
// Audio API rather than shipping an audio file, since a couple of sine-wave
// tones is both reliable (no asset to fetch/decode) and trivially tweakable.
// Only fires while the tab is actually open/foreground; there's no way to
// attach a custom sound to the OS-level notification shade (that's governed
// by the Android notification channel, not something a web page can set).
let sharedCtx: AudioContext | null = null;

function getContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx) sharedCtx = new Ctor();
  // A fresh AudioContext can start "suspended" until a user gesture resumes
  // it — a completed-set tap IS that gesture, so resume defensively every
  // call rather than requiring a separate unlock step.
  if (sharedCtx.state === "suspended") sharedCtx.resume().catch(() => {});
  return sharedCtx;
}

function tone(ctx: AudioContext, freq: number, startAt: number, durationSec: number, peakGain: number) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0, startAt);
  gain.gain.linearRampToValueAtTime(peakGain, startAt + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + durationSec);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(startAt);
  osc.stop(startAt + durationSec + 0.02);
}

// A quick two-note upward "ding" — the main feedback for ticking off a set.
export function playSetCompleteSound() {
  try {
    const ctx = getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    tone(ctx, 880, now, 0.1, 0.18);
    tone(ctx, 1320, now + 0.08, 0.14, 0.16);
  } catch {
    // Audio can throw in odd embedded/WebView contexts — never block the UI.
  }
}

// Three even beeps on the same note — deliberately more insistent than the
// set-complete ding, since this fires unattended (rest just ran out, nobody
// tapped anything) and needs to actually get noticed over gym noise.
export function playRestEndSound() {
  try {
    const ctx = getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    tone(ctx, 1046, now, 0.16, 0.22);
    tone(ctx, 1046, now + 0.22, 0.16, 0.22);
    tone(ctx, 1046, now + 0.44, 0.22, 0.22);
  } catch {
    // Audio can throw in odd embedded/WebView contexts — never block the UI.
  }
}
