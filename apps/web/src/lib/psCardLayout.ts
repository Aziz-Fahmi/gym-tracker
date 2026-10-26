import { useEffect, useState } from "react";

// Temporary, user-tunable layout for the focused exercise card's header
// (icon size, title font size, rest-timer chip size, button scale, card
// padding/corner radius) in the live Power Split workout. Two independent
// variants — main-lift cards and normal-exercise cards get their own
// ratios, since they're being redesigned separately. Same pattern as
// psColumnWidths.ts: drag on-device, report the readout, then this gets
// hardcoded as the permanent default and the store + handles get deleted.
export type PsCardLayout = {
  iconSize: number;
  titleFontSize: number;
  timerFontSize: number;
  buttonScale: number;
  cardPaddingY: number;
  cardRadius: number;
};

export type PsCardVariant = "mainLift" | "normal";

export const DEFAULT_PS_CARD_LAYOUT: PsCardLayout = {
  iconSize: 56,
  titleFontSize: 17,
  timerFontSize: 12,
  buttonScale: 1,
  cardPaddingY: 14,
  cardRadius: 22,
};

const STORAGE_PREFIX = "gt-ps-card-layout-v1-";

function load(variant: PsCardVariant): PsCardLayout {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + variant);
    if (raw) return { ...DEFAULT_PS_CARD_LAYOUT, ...JSON.parse(raw) };
  } catch {
    // ignore corrupt/missing storage
  }
  return { ...DEFAULT_PS_CARD_LAYOUT };
}

const stores: Record<PsCardVariant, { current: PsCardLayout; listeners: Set<() => void> }> = {
  mainLift: { current: load("mainLift"), listeners: new Set() },
  normal: { current: load("normal"), listeners: new Set() },
};

export function setPsCardLayoutField(variant: PsCardVariant, patch: Partial<PsCardLayout>) {
  const store = stores[variant];
  store.current = { ...store.current, ...patch };
  try {
    localStorage.setItem(STORAGE_PREFIX + variant, JSON.stringify(store.current));
  } catch {
    // ignore
  }
  store.listeners.forEach((fn) => fn());
}

export function resetPsCardLayout(variant: PsCardVariant) {
  stores[variant].current = { ...DEFAULT_PS_CARD_LAYOUT };
  try {
    localStorage.removeItem(STORAGE_PREFIX + variant);
  } catch {
    // ignore
  }
  stores[variant].listeners.forEach((fn) => fn());
}

export function usePsCardLayout(variant: PsCardVariant): PsCardLayout {
  const [layout, setLayout] = useState(stores[variant].current);
  useEffect(() => {
    const listener = () => setLayout(stores[variant].current);
    stores[variant].listeners.add(listener);
    return () => {
      stores[variant].listeners.delete(listener);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variant]);
  return layout;
}

// Shared drag-to-adjust-a-number helper for the card layout handles — each
// handle drags along one axis and feeds the raw pixel delta (scaled by
// `sensitivity`) into `onChange`, clamped to [min, max].
export function startNumericDrag(
  e: React.PointerEvent,
  startValue: number,
  onChange: (next: number) => void,
  opts: { axis?: "x" | "y"; sensitivity?: number; min?: number; max?: number } = {},
) {
  e.preventDefault();
  e.stopPropagation();
  const axis = opts.axis ?? "x";
  const sensitivity = opts.sensitivity ?? 1;
  const min = opts.min ?? -Infinity;
  const max = opts.max ?? Infinity;
  const startX = e.clientX;
  const startY = e.clientY;
  (e.target as HTMLElement).setPointerCapture(e.pointerId);
  const onMove = (ev: PointerEvent) => {
    const delta = axis === "x" ? ev.clientX - startX : ev.clientY - startY;
    const next = Math.min(Math.max(startValue + delta * sensitivity, min), max);
    onChange(next);
  };
  const onUp = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
}
