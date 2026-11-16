import {
  actualPercent,
  ceilToIncrement,
  estimatedRir,
  formatKg,
  halfToKg,
  kgToHalf,
  pctOfMaxHalf,
  roundToIncrement,
} from "./units";
import {
  barbellIncrementHalf,
  DEFAULT_BUMPS,
  Block,
  BlockInputs,
  DayId,
  ExerciseBlock,
  LiftId,
  LineId,
  Maxes,
  PlateSettings,
  SetGroup,
  SetGroupKey,
  Week,
} from "./types";
import {
  CLOSE_GRIP_BACKOFF_PCT,
  CLOSE_GRIP_DELOAD,
  CLOSE_GRIP_TOP_PCT,
  FIVE_S_DELOAD,
  FIVE_S_WAVE,
  INCLINE_BENCH_DELOAD_PCT,
  INCLINE_BENCH_PCT,
  OHP_DELOAD_KG,
  OHP_WAVE,
  PAUSED_BENCH_DELOAD,
  PAUSED_BENCH_PCT,
  TablePct,
  THREE_S_BACKOFF,
  THREE_S_DELOAD_TOP,
  THREE_S_TOP_OTHER,
  THREE_S_TOP_SQUAT,
  topSetRir,
} from "./tables";
import { mainLiftWarmups, warmupPercents, accessoryWarmup } from "./warmups";
import { EXERCISE_NAMES } from "./exerciseNames";
import { AccessorySpec, ACCESSORIES, buildAccessoryWaveWeek, buildAccessoryDeload } from "./accessories";

// ---- calc-chain formatting ----
function pctChain(pct: number, maxHalf: number, roundedHalf: number): string {
  const maxKg = halfToKg(maxHalf);
  const rawKg = (maxKg * pct) / 100;
  return `${pct}% × ${formatKg(maxHalf)} = ${rawKg.toFixed(1)} → ${formatKg(roundedHalf)} kg`;
}

function literalChain(label: string, roundedHalf: number): string {
  return `${label} → ${formatKg(roundedHalf)} kg`;
}

// ---- flat-week compensation (engineering principle: weights never decrease) ----
// Applies to a same-groupKey sequence across consecutive weeks (e.g. the
// "top" line across weeks 3 and 4). Mutates nothing — returns the
// compensated weights plus which indices got the flat-week note.
function compensateSequence(weightsHalf: number[]): { weights: number[]; flagged: boolean[] } {
  const weights = [...weightsHalf];
  const flagged = new Array(weights.length).fill(false);
  for (let i = 1; i < weights.length; i++) {
    if (weights[i] <= weights[i - 1]) {
      weights[i] = weights[i - 1];
      flagged[i] = true;
    }
  }
  return { weights, flagged };
}

function buildGroup(opts: {
  key: SetGroupKey;
  sets: number;
  reps: number;
  repRangeMax?: number;
  weightHalf: number;
  maxHalf: number | null;
  targetPercent: number | null;
  prescribedRir: number | null;
  isAmrap?: boolean;
  calcChain: string;
  flatNote?: string;
  staggeredNote?: string;
}): SetGroup {
  const { maxHalf, weightHalf, targetPercent, reps } = opts;
  return {
    key: opts.key,
    sets: opts.sets,
    reps,
    repRangeMax: opts.repRangeMax,
    weightHalf,
    targetPercent,
    actualPercent: maxHalf != null && maxHalf > 0 ? actualPercent(weightHalf, maxHalf) : null,
    prescribedRir: opts.prescribedRir,
    estimatedRir: maxHalf != null && maxHalf > 0 ? estimatedRir(weightHalf, maxHalf, reps) : null,
    isAmrap: opts.isAmrap,
    calcChain: opts.calcChain,
    flatNote: opts.flatNote,
    staggeredNote: opts.staggeredNote,
  };
}

