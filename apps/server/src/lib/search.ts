// Shared "fuzzy enough" text match used by every search box in the app
// (exercise library, activities, find-friends): lowercase and strip anything
// that isn't a letter or digit, so "pullups" matches "Pull-Up", "pull up",
// "Pull_Up", etc. — punctuation/casing differences stop mattering on both
// sides of the comparison.
export function normalizeSearch(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function matchesSearch(haystack: string, query: string): boolean {
  return normalizeSearch(haystack).includes(normalizeSearch(query));
}
