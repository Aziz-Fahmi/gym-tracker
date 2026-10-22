import { useEffect, useState } from "react";
import { listSessions, SessionDto } from "../api";

// Shared by `MuscleRecovery.tsx` (which already has `sessions` as a prop from
// its parent) and the routed pages under `/workout/muscle/:tag/*` and
// `/workout/builder` (which mount independently and need to fetch sessions
// themselves) — pulled out so both compute recovery status identically.
export const GRANULAR = ["chest", "back", "shoulders", "biceps", "triceps", "forearms", "quads", "hamstrings", "glutes", "calves", "core", "traps"] as const;
export type MuscleTag = (typeof GRANULAR)[number];

export const MUSCLE_LABEL: Record<MuscleTag, string> = {
  chest: "Chest",
  back: "Back",
  shoulders: "Shoulders",
  biceps: "Biceps",
  triceps: "Triceps",
  forearms: "Forearms",
  quads: "Quads",
  hamstrings: "Hamstrings",
  glutes: "Glutes",
  calves: "Calves",
  core: "Core",
  traps: "Traps",
};

// [displayName, need-hours] — exact values from the design's `TAGS` array.
export const NEED: Record<MuscleTag, number> = { chest: 54, back: 60, shoulders: 48, biceps: 42, triceps: 42, forearms: 36, quads: 72, hamstrings: 72, glutes: 72, calves: 48, core: 30, traps: 48 };

// Exact 3-state scheme from the new design — these are semantic status
// colors (same category as the existing `--danger` token), not surface/text
// colors, so fixed values are correct here, not a dark/light-theme bug.
export const RED = "oklch(0.5 0.17 25)";
export const ORG = "oklch(0.75 0.17 55)";
export const WHT = "#f4f4f0";
export const TRED = "oklch(0.7 0.17 25)";

export function fmtLeft(h: number): string {
  if (h <= 0) return "Ready";
  if (h >= 24) return `${Math.floor(h / 24)}d ${Math.ceil(h % 24)}h`;
  if (h < 1) return `${Math.max(1, Math.ceil(h * 60))}m`;
  return `${Math.ceil(h)}h`;
}

export type Soreness = "all" | "sore" | "heal" | "ready";
export function sorenessOf(hoursLeft: number): Exclude<Soreness, "all"> {
  return hoursLeft > 24 ? "sore" : hoursLeft > 0 ? "heal" : "ready";
}

export interface TagInfo {
  name: MuscleTag;
  hl: number;
  fill: string;
  tColor: string;
  status: string;
}

export function computeMuscleInfo(sessions: SessionDto[]): Record<MuscleTag, TagInfo> {
  const lastTrained: Partial<Record<MuscleTag, Date>> = {};
  for (const s of sessions) {
    if (s.status !== "completed") continue;
    for (const entry of s.entries) {
      // Primary muscles only — `muscleGroups` merges primary AND secondary
      // hits (e.g. triceps shows up there for a bench press too), which
      // marked muscles sore from exercises that only trained them
      // incidentally. `primaryMuscleGroups` is scoped to just the target
      // muscle(s); fall back to the old single-tag read for exercises
      // imported before that field existed (custom/legacy rows).
      const tags = entry.exercise.primaryMuscleGroups?.length
        ? entry.exercise.primaryMuscleGroups
        : entry.exercise.muscleGroups.slice(0, 1);
      const d = new Date(s.finishedAt ?? s.date);
      for (const raw of tags) {
        const tag = raw?.toLowerCase() as MuscleTag | undefined;
        if (!tag || !(tag in NEED)) continue;
        if (!lastTrained[tag] || d > lastTrained[tag]!) lastTrained[tag] = d;
      }
    }
  }
  const ref = Date.now();
  const out = {} as Record<MuscleTag, TagInfo>;
  GRANULAR.forEach((tag) => {
    const hl = lastTrained[tag] ? Math.max(0, NEED[tag] - (ref - lastTrained[tag]!.getTime()) / 3.6e6) : 0;
    out[tag] = {
      name: tag,
      hl,
      fill: hl > 24 ? RED : hl > 0 ? ORG : WHT,
      tColor: hl > 24 ? TRED : hl > 0 ? ORG : "var(--color-text)",
      status: fmtLeft(hl),
    };
  });
  return out;
}

// Used by routed pages (`WorkoutBuilderPage`, `MuscleNewWorkoutPage`,
// `MuscleAppendPage`) that mount independently of `MuscleRecovery` and so
// can't receive `sessions` as a prop.
export function useMuscleRecoveryInfo() {
  const [info, setInfo] = useState<Record<MuscleTag, TagInfo> | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listSessions()
      .then((sessions) => setInfo(computeMuscleInfo(sessions)))
      .catch((e) => setError(e.message));
  }, []);

  return { info, error };
}