export function warmupGroups(firstWorkingWeightHalf: number, plates: PlateSettings, count = 2): SetGroup[] {
  const incrementHalf = barbellIncrementHalf(plates);
  const weights = mainLiftWarmups(firstWorkingWeightHalf, plates.barWeightHalf, incrementHalf, count);
  const percents = warmupPercents(count);
  return weights.map((w, i) => {
    const pct = Math.round(percents[i] * 100);
    const g = buildGroup({
      key: "work",
      sets: 1,
      reps: 6,
      weightHalf: w,
      maxHalf: null,
      targetPercent: null,
      prescribedRir: null,
      calcChain: `~${pct}% of first working weight (${formatKg(firstWorkingWeightHalf)} kg) → ${formatKg(w)} kg`,
    });
    g.isWarmup = true;
    return g;
  });
}

// ---- 5s-day lines (Day 1 squat/bench, Day 2 deadlift) ----
export function buildFiveSDayWaveWeek(maxHalf: number, incrementHalf: number, weekIndex: number, weekNumber: number): SetGroup[] {
  const row = FIVE_S_WAVE[weekIndex];
  const rir = topSetRir(weekNumber);
  return row.map((spec: TablePct) => {
    const w = pctOfMaxHalf(maxHalf, spec.pct, incrementHalf);
    return buildGroup({
      key: spec.key,
      sets: spec.sets,
      reps: spec.reps,
      weightHalf: w,
      maxHalf,
      targetPercent: spec.pct,
      prescribedRir: spec.key === "backoff" ? 3 : rir,
      calcChain: pctChain(spec.pct, maxHalf, w),
    });
  });
}

export function buildFiveSDayDeload(maxHalf: number, incrementHalf: number): SetGroup[] {
  return FIVE_S_DELOAD.map((spec) => {
    const w = pctOfMaxHalf(maxHalf, spec.pct, incrementHalf);
    return buildGroup({
      key: spec.key,
      sets: spec.sets,
      reps: spec.reps,
      weightHalf: w,
      maxHalf,
      targetPercent: spec.pct,
      prescribedRir: 3,
      calcChain: pctChain(spec.pct, maxHalf, w),
    });
  });
}

// ---- 3s-day lines (Day 3 squat/bench, Day 4 deadlift) ----
export function buildThreeSDayWaveWeek(lift: "squat" | "bench" | "deadlift", maxHalf: number, incrementHalf: number, weekIndex: number, weekNumber: number): SetGroup[] {
  const topPct = (lift === "squat" ? THREE_S_TOP_SQUAT : THREE_S_TOP_OTHER)[weekIndex];
  const backoffPct = THREE_S_BACKOFF[weekIndex];
  const rir = topSetRir(weekNumber);
  const topW = pctOfMaxHalf(maxHalf, topPct, incrementHalf);
  const backoffW = pctOfMaxHalf(maxHalf, backoffPct, incrementHalf);
  return [
    buildGroup({ key: "top", sets: 2, reps: 3, weightHalf: topW, maxHalf, targetPercent: topPct, prescribedRir: rir, calcChain: pctChain(topPct, maxHalf, topW) }),
    buildGroup({ key: "backoff", sets: 2, reps: 3, weightHalf: backoffW, maxHalf, targetPercent: backoffPct, prescribedRir: 3, calcChain: pctChain(backoffPct, maxHalf, backoffW) }),
  ];
}

export function buildThreeSDayDeload(maxHalf: number, incrementHalf: number): SetGroup[] {
  const w = pctOfMaxHalf(maxHalf, THREE_S_DELOAD_TOP, incrementHalf);
  return [buildGroup({ key: "top", sets: 2, reps: 3, weightHalf: w, maxHalf, targetPercent: THREE_S_DELOAD_TOP, prescribedRir: 3, calcChain: pctChain(THREE_S_DELOAD_TOP, maxHalf, w) })];
}

