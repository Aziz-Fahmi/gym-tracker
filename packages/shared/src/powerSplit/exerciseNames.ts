// Exact names from the exercise library — verified against the live
// database (apps/server) before this module was written. Never invent or
// rename an exercise here; if the library's name ever changes, this is the
// one place to update it.
//
// "Dumbbell One Arm Row" does not exist in the library — confirmed with the
// user and mapped to "Dumbbell One Arm Bent-Over Row".
//
// Close-grip bench now maps to the real "Barbell Close-Grip Bench Press"
// library exercise (promoted from a custom/owned row to a shared one
// 2026-10-29 specifically so this split works for every account, not just
// its original creator). Paused bench maps to "Barbell Paused Bench Press",
// added the same day — no distinct paused variant existed anywhere (not in
// the library, not in the underlying gymvisual dataset), so it reuses the
// plain Barbell Bench Press's gif/photo (visually identical lift; a still
// image/gif can't convey a pause anyway). See
// apps/server/scripts/add-paused-bench-press.ts and
// apps/server/scripts/promote-close-grip-bench.ts for how these were added.
export const EXERCISE_NAMES = {
  bench: "Barbell Bench Press",
  squat: "Barbell Full Squat",
  deadlift: "Barbell Deadlift",
  ohp: "Barbell Standing Wide Military Press", // plain "...Military Press" doesn't exist; wide-grip is the confirmed real match (see rank.ts)
  pausedBench: "Barbell Paused Bench Press",
  closeGripBench: "Barbell Close-Grip Bench Press",
  inclineBench: "Barbell Incline Bench Press",

  // Day 1
  cableTricepsPushdown: "Cable Pushdown", // was "Cable Triceps Pushdown (V-Bar)" until 2026-11-16
  cableOverheadTricepsExtension: "Cable Overhead Triceps Extension (Rope Attachment)",
  leverLegExtension: "Lever Leg Extension",
  hangingLegHipRaise: "Hanging Leg Hip Raise",
  weightedFrontPlank: "Weighted Front Plank",
  cableKneelingCrunch: "Cable Kneeling Crunch", // replaced Weighted Russian Twist (Legs Up) 2026-10-31

  // Day 2
  dumbbellBenchPress: "Dumbbell Bench Press",
  weightedPullUp: "Weighted Pull-Up",
  cableSeatedRow: "Cable Seated Row",
  dumbbellInclineBicepsCurl: "Dumbbell Incline Biceps Curl",
  dumbbellHammerCurl: "Dumbbell Hammer Curl",
  dumbbellOneArmReverseWristCurl: "Dumbbell One Arm Reverse Wrist Curl",

  // Day 3
  weightedTricepDips: "Weighted Tricep Dips",
  dumbbellSeatedShoulderPress: "Dumbbell Seated Shoulder Press",
  dumbbellLateralRaise: "Dumbbell Lateral Raise",
  leverSeatedReverseFly: "Lever Seated Reverse Fly",
  leverSeatedCalfRaise: "Lever Seated Calf Raise",

  // Day 4
  leverChestPress: "Lever Chest Press",
  dumbbellOneArmRow: "Dumbbell One Arm Bent-Over Row", // user-confirmed mapping, see module doc
  dumbbellRomanianDeadlift: "Dumbbell Romanian Deadlift",
  leverLyingLegCurl: "Lever Lying Leg Curl",
  leverSeatedLegCurl: "Lever Seated Leg Curl",
} as const;
