// ExerciseDB v1 (the free, no-API-key AscendAPI tier at oss.exercisedb.dev —
// same anatomical character/rendering style as v2, just GIF media and a much
// broader, more classic-gym-lift-heavy catalog of ~1500 exercises). Used only
// by scripts/fill-missing-from-v1.ts as a second-pass source for exercises
// v2's catalog genuinely doesn't have under any name close enough to trust.

export interface V1ExerciseResult {
  externalId: string;
  name: string;
  gifUrl: string;
}

interface RawV1Item {
  exerciseId: string;
  name: string;
  gifUrl: string;
}

const BASE_URL = "https://oss.exercisedb.dev/api/v1/exercises";

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// The free tier rate-limits aggressively — retry with backoff on 429/503
// rather than treating a throttle response as "no match found".
export async function searchV1ByName(query: string, retriesLeft = 4): Promise<V1ExerciseResult[]> {
  const res = await fetch(`${BASE_URL}/search?search=${encodeURIComponent(query)}`);

  if ((res.status === 429 || res.status === 503) && retriesLeft > 0) {
    const waitMs = 2000 * (5 - retriesLeft); // 2s, 4s, 6s, 8s
    await sleep(waitMs);
    return searchV1ByName(query, retriesLeft - 1);
  }

  if (!res.ok) {
    throw new Error(`ExerciseDB v1 search for "${query}" failed: ${res.status} ${res.statusText}`);
  }
  const body = await res.json();
  const list = Array.isArray(body?.data) ? body.data : [];
  return list.map((item: RawV1Item) => ({
    externalId: item.exerciseId,
    name: item.name,
    gifUrl: item.gifUrl,
  }));
}
