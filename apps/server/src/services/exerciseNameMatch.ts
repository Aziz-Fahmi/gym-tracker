// Simple, dependency-free fuzzy matching between our exercise names and
// whatever ExerciseDB calls the same movement — used only by the sync
// script, so this favors being easy to reason about over being clever.

// Equipment/type words that vary between naming conventions ("Barbell Row"
// vs "Row", "Machine Leg Press" vs "Leg Press") and shouldn't count against
// a match — stripped from both sides before comparing.
const STOPWORDS = [
  "barbell",
  "dumbbell",
  "machine",
  "cable",
  "kettlebell",
  "band",
  "bodyweight",
  "smith",
  "plate",
  "ez",
  "bar",
  "assisted",
  "weighted",
  "the",
];

export function normalizeExerciseName(name: string): string {
  const words = name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ") // strip punctuation (hyphens, parens, etc.)
    .split(/\s+/)
    .filter((w) => w.length > 0 && !STOPWORDS.includes(w));
  return words.join(" ").trim();
}

export interface MatchResult {
  score: number; // 0..1
  reason: "exact" | "word-overlap" | "none";
}

// Word-overlap ratio: intersection size / union size of the two normalized
// word sets — a cheap stand-in for a real fuzzy-string distance, good enough
// for short exercise names.
function wordOverlapScore(a: string, b: string): number {
  const wordsA = new Set(a.split(" ").filter(Boolean));
  const wordsB = new Set(b.split(" ").filter(Boolean));
  if (wordsA.size === 0 || wordsB.size === 0) return 0;
  let intersection = 0;
  for (const w of wordsA) if (wordsB.has(w)) intersection++;
  const union = new Set([...wordsA, ...wordsB]).size;
  return intersection / union;
}

export function matchExerciseNames(ours: string, theirs: string): MatchResult {
  const normOurs = normalizeExerciseName(ours);
  const normTheirs = normalizeExerciseName(theirs);

  if (!normOurs || !normTheirs) return { score: 0, reason: "none" };
  if (normOurs === normTheirs) return { score: 1, reason: "exact" };

  // No separate flat-bonus "substring" case: a generic single word like "curl"
  // or "row" (all that's left after stripping "barbell"/"dumbbell") is
  // trivially a substring of many unrelated variants ("Cross Body Hammer
  // Curl", "One Arm Bent-over Row") — word-overlap already scores a clean
  // substring correctly (its words are a subset, so intersection == the
  // shorter side) while naturally penalizing how much extra, unrelated
  // content is in the longer name.
  const overlap = wordOverlapScore(normOurs, normTheirs);
  return overlap > 0 ? { score: overlap, reason: "word-overlap" } : { score: 0, reason: "none" };
}

// Below this, we don't trust the match enough to write it back automatically.
export const CONFIDENCE_THRESHOLD = 0.6;