// ---- Day 2 paused bench (constant line) ----
export function buildPausedBench(benchMaxHalf: number, incrementHalf: number, weekNumber: number): SetGroup {
  const w = pctOfMaxHalf(benchMaxHalf, PAUSED_BENCH_PCT, incrementHalf);
  return buildGroup({
    key: "single",
    sets: 3,
    reps: 7,
    weightHalf: w,
    maxHalf: benchMaxHalf,
    targetPercent: PAUSED_BENCH_PCT,
    prescribedRir: topSetRir(weekNumber),
    calcChain: pctChain(PAUSED_BENCH_PCT, benchMaxHalf, w),
  });
}
export function buildPausedBenchDeload(benchMaxHalf: number, incrementHalf: number): SetGroup {
  const w = pctOfMaxHalf(benchMaxHalf, PAUSED_BENCH_DELOAD.pct, incrementHalf);
  return buildGroup({
    key: "single",
    sets: PAUSED_BENCH_DELOAD.sets,
    reps: PAUSED_BENCH_DELOAD.reps,
    weightHalf: w,
    maxHalf: benchMaxHalf,
    targetPercent: PAUSED_BENCH_DELOAD.pct,
    prescribedRir: 3,
    calcChain: pctChain(PAUSED_BENCH_DELOAD.pct, benchMaxHalf, w),
  });
}

// ---- Day 4 close-grip bench (constant line) ----
export function buildCloseGripBench(benchMaxHalf: number, incrementHalf: number, weekNumber: number): SetGroup[] {
  const topW = pctOfMaxHalf(benchMaxHalf, CLOSE_GRIP_TOP_PCT, incrementHalf);
  const backW = pctOfMaxHalf(benchMaxHalf, CLOSE_GRIP_BACKOFF_PCT, incrementHalf);
  const rir = topSetRir(weekNumber);
  return [
    buildGroup({ key: "top", sets: 2, reps: 4, weightHalf: topW, maxHalf: benchMaxHalf, targetPercent: CLOSE_GRIP_TOP_PCT, prescribedRir: rir, calcChain: pctChain(CLOSE_GRIP_TOP_PCT, benchMaxHalf, topW) }),
    buildGroup({ key: "backoff", sets: 2, reps: 8, weightHalf: backW, maxHalf: benchMaxHalf, targetPercent: CLOSE_GRIP_BACKOFF_PCT, prescribedRir: 3, calcChain: pctChain(CLOSE_GRIP_BACKOFF_PCT, benchMaxHalf, backW) }),
  ];
}
export function buildCloseGripBenchDeload(benchMaxHalf: number, incrementHalf: number): SetGroup[] {
  const w = pctOfMaxHalf(benchMaxHalf, CLOSE_GRIP_DELOAD.pct, incrementHalf);
  return [
    buildGroup({ key: "single", sets: CLOSE_GRIP_DELOAD.sets, reps: CLOSE_GRIP_DELOAD.reps, weightHalf: w, maxHalf: benchMaxHalf, targetPercent: CLOSE_GRIP_DELOAD.pct, prescribedRir: 3, calcChain: pctChain(CLOSE_GRIP_DELOAD.pct, benchMaxHalf, w) }),
  ];
}

// ---- Day 1 incline bench press (constant line) ----
export function buildInclineBench(benchMaxHalf: number, incrementHalf: number): SetGroup {
  // "rounded up to the next multiple of 5 kg (or of the increment if larger)"
  const stepHalf = Math.max(10, incrementHalf); // 10 half-units = 5kg
  const raw = (benchMaxHalf * INCLINE_BENCH_PCT) / 100;
  const w = ceilToIncrement(raw, stepHalf);
  return buildGroup({
    key: "single",
    sets: 2,
    reps: 4,
    repRangeMax: 6,
    weightHalf: w,
    maxHalf: benchMaxHalf,
    targetPercent: INCLINE_BENCH_PCT,
    prescribedRir: 2,
    calcChain: pctChain(INCLINE_BENCH_PCT, benchMaxHalf, w),
  });
}
export function buildInclineBenchDeload(benchMaxHalf: number, incrementHalf: number): SetGroup {
  const w = pctOfMaxHalf(benchMaxHalf, INCLINE_BENCH_DELOAD_PCT, incrementHalf);
  return buildGroup({
    key: "single",
    sets: 2,
    reps: 4,
    weightHalf: w,
    maxHalf: benchMaxHalf,
    targetPercent: INCLINE_BENCH_DELOAD_PCT,
    prescribedRir: 3,
    calcChain: pctChain(INCLINE_BENCH_DELOAD_PCT, benchMaxHalf, w),
  });
}

