// Groups near-duplicate library exercises (e.g. "Barbell Squat" / "Squat
// (Barbell)" / "Barbell Back Squat") so an admin can review them for cleanup
// — see the admin-only GET /api/admin/exercise-duplicates route. Purely
// read-only / advisory: nothing here deletes or hides anything, it just
// proposes groups for a human to confirm.
//
// Candidates are first bucketed by (primary muscle, equipment) — two
// exercises can only be "duplicates" of each other if they train the same
// muscle with the same equipment — then grouped by an EXACT normalized-name
// signature (lowercased, punctuation stripped, equipment words/stopwords
// removed, trailing-s stemmed, tokens sorted). This was originally a fuzzy
// Jaccard-similarity + union-find cluster, but that transitively chained
// completely unrelated lifts together: sharing generic words like "one",
// "arm", or "seated" was enough to link e.g. "Dumbbell Front Raise" through
// a chain of intermediates all the way to "Dumbbell Arnold Press" in one
// 50-exercise blob (confirmed against the real ~1,300-row library before
// this was ever shown to a user). Exact-signature matching only merges
// genuine word-order/punctuation duplicates and near-identical phrasing —
// lower recall, but every group it proposes should actually be the same
// movement, which is what matters for something a human has to review.
const STOPWORDS = new Set(["the", "with", "a", "an", "on", "for", "and", "of", "to"]);
// Redundant within a bucket (every exercise in it already shares the same DB
// `equipment` value), and otherwise dilutes/pads the signature.
const EQUIPMENT_WORDS = new Set([
  "dumbbell",
  "dumbbells",
  "barbell",
  "barbells",
  "cable",
  "kettlebell",
  "kettlebells",
  "machine",
  "lever",
  "smith",
  "ez",
  "bar",
  "olympic",
  "bosu",
  "band",
  "bodyweight",
]);

function stem(word: string): string {
  // Deliberately tiny — just enough to fold "Biceps"/"Bicep" and
  // "Curls"/"Curl" together without a real stemming library dependency.
  return word.length > 3 && word.endsWith("s") ? word.slice(0, -1) : word;
}

function signature(name: string): string {
  const tokens = name
    .toLowerCase()
    .replace(/[()]/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !STOPWORDS.has(w) && !EQUIPMENT_WORDS.has(w))
    .map(stem)
    .sort();
  return tokens.join(" ");
}

export interface ClusterableExercise {
  id: string;
  name: string;
  muscleGroups: string; // JSON-encoded string[]
  equipment: string | null;
}

export function computeDuplicateClusters<T extends ClusterableExercise>(exercises: T[]): T[][] {
  const groups = new Map<string, T[]>();
  for (const e of exercises) {
    let primary = "unknown";
    try {
      const muscles = JSON.parse(e.muscleGroups) as string[];
      if (muscles[0]) primary = muscles[0].toLowerCase();
    } catch {
      // malformed muscleGroups — bucket it alone under "unknown" rather than crash
    }
    const sig = signature(e.name);
    if (!sig) continue; // name was 100% stopwords/equipment words — too little signal to group on
    const key = `${primary}|${e.equipment ?? "none"}|${sig}`;
    const group = groups.get(key);
    if (group) group.push(e);
    else groups.set(key, [e]);
  }

  // Largest groups first — those are the most obviously worth a human's attention.
  return [...groups.values()].filter((g) => g.length > 1).sort((a, b) => b.length - a.length);
}
