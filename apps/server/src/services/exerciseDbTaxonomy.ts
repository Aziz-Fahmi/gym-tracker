// Maps ExerciseDB v2's controlled vocabularies (confirmed live against
// /api/v1/bodyparts, /api/v1/equipments, /api/v1/muscles on the
// edb-with-videos-and-images-by-ascendapi listing) onto this app's own,
// much smaller vocabularies (apps/web/src/lib/exerciseOptions.ts). These are
// approximations, not a certified medical mapping — reviewable/adjustable.

const EQUIPMENT_MAP: Record<string, string> = {
  ASSISTED: "other",
  BAND: "band",
  BARBELL: "barbell",
  "BATTLING ROPE": "other",
  "BODY WEIGHT": "bodyweight",
  "BOSU BALL": "other",
  CABLE: "cable",
  DUMBBELL: "dumbbell",
  "EZ BARBELL": "barbell",
  HAMMER: "machine",
  KETTLEBELL: "kettlebell",
  "LEVERAGE MACHINE": "machine",
  "MEDICINE BALL": "other",
  "OLYMPIC BARBELL": "barbell",
  "POWER SLED": "machine",
  "RESISTANCE BAND": "band",
  ROLL: "other",
  ROLLBALL: "other",
  ROPE: "other",
  "SLED MACHINE": "machine",
  "SMITH MACHINE": "machine",
  "STABILITY BALL": "other",
  STICK: "other",
  SUSPENSION: "other",
  "TRAP BAR": "barbell",
  "VIBRATE PLATE": "machine",
  WEIGHTED: "other",
  "WHEEL ROLLER": "other",

  // Added for the hasaneyldrm/exercises-dataset import (its equipment values
  // are already lowercase — mapEquipment() below upper-cases before lookup,
  // so these share the same table rather than needing a parallel one).
  "STATIONARY BIKE": "machine",
  "ELLIPTICAL MACHINE": "machine",
  "SKIERG MACHINE": "machine",
  "STEPMILL MACHINE": "machine",
  "UPPER BODY ERGOMETER": "machine",
  TIRE: "other",
  ROLLER: "other",
};

// This app only ever stores one muscle group per exercise
// (`muscleGroups: [form.muscleGroup]` everywhere it's set from the UI), so
// this maps each ExerciseDB muscle down to a single best-fit bucket rather
// than a many-to-many mapping.
const MUSCLE_MAP: Record<string, string> = {
  "ADDUCTOR LONGUS": "quads",
  "ADDUCTOR BREVIS": "quads",
  "ADDUCTOR MAGNUS": "quads",
  "BICEPS BRACHII": "biceps",
  BRACHIALIS: "biceps",
  BRACHIORADIALIS: "forearms",
  "DEEP HIP EXTERNAL ROTATORS": "glutes",
  "ANTERIOR DELTOID": "shoulders",
  "LATERAL DELTOID": "shoulders",
  "POSTERIOR DELTOID": "shoulders",
  "ERECTOR SPINAE": "back",
  GASTROCNEMIUS: "calves",
  "GLUTEUS MAXIMUS": "glutes",
  "GLUTEUS MEDIUS": "glutes",
  "GLUTEUS MINIMUS": "glutes",
  GRACILIS: "quads",
  HAMSTRINGS: "hamstrings",
  ILIOPSOAS: "core",
  INFRASPINATUS: "back",
  "LATISSIMUS DORSI": "back",
  "LEVATOR SCAPULAE": "back",
  OBLIQUES: "core",
  PECTINEUS: "quads",
  "PECTORALIS MAJOR CLAVICULAR HEAD": "chest",
  "PECTORALIS MAJOR STERNAL HEAD": "chest",
  POPLITEUS: "hamstrings",
  QUADRICEPS: "quads",
  "RECTUS ABDOMINIS": "core",
  SARTORIUS: "quads",
  "SERRATUS ANTE": "back",
  "SERRATUS ANTERIOR": "back",
  SOLEUS: "calves",
  SPLENIUS: "traps",
  STERNOCLEIDOMASTOID: "traps",
  SUBSCAPULARIS: "back",
  "TENSOR FASCIAE LATAE": "quads",
  "TERES MAJOR": "back",
  "TERES MINOR": "back",
  "TIBIALIS ANTERIOR": "calves",
  "TRANSVERSUS ABDOMINIS": "core",
  "TRAPEZIUS LOWER FIBERS": "traps",
  "TRAPEZIUS MIDDLE FIBERS": "traps",
  "TRAPEZIUS UPPER FIBERS": "traps",
  "TRICEPS BRACHII": "triceps",
  "WRIST EXTENSORS": "forearms",
  "WRIST FLEXORS": "forearms",
};

