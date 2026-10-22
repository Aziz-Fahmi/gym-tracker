// Exact names from the exercise library — verified against the live
// database (apps/server) before this module was written. Never invent or
// rename an exercise here; if the library's name ever changes, this is the
// one place to update it.
//
// "Dumbbell One Arm Row" does not exist in the library — confirmed with the
// user and mapped to "Dumbbell One Arm Bent-Over Row".
//
// Paused bench and close-grip bench both log against the plain "Barbell
// Bench Press" entry (no flat close-grip or paused variant exists in the
// library) — user-confirmed: use the exercise as-is and carry the
// distinguishing instruction as a `note` on the ExerciseBlock, never as a
// renamed/invented exercise.
export const EXERCISE_NAMES = {
  bench: "Barbell Bench Press",
  squat: "Barbell Full Squat",
  deadlift: "Barbell Deadlift",
  ohp: "Barbell Standing Wide Military Press", // plain "...Military Press" doesn't exist; wide-grip is the confirmed real match (see rank.ts)
  pausedBench: "Barbell Bench Press",
  closeGripBench: "Barbell Bench Press",
  inclineBench: "Barbell Incline Bench Press",

  // Day 1
  cableTricepsPushdown: "Cable Triceps Pushdown (V-Bar)",
  cableOverheadTricepsExtension: "Cable Overhead Triceps Extension (Rope Attachment)",
  leverLegExtension: "Lever Leg Extension",
  hangingLegHipRaise: "Hanging Leg Hip Raise",
  weightedFrontPlank: "Weighted Front Plank",
  weightedRussianTwist: "Weighted Russian Twist (Legs Up)",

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
