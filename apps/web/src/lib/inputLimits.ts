import { useState } from "react";

// Shared caps for free-text/numeric fields that had none before — notes
// boxes could grow unbounded (breaking card layouts and bloating the DB
// row), and a numeric-only field like distance gave no feedback at all when
// a stray letter got typed into it (browsers silently drop the keystroke on
// a `type="number"` input). Centralized here so every notes field across the
// app shares one limit instead of each page picking its own.
export const NOTES_MAX_LENGTH = 140;

// `type="number"` inputs ignore the HTML `maxlength` attribute entirely (it's
// a text-input-only attribute per spec) — distance has to be capped in JS
// instead. 6 chars comfortably covers any realistic activity distance
// ("9999.9") without letting someone paste in a string of 20 digits.
export const DISTANCE_MAX_LENGTH = 6;

// Same idea as DISTANCE_MAX_LENGTH for other free-typed numeric fields that
// aren't a dedicated picker (age, height, weight, training maxes, body
// measurements) — short enough to block a runaway paste, long enough for any
// realistic value including one decimal place ("999.9").
export const NUMBER_MAX_LENGTH = 6;

// Comments are read by other people (unlike notes, which are private to the
// lifter), so they get more room than NOTES_MAX_LENGTH — enough for a real
// sentence or two without turning into an essay in a feed card's thread.
export const COMMENT_MAX_LENGTH = 500;

// Any single-line name/title/label field — account display name, routine
// name, day label, exercise name, activity name, workout rename, etc. Plenty
// of room for a real name without letting one grow into a paragraph.
export const NAME_MAX_LENGTH = 60;

// @handles only ever need to fit something short and identifier-like. Must
// match the server's own HANDLE_RE cap (apps/server/src/routes/user.ts,
// `/^[a-z0-9_]{3,24}$/`) — this used to be 30, letting someone type 25-30
// characters that the client happily accepted and then the server rejected
// with a generic error on save.
export const HANDLE_MAX_LENGTH = 24;

// Plenty for any real address — RFC 5321's own hard cap is 254.
export const EMAIL_MAX_LENGTH = 254;

// A bio is read on a profile, not tucked in a private notes box — closer to
// a short "about me" than a one-line label, so it gets more room than
// NAME_MAX_LENGTH but still well short of a full comment/notes box.
export const BIO_MAX_LENGTH = 160;

// For a `type="number"` input's onKeyDown — returns true for a key that
// would type a visible non-numeric character, so the caller can show a
// "numbers only" nudge instead of the keystroke just silently doing
// nothing (which reads as the input being broken, not as it working as
// intended).
export function isInvalidNumberKey(e: { key: string; ctrlKey: boolean; metaKey: boolean }): boolean {
  if (e.ctrlKey || e.metaKey) return false; // copy/paste/select-all shortcuts
  if (e.key.length !== 1) return false; // Backspace, Tab, arrow keys, etc.
  return !/[0-9.\-]/.test(e.key);
}

// For a maxLength-capped textarea/input's onKeyDown — true when the field is
// already at its cap and the keystroke would've typed a visible character
// (so the caller can show a "character limit reached" nudge). `maxLength`
// silently eats the keystroke with zero feedback otherwise, same problem as
// the numbers-only field above.
export function isAtCharLimit(currentLength: number, max: number, e: { key: string; ctrlKey: boolean; metaKey: boolean }): boolean {
  if (currentLength < max) return false;
  if (e.ctrlKey || e.metaKey) return false;
  return e.key.length === 1;
}

// Bundles the "already at the cap?" check + warning-flag state that every
// capped field otherwise repeats by hand — wire `onKeyDown` to the field,
// render `<InlineFieldWarning onDone={dismiss} .../>` (from Toast.tsx) next
// to it when `warning` is true. One hook call per field instead of a
// useState + handler pair duplicated at every call site.
export function useCharLimitWarning(value: string, max: number) {
  const [warning, setWarning] = useState(false);
  function onKeyDown(e: { key: string; ctrlKey: boolean; metaKey: boolean }) {
    if (isAtCharLimit(value.length, max, e)) setWarning(true);
  }
  return { warning, onKeyDown, dismiss: () => setWarning(false) };
}

// Same bundling as useCharLimitWarning, for a `type="number"` field — flags
// the warning on either a non-numeric keystroke (isInvalidNumberKey) or
// hitting the digit cap (isAtCharLimit), since both read the same way to the
// user ("that key didn't do anything, why not").
export function useNumericLimitWarning(value: string, max: number) {
  const [warning, setWarning] = useState(false);
  function onKeyDown(e: { key: string; ctrlKey: boolean; metaKey: boolean }) {
    if (isInvalidNumberKey(e) || isAtCharLimit(value.length, max, e)) setWarning(true);
  }
  return { warning, onKeyDown, dismiss: () => setWarning(false) };
}
