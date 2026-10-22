// Age is always derived from birthday, never stored as its own truth — a
// manually-typed age field goes stale the moment a year passes, whereas
// this recomputes live every time it's called (every render), so it's
// always correct without any update job or stored state to keep in sync.
export function calculateAge(birthday: string | Date): number {
  const dob = typeof birthday === "string" ? new Date(birthday) : birthday;
  const today = new Date();
  let age = today.getFullYear() - dob.getFullYear();
  const hasHadBirthdayThisYear =
    today.getMonth() > dob.getMonth() || (today.getMonth() === dob.getMonth() && today.getDate() >= dob.getDate());
  if (!hasHadBirthdayThisYear) age--;
  return age;
}
