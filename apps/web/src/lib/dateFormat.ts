// Plain numeric dates (no textual month) default to the browser locale's
// format via `toLocaleDateString()`, which on an en-US locale reads
// MM/DD/YYYY — ambiguous and wrong for a European-format expectation. This is
// the one shared formatter for every "just show the numeric date" spot in the
// app; anywhere already using a textual month (e.g. "Jan 15") is unambiguous
// and left alone.
export function formatDateEU(value: string | Date): string {
  const d = typeof value === "string" ? new Date(value) : value;
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${d.getFullYear()}`;
}
