import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft } from "@phosphor-icons/react";
import type { Exercise } from "@gym-tracker/shared";
import { addEntry, addSet, createSession, getExercises } from "../api";
import { MuscleTag, useMuscleRecoveryInfo } from "../lib/useMuscleRecovery";
import { useT } from "../i18n/I18nContext";

// Routed version of the former `MuscleTapSheet` overlay — "Add exercises to
// a new workout" destination of `MuscleRecovery`'s 3-option menu. A real
// route so Profile actually unmounts underneath it, per the user's repeated
// "told u it needs to be separate page" correction.
export default function MuscleNewWorkoutPage() {
  const navigate = useNavigate();
  const { t, tRaw } = useT();
  const { tag: tagParam } = useParams<{ tag: string }>();
  const tag = tagParam as MuscleTag;
  const muscleName = tRaw(`muscles.${tag}`);
  const { info } = useMuscleRecoveryInfo();
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getExercises({ muscleGroup: tag })
      .then((all) => {
        setExercises(all);
        setSelected(all.slice(0, 3).map((e) => e.id));
      })
      .catch((e) => setError(e.message));
  }, [tag]);

  function toggle(id: string) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function startWorkout() {
    if (!selected.length) return;
    setStarting(true);
    setError(null);
    try {
      const session = await createSession({ name: `${muscleName} ${t("nav.workout")}` });
      for (const id of selected) {
        const exercise = exercises.find((e) => e.id === id);
        const entry = await addEntry(session.id, { exerciseId: id });
        const sets = exercise?.category === "compound" ? 4 : 3;
        const reps = exercise?.isTimed ? 45 : exercise?.category === "compound" ? 6 : 10;
        for (let i = 0; i < sets; i++) await addSet(entry.id, { weight: 0, reps });
      }
      navigate(`/session/${session.id}`, { replace: true });
    } catch (e) {
      setError((e as Error).message);
      setStarting(false);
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
            {muscleName} {t("recovery.exercisesWord")}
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
        {exercises.map((ex) => (
          <label key={ex.id} className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-sm cursor-pointer" style={{ background: "var(--color-surface)" }}>
            <input type="checkbox" checked={selected.includes(ex.id)} onChange={() => toggle(ex.id)} style={{ accentColor: "var(--color-accent)" }} />
            <span className="flex-1 truncate">{ex.name}</span>
          </label>
        ))}
        {exercises.length === 0 && (
          <p className="text-sm px-2.5 py-2" style={{ color: "var(--color-neutral-500)" }}>
            {t("recovery.noExercisesInLibrary").replace("{muscle}", muscleName)}
          </p>
        )}
      </div>

      <button onClick={startWorkout} disabled={!selected.length || starting} className="btn-primary w-full h-[52px] text-base">
        {starting ? t("builder.starting") : `${t("builder.startWorkout")}${selected.length ? ` (${selected.length})` : ""}`}
      </button>
    </div>
  );
}
