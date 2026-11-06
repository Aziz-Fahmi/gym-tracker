import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const DEFAULT_USER_EMAIL = "local@gym-tracker.dev";

// name, category, muscleGroups, equipment, isTimed (defaults to false when omitted)
const EXERCISES: Array<[string, "compound" | "accessory", string[], string, boolean?]> = [
  // Main compounds (used as TM lifts in 5/3/1)
  ["Squat", "compound", ["quads", "glutes", "core"], "barbell"],
  ["Bench Press", "compound", ["chest", "triceps", "shoulders"], "barbell"],
  ["Deadlift", "compound", ["back", "glutes", "hamstrings"], "barbell"],
  ["Overhead Press", "compound", ["shoulders", "triceps"], "barbell"],

  // Other compounds
  ["Front Squat", "compound", ["quads", "core"], "barbell"],
  ["Romanian Deadlift", "compound", ["hamstrings", "glutes", "back"], "barbell"],
  ["Incline Bench Press", "compound", ["chest", "shoulders", "triceps"], "barbell"],
  ["Pull-Up", "compound", ["back", "biceps"], "bodyweight"],
  ["Chin-Up", "compound", ["back", "biceps"], "bodyweight"],
  ["Barbell Row", "compound", ["back", "biceps"], "barbell"],
  ["Dumbbell Row", "compound", ["back", "biceps"], "dumbbell"],
  ["Dip", "compound", ["chest", "triceps"], "bodyweight"],
  ["Leg Press", "compound", ["quads", "glutes"], "machine"],
  ["Bulgarian Split Squat", "compound", ["quads", "glutes"], "dumbbell"],
  ["Hip Thrust", "compound", ["glutes", "hamstrings"], "barbell"],

  // Accessories
  ["Lat Pulldown", "accessory", ["back", "biceps"], "machine"],
  ["Seated Cable Row", "accessory", ["back", "biceps"], "machine"],
  ["Dumbbell Shoulder Press", "accessory", ["shoulders", "triceps"], "dumbbell"],
  ["Lateral Raise", "accessory", ["shoulders"], "dumbbell"],
  ["Face Pull", "accessory", ["shoulders", "back"], "cable"],
  ["Barbell Curl", "accessory", ["biceps"], "barbell"],
  ["Dumbbell Curl", "accessory", ["biceps"], "dumbbell"],
  ["Triceps Pushdown", "accessory", ["triceps"], "cable"],
  ["Skull Crusher", "accessory", ["triceps"], "barbell"],
  ["Leg Curl", "accessory", ["hamstrings"], "machine"],
  ["Leg Extension", "accessory", ["quads"], "machine"],
  ["Calf Raise", "accessory", ["calves"], "machine"],
  ["Plank", "accessory", ["core"], "bodyweight", true],
  ["Hanging Leg Raise", "accessory", ["core"], "bodyweight"],
  ["Cable Crunch", "accessory", ["core"], "cable"],
  ["Ab Wheel Rollout", "accessory", ["core"], "bodyweight"],
  ["Wall Sit", "accessory", ["quads"], "bodyweight", true],
  ["Side Plank", "accessory", ["core"], "bodyweight", true],
];

// 5/3/1 week percentage/rep schemes (Wendler's classic 3-week wave + deload).
// Last set of weeks 1-3 is AMRAP ("+" set).
const WEEK_SCHEMES: Array<{
  weekNumber: number;
  isDeload: boolean;
  label: string;
  sets: Array<{ percentOfTM: number; targetReps: number; isAmrap: boolean }>;
}> = [
  {
    weekNumber: 1,
    isDeload: false,
    label: "5s week",
    sets: [
      { percentOfTM: 0.65, targetReps: 5, isAmrap: false },
      { percentOfTM: 0.75, targetReps: 5, isAmrap: false },
      { percentOfTM: 0.85, targetReps: 5, isAmrap: true },
    ],
  },
  {
    weekNumber: 2,
    isDeload: false,
    label: "3s week",
    sets: [
      { percentOfTM: 0.7, targetReps: 3, isAmrap: false },
      { percentOfTM: 0.8, targetReps: 3, isAmrap: false },
      { percentOfTM: 0.9, targetReps: 3, isAmrap: true },
    ],
  },
  {
    weekNumber: 3,
    isDeload: false,
    label: "5/3/1 week",
    sets: [
      { percentOfTM: 0.75, targetReps: 5, isAmrap: false },
      { percentOfTM: 0.85, targetReps: 3, isAmrap: false },
      { percentOfTM: 0.95, targetReps: 1, isAmrap: true },
    ],
  },
  {
    weekNumber: 4,
    isDeload: true,
    label: "Deload",
    sets: [
      { percentOfTM: 0.4, targetReps: 5, isAmrap: false },
      { percentOfTM: 0.5, targetReps: 5, isAmrap: false },
      { percentOfTM: 0.6, targetReps: 5, isAmrap: false },
    ],
  },
];

// Classic 4-day 5/3/1 split: one main lift per day.
const DAY_LIFTS: Array<{ dayNumber: number; label: string; liftName: string }> = [
  { dayNumber: 1, label: "Overhead Press Day", liftName: "Overhead Press" },
  { dayNumber: 2, label: "Deadlift Day", liftName: "Deadlift" },
  { dayNumber: 3, label: "Bench Press Day", liftName: "Bench Press" },
  { dayNumber: 4, label: "Squat Day", liftName: "Squat" },
];

