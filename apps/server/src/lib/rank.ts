import { prisma } from "./prisma";
import { estimate1RM } from "./e1rm";

// ---------- XP / Level ----------

// XP awarded for the actions that make up "doing the thing" — finishing a
// workout or activity, and earning a PR — not set-by-set. A running tally of
// every single set would just restate volume, which Progress already shows;
// this is meant to read as "milestones," not a rep counter.
export const XP = {
  finishWorkout: 20,
  finishActivity: 12,
  prBadge: 15, // per rep-max badge (1/3/5) earned on a single set
} as const;

export async function awardXp(userId: string, amount: number) {
  if (amount <= 0) return;
  await prisma.user.update({ where: { id: userId }, data: { xp: { increment: amount } } });
}

// Same Monday-first "consecutive weeks with a completed workout/activity,
// current week doesn't break it just for being in progress" definition
// Profile.tsx's computeWeekStreak shows on the user card — kept in sync by
// hand since one lives in dates-already-fetched client state and the other
// needs a fresh DB read at award time.
function startOfWeek(d: Date): Date {
  const offset = (d.getDay() + 6) % 7;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - offset);
}

export async function getWeekStreak(userId: string): Promise<number> {
  const [sessions, activities] = await Promise.all([
    prisma.workoutSession.findMany({ where: { userId, status: "completed", deletedAt: null }, select: { date: true } }),
    prisma.activityLog.findMany({ where: { userId, status: "completed", deletedAt: null }, select: { date: true } }),
  ]);
  const weekStarts = new Set([...sessions, ...activities].map((i) => startOfWeek(new Date(i.date)).getTime()));
  if (weekStarts.size === 0) return 0;
  let cursor = startOfWeek(new Date());
  if (!weekStarts.has(cursor.getTime())) cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() - 7);
  let streak = 0;
  while (weekStarts.has(cursor.getTime())) {
    streak++;
    cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() - 7);
  }
  return streak;
}

// Reward showing up every week, not just showing up a lot — a grinder doing
// 5 sessions in one week and nothing for the next three still nets less than
// someone training consistently, once the streak crosses a couple weeks.
const STREAK_XP_MULTIPLIER_TIERS: Array<{ minWeeks: number; multiplier: number }> = [
  { minWeeks: 12, multiplier: 2 },
  { minWeeks: 8, multiplier: 1.75 },
  { minWeeks: 4, multiplier: 1.5 },
  { minWeeks: 2, multiplier: 1.25 },
];

export function xpMultiplierForStreak(weekStreak: number): number {
  for (const tier of STREAK_XP_MULTIPLIER_TIERS) {
    if (weekStreak >= tier.minWeeks) return tier.multiplier;
  }
  return 1;
}

export interface StreakBonus {
  weekStreak: number;
  multiplier: number;
}

export async function getStreakBonus(userId: string): Promise<StreakBonus> {
  const weekStreak = await getWeekStreak(userId);
  return { weekStreak, multiplier: xpMultiplierForStreak(weekStreak) };
}

// One line item in the "how you earned it" breakdown shown on the
// finish-workout/finish-activity XP animation — `kind` picks the icon/color
// on the client, `label` and `amount` are rendered as-is.
export interface XpGainBreakdownItem {
  label: string;
  amount: number;
  kind: "workout" | "activity" | "pr" | "streak";
}

export interface XpGainResult {
  breakdown: XpGainBreakdownItem[];
  totalGained: number;
  levelBefore: number;
  levelAfter: number;
  leveledUp: boolean;
  // Only true when the level change also crossed into a new BADGE tier
  // (e.g. Novice -> Grinder) — level-ups within the same tier are common
  // (every ~1-2 workouts at higher levels) and only get the inline bar
  // animation; a tier change is the rarer, bigger moment that earns the
  // full-screen celebration burst.
  tierChanged: boolean;
  xpIntoLevel: number;
  xpForNextLevel: number;
  badge: LevelBadge;
  // Surfaced so the finish screen can caption "🔥 4-week streak · 1.5x XP" —
  // the breakdown amounts above are already multiplied, this is just for
  // the caller to explain *why* they're bigger than the base rates.
  weekStreak: number;
  xpMultiplier: number;
}

