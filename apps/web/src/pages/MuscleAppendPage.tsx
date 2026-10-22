import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft } from "@phosphor-icons/react";
import type { Exercise } from "@gym-tracker/shared";
import { addDayToProgram, addEntry, addSet, createCustomProgram, getExercises, listSessions, SessionDto } from "../api";
import { getWorkoutName } from "../lib/workoutActions";
import { MuscleTag, useMuscleRecoveryInfo } from "../lib/useMuscleRecovery";
import { AddToRoutineModal } from "../components/AddToRoutineModal";
import { EntityImage } from "../components/EntityImage";
import { useT } from "../i18n/I18nContext";

// Routed version of the former `MuscleAppendSheet` overlay — "Append to an
// existing workout or routine" destination of `MuscleRecovery`'s 3-option
// menu. A real route so Profile actually unmounts underneath it.
export default function MuscleAppendPage() {
  const navigate = useNavigate();
  const { t, tRaw } = useT();
  const { tag: tagParam } = useParams<{ tag: string }>();
  const tag = tagParam as MuscleTag;
  const muscleName = tRaw(`muscles.${tag}`);
  const { info } = useMuscleRecoveryInfo();
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [activeSession, setActiveSession] = useState<SessionDto | null>(null);
  const [checkedSession, setCheckedSession] = useState(false);
  const [showAddToRoutine, setShowAddToRoutine] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getExercises({ muscleGroup: tag })
      .then((all) => {
        setExercises(all);
        setSelected(all.slice(0, 3).map((e) => e.id));
      })
      .catch((e) => setError(e.message));
    listSessions()
      .then((sessions) => setActiveSession(sessions.find((s) => s.status === "in_progress") ?? null))
      .catch(() => {})
      .finally(() => setCheckedSession(true));
  }, [tag]);

  function toggle(id: string) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function appendToSession() {
    if (!selected.length || !activeSession) return;
    setWorking(true);
    setError(null);
    try {
      for (const id of selected) {
        const exercise = exercises.find((e) => e.id === id);
        const entry = await addEntry(activeSession.id, { exerciseId: id });
        const sets = exercise?.category === "compound" ? 4 : 3;
        const reps = exercise?.isTimed ? 45 : exercise?.category === "compound" ? 6 : 10;
        for (let i = 0; i < sets; i++) await addSet(entry.id, { weight: 0, reps });
      }
      navigate(`/session/${activeSession.id}`, { replace: true });
    } catch (e) {
      setError((e as Error).message);
      setWorking(false);
    }
  }

  function buildMuscleDay() {
    const picked = exercises.filter((e) => selected.includes(e.id));
    return {
      label: `${muscleName} ${t("recovery.exercisesWord")}`,
      exercises: picked.map((e) => ({
        exerciseId: e.id,
        sets: Array.from({ length: e.category === "compound" ? 4 : 3 }, () => ({ targetReps: e.isTimed ? 45 : e.category === "compound" ? 6 : 10 })),
      })),
    };
  }

  async function addToRoutine(programIds: string[]) {
    setShowAddToRoutine(false);
    setWorking(true);
    setError(null);
    try {
      const day = buildMuscleDay();
      for (const id of programIds) await addDayToProgram(id, day);
      navigate(-1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setWorking(false);
    }
  }

  // "No routines yet" branch — builds one straight from the picked
  // exercises instead of dead-ending the user out of this flow.
  async function createRoutineFromMuscle(name: string) {
    setShowAddToRoutine(false);
    setWorking(true);
    setError(null);
    try {
      await createCustomProgram({ name, days: [buildMuscleDay()] });
      navigate(-1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setWorking(false);
    }
  }

  const tagInfo = info?.[tag];

  return (
    <div className="min-h-screen max-w-lg mx-auto flex flex-col gap-3.5 p-4" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <div className="flex items-center gap-3">
        <button onClick={() => navigate(-1)} aria-label={t("common.back")} className="w-11 h-11 rounded-full flex items-center justify-center shrink-0" style={{ background: "var(--color-surface)" }}>
          <ArrowLeft size={18} />
        </button>
        <div>
          <div className="text-[22px] font-semibold leading-tight" style={{ fontFamily: "var(--font-display)" }}>
            {t("recovery.appendExercisesTitle").replace("{muscle}", muscleName)}
          </div>
          {tagInfo && (
            <div className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
              {tagInfo.hl > 0 ? `${tagInfo.status} ${t("recovery.leftToRecover")}` : t("recovery.readyToTrainStatus")}
            </div>
          )}
        </div>
      </div>

      {error && (
        <p className="text-sm" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      <div className="flex flex-col gap-1 overflow-y-auto">
        {exercises.map((e) => {
          const on = selected.includes(e.id);
          return (
            <button
              key={e.id}
              onClick={() => toggle(e.id)}
              className="flex items-center gap-3 p-2.5 rounded-xl text-left"
              style={{ background: on ? "color-mix(in oklab, var(--neon) 14%, var(--color-neutral-900))" : "var(--color-neutral-900)" }}
            >
              <span className="relative w-11 h-11 rounded-lg shrink-0 overflow-hidden">
                <EntityImage name={e.name} imageUrl={e.imageUrl} thumbPath={e.thumbPath} demoImageUrl={e.demoImageUrl} />
              </span>
              <span className="flex-1 min-w-0 text-sm font-medium truncate">{e.name}</span>
              <span
                className="w-5 h-5 rounded-full flex items-center justify-center shrink-0"
                style={{ border: on ? "none" : "1.5px solid var(--color-neutral-700)", background: on ? "var(--neon)" : "transparent", color: "#0a0a0a" }}
              >
                {on && "✓"}
              </span>
            </button>
          );
        })}
        {exercises.length === 0 && (
          <p className="text-sm py-3 text-center" style={{ color: "var(--color-neutral-500)" }}>
            {t("recovery.noExercisesFoundForMuscle")}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-2">
        {checkedSession && activeSession && (
          <button onClick={appendToSession} disabled={!selected.length || working} className="btn-primary w-full h-[48px] text-sm">
            {working ? t("recovery.adding") : t("recovery.appendToWorkout").replace("{workout}", getWorkoutName(activeSession))}
          </button>
        )}
        <button
          onClick={() => setShowAddToRoutine(true)}
          disabled={!selected.length || working}
          className="h-[48px] rounded-full text-sm disabled:opacity-40"
          style={{ border: "1px solid var(--color-neutral-700)" }}
        >
          {t("recovery.addToARoutine")}
        </button>
        {checkedSession && !activeSession && (
          <p className="text-xs text-center" style={{ color: "var(--color-neutral-500)" }}>
            {t("recovery.noWorkoutInProgress")}
          </p>
        )}
      </div>

      {showAddToRoutine && (
        <AddToRoutineModal onConfirm={addToRoutine} onCreateNew={createRoutineFromMuscle} onCancel={() => setShowAddToRoutine(false)} />
      )}
    </div>
  );
}
