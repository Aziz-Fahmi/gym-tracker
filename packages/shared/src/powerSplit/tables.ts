// Raw percentage tables from the spec. These are pure data — no weight math
// here, that happens in engine.ts once a max/increment is known.
//
// RIR assumptions not spelled out verbatim in the spec (documented, not
// silently guessed): OHP's ramp1/ramp2 sets aren't called "top sets", so
// they don't get the wk1-2=RIR2/wk3+=RIR1 top-set rule — ramp1 is treated
// like a backoff (RIR 3), ramp2 one step tighter (RIR 2), and the AMRAP top
// set is prescribed RIR 0 (pushing near failure, consistent with it being a
// "x+" set). Paused bench and close-grip bench's top lines DO get the
// standard top-set RIR rule since the spec lists them alongside squat/bench/
// deadlift/OHP under "every squat, bench, deadlift, OHP, paused bench,
// close-grip bench and incline bench set" in the display requirements.

export interface TablePct {
  key: "work" | "top" | "backoff";
  sets: number;
  reps: number;
  pct: number;
}

// Top-set RIR rule shared by every main progressive line: wk1-2 = RIR2,
// wk3+ (including every extension week) = RIR1. Backoff/deload are always
// RIR3 regardless of week.
export function topSetRir(weekNumber: number): number {
  return weekNumber <= 2 ? 2 : 1;
}

// ---- 5s days: Day 1 squat & bench, Day 2 deadlift ----
export const FIVE_S_WAVE: TablePct[][] = [
  [{ key: "work", sets: 3, reps: 5, pct: 74 }],
  [{ key: "work", sets: 3, reps: 5, pct: 78 }],
  [
    { key: "top", sets: 1, reps: 5, pct: 82 },
    { key: "backoff", sets: 2, reps: 5, pct: 78 },
  ],
  [
    { key: "top", sets: 1, reps: 5, pct: 85 },
    { key: "backoff", sets: 2, reps: 5, pct: 80 },
  ],
];
export const FIVE_S_DELOAD: TablePct[] = [{ key: "work", sets: 2, reps: 5, pct: 60 }];

// ---- 3s days: Day 3 squat & bench, Day 4 deadlift ----
// Squat's top% differs from bench/deadlift's; backoff% is shared.
export const THREE_S_TOP_SQUAT = [84, 87, 89, 91];
export const THREE_S_TOP_OTHER = [85, 87, 89, 91]; // bench, deadlift
export const THREE_S_BACKOFF = [77, 79, 81, 83];
export const THREE_S_DELOAD_TOP = 70;

// ---- Day 2 paused bench (constant line) ----
export const PAUSED_BENCH_PCT = 70; // 3x7, every progressive week
export const PAUSED_BENCH_DELOAD = { pct: 60, sets: 2, reps: 7 };

// ---- Day 4 close-grip bench (constant line) ----
export const CLOSE_GRIP_TOP_PCT = 75; // 2x4
export const CLOSE_GRIP_BACKOFF_PCT = 60; // 2x8
export const CLOSE_GRIP_DELOAD = { pct: 60, sets: 2, reps: 5 };

// ---- Day 1 incline bench press (constant line) ----
export const INCLINE_BENCH_PCT = 65; // 2x4-6, rounded UP to next multiple of 5kg (or increment)
export const INCLINE_BENCH_DELOAD_PCT = 55; // 2x4, rounded to increment normally

// ---- Day 3 OHP ----
export interface OhpWaveRow {
  ramp1Pct: number;
  ramp2Pct: number;
  topPct: number;
  topReps: number; // minimum reps for the AMRAP
}
export const OHP_WAVE: OhpWaveRow[] = [
  { ramp1Pct: 66, ramp2Pct: 78, topPct: 85, topReps: 3 },
  { ramp1Pct: 70, ramp2Pct: 83, topPct: 90, topReps: 3 },
  { ramp1Pct: 74, ramp2Pct: 88, topPct: 95, topReps: 1 },
  { ramp1Pct: 78, ramp2Pct: 93, topPct: 100, topReps: 1 },
];
// Deload is literal kg (not a percentage) per the spec's table — see module
// doc. Values are in kg; converted to half-kg and rounded to the barbell
// increment in engine.ts.
export const OHP_DELOAD_KG = { ramp1: 30, ramp2: 35, top: 35 };