// ---- Day 3 OHP ----
export function buildOhpWaveWeek(ohpMaxHalf: number, incrementHalf: number, weekIndex: number): SetGroup[] {
  const row = OHP_WAVE[weekIndex];
  const r1 = pctOfMaxHalf(ohpMaxHalf, row.ramp1Pct, incrementHalf);
  const r2 = pctOfMaxHalf(ohpMaxHalf, row.ramp2Pct, incrementHalf);
  const top = pctOfMaxHalf(ohpMaxHalf, row.topPct, incrementHalf);
  return [
    buildGroup({ key: "ramp1", sets: 1, reps: 5, weightHalf: r1, maxHalf: ohpMaxHalf, targetPercent: row.ramp1Pct, prescribedRir: 3, calcChain: pctChain(row.ramp1Pct, ohpMaxHalf, r1) }),
    buildGroup({ key: "ramp2", sets: 1, reps: 3, weightHalf: r2, maxHalf: ohpMaxHalf, targetPercent: row.ramp2Pct, prescribedRir: 2, calcChain: pctChain(row.ramp2Pct, ohpMaxHalf, r2) }),
    buildGroup({ key: "top", sets: 1, reps: row.topReps, weightHalf: top, maxHalf: ohpMaxHalf, targetPercent: row.topPct, prescribedRir: 0, isAmrap: true, calcChain: pctChain(row.topPct, ohpMaxHalf, top) }),
  ];
}
export function buildOhpDeload(incrementHalf: number): SetGroup[] {
  const r1 = roundToIncrement(kgToHalf(OHP_DELOAD_KG.ramp1), incrementHalf);
  const r2 = roundToIncrement(kgToHalf(OHP_DELOAD_KG.ramp2), incrementHalf);
  const top = roundToIncrement(kgToHalf(OHP_DELOAD_KG.top), incrementHalf);
  return [
    buildGroup({ key: "ramp1", sets: 1, reps: 5, weightHalf: r1, maxHalf: null, targetPercent: null, prescribedRir: 3, calcChain: literalChain(`fixed ${OHP_DELOAD_KG.ramp1} kg`, r1) }),
    buildGroup({ key: "ramp2", sets: 1, reps: 3, weightHalf: r2, maxHalf: null, targetPercent: null, prescribedRir: 2, calcChain: literalChain(`fixed ${OHP_DELOAD_KG.ramp2} kg`, r2) }),
    buildGroup({ key: "top", sets: 1, reps: 3, weightHalf: top, maxHalf: null, targetPercent: null, prescribedRir: 2, calcChain: literalChain(`fixed ${OHP_DELOAD_KG.top} kg`, top) }),
  ];
}

// ---- Assemble all 4 wave weeks + deload for every main line, with
// flat-week compensation applied per groupKey sequence. ----
export interface MainLineWeeks {
  lineId: LineId;
  weeks: SetGroup[][]; // index 0..3 = wave weeks 1..4
  deload: SetGroup[];
}

function applyCompensation(weeksGroups: SetGroup[][]): SetGroup[][] {
  // Group same-key sequences across weeks (e.g. "top" across weeks 3-4).
  const byKey = new Map<SetGroupKey, { weekIdx: number; groupIdx: number }[]>();
  weeksGroups.forEach((groups, weekIdx) => {
    groups.forEach((g, groupIdx) => {
      const list = byKey.get(g.key) ?? [];
      list.push({ weekIdx, groupIdx });
      byKey.set(g.key, list);
    });
  });
  const result = weeksGroups.map((wk) => wk.map((g) => ({ ...g })));
  for (const positions of byKey.values()) {
    const weights = positions.map((p) => weeksGroups[p.weekIdx][p.groupIdx].weightHalf);
    const { weights: compWeights, flagged } = compensateSequence(weights);
    positions.forEach((p, i) => {
      const g = result[p.weekIdx][p.groupIdx];
      g.weightHalf = compWeights[i];
      if (flagged[i]) {
        g.prescribedRir = g.prescribedRir != null ? Math.max(0, g.prescribedRir - 1) : g.prescribedRir;
        g.flatNote = "same weight as last week, prescribed RIR lowered";
      }
    });
  }
  return result;
}

