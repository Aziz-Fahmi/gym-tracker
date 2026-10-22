import { useEffect, useRef, useState } from "react";
import type { Exercise, ExerciseCategory } from "@gym-tracker/shared";
import { BackButton } from "../components/BackButton";
import { Collapsible } from "../components/Collapsible";
import { useConfirm } from "../components/ConfirmDialog";
import {
  ActivityDto,
  CustomRoutineDay,
  SessionDto,
  addBodyMetric,
  addEntry,
  addSet,
  createActivity,
  createCustomProgram,
  createExercise,
  createSession,
  getActivities,
  getBodyMetrics,
  getExercises,
  getProgram,
  getPrograms,
  listActivityLogs,
  listSessions,
  patchEntry,
  startActivityLog,
} from "../api";
import { downloadCsv, parseCsv, toCsv } from "../lib/csv";
import { ACTIVITIES_COLUMNS, BODYWEIGHT_COLUMNS, DATASETS, DatasetDef, DatasetKey, ROUTINES_COLUMNS, WORKOUTS_COLUMNS, requiredKeys } from "../lib/csvSchema";
import { recordRecentImport } from "../lib/recentImport";
import { getWorkoutName } from "../lib/workoutActions";
import { formatDateEU } from "../lib/dateFormat";
import { dayKey, formatRangeLabel, RangeCalendar } from "../components/RangeCalendar";
import { useT } from "../i18n/I18nContext";