// Builds the finish-screen XP payload from a reconstructed "XP at the start
// of this session" and the user's current (post-award) XP — see call sites
// in sessions.ts/activityLogs.ts for how that start value is derived without
// a dedicated DB column. `breakdown` amounts must already have the streak
// multiplier applied (each call site does this at its own award point) —
// this function only reconstructs levels/badges from the totals, it doesn't
// apply the multiplier itself.
export function buildXpGainResult(xpAtStart: number, xpAfterAll: number, breakdown: XpGainBreakdownItem[], streak: StreakBonus): XpGainResult {
  const totalGained = breakdown.reduce((sum, b) => sum + b.amount, 0);
  const before = levelForXp(Math.max(0, xpAtStart));
  const after = levelForXp(xpAfterAll);
  const badge = badgeForLevel(after.level);
  return {
    breakdown,
    totalGained,
    levelBefore: before.level,
    levelAfter: after.level,
    leveledUp: after.level > before.level,
    tierChanged: badge.name !== badgeForLevel(before.level).name,
    xpIntoLevel: after.xpIntoLevel,
    xpForNextLevel: after.xpForNextLevel,
    badge,
    weekStreak: streak.weekStreak,
    xpMultiplier: streak.multiplier,
  };
}

// Triangular-number level curve: leveling from N to N+1 costs
// 25 * (N + 1) XP — 50, 75, 100, 125, ... — each level a little further than
// the last without a hardcoded table or a runaway exponential over a whole
// lifting career.
const XP_PER_LEVEL_STEP = 25;

export function levelForXp(xp: number): { level: number; xpIntoLevel: number; xpForNextLevel: number } {
  let level = 1;
  let floor = 0;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const span = XP_PER_LEVEL_STEP * (level + 1);
    if (xp < floor + span) {
      return { level, xpIntoLevel: xp - floor, xpForNextLevel: span };
    }
    floor += span;
    level++;
  }
}

// One "badge" tier spans a fixed 10-level band — a name + icon + a
// metallic two-stop gradient that escalates alongside the level number,
// styled after League of Legends' ranked-tier crests (Iron→Challenger):
// a shield shape, tier-colored gradient fill, a glowing border. `icon` and
// the gradient stops are keys/colors the frontend renders (see
// LevelLadderSheet.tsx) rather than anything server-rendered.
export interface LevelBadge {
  name: string;
  minLevel: number;
  color: string; // bright accent for text/icon tint
  gradientFrom: string;
  gradientTo: string;
  icon: string;
}

const LEVEL_BAND = 10; // levels per tier — Rookie 1-10, Novice 11-20, ...

export const LEVEL_BADGES: LevelBadge[] = [
  { name: "Rookie", minLevel: 1, color: "#a1a1aa", gradientFrom: "#3f3f46", gradientTo: "#a1a1aa", icon: "Leaf" },
  { name: "Novice", minLevel: 1 + LEVEL_BAND, color: "#f59e0b", gradientFrom: "#92400e", gradientTo: "#f59e0b", icon: "Fire" },
  { name: "Grinder", minLevel: 1 + LEVEL_BAND * 2, color: "#e2e8f0", gradientFrom: "#64748b", gradientTo: "#f1f5f9", icon: "Lightning" },
  { name: "Challenger", minLevel: 1 + LEVEL_BAND * 3, color: "#fde047", gradientFrom: "#b45309", gradientTo: "#fde047", icon: "ShieldCheck" },
  { name: "Contender", minLevel: 1 + LEVEL_BAND * 4, color: "#67e8f9", gradientFrom: "#0e7490", gradientTo: "#67e8f9", icon: "Medal" },
  { name: "Competitor", minLevel: 1 + LEVEL_BAND * 5, color: "#4ade80", gradientFrom: "#047857", gradientTo: "#4ade80", icon: "Flag" },
  { name: "Veteran", minLevel: 1 + LEVEL_BAND * 6, color: "#93c5fd", gradientFrom: "#1d4ed8", gradientTo: "#93c5fd", icon: "Trophy" },
  { name: "Elite", minLevel: 1 + LEVEL_BAND * 7, color: "#d8b4fe", gradientFrom: "#6d28d9", gradientTo: "#d8b4fe", icon: "Crown" },
  { name: "Champion", minLevel: 1 + LEVEL_BAND * 8, color: "#fb923c", gradientFrom: "#9a3412", gradientTo: "#fb923c", icon: "Diamond" },
  { name: "Beast", minLevel: 1 + LEVEL_BAND * 9, color: "#ef4444", gradientFrom: "#450a0a", gradientTo: "#ef4444", icon: "Skull" },
  { name: "Master", minLevel: 1 + LEVEL_BAND * 10, color: "#f0abfc", gradientFrom: "#701a75", gradientTo: "#f0abfc", icon: "Star" },
  { name: "Legend", minLevel: 1 + LEVEL_BAND * 11, color: "var(--neon)", gradientFrom: "#854d0e", gradientTo: "#fde047", icon: "Sparkle" },
];