export function recomputeDerived(groups: SetGroup[], maxHalf: number | null): SetGroup[] {
  if (maxHalf == null || maxHalf <= 0) return groups;
  return groups.map((g) => ({
    ...g,
    actualPercent: actualPercent(g.weightHalf, maxHalf),
    estimatedRir: estimatedRir(g.weightHalf, maxHalf, g.reps),
  }));
}

export function buildFiveSDayLine(maxHalf: number, incrementHalf: number): { wave: SetGroup[][]; deload: SetGroup[] } {
  const raw = [1, 2, 3, 4].map((wn, idx) => buildFiveSDayWaveWeek(maxHalf, incrementHalf, idx, wn));
  const compensated = applyCompensation(raw).map((wk) => recomputeDerived(wk, maxHalf));
  return { wave: compensated, deload: buildFiveSDayDeload(maxHalf, incrementHalf) };
}

export function buildThreeSDayLine(lift: "squat" | "bench" | "deadlift", maxHalf: number, incrementHalf: number): { wave: SetGroup[][]; deload: SetGroup[] } {
  const raw = [1, 2, 3, 4].map((wn, idx) => buildThreeSDayWaveWeek(lift, maxHalf, incrementHalf, idx, wn));
  const compensated = applyCompensation(raw).map((wk) => recomputeDerived(wk, maxHalf));
  return { wave: compensated, deload: buildThreeSDayDeload(maxHalf, incrementHalf) };
}

// ---- Full block assembly ----
export interface GeneratedBlock {
  weeks: Week[];
}

function dayExercise(
  exerciseName: string,
  dayId: DayId,
  lineId: LineId | null,
  liftId: LiftId | null,
  isMainLift: boolean,
  warmups: SetGroup[],
  working: SetGroup[],
  note?: string
): ExerciseBlock {
  return { exerciseName, note, dayId, lineId, isMainLift, liftId, groups: [...warmups, ...working] };
}

function accessoryBlock(spec: AccessorySpec, weekIndex: number, weekNumber: number, plates: PlateSettings): ExerciseBlock {
  const working = buildAccessoryWaveWeek(spec, weekIndex, weekNumber, plates.dumbbellStepHalf, plates.cableStepHalf);
  const wu = accessoryWarmup(working[0]?.weightHalf ?? null, working[0] ? incrementForAccessory(spec, plates) : 1);
  const wuGroup: SetGroup[] = wu != null ? [{ ...working[0], sets: 1, weightHalf: wu, isWarmup: true, prescribedRir: null, estimatedRir: null, calcChain: `~50% of first working load → ${wu / 2} kg` }] : [];
  return { exerciseName: spec.exerciseName, dayId: spec.dayId, lineId: null, isMainLift: false, liftId: null, groups: [...wuGroup, ...working] };
}

function accessoryDeloadBlock(spec: AccessorySpec, plates: PlateSettings): ExerciseBlock {
  const working = buildAccessoryDeload(spec, plates.dumbbellStepHalf, plates.cableStepHalf);
  return { exerciseName: spec.exerciseName, dayId: spec.dayId, lineId: null, isMainLift: false, liftId: null, groups: working };
}

export function incrementForAccessory(spec: AccessorySpec, plates: PlateSettings): number {
  if (spec.stepKind === "dumbbell") return plates.dumbbellStepHalf;
  if (spec.stepKind === "cableMachine") return plates.cableStepHalf;
  return 1;
}

function accessoriesFor(dayId: DayId, group: AccessorySpec["group"]): AccessorySpec[] {
  return ACCESSORIES.filter((a) => a.dayId === dayId && a.group === group);
}

