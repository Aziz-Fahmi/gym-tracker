// Thin wrapper around ExerciseDB v2 (RapidAPI listing "edb-with-videos-and-images-by-ascendapi",
// AscendAPI). Only ever called from the one-off sync script
// (`npm run sync:exercise-media`) — never from a request handler — so we
// don't hit RapidAPI's rate limits on normal app traffic.
//
// Confirmed against AscendAPI's own docs (docs.ascendapi.com) for this
// specific listing: search is `GET /api/v1/exercises/search?search=<query>`,
// responses are wrapped as `{ success, data: [...] }`, and image URLs come
// back as an `imageUrls` object keyed by resolution ("360p"/"480p"/"720p"/
// "1080p") rather than a single flat string. If RapidAPI changes this
// listing's shape, this file — and `pickImageUrl` in particular — is the one
// place to update.

export interface ExerciseMediaResult {
  externalId: string | null;
  name: string;
  demoImageUrl: string | null;
  bodyPart?: string;
  equipment?: string;
  target?: string;
}

// Preferred smallest-to-largest order for picking one image out of the
// resolution-keyed object — 480p is a reasonable balance for a card thumbnail.
const RESOLUTION_PREFERENCE = ["480p", "720p", "360p", "1080p"];

function pickImageUrl(item: RawExerciseDbItem): string | null {
  // Some responses (e.g. the search endpoint's simplified shape) may return
  // a flat string directly — check that first.
  if (typeof item.imageUrl === "string") return item.imageUrl;
  if (typeof item.gifUrl === "string") return item.gifUrl;
  if (typeof item.image === "string") return item.image;

  // The richer v2 shape nests resolution variants under imageUrls/gifUrls.
  const urlsByResolution = item.imageUrls ?? item.gifUrls;
  if (urlsByResolution && typeof urlsByResolution === "object") {
    for (const key of RESOLUTION_PREFERENCE) {
      const candidate = urlsByResolution[key];
      if (typeof candidate === "string") return candidate;
    }
    // Fall back to whatever resolution is actually present.
    const firstString = Object.values(urlsByResolution).find((v) => typeof v === "string");
    if (typeof firstString === "string") return firstString;
  }

  return null;
}

// Raw shape is intentionally loose/defensive — this specific API's own docs
// show a richer v2 schema (arrays, resolution-keyed image objects) alongside
// a simplified example on the search endpoint (flat imageUrl string), so we
// accept both rather than assuming one.
interface RawExerciseDbItem {
  id?: string;
  exerciseId?: string;
  _id?: string;
  name?: string;
  gifUrl?: string;
  imageUrl?: string;
  image?: string;
  imageUrls?: Record<string, string>;
  gifUrls?: Record<string, string>;
  bodyPart?: string;
  bodyParts?: string[];
  equipment?: string;
  equipments?: string[];
  target?: string;
  targetMuscles?: string[];
}

function getConfig() {
  const apiKey = process.env.RAPIDAPI_KEY;
  const host = process.env.RAPIDAPI_HOST;
  if (!apiKey || !host) {
    throw new Error(
      "RAPIDAPI_KEY and RAPIDAPI_HOST must be set in apps/server/.env before running the media sync."
    );
  }
  return { apiKey, host };
}

// Called once up front by the sync script so a missing key fails immediately
// with one clear message, instead of the same error repeating per exercise.
export function assertExerciseMediaConfigured(): void {
  getConfig();
}

function normalizeItem(item: RawExerciseDbItem): ExerciseMediaResult {
  return {
    externalId: item.exerciseId ?? item.id ?? item._id ?? null,
    name: item.name ?? "",
    demoImageUrl: pickImageUrl(item),
    bodyPart: item.bodyPart ?? item.bodyParts?.[0],
    equipment: item.equipment ?? item.equipments?.[0],
    target: item.target ?? item.targetMuscles?.[0],
  };
}

// "Get Exercises By Search" — searches ExerciseDB by (partial) name and
// returns every match; the caller picks the best one via fuzzy matching.
export async function searchExercisesByName(query: string): Promise<ExerciseMediaResult[]> {
  const { apiKey, host } = getConfig();
  const url = `https://${host}/api/v1/exercises/search?search=${encodeURIComponent(query)}`;

  const res = await fetch(url, {
    headers: {
      "X-RapidAPI-Key": apiKey,
      "X-RapidAPI-Host": host,
    },
  });

  if (!res.ok) {
    throw new Error(`ExerciseDB search for "${query}" failed: ${res.status} ${res.statusText}`);
  }

  const body = await res.json();
  // Accept either a bare array or the documented `{ success, data: [...] }` envelope.
  const list = Array.isArray(body) ? body : Array.isArray(body?.data) ? body.data : null;

  if (!list) {
    throw new Error(
      `ExerciseDB search for "${query}" returned an unexpected shape — expected an array or ` +
        `{ data: [...] }, got: ${JSON.stringify(body).slice(0, 200)}`
    );
  }

  return list.map(normalizeItem);
}

export interface ExerciseDbFullItem {
  externalId: string | null;
  name: string;
  demoImageUrl: string | null;
  bodyParts: string[];
  equipments: string[];
  targetMuscles: string[];
}

function normalizeFullItem(item: RawExerciseDbItem): ExerciseDbFullItem {
  return {
    externalId: item.exerciseId ?? item.id ?? item._id ?? null,
    name: item.name ?? "",
    demoImageUrl: pickImageUrl(item),
    bodyParts: item.bodyParts ?? (item.bodyPart ? [item.bodyPart] : []),
    equipments: item.equipments ?? (item.equipment ? [item.equipment] : []),
    targetMuscles: item.targetMuscles ?? (item.target ? [item.target] : []),
  };
}

export interface ListExercisesPage {
  items: ExerciseDbFullItem[];
  nextCursor: string | null;
  hasNextPage: boolean;
}

// "Advanced exercise filtering" (GET /api/v1/exercises?bodyParts=...) — used
// only by the one-off broad-import script (scripts/import-exercises-from-api.ts)
// to pull a curated set of exercises per body part, cursor-paginated 25 at a time.
export async function listExercisesByBodyPart(bodyPart: string, after?: string): Promise<ListExercisesPage> {
  const { apiKey, host } = getConfig();
  const params = new URLSearchParams({ bodyParts: bodyPart, limit: "25" });
  if (after) params.set("after", after);
  const url = `https://${host}/api/v1/exercises?${params.toString()}`;

  const res = await fetch(url, {
    headers: {
      "X-RapidAPI-Key": apiKey,
      "X-RapidAPI-Host": host,
    },
  });

  if (!res.ok) {
    throw new Error(`ExerciseDB list for bodyPart "${bodyPart}" failed: ${res.status} ${res.statusText}`);
  }

  const body = await res.json();
  const list = Array.isArray(body?.data) ? body.data : null;
  if (!list) {
    throw new Error(
      `ExerciseDB list for bodyPart "${bodyPart}" returned an unexpected shape: ` +
        `${JSON.stringify(body).slice(0, 200)}`
    );
  }

  return {
    items: list.map(normalizeFullItem),
    nextCursor: body.meta?.nextCursor ?? null,
    hasNextPage: Boolean(body.meta?.hasNextPage),
  };
}