export function badgeForLevel(level: number): LevelBadge {
  let badge = LEVEL_BADGES[0];
  for (const b of LEVEL_BADGES) {
    if (level >= b.minLevel) badge = b;
  }
  return badge;
}

// Cumulative XP required to REACH a given level (XP at the start of it),
// without materializing every intervening level.
function xpRequiredForLevel(level: number): number {
  let floor = 0;
  for (let l = 1; l < level; l++) floor += XP_PER_LEVEL_STEP * (l + 1);
  return floor;
}

// The "mountain to climb": one rung per TIER (not per level) — the ladder
// used to list every individual level, which meant the same badge name
// repeated 3x in a row for no new information. One row per tier, each
// labeled with its level range, is both shorter and non-redundant.
export function levelLadder(): Array<{ minLevel: number; maxLevel: number; xpRequired: number; badge: LevelBadge }> {
  return LEVEL_BADGES.map((badge, i) => {
    const maxLevel = i + 1 < LEVEL_BADGES.length ? LEVEL_BADGES[i + 1].minLevel - 1 : badge.minLevel + LEVEL_BAND - 1;
    return { minLevel: badge.minLevel, maxLevel, xpRequired: xpRequiredForLevel(badge.minLevel), badge };
  });
}

// ---------- Strength standards ----------

export type StrengthTier = "untrained" | "beginner" | "novice" | "intermediate" | "advanced" | "elite" | "pro" | "freak";
const TIER_ORDER: StrengthTier[] = ["untrained", "beginner", "novice", "intermediate", "advanced", "elite", "pro", "freak"];

export interface MainLiftDef {
  key: "squat" | "bench" | "deadlift" | "ohp";
  label: string;
  patterns: RegExp[];
}

// Exact-name matches only, not loose keyword matching — the library has
// ~50 squat/bench/press variants (Smith, Dumbbell, Barbell Jump Squat,
// Barbell Bench Squat, etc.), and a loose \bsquat\b-style pattern pulled in
// unrelated lifts. Anchored to the specific barbell variants that are the
// actual "big lifts" (full squat, flat bench, standing military press),
// matching the same way star-top-exercises.ts picks an exact canonical
// exercise per muscle rather than guessing from a keyword.
export const MAIN_LIFTS: MainLiftDef[] = [
  { key: "squat", label: "Barbell Full Squat", patterns: [/^barbell full squat$/i] },
  { key: "bench", label: "Barbell Bench Press", patterns: [/^barbell bench press$/i] },
  { key: "deadlift", label: "Barbell Deadlift", patterns: [/^barbell deadlift$/i] },
  {
    key: "ohp",
    label: "Barbell Standing Military Press",
    // No plain "Barbell Standing Military Press" exists in the library —
    // the wide-grip row is the closest real match to a standard OHP.
    patterns: [/^barbell standing wide military press$/i],
  },
];

// Approximate bodyweight-ratio tiers (1RM / bodyweight) — loosely matching
// commonly cited informal "strength level" tables, not a certified standard;
// a reasonable gamified estimate rather than a sports-science claim. Female
// ratios are approximated at ~65% of the male ratio (also a common rough
// rule of thumb) since a precise sex-split dataset isn't something this app
// ships. [beginner, novice, intermediate, advanced, elite, pro, freak] cutoffs.
export const MALE_RATIOS: Record<MainLiftDef["key"], number[]> = {
  squat: [0.5, 0.75, 1.25, 1.75, 2.25, 2.75, 3.25],
  bench: [0.5, 0.75, 1.0, 1.5, 1.75, 2.0, 2.5],
  deadlift: [0.75, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5],
  ohp: [0.35, 0.5, 0.7, 1.0, 1.2, 1.4, 1.6],
};
export const FEMALE_RATIO_SCALE = 0.65;
export const STRENGTH_TIER_NAMES: StrengthTier[] = TIER_ORDER.slice(1); // excludes "untrained" (no ratio threshold, just "no data yet")

function ratiosFor(liftKey: MainLiftDef["key"], sex: string | null): number[] {
  const male = MALE_RATIOS[liftKey];
  return sex === "female" ? male.map((r) => r * FEMALE_RATIO_SCALE) : male;
}

export function tierFor(liftKey: MainLiftDef["key"], sex: string | null, oneRepMax: number, bodyweightKg: number): StrengthTier {
  if (bodyweightKg <= 0 || oneRepMax <= 0) return "untrained";
  const ratio = oneRepMax / bodyweightKg;
  const thresholds = ratiosFor(liftKey, sex);
  let tier: StrengthTier = "untrained";
  for (let i = 0; i < thresholds.length; i++) {
    if (ratio >= thresholds[i]) tier = TIER_ORDER[i + 1];
  }
  return tier;
}