// `dayKey` packs a date as Y*10000+M*100+D (see RangeCalendar) — unpack it
// back to an ISO yyyy-mm-dd string for the actual date-range filtering logic.
function keyToIso(k: number): string {
  const y = Math.floor(k / 10000);
  const m = Math.floor((k % 10000) / 100);
  const d = k % 100;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

// A date-only (yyyy-mm-dd) `to` bound needs to include the whole day, not stop
// at midnight — otherwise picking "today" as the end date would exclude every
// workout logged today. `from` has no such issue since midnight is already
// the start of that day.
function inDateRange(iso: string, from: string, to: string): boolean {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return true;
  if (from && t < new Date(from).getTime()) return false;
  if (to && t > new Date(to).getTime() + 24 * 3600 * 1000 - 1) return false;
  return true;
}

interface ImportSummary {
  sessions: number;
  sets: number;
  activities: number;
  bodyweight: number;
  routines: number;
  errors: number;
  messages: string[];
}

const VALID_CATEGORIES: ExerciseCategory[] = ["compound", "accessory"];

function normalizeCategory(value?: string): ExerciseCategory {
  const normalized = value?.trim().toLowerCase();
  return (VALID_CATEGORIES as string[]).includes(normalized ?? "") ? (normalized as ExerciseCategory) : "accessory";
}

async function resolveExercise(
  cache: Map<string, Exercise>,
  name: string,
  hints: { category?: string; muscleGroup?: string; equipment?: string; isTimed?: boolean },
  createdIds: string[]
): Promise<Exercise> {
  const key = name.toLowerCase();
  const existing = cache.get(key);
  if (existing) return existing;
  const created = await createExercise({
    name,
    category: normalizeCategory(hints.category),
    muscleGroups: hints.muscleGroup?.trim() ? [hints.muscleGroup.trim().toLowerCase()] : [],
    equipment: hints.equipment || undefined,
    isTimed: hints.isTimed ?? false,
  });
  cache.set(key, created);
  createdIds.push(created.id);
  return created;
}

async function resolveActivity(
  cache: Map<string, ActivityDto>,
  name: string,
  createdIds: string[]
): Promise<ActivityDto> {
  const key = name.toLowerCase();
  const existing = cache.get(key);
  if (existing) return existing;
  const created = await createActivity({ name });
  cache.set(key, created);
  createdIds.push(created.id);
  return created;
}

export default function DataSettings() {
  const { t } = useT();
  const { confirm, dialog: confirmDialog } = useConfirm();
  const [selectedDatasets, setSelectedDatasets] = useState<Record<DatasetKey, boolean>>(
    () => Object.fromEntries(DATASETS.map((d) => [d.key, true])) as Record<DatasetKey, boolean>
  );
  const [selectedColumns, setSelectedColumns] = useState<Record<DatasetKey, Set<string>>>(
    () => Object.fromEntries(DATASETS.map((d) => [d.key, new Set(d.columns.map((c) => c.key))])) as Record<DatasetKey, Set<string>>
  );
  const [activeTab, setActiveTab] = useState<"export" | "import" | null>(null);
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<ImportSummary | null>(null);

  // Export filters — narrow workouts/activities/bodyweight down to a date
  // range, a single workout, and/or a single activity before exporting,
  // instead of always dumping everything. Routines aren't session/date based
  // so they're unaffected by any of these. `sessionOptions`/`activityOptions`
  // populate the two dropdowns and are fetched once, the first time the
  // Export tab is opened.
  // Range is tracked as the same `dayKey`-packed numbers Profile's own
  // Calendar uses (see RangeCalendar) — keeping both the component and the
  // value shape identical is what makes this filter actually look and behave
  // like the Calendar elsewhere in the app, not just visually similar.
  const [rangeStart, setRangeStart] = useState<number | null>(null);
  const [rangeEnd, setRangeEnd] = useState<number | null>(null);
  const dateFrom = rangeStart != null ? keyToIso(rangeStart) : "";
  const dateTo = rangeEnd != null ? keyToIso(rangeEnd) : rangeStart != null ? keyToIso(rangeStart) : "";
  const [workoutFilter, setWorkoutFilter] = useState("");
  const [activityFilter, setActivityFilter] = useState("");
  const [sessionOptions, setSessionOptions] = useState<SessionDto[]>([]);
  const [activityOptions, setActivityOptions] = useState<ActivityDto[]>([]);
  const [filterOptionsLoaded, setFilterOptionsLoaded] = useState(false);

  useEffect(() => {
    if (activeTab !== "export" || filterOptionsLoaded) return;
    setFilterOptionsLoaded(true);
    listSessions().then(setSessionOptions).catch(() => {});
    getActivities().then(setActivityOptions).catch(() => {});
  }, [activeTab, filterOptionsLoaded]);

  const routinesInputRef = useRef<HTMLInputElement>(null);
  const workoutsInputRef = useRef<HTMLInputElement>(null);
  const activitiesInputRef = useRef<HTMLInputElement>(null);
  const bodyweightInputRef = useRef<HTMLInputElement>(null);

  function toggleDataset(key: DatasetKey) {
    setSelectedDatasets((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function toggleColumn(datasetKey: DatasetKey, colKey: string) {
    setSelectedColumns((prev) => {
      const next = new Set(prev[datasetKey]);
      if (next.has(colKey)) next.delete(colKey);
      else next.add(colKey);
      return { ...prev, [datasetKey]: next };
    });
  }

  function columnsFor(key: DatasetKey): string[] {
    const dataset = DATASETS.find((d) => d.key === key)!;
    return dataset.columns.filter((c) => selectedColumns[key].has(c.key)).map((c) => c.key);
  }

  function missingRequiredLabels(dataset: DatasetDef): string[] {
    return dataset.columns.filter((c) => c.required && !selectedColumns[dataset.key].has(c.key)).map((c) => c.label);
  }

  function downloadTemplate(dataset: DatasetDef) {
    downloadCsv(dataset.filename, toCsv([], dataset.columns.map((c) => c.key)));
  }

  async function handleExport() {
    setError(null);
    if (!DATASETS.some((d) => selectedDatasets[d.key])) {
      setError("Choose at least one dataset to export.");
      return;
    }
    setExporting(true);
    try {
      if (selectedDatasets.workouts) {
        let sessions = await listSessions();
        if (workoutFilter) sessions = sessions.filter((s) => s.id === workoutFilter);
        sessions = sessions.filter((s) => inDateRange(s.date, dateFrom, dateTo));
        const rows = sessions.flatMap((s) =>
          s.entries.flatMap((entry) =>
            entry.sets.map((set) => ({
              sessionId: s.id,
              sessionName: s.name ?? "",
              sessionDate: s.date,
              sessionStatus: s.status,
              sessionFinishedAt: s.finishedAt ?? "",
              exerciseName: entry.exercise.name,
              exerciseCategory: entry.exercise.category,
              exerciseMuscleGroup: entry.exercise.muscleGroups[0] ?? "",
              exerciseEquipment: entry.exercise.equipment ?? "",
              exerciseIsTimed: entry.exercise.isTimed ? "1" : "0",
              setNumber: set.setNumber,
              weightKg: set.weight,
              reps: set.reps,
              isWarmup: set.isWarmup ? "1" : "0",
              isAmrap: set.isAmrap ? "1" : "0",
              rpe: set.rpe ?? "",
              rir: set.rir ?? "",
              entryNotes: entry.notes ?? "",
            }))
          )
        );
        const cols = columnsFor("workouts");
        if (cols.length > 0) downloadCsv("workouts.csv", toCsv(rows, cols));
      }

      if (selectedDatasets.bodyweight) {
        let metrics = await getBodyMetrics();
        metrics = metrics.filter((m) => inDateRange(m.date, dateFrom, dateTo));
        const rows = metrics.map((m) => ({ date: m.date, weightKg: m.weight ?? "", bodyFatPct: m.bodyFatPct ?? "" }));
        const cols = columnsFor("bodyweight");
        if (cols.length > 0) downloadCsv("bodyweight.csv", toCsv(rows, cols));
      }

      if (selectedDatasets.activities) {
        let activityLogs = await listActivityLogs();
        if (activityFilter) activityLogs = activityLogs.filter((l) => l.activity.id === activityFilter);
        activityLogs = activityLogs.filter((l) => inDateRange(l.date, dateFrom, dateTo));
        const rows = activityLogs.map((l) => ({
          id: l.id,
          sessionId: l.sessionId ?? "",
          activityName: l.activity.name,
          date: l.date,
          status: l.status,
          durationSec: l.durationSec ?? "",
          distanceKm: l.distance ?? "",
          notes: l.notes ?? "",
        }));
        const cols = columnsFor("activities");
        if (cols.length > 0) downloadCsv("activities.csv", toCsv(rows, cols));
      }

      if (selectedDatasets.routines) {
        const programs = await getPrograms();
        const customPrograms = programs.filter((p) => p.type === "custom");
        const rows: Record<string, string | number>[] = [];
        for (const p of customPrograms) {
          const full = await getProgram(p.id);
          const week = full.weeks[0];
          for (const day of week?.days ?? []) {
            for (const slot of day.exerciseSlots ?? []) {
              if (!slot.exercise) continue;
              const orderedSets = [...slot.sets].sort((a, b) => a.setNumber - b.setNumber);
              for (const set of orderedSets) {
                rows.push({
                  routineName: full.name,
                  routineDescription: full.description ?? "",
                  dayLabel: day.label ?? "",
                  exerciseName: slot.exercise.name,
                  exerciseCategory: slot.exercise.category,
                  exerciseMuscleGroup: slot.exercise.muscleGroups[0] ?? "",
                  exerciseEquipment: slot.exercise.equipment ?? "",
                  setNumber: set.setNumber,
                  targetReps: set.targetReps ?? "",
                  fixedWeightKg: set.fixedWeight ?? "",
                  isWarmup: set.isWarmup ? "1" : "0",
                  isAmrap: set.isAmrap ? "1" : "0",
                  targetRpe: set.targetRpe ?? "",
                  targetRir: set.targetRir ?? "",
                  exerciseNotes: slot.notes ?? "",
                });
              }
            }
          }
        }
        const cols = columnsFor("routines");
        if (cols.length > 0) downloadCsv("routines.csv", toCsv(rows, cols));
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setExporting(false);
    }
  }

  async function readFile(input: HTMLInputElement | null): Promise<string | null> {
    const file = input?.files?.[0];
    if (!file) return null;
    return file.text();
  }

  async function handleImport() {
    setError(null);
    setSummary(null);
    const [routinesText, workoutsText, activitiesText, bodyweightText] = await Promise.all([
      readFile(routinesInputRef.current),
      readFile(workoutsInputRef.current),
      readFile(activitiesInputRef.current),
      readFile(bodyweightInputRef.current),
    ]);
    if (!routinesText && !workoutsText && !activitiesText && !bodyweightText) {
      setError("Choose at least one CSV file to import.");
      return;
    }

    setImporting(true);
    const result: ImportSummary = { sessions: 0, sets: 0, activities: 0, bodyweight: 0, routines: 0, errors: 0, messages: [] };
    function pushMessage(msg: string) {
      if (result.messages.length < 20) result.messages.push(msg);
    }

    try {
      // Exercises/activities are matched by name (case-insensitive) and
      // created on the fly if missing — this round-trips fully on the same
      // install, or a fresh one seeded the same way.
      const exerciseCache = new Map<string, Exercise>((await getExercises()).map((e) => [e.name.toLowerCase(), e]));
      const activityCache = new Map<string, ActivityDto>((await getActivities()).map((a) => [a.name.toLowerCase(), a]));
      const oldToNewSessionId = new Map<string, string>();

      // Before creating anything, check whether any exercise/activity name in
      // the file doesn't already exist in the library, and ask first — a
      // re-import of your own data shouldn't hit this (everything already
      // matches), but a file from elsewhere, or with a typo, might otherwise
      // silently grow the library without you noticing.
      const newExerciseNames = new Set<string>();
      for (const text of [routinesText, workoutsText]) {
        if (!text) continue;
        for (const row of parseCsv(text)) {
          const nm = row.exerciseName?.trim();
          if (nm && !exerciseCache.has(nm.toLowerCase())) newExerciseNames.add(nm);
        }
      }
      const newActivityNames = new Set<string>();
      if (activitiesText) {
        for (const row of parseCsv(activitiesText)) {
          const nm = row.activityName?.trim();
          if (nm && !activityCache.has(nm.toLowerCase())) newActivityNames.add(nm);
        }
      }
      if (newExerciseNames.size > 0 || newActivityNames.size > 0) {
        const parts: string[] = [];
        if (newExerciseNames.size > 0) {
          const preview = [...newExerciseNames].slice(0, 8).join(", ");
          parts.push(
            `${newExerciseNames.size} new exercise${newExerciseNames.size !== 1 ? "s" : ""} (${preview}${
              newExerciseNames.size > 8 ? ", …" : ""
            })`
          );
        }
        if (newActivityNames.size > 0) {
          const preview = [...newActivityNames].slice(0, 8).join(", ");
          parts.push(
            `${newActivityNames.size} new activit${newActivityNames.size !== 1 ? "ies" : "y"} (${preview}${
              newActivityNames.size > 8 ? ", …" : ""
            })`
          );
        }
        const ok = await confirm(`This import will add ${parts.join(" and ")} to your library. Continue?`);
        if (!ok) {
          setError("Import canceled. Nothing was changed.");
          return;
        }
      }
      const newExerciseIds: string[] = [];
      const newActivityIds: string[] = [];

      // Routines first (self-contained), then workouts (produces the
      // session-id map activities need), then activities, then bodyweight.
      if (routinesText) {
        const requiredCols = requiredKeys(ROUTINES_COLUMNS);
        const rows = parseCsv(routinesText);
        const validRows: Record<string, string>[] = [];
        rows.forEach((row, i) => {
          const missing = requiredCols.filter((k) => !row[k]?.trim());
          if (missing.length) {
            result.errors++;
            pushMessage(`routines.csv row ${i + 2}: missing ${missing.join(", ")}`);
            return;
          }
          validRows.push(row);
        });

        const routineOrder: string[] = [];
        const byRoutine = new Map<string, Record<string, string>[]>();
        for (const row of validRows) {
          if (!byRoutine.has(row.routineName)) {
            byRoutine.set(row.routineName, []);
            routineOrder.push(row.routineName);
          }
          byRoutine.get(row.routineName)!.push(row);
        }

        for (const routineName of routineOrder) {
          const routineRows = byRoutine.get(routineName)!;
          try {
            const dayOrder: string[] = [];
            const byDay = new Map<string, Record<string, string>[]>();
            for (const row of routineRows) {
              if (!byDay.has(row.dayLabel)) {
                byDay.set(row.dayLabel, []);
                dayOrder.push(row.dayLabel);
              }
              byDay.get(row.dayLabel)!.push(row);
            }

            const days: CustomRoutineDay[] = [];
            for (const dayLabel of dayOrder) {
              const dayRows = byDay.get(dayLabel)!;

              // One row per set — group by exercise (preserving first-seen
              // order) and sort each exercise's rows by setNumber, so a
              // 5-set exercise's 5 rows become one exercise with 5 sets,
              // each keeping its own reps/weight.
              const exerciseOrder: string[] = [];
              const byExercise = new Map<string, Record<string, string>[]>();
              for (const row of dayRows) {
                if (!byExercise.has(row.exerciseName)) {
                  byExercise.set(row.exerciseName, []);
                  exerciseOrder.push(row.exerciseName);
                }
                byExercise.get(row.exerciseName)!.push(row);
              }

              const exercises: CustomRoutineDay["exercises"] = [];
              for (const exerciseName of exerciseOrder) {
                const exerciseRows = [...byExercise.get(exerciseName)!].sort(
                  (a, b) => (Number(a.setNumber) || 0) - (Number(b.setNumber) || 0)
                );
                const exercise = await resolveExercise(
                  exerciseCache,
                  exerciseName,
                  {
                    category: exerciseRows[0].exerciseCategory,
                    muscleGroup: exerciseRows[0].exerciseMuscleGroup,
                    equipment: exerciseRows[0].exerciseEquipment,
                  },
                  newExerciseIds
                );
                exercises.push({
                  exerciseId: exercise.id,
                  notes: exerciseRows[0].exerciseNotes || undefined,
                  sets: exerciseRows.map((row) => ({
                    targetReps: Number(row.targetReps) || 1,
                    fixedWeight: row.fixedWeightKg ? Number(row.fixedWeightKg) : null,
                    isWarmup: row.isWarmup === "1",
                    isAmrap: row.isAmrap === "1",
                    targetRpe: row.targetRpe ? Number(row.targetRpe) : null,
                    targetRir: row.targetRir ? Number(row.targetRir) : null,
                  })),
                });
              }
              days.push({ label: dayLabel, exercises });
            }

            await createCustomProgram({
              name: routineName,
              description: routineRows[0].routineDescription || undefined,
              days,
            });
            result.routines++;
          } catch (e) {
            result.errors += routineRows.length;
            pushMessage(`routines.csv: routine "${routineName}" failed: ${(e as Error).message}`);
          }
        }
      }

      if (workoutsText) {
        const requiredCols = requiredKeys(WORKOUTS_COLUMNS);
        const rows = parseCsv(workoutsText);
        const validRows: Record<string, string>[] = [];
        rows.forEach((row, i) => {
          const missing = requiredCols.filter((k) => !row[k]?.trim());
          if (missing.length) {
            result.errors++;
            pushMessage(`workouts.csv row ${i + 2}: missing ${missing.join(", ")}`);
            return;
          }
          validRows.push(row);
        });

        const sessionOrder: string[] = [];
        const bySession = new Map<string, Record<string, string>[]>();
        for (const row of validRows) {
          if (!bySession.has(row.sessionId)) {
            bySession.set(row.sessionId, []);
            sessionOrder.push(row.sessionId);
          }
          bySession.get(row.sessionId)!.push(row);
        }

        for (const oldSessionId of sessionOrder) {
          const sessionRows = bySession.get(oldSessionId)!;
          try {
            const first = sessionRows[0];
            const session = await createSession({
              date: first.sessionDate,
              status: first.sessionStatus === "completed" ? "completed" : "in_progress",
              finishedAt: first.sessionFinishedAt || null,
              name: first.sessionName || undefined,
            });
            oldToNewSessionId.set(oldSessionId, session.id);
            result.sessions++;

            const exerciseOrder: string[] = [];
            const rowsByExercise = new Map<string, Record<string, string>[]>();
            for (const row of sessionRows) {
              if (!rowsByExercise.has(row.exerciseName)) {
                rowsByExercise.set(row.exerciseName, []);
                exerciseOrder.push(row.exerciseName);
              }
              rowsByExercise.get(row.exerciseName)!.push(row);
            }

            let orderIndex = 0;
            for (const exerciseName of exerciseOrder) {
              const exerciseRows = rowsByExercise.get(exerciseName)!;
              try {
                const sample = exerciseRows[0];
                const exercise = await resolveExercise(
                  exerciseCache,
                  exerciseName,
                  {
                    category: sample.exerciseCategory,
                    muscleGroup: sample.exerciseMuscleGroup,
                    equipment: sample.exerciseEquipment,
                    isTimed: sample.exerciseIsTimed === "1",
                  },
                  newExerciseIds
                );
                const entry = await addEntry(session.id, { exerciseId: exercise.id, orderIndex: orderIndex++ });
                if (sample.entryNotes?.trim()) {
                  await patchEntry(entry.id, { notes: sample.entryNotes.trim() });
                }

                for (const row of exerciseRows) {
                  try {
                    await addSet(entry.id, {
                      weight: Number(row.weightKg) || 0,
                      reps: Number(row.reps) || 0,
                      rpe: row.rpe ? Number(row.rpe) : undefined,
                      rir: row.rir ? Number(row.rir) : undefined,
                      isWarmup: row.isWarmup === "1",
                      isAmrap: row.isAmrap === "1",
                    });
                    result.sets++;
                  } catch (e) {
                    result.errors++;
                    pushMessage(`workouts.csv: a set for "${exerciseName}" (session ${oldSessionId}) failed: ${(e as Error).message}`);
                  }
                }
              } catch (e) {
                result.errors += exerciseRows.length;
                pushMessage(`workouts.csv: exercise "${exerciseName}" (session ${oldSessionId}) failed: ${(e as Error).message}`);
              }
            }
          } catch (e) {
            result.errors += sessionRows.length;
            pushMessage(`workouts.csv: session ${oldSessionId} failed: ${(e as Error).message}`);
          }
        }
      }

      if (activitiesText) {
        const requiredCols = requiredKeys(ACTIVITIES_COLUMNS);
        const rows = parseCsv(activitiesText);
        for (let i = 0; i < rows.length; i++) {
          const row = rows[i];
          const missing = requiredCols.filter((k) => !row[k]?.trim());
          if (missing.length) {
            result.errors++;
            pushMessage(`activities.csv row ${i + 2}: missing ${missing.join(", ")}`);
            continue;
          }
          try {
            const activity = await resolveActivity(activityCache, row.activityName, newActivityIds);
            const mappedSessionId = row.sessionId ? oldToNewSessionId.get(row.sessionId) : undefined;
            await startActivityLog(activity.id, mappedSessionId, {
              date: row.date,
              status: row.status === "completed" ? "completed" : "in_progress",
              finishedAt: row.status === "completed" ? row.date || null : null,
              durationSec: row.durationSec ? Number(row.durationSec) : null,
              distance: row.distanceKm ? Number(row.distanceKm) : null,
              notes: row.notes || null,
            });
            result.activities++;
          } catch (e) {
            result.errors++;
            pushMessage(`activities.csv row ${i + 2}: ${(e as Error).message}`);
          }
        }
      }

      if (bodyweightText) {
        const requiredCols = requiredKeys(BODYWEIGHT_COLUMNS);
        const rows = parseCsv(bodyweightText);
        for (let i = 0; i < rows.length; i++) {
          const row = rows[i];
          const missing = requiredCols.filter((k) => !row[k]?.trim());
          if (missing.length) {
            result.errors++;
            pushMessage(`bodyweight.csv row ${i + 2}: missing ${missing.join(", ")}`);
            continue;
          }
          try {
            await addBodyMetric({
              date: row.date,
              weight: Number(row.weightKg),
              bodyFatPct: row.bodyFatPct ? Number(row.bodyFatPct) : undefined,
            });
            result.bodyweight++;
          } catch (e) {
            result.errors++;
            pushMessage(`bodyweight.csv row ${i + 2}: ${(e as Error).message}`);
          }
        }
      }

      recordRecentImport(newExerciseIds, newActivityIds);
      setSummary(result);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="min-h-screen px-4 pb-10 max-w-lg mx-auto flex flex-col gap-4" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <div className="flex items-center gap-3 pt-3">
        <BackButton variant="plain" />
        <div className="text-2xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          {t("data.title")}
        </div>
      </div>
      <p className="text-sm -mt-2" style={{ color: "var(--color-neutral-400)" }}>
        {t("data.description")}
      </p>

      {error && (
        <p className="text-sm" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      <div className="grid grid-cols-2 gap-2">
        <button
          onClick={() => setActiveTab(activeTab === "export" ? null : "export")}
          className="h-16 rounded-[18px] text-[15px] font-semibold"
          style={{ background: activeTab === "export" ? "var(--neon)" : "var(--color-surface)", color: activeTab === "export" ? "#0a0a0a" : "var(--color-text)" }}
        >
          {t("data.export")}
        </button>
        <button
          onClick={() => setActiveTab(activeTab === "import" ? null : "import")}
          className="h-16 rounded-[18px] text-[15px] font-semibold"
          style={{ background: activeTab === "import" ? "var(--neon)" : "var(--color-surface)", color: activeTab === "import" ? "#0a0a0a" : "var(--color-text)" }}
        >
          {t("data.import")}
        </button>
      </div>

      {activeTab === null && (
        <p className="text-sm" style={{ color: "var(--color-neutral-500)" }}>
          {t("data.pickToContinue")}
        </p>
      )}

      {activeTab === "export" && (
        <>
          <Collapsible title="How to export">
            <ol className="list-decimal list-inside text-sm flex flex-col gap-1.5 mb-2" style={{ color: "var(--color-neutral-300)" }}>
              <li>Tick the datasets below you want (Workouts, Bodyweight, Activities, Routines).</li>
              <li>
                Open a dataset's "Customize columns" to tick/untick individual columns. Columns
                badged "needed to re-import" are required if you plan to bring the file back into
                this app later.
              </li>
              <li>
                Optionally narrow things down with the filters below: a date range, a single
                workout, or a single activity. Routines aren't affected by these (they're not dated).
              </li>
              <li>Press "Export selected": one CSV file downloads per dataset you ticked.</li>
            </ol>
          </Collapsible>

          <div className="rounded-[18px] p-3.5 flex flex-col gap-3 mb-4" style={{ background: "var(--color-surface)" }}>
            <span className="text-sm font-semibold">Filters</span>

            <Collapsible
              title="Date range"
              peek={
                <p className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                  {rangeStart != null ? `Showing ${formatRangeLabel(rangeStart, rangeEnd)}` : "All dates"}
                </p>
              }
              fadeBg="var(--color-surface)"
            >
              {rangeStart != null && (
                <div className="flex items-center gap-2.5 px-3.5 py-2.5 mb-2 rounded-2xl" style={{ background: "var(--color-accent-900)", color: "var(--color-accent-200)" }}>
                  <span className="flex-1 text-[13px]">Showing {formatRangeLabel(rangeStart, rangeEnd)}</span>
                  <button
                    onClick={() => {
                      setRangeStart(null);
                      setRangeEnd(null);
                    }}
                    className="text-[13px] font-semibold"
                    style={{ color: "var(--color-accent)" }}
                  >
                    Show all
                  </button>
                </div>
              )}
              <RangeCalendar
                workoutDates={new Set(sessionOptions.map((s) => dayKey(new Date(s.date))))}
                start={rangeStart}
                end={rangeEnd}
                onChange={(s, e) => {
                  setRangeStart(s);
                  setRangeEnd(e);
                }}
              />
            </Collapsible>

            <label className="text-xs flex flex-col gap-1" style={{ color: "var(--color-neutral-500)" }}>
              Specific workout (applies to Workouts only)
              <select
                value={workoutFilter}
                onChange={(e) => setWorkoutFilter(e.target.value)}
                className="h-10 px-2.5 rounded-xl text-sm outline-none"
                style={{ background: "var(--color-neutral-900)", color: "var(--color-text)" }}
              >
                <option value="">All workouts</option>
                {sessionOptions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {getWorkoutName(s)} · {formatDateEU(s.date)}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs flex flex-col gap-1" style={{ color: "var(--color-neutral-500)" }}>
              Specific activity (applies to Activities only)
              <select
                value={activityFilter}
                onChange={(e) => setActivityFilter(e.target.value)}
                className="h-10 px-2.5 rounded-xl text-sm outline-none"
                style={{ background: "var(--color-neutral-900)", color: "var(--color-text)" }}
              >
                <option value="">All activities</option>
                {activityOptions.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            {(rangeStart != null || workoutFilter || activityFilter) && (
              <button
                onClick={() => {
                  setRangeStart(null);
                  setRangeEnd(null);
                  setWorkoutFilter("");
                  setActivityFilter("");
                }}
                className="self-start text-[13px] font-semibold"
                style={{ color: "var(--color-accent)" }}
              >
                Clear filters
              </button>
            )}
          </div>

          <div className="flex flex-col gap-2 mb-4">
            {DATASETS.map((dataset) => {
              const missing = missingRequiredLabels(dataset);
              return (
                <div key={dataset.key} className="rounded-[18px] p-3.5" style={{ background: "var(--color-surface)" }}>
                  <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedDatasets[dataset.key]}
                      onChange={() => toggleDataset(dataset.key)}
                      style={{ accentColor: "var(--color-accent)" }}
                    />
                    {dataset.label}
                  </label>
                  <p className="text-xs mt-0.5 ml-6" style={{ color: "var(--color-neutral-500)" }}>
                    {dataset.description}
                  </p>

                  {selectedDatasets[dataset.key] && (
                    <div className="ml-6">
                      <Collapsible
                        title="Customize columns"
                        peek={
                          <p className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                            {selectedColumns[dataset.key].size} of {dataset.columns.length} columns selected
                          </p>
                        }
                      >
                        <div className="flex flex-col gap-1">
                          {dataset.columns.map((col) => (
                            <label key={col.key} className="flex items-center gap-2 text-xs cursor-pointer flex-wrap" style={{ color: "var(--color-neutral-400)" }}>
                              <input
                                type="checkbox"
                                checked={selectedColumns[dataset.key].has(col.key)}
                                onChange={() => toggleColumn(dataset.key, col.key)}
                                style={{ accentColor: "var(--color-accent)" }}
                              />
                              {col.label}
                              {col.required && (
                                <span
                                  className="text-[10px] px-1.5 py-0.5 rounded-full"
                                  style={{ background: "var(--color-accent-900)", color: "var(--color-accent-200)" }}
                                >
                                  needed to re-import
                                </span>
                              )}
                            </label>
                          ))}
                        </div>
                      </Collapsible>
                      {missing.length > 0 && (
                        <p className="text-xs mt-1" style={{ color: "oklch(0.78 0.15 65)" }}>
                          This file won't be re-importable: it's missing {missing.join(", ")}.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            <button
              onClick={handleExport}
              disabled={exporting}
              className="btn-primary w-full h-[52px] text-[15px]"
            >
              {exporting ? "Exporting…" : "Export selected"}
            </button>
          </div>
        </>
      )}

      {activeTab === "import" && (
        <>
          <Collapsible title="How to import">
            <ol className="list-decimal list-inside text-sm flex flex-col gap-1.5 mb-2" style={{ color: "var(--color-neutral-300)" }}>
              <li>If you don't already have a file, download a blank template below for each dataset you want to fill in.</li>
              <li>Open it in a spreadsheet app. Don't rename, reorder, or delete the header row.</li>
              <li>Fill in every Required column (see the table under each template). Optional ones can stay blank.</li>
              <li>Save it as a <strong>.csv</strong> file, not .xlsx or .numbers.</li>
              <li>Select your file(s) below: you can import any combination, they don't all need to be present.</li>
              <li>Press "Import selected files" and read the summary. Partial imports are fine; fix and re-import just the rows that failed.</li>
            </ol>
          </Collapsible>

          <Collapsible title="Blank templates">
            <div className="flex flex-col gap-2">
              {DATASETS.map((dataset) => (
                <div key={dataset.key} className="rounded-[18px] p-3.5" style={{ background: "var(--color-surface)" }}>
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium">{dataset.filename}</span>
                    <button onClick={() => downloadTemplate(dataset)} className="text-xs" style={{ color: "var(--color-accent)" }}>
                      Download blank template
                    </button>
                  </div>
                  <Collapsible
                    title="What goes in each column"
                    peek={
                      <p className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                        {dataset.columns.length} columns · {requiredKeys(dataset.columns).length} required
                      </p>
                    }
                  >
                    <div className="flex flex-col gap-1.5">
                      {dataset.columns.map((col) => (
                        <div key={col.key} className="text-xs">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-medium" style={{ color: "var(--color-text)" }}>
                              {col.label}
                            </span>
                            <span
                              className="shrink-0 text-[10px] px-1.5 py-0.5 rounded-full"
                              style={col.required ? { background: "var(--color-accent-900)", color: "var(--color-accent-200)" } : { background: "var(--color-neutral-900)", color: "var(--color-neutral-500)" }}
                            >
                              {col.required ? "Required" : "Optional"}
                            </span>
                          </div>
                          <div className="mt-0.5" style={{ color: "var(--color-neutral-500)" }}>{col.hint}</div>
                        </div>
                      ))}
                    </div>
                  </Collapsible>
                </div>
              ))}
            </div>
          </Collapsible>

          <div className="rounded-[18px] p-3.5 flex flex-col gap-3 mt-1" style={{ background: "var(--color-surface)" }}>
            <label className="text-xs flex flex-col gap-1" style={{ color: "var(--color-neutral-500)" }}>
              routines.csv
              <input ref={routinesInputRef} type="file" accept=".csv" className="text-xs" />
            </label>
            <label className="text-xs flex flex-col gap-1" style={{ color: "var(--color-neutral-500)" }}>
              workouts.csv
              <input ref={workoutsInputRef} type="file" accept=".csv" className="text-xs" />
            </label>
            <label className="text-xs flex flex-col gap-1" style={{ color: "var(--color-neutral-500)" }}>
              activities.csv
              <input ref={activitiesInputRef} type="file" accept=".csv" className="text-xs" />
            </label>
            <label className="text-xs flex flex-col gap-1" style={{ color: "var(--color-neutral-500)" }}>
              bodyweight.csv
              <input ref={bodyweightInputRef} type="file" accept=".csv" className="text-xs" />
            </label>
            <button onClick={handleImport} disabled={importing} className="btn-primary w-full h-[52px] text-[15px]">
              {importing ? "Importing…" : "Import selected files"}
            </button>
            {summary && (
              <div className="text-xs" style={{ color: "var(--color-neutral-400)" }}>
                <p>
                  Imported {summary.routines} routine{summary.routines !== 1 ? "s" : ""}, {summary.sessions} session
                  {summary.sessions !== 1 ? "s" : ""}, {summary.sets} set{summary.sets !== 1 ? "s" : ""},{" "}
                  {summary.activities} activit{summary.activities !== 1 ? "ies" : "y"}, {summary.bodyweight} bodyweight
                  entr{summary.bodyweight !== 1 ? "ies" : "y"}
                  {summary.errors > 0 ? `, ${summary.errors} error${summary.errors !== 1 ? "s" : ""}` : ""}.
                </p>
                <p className="mt-1" style={{ color: "var(--color-neutral-500)" }}>
                  Any new exercises or activities this import created are tagged "New" in the
                  Exercise Library / Activities lists on Home for the next day.
                </p>
                {summary.messages.length > 0 && (
                  <ul className="list-disc list-inside mt-1" style={{ color: "var(--danger)" }}>
                    {summary.messages.map((m, i) => (
                      <li key={i}>{m}</li>
                    ))}
                    {summary.errors > summary.messages.length && <li>…and {summary.errors - summary.messages.length} more.</li>}
                  </ul>
                )}
              </div>
            )}
          </div>
        </>
      )}
      {confirmDialog}
    </div>
  );
}
