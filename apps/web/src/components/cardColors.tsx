import { safeSetItem } from "../lib/safeStorage";

// Selectable accent colors for the profile card's gradient/glow treatment —
// independent of the avatar frame (cardBackgrounds.tsx). Same gradient/glow
// "shape" as the original neon design, just re-tinted, so every variant still
// reads as the app's own look rather than a clashing theme.
export interface CardColorDef {
  id: string;
  name: string;
  accent: string;
}

export const CARD_COLORS: CardColorDef[] = [
  // Fixed hex (not `var(--neon)`) so this swatch keeps showing the app's
  // true original green even while a different color's live-preview has
  // temporarily overridden `--neon` globally — otherwise this swatch would
  // visually "become" whatever color is currently active and be
  // indistinguishable from it. Matches index.css's own `--neon: #e2ff1a`.
  { id: "neon", name: "Neon", accent: "#e2ff1a" },
  { id: "crimson", name: "Crimson", accent: "#ff4d4d" },
  { id: "azure", name: "Azure", accent: "#38bdf8" },
  { id: "violet", name: "Violet", accent: "#a78bfa" },
  { id: "amber", name: "Amber", accent: "#fbbf24" },
  { id: "rose", name: "Rose", accent: "#fb7185" },
  { id: "teal", name: "Teal", accent: "#2dd4bf" },
  { id: "gold", name: "Gold", accent: "#e8c15a" },
  { id: "ice", name: "Ice", accent: "#7dd3fc" },
  { id: "magenta", name: "Magenta", accent: "#e879f9" },
];

export function getCardColor(id: string | null | undefined): CardColorDef {
  return CARD_COLORS.find((c) => c.id === id) ?? CARD_COLORS[0];
}

// Deterministic per-item accent pick from this same palette — used to give
// each activity card its own tint (icon badge) so a multi-activity workout
// reads as visually distinct cards instead of uniform gray boxes, without
// needing a dedicated "category" field on ActivityDto. Same seed always maps
// to the same color, so a given activity's tint doesn't shuffle on reload.
export function tintForSeed(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return CARD_COLORS[hash % CARD_COLORS.length].accent;
}

// Mirrors lib/theme.ts's getTheme()/setTheme() split for the same reason:
// App.tsx only learns the user's real cardColor after an async getUser()
// call resolves, so on every full reload the page briefly painted the
// stylesheet's default neon before snapping to the user's actual color once
// that fetch landed. Caching the last-confirmed id lets index.html's inline
// script (see there) apply it before first paint, same fix as the light/dark
// flash. Only ever written from a confirmed value (the fresh getUser() fetch,
// or a successful save) — never from AccountSettings' live color-preview,
// which is intentionally ephemeral.
const CACHE_KEY = "gym-tracker-card-color";

export function getCachedCardColor(): string | null {
  try {
    return localStorage.getItem(CACHE_KEY);
  } catch {
    return null;
  }
}

function setCachedCardColor(id: string | null | undefined) {
  try {
    // A bare localStorage.setItem here silently swallowed a quota-exceeded
    // exception (common on phones once offline/session caches pile up — see
    // safeStorage.ts) and never persisted the color, so every refresh fell
    // back to the stylesheet's default neon with no way to recover short of
    // the user clearing site data. safeSetItem evicts the regenerable
    // response cache first and retries, same fix theme.ts's setTheme uses.
    if (id) safeSetItem(CACHE_KEY, id);
    else localStorage.removeItem(CACHE_KEY);
  } catch {
    // storage unavailable entirely — just means the pre-paint cache won't apply
  }
}

// The card's gradient background, border and ambient-glow-blob background,
// built from the chosen accent — shared by UserCard and AccountSettings so
// both stay in sync pixel-for-pixel.
export function cardColorStyle(id: string | null | undefined) {
  const { accent } = getCardColor(id);
  return {
    background: `linear-gradient(165deg, color-mix(in oklab, ${accent} 20%, var(--color-surface)) 0%, var(--color-surface) 46%)`,
    border: `1px solid color-mix(in oklab, ${accent} 22%, var(--color-neutral-800))`,
    glow: `color-mix(in oklab, ${accent} 55%, transparent)`,
  };
}

// Recolors the WHOLE app to the chosen card color by overriding the neon
// accent custom properties on the document root — every button/icon/progress
// bar using var(--neon) or var(--color-accent*) picks it up automatically,
// no per-component changes needed. "neon"/null reverts to the stylesheet's
// own defaults rather than setting them explicitly, since the "neon" swatch's
// accent is itself `var(--neon)` — setting `--neon` to `var(--neon)` would be
// a self-reference the browser can't resolve (it'd fall back to transparent,
// breaking every accent-colored element in the app).
// `persist` caches the id (see getCachedCardColor above) so a later reload
// can apply it before first paint — pass true only for a confirmed value
// (the real fetched/saved user), never for AccountSettings' live preview.
export function applyAppTheme(id: string | null | undefined, persist = false) {
  if (persist) setCachedCardColor(id);
  const root = document.documentElement.style;
  const vars = ["--neon", "--color-accent", "--color-accent-100", "--color-accent-200", "--color-accent-300", "--color-accent-400", "--color-accent-500", "--color-accent-600", "--color-accent-700", "--color-accent-800", "--color-accent-900"];
  if (!id || id === "neon") {
    vars.forEach((v) => root.removeProperty(v));
    return;
  }
  const { accent } = getCardColor(id);
  root.setProperty("--neon", accent);
  root.setProperty("--color-accent", accent);
  root.setProperty("--color-accent-100", `color-mix(in oklab, ${accent} 12%, white)`);
  root.setProperty("--color-accent-200", `color-mix(in oklab, ${accent} 28%, white)`);
  root.setProperty("--color-accent-300", `color-mix(in oklab, ${accent} 50%, white)`);
  root.setProperty("--color-accent-400", accent);
  root.setProperty("--color-accent-500", `color-mix(in oklab, ${accent} 88%, black)`);
  root.setProperty("--color-accent-600", `color-mix(in oklab, ${accent} 68%, black)`);
  root.setProperty("--color-accent-700", `color-mix(in oklab, ${accent} 48%, black)`);
  root.setProperty("--color-accent-800", `color-mix(in oklab, ${accent} 28%, black)`);
  root.setProperty("--color-accent-900", `color-mix(in oklab, ${accent} 14%, black)`);
}