export function generateBlock(inputs: Pick<BlockInputs, "plates" | "maxes" | "overrides">): GeneratedBlock {
  const { plates, maxes } = inputs;
  const incrementHalf = barbellIncrementHalf(plates);

  const squat5s = buildFiveSDayLine(maxes.squatHalf, incrementHalf);
  const bench5s = buildFiveSDayLine(maxes.benchHalf, incrementHalf);
  const deadlift5s = buildFiveSDayLine(maxes.deadliftHalf, incrementHalf);
  const squat3s = buildThreeSDayLine("squat", maxes.squatHalf, incrementHalf);
  const bench3s = buildThreeSDayLine("bench", maxes.benchHalf, incrementHalf);
  const deadlift3s = buildThreeSDayLine("deadlift", maxes.deadliftHalf, incrementHalf);
  const inclineBench = buildInclineBench(maxes.benchHalf, incrementHalf);
  const inclineBenchDeload = buildInclineBenchDeload(maxes.benchHalf, incrementHalf);
  const closeGrip = buildCloseGripBench(maxes.benchHalf, incrementHalf, 1);
  const closeGripDeload = buildCloseGripBenchDeload(maxes.benchHalf, incrementHalf);
  const ohpWave = [1, 2, 3, 4].map((_, idx) => buildOhpWaveWeek(maxes.ohpHalf, incrementHalf, idx));
  const ohpDeload = buildOhpDeload(incrementHalf);

  const weeks: Week[] = [];
  for (let wn = 1; wn <= 4; wn++) {
    const idx = wn - 1;
    const pausedBench = buildPausedBench(maxes.benchHalf, incrementHalf, wn);
    const closeGripWk = buildCloseGripBench(maxes.benchHalf, incrementHalf, wn);

    const squatD1Wu = warmupGroups(squat5s.wave[idx][0].weightHalf, plates);
    const benchD1Wu = warmupGroups(bench5s.wave[idx][0].weightHalf, plates);
    const deadliftD2Wu = warmupGroups(deadlift5s.wave[idx][0].weightHalf, plates);
    const squatD3Wu = warmupGroups(squat3s.wave[idx][0].weightHalf, plates);
    const benchD3Wu = warmupGroups(bench3s.wave[idx][0].weightHalf, plates);
    const deadliftD4Wu = warmupGroups(deadlift3s.wave[idx][0].weightHalf, plates);
    const ohpD3Wu = warmupGroups(ohpWave[idx][0].weightHalf, plates);
    const closeGripWu = warmupGroups(closeGripWk[0].weightHalf, plates);
    const pausedBenchWu = warmupGroups(pausedBench.weightHalf, plates);
    const inclineBenchWu = warmupGroups(inclineBench.weightHalf, plates);

    const acc = (group: AccessorySpec["group"], dayId: DayId) => accessoriesFor(dayId, group).map((spec) => accessoryBlock(spec, idx, wn, plates));

    const days: Record<DayId, ExerciseBlock[]> = {
      1: [
        dayExercise(EXERCISE_NAMES.bench, 1, "d1_bench_work", "bench", true, benchD1Wu, bench5s.wave[idx]),
        dayExercise(EXERCISE_NAMES.inclineBench, 1, "d1_incline_bench", "bench", true, inclineBenchWu, [inclineBench]),
        ...acc("benchAcc", 1),
        dayExercise(EXERCISE_NAMES.squat, 1, "d1_squat_work", "squat", true, squatD1Wu, squat5s.wave[idx]),
        ...acc("legAcc", 1),
      ],
      2: [
        dayExercise(EXERCISE_NAMES.pausedBench, 2, "d2_paused_bench", "bench", true, pausedBenchWu, [pausedBench], "Paused: 2-second pause on the chest"),
        ...acc("benchAcc", 2),
        dayExercise(EXERCISE_NAMES.deadlift, 2, "d2_deadlift_work", "deadlift", true, deadliftD2Wu, deadlift5s.wave[idx]),
        ...acc("legAcc", 2),
      ],
      3: [
        dayExercise(EXERCISE_NAMES.bench, 3, "d3_bench_top", "bench", true, benchD3Wu, bench3s.wave[idx]),
        ...acc("benchAcc", 3),
        dayExercise(EXERCISE_NAMES.ohp, 3, "d3_ohp", "ohp", true, ohpD3Wu, ohpWave[idx]),
        ...acc("shoulderAcc", 3),
        dayExercise(EXERCISE_NAMES.squat, 3, "d3_squat_top", "squat", true, squatD3Wu, squat3s.wave[idx]),
        ...acc("legAcc", 3),
      ],
      4: [
        dayExercise(EXERCISE_NAMES.closeGripBench, 4, "d4_close_grip_bench", "bench", true, closeGripWu, closeGripWk),
        ...acc("benchAcc", 4),
        dayExercise(EXERCISE_NAMES.deadlift, 4, "d4_deadlift_top", "deadlift", true, deadliftD4Wu, deadlift3s.wave[idx]),
        ...acc("legAcc", 4),
      ],
    };

    weeks.push({ weekNumber: wn, type: "wave", locked: false, days });
  }

  // Deload
  const accDeload = (group: AccessorySpec["group"], dayId: DayId) => accessoriesFor(dayId, group).map((spec) => accessoryDeloadBlock(spec, plates));

  const deloadDays: Record<DayId, ExerciseBlock[]> = {
    1: [
      dayExercise(EXERCISE_NAMES.bench, 1, "d1_bench_work", "bench", true, warmupGroups(bench5s.deload[0].weightHalf, plates), bench5s.deload),
      dayExercise(EXERCISE_NAMES.inclineBench, 1, "d1_incline_bench", "bench", true, warmupGroups(inclineBenchDeload.weightHalf, plates), [inclineBenchDeload]),
      ...accDeload("benchAcc", 1),
      dayExercise(EXERCISE_NAMES.squat, 1, "d1_squat_work", "squat", true, warmupGroups(squat5s.deload[0].weightHalf, plates), squat5s.deload),
      ...accDeload("legAcc", 1),
    ],
    2: [
      dayExercise(
        EXERCISE_NAMES.pausedBench,
        2,
        "d2_paused_bench",
        "bench",
        true,
        warmupGroups(buildPausedBenchDeload(maxes.benchHalf, incrementHalf).weightHalf, plates),
        [buildPausedBenchDeload(maxes.benchHalf, incrementHalf)],
        "Paused: 2-second pause on the chest"
      ),
      ...accDeload("benchAcc", 2),
      dayExercise(EXERCISE_NAMES.deadlift, 2, "d2_deadlift_work", "deadlift", true, warmupGroups(deadlift5s.deload[0].weightHalf, plates), deadlift5s.deload),
      ...accDeload("legAcc", 2),
    ],
    3: [
      dayExercise(EXERCISE_NAMES.bench, 3, "d3_bench_top", "bench", true, warmupGroups(bench3s.deload[0].weightHalf, plates), bench3s.deload),
      ...accDeload("benchAcc", 3),
      dayExercise(EXERCISE_NAMES.ohp, 3, "d3_ohp", "ohp", true, warmupGroups(ohpDeload[0].weightHalf, plates), ohpDeload),
      ...accDeload("shoulderAcc", 3),
      dayExercise(EXERCISE_NAMES.squat, 3, "d3_squat_top", "squat", true, warmupGroups(squat3s.deload[0].weightHalf, plates), squat3s.deload),
      ...accDeload("legAcc", 3),
    ],
    4: [
      dayExercise(EXERCISE_NAMES.closeGripBench, 4, "d4_close_grip_bench", "bench", true, warmupGroups(closeGripDeload[0].weightHalf, plates), closeGripDeload),
      ...accDeload("benchAcc", 4),
      dayExercise(EXERCISE_NAMES.deadlift, 4, "d4_deadlift_top", "deadlift", true, warmupGroups(deadlift3s.deload[0].weightHalf, plates), deadlift3s.deload),
      ...accDeload("legAcc", 4),
    ],
  };
  weeks.push({ weekNumber: 5, type: "deload", locked: false, days: deloadDays });

  return { weeks };
}
