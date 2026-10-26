import { useEffect, useState } from "react";

// Temporary, user-tunable column-width ratios for the Power Split live set
// row (weight/reps/%TM/RPE). The user drags handles on-device to find the
// right proportions for their phone, then reports the numbers back so they
// can be hardcoded as the permanent default and this whole store (plus the
// drag handles) gets deleted.
export type PsColumnFr = { weight: number; reps: number; tm: number; rpe: number };

const STORAGE_KEY = "gt-ps-col-fr-v1";
export const DEFAULT_PS_COLUMN_FR: PsColumnFr = { weight: 1, reps: 1, tm: 1, rpe: 1 };
export const MIN_PS_COLUMN_FR = 0.4;

let current: PsColumnFr = loadInitial();
const listeners = new Set<() => void>();

function loadInitial(): PsColumnFr {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return { ...DEFAULT_PS_COLUMN_FR, ...JSON.parse(raw) };
  } catch {
    // ignore corrupt/missing storage
  }
  return { ...DEFAULT_PS_COLUMN_FR };
}

export function getPsColumnFr(): PsColumnFr {
  return current;
}

export function setPsColumnPair(keyA: keyof PsColumnFr, keyB: keyof PsColumnFr, frA: number, frB: number) {
  current = { ...current, [keyA]: frA, [keyB]: frB };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    // ignore
  }
  listeners.forEach((fn) => fn());
}

export function resetPsColumnFr() {
  current = { ...DEFAULT_PS_COLUMN_FR };
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
  listeners.forEach((fn) => fn());
}

export function usePsColumnFr(): PsColumnFr {
  const [fr, setFr] = useState(current);
  useEffect(() => {
    const listener = () => setFr(current);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  return fr;
}