export function mapEquipment(apiEquipment: string | undefined): string {
  if (!apiEquipment) return "other";
  return EQUIPMENT_MAP[apiEquipment.toUpperCase()] ?? "other";
}

export function mapMuscle(apiMuscle: string | undefined): string | null {
  if (!apiMuscle) return null;
  return MUSCLE_MAP[apiMuscle.toUpperCase()] ?? null;
}

// Separate map for hasaneyldrm/exercises-dataset's own vocabulary (its
// `target`/`muscle_group`/`secondary_muscles` fields) — kept apart from
// MUSCLE_MAP above (which is ExerciseDB's vocabulary) rather than merged, so
// each source's mapping stays auditable against its own field names. Built
// from every distinct value actually observed in data/exercises.json's
// target + muscle_group + secondary_muscles (confirmed by inspection, not
// guessed) — values this app has no equivalent for (e.g. "cardiovascular
// system") intentionally map to null rather than a misleading bucket.
const GYMVISUAL_MUSCLE_MAP: Record<string, string> = {
  abs: "core",
  "lower abs": "core",
  abdominals: "core",
  obliques: "core",
  "hip flexors": "core",
  core: "core",
  pectorals: "chest",
  chest: "chest",
  "upper chest": "chest",
  biceps: "biceps",
  brachialis: "biceps",
  triceps: "triceps",
  delts: "shoulders",
  deltoids: "shoulders",
  "rear deltoids": "shoulders",
  shoulders: "shoulders",
  "rotator cuff": "shoulders",
  "upper back": "back",
  back: "back",
  lats: "back",
  "latissimus dorsi": "back",
  spine: "back",
  "serratus anterior": "back",
  "lower back": "back",
  rhomboids: "back",
  traps: "traps",
  trapezius: "traps",
  "levator scapulae": "traps",
  sternocleidomastoid: "traps",
  quads: "quads",
  quadriceps: "quads",
  adductors: "quads",
  "inner thighs": "quads",
  groin: "quads",
  hamstrings: "hamstrings",
  glutes: "glutes",
  abductors: "glutes",
  calves: "calves",
  soleus: "calves",
  ankles: "calves",
  "ankle stabilizers": "calves",
  shins: "calves",
  feet: "calves",
  forearms: "forearms",
  "wrist flexors": "forearms",
  "wrist extensors": "forearms",
  wrists: "forearms",
  hands: "forearms",
  "grip muscles": "forearms",
  "cardiovascular system": "", // no cardio bucket in our vocabulary — deliberately unmapped
};

export function mapGymvisualMuscle(term: string | undefined): string | null {
  if (!term) return null;
  const mapped = GYMVISUAL_MUSCLE_MAP[term.toLowerCase().trim()];
  return mapped || null;
}

// No compound/accessory field exists on ExerciseDB — approximate it the same
// way the hand-written seed data was categorized: multi-joint lift keywords
// count as "compound", everything else as "accessory". Reviewable by hand
// afterward (same as any other exercise's category, via the edit form).
const COMPOUND_KEYWORDS = [
  "squat",
  "deadlift",
  "press",
  "row",
  "pull-up",
  "pull up",
  "chin-up",
  "chin up",
  "clean",
  "snatch",
  "lunge",
  "dip",
  "thrust",
];

export function inferCategory(name: string): "compound" | "accessory" {
  const lower = name.toLowerCase();
  return COMPOUND_KEYWORDS.some((kw) => lower.includes(kw)) ? "compound" : "accessory";
}

// Curated subset of ExerciseDB's 18 body parts — the ones relevant to a
// lifting-focused gym tracker. Skips NECK, HANDS, FEET, FACE, FULL BODY.
export const IMPORT_BODY_PARTS = [
  "CHEST",
  "BACK",
  "SHOULDERS",
  "BICEPS",
  "TRICEPS",
  "FOREARMS",
  "THIGHS",
  "HAMSTRINGS",
  "QUADRICEPS",
  "CALVES",
  "WAIST",
  "HIPS",
];