export interface ExerciseImage {
  name: string;
  imageUrl: string | null;
  thumbPath: string | null;
  demoImageUrl: string | null;
}

// Full rank snapshot for the Profile page's rank card — XP/level plus a
// strength tier per main lift, each independent (a user with no bench
// history just gets "untrained" for bench, not an error).
export async function getRankSnapshot(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { xp: true, sex: true } });
  if (!user) throw new Error("User not found");

  const latestBodyweight = await prisma.bodyMetricLog.findFirst({
    where: { userId, weight: { not: null } },
    orderBy: { date: "desc" },
    select: { weight: true },
  });
  const bodyweightKg = latestBodyweight?.weight ?? null;

  const exercisePool = await prisma.exercise.findMany({
    select: { id: true, name: true, imageUrl: true, thumbPath: true, demoImageUrl: true },
  });

  const lifts = await Promise.all(
    MAIN_LIFTS.map(async (def) => {
      // Every exercise matching ANY of this lift's patterns, not just the
      // first — the library has multiple variants of the same lift (e.g.
      // "Squat", "Back Squat", "Hack Squat" all contain "squat"), and a
      // user's logged sets could be under any of them.
      const matches = exercisePool.filter((e) => def.patterns.some((p) => p.test(e.name)));
      if (!matches.length) {
        return { key: def.key, label: def.label, exerciseId: null, bestE1rm: null, tier: "untrained" as StrengthTier, image: null as ExerciseImage | null };
      }
      const exerciseIds = matches.map((e) => e.id);

      const sets = await prisma.setLog.findMany({
        where: { isWarmup: false, weight: { gt: 0 }, entry: { exerciseId: { in: exerciseIds }, session: { userId } } },
        select: { weight: true, reps: true },
      });
      const bestE1rm = sets.length ? Math.max(...sets.map((s) => estimate1RM(s.weight, s.reps))) : null;
      const tier = bestE1rm != null && bodyweightKg != null ? tierFor(def.key, user.sex, bestE1rm, bodyweightKg) : "untrained";

      // Prefer whichever matching variant actually has a picture, rather
      // than hardcoding to the first match (which may be an obscure
      // variant with no image while a more common one does).
      const withImage = matches.find((e) => e.imageUrl || e.thumbPath || e.demoImageUrl) ?? matches[0];

      return {
        key: def.key,
        label: def.label,
        exerciseId: withImage.id,
        bestE1rm: bestE1rm != null ? Math.round(bestE1rm * 10) / 10 : null,
        tier,
        image: { name: withImage.name, imageUrl: withImage.imageUrl, thumbPath: withImage.thumbPath, demoImageUrl: withImage.demoImageUrl },
      };
    })
  );

  // Same three XP sources as awardXp's call sites (sessions.ts/activityLogs.ts)
  // and backfill-xp.ts, recounted here purely for display — "how you got
  // here" for the info sheet, not a second source of truth for the xp total.
  const [finishedWorkouts, finishedActivities, doneSets] = await Promise.all([
    prisma.workoutSession.count({ where: { userId, status: "completed" } }),
    prisma.activityLog.count({ where: { userId, status: "completed" } }),
    prisma.setLog.findMany({
      where: { isDone: true, prBadges: { not: null }, entry: { session: { userId } } },
      select: { prBadges: true },
    }),
  ]);
  const prBadgeCount = doneSets.reduce((sum, s) => (s.prBadges ? sum + (JSON.parse(s.prBadges) as number[]).length : sum), 0);

  const xpBreakdown = {
    finishedWorkouts,
    finishedActivities,
    prBadgeCount,
    perFinishedWorkout: XP.finishWorkout,
    perFinishedActivity: XP.finishActivity,
    perPrBadge: XP.prBadge,
  };

  // Thresholds behind each lift's strength tier, exposed so the info sheet
  // can show its actual math (1RM / bodyweight vs. these ratios) rather
  // than a vague "we calculate it somehow."
  const liftStandards = {
    ratios: MALE_RATIOS,
    femaleScale: FEMALE_RATIO_SCALE,
    tierNames: STRENGTH_TIER_NAMES,
    sex: user.sex,
  };

  const streak = await getStreakBonus(userId);

  return {
    xp: user.xp,
    ...levelForXp(user.xp),
    badge: badgeForLevel(levelForXp(user.xp).level),
    levelLadder: levelLadder(),
    xpBreakdown,
    liftStandards,
    weekStreak: streak.weekStreak,
    xpMultiplier: streak.multiplier,
    bodyweightKg,
    lifts,
  };
}