async function main() {
  const user = await prisma.user.upsert({
    where: { email: DEFAULT_USER_EMAIL },
    update: {},
    create: { email: DEFAULT_USER_EMAIL, unit: "kg" },
  });

  console.log(`Seeding for user ${user.email} (${user.id})`);

  // --- Exercise library ---
  const exerciseByName = new Map<string, { id: string }>();
  for (const [name, category, muscleGroups, equipment, isTimed] of EXERCISES) {
    const exercise = await prisma.exercise.upsert({
      where: { id: `seed-${slugify(name)}` },
      update: { isTimed: isTimed ?? false },
      create: {
        id: `seed-${slugify(name)}`,
        name,
        category,
        muscleGroups: JSON.stringify(muscleGroups),
        equipment,
        isTimed: isTimed ?? false,
        isCustom: false,
      },
    });
    exerciseByName.set(name, exercise);
  }
  console.log(`Seeded ${exerciseByName.size} exercises`);

  // --- Activities (cardio, tracked by distance/time rather than sets) ---
  const ACTIVITIES: Array<[string, string]> = [
    ["Running", "PersonSimpleRun"],
    ["Walking", "PersonSimpleWalk"],
    ["Swimming", "PersonSimpleSwim"],
    ["Cycling", "Bicycle"],
    ["Martial Arts", "HandFist"],
    ["Hiking", "PersonSimpleHike"],
    ["Skiing", "PersonSimpleSki"],
    ["Snowboarding", "PersonSimpleSnowboard"],
    ["Yoga", "PersonSimpleTaiChi"],
    ["Basketball", "Basketball"],
    ["Soccer", "SoccerBall"],
    ["Tennis", "TennisBall"],
    ["American Football", "Football"],
    ["Baseball", "Baseball"],
    ["Volleyball", "Volleyball"],
    ["Boxing", "HandFist"],
    ["Horseback Riding", "Horse"],
    ["Rock Climbing", "Mountains"],
    ["Treadmill", "PersonSimpleRun"],
    ["Stationary Bike", "PersonSimpleBike"],
    ["Rowing Machine", "Boat"],
    ["Elliptical", "PersonSimpleRun"],
    ["Stair Climber", "Stairs"],
    ["Assault Bike", "PersonSimpleBike"],
  ];
  for (const [name, icon] of ACTIVITIES) {
    await prisma.activity.upsert({
      where: { id: `seed-activity-${slugify(name)}` },
      update: { icon },
      create: { id: `seed-activity-${slugify(name)}`, name, icon, isCustom: false },
    });
  }
  console.log(`Seeded ${ACTIVITIES.length} activities`);

  // --- Starting training maxes (placeholder values — user updates these) ---
  const startingTMs: Array<[string, number]> = [
    ["Squat", 137.5],
    ["Bench Press", 80],
    ["Deadlift", 167],
    ["Overhead Press", 52.5],
  ];
  for (const [liftName, value] of startingTMs) {
    const exercise = exerciseByName.get(liftName)!;
    const existing = await prisma.trainingMax.findFirst({
      where: { userId: user.id, exerciseId: exercise.id },
    });
    if (!existing) {
      await prisma.trainingMax.create({
        data: {
          userId: user.id,
          exerciseId: exercise.id,
          value,
          note: "Initial training max (seed) — update to your real numbers",
        },
      });
    }
  }
  console.log("Seeded starting training maxes");

  // --- 5/3/1 program ---
  const existingProgram = await prisma.program.findFirst({
    where: { userId: user.id, name: "5/3/1 (4-day)" },
  });
  if (existingProgram) {
    console.log("5/3/1 program already exists, skipping");
  } else {
    const program = await prisma.program.create({
      data: {
        userId: user.id,
        name: "5/3/1 (4-day)",
        type: "531",
        description:
          "Wendler's 5/3/1: one main lift per day, %TM-based main sets with AMRAP top set, 4th week deload.",
      },
    });

    for (const scheme of WEEK_SCHEMES) {
      const week = await prisma.programWeek.create({
        data: {
          programId: program.id,
          weekNumber: scheme.weekNumber,
          isDeload: scheme.isDeload,
          label: scheme.label,
        },
      });

      for (const dayLift of DAY_LIFTS) {
        const day = await prisma.programDay.create({
          data: {
            weekId: week.id,
            dayNumber: dayLift.dayNumber,
            label: dayLift.label,
          },
        });

        const mainLift = exerciseByName.get(dayLift.liftName)!;
        const mainSlot = await prisma.programExerciseSlot.create({
          data: {
            dayId: day.id,
            orderIndex: 0,
            exerciseId: mainLift.id,
          },
        });

        let setNumber = 1;
        for (const s of scheme.sets) {
          await prisma.programSet.create({
            data: {
              slotId: mainSlot.id,
              setNumber: setNumber++,
              percentOfTM: s.percentOfTM,
              targetReps: s.targetReps,
              isAmrap: s.isAmrap,
              exerciseId: mainLift.id,
            },
          });
        }
      }
    }

    console.log(`Seeded 5/3/1 program (${program.id}) with 4 weeks x 4 days`);
  }

  console.log("Seed complete.");
}

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
