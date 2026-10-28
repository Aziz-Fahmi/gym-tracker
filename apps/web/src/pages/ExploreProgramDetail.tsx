import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import type { Exercise } from "@gym-tracker/shared";
import { ClipboardText, Compass, FloppyDisk } from "@phosphor-icons/react";
import { BackButton } from "../components/BackButton";
import { Nav } from "../components/Nav";
import { EntityImage } from "../components/EntityImage";
import { createCustomProgram, CustomRoutineDay, getExercises } from "../api";
import { EXPLORE_EQUIPMENT_OPTIONS, EXPLORE_GOAL_OPTIONS, EXPLORE_LEVEL_OPTIONS, ExploreProgram, getExploreProgram } from "../data/explorePrograms";
import { useActiveWorkoutBar } from "../lib/useActiveWorkoutBar";

// Explore's exercise names are catalog text, not real Exercise rows — resolve
// each one against the library (case-insensitive exact match first, then the
// library's own best search hit, then a last-word retry for multi-word names
// that don't match verbatim) so the picture + "tap through to exercise
// detail" behavior matches every other exercise list in the app.
async function resolveExercise(name: string): Promise<Exercise | undefined> {
  const results = await getExercises({ search: name });
  const exact = results.find((e) => e.name.toLowerCase() === name.toLowerCase());
  if (exact) return exact;
  if (results.length > 0) return results[0];

  const lastWord = name.split(" ").pop();
  if (!lastWord || lastWord.toLowerCase() === name.toLowerCase()) return undefined;
  const fallback = await getExercises({ search: lastWord });
  return fallback[0];
}

function parseTargetReps(reps: string): number {
  const nums = reps.match(/\d+/g)?.map(Number) ?? [];
  if (nums.length === 0) return 10;
  if (nums.length === 1) return nums[0];
  return Math.round((nums[0] + nums[1]) / 2);
}

// Opened from a card in ExploreSection. Layout mirrors the reference
// screenshot the user shared: cover tile, title, a save action, description,
// a 2x2 grid of level/equipment/goal/routine-count badges, then the actual
// day-by-day routine content (see data/explorePrograms.ts's buildRoutines).
export default function ExploreProgramDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const hasFloatingBar = useActiveWorkoutBar();
  const program = id ? getExploreProgram(id) : undefined;
  const [resolved, setResolved] = useState<Map<string, Exercise>>(new Map());
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!program) return;
    const names = Array.from(new Set(program.routines.flatMap((d) => d.exercises.map((e) => e.name))));
    let cancelled = false;
    Promise.all(names.map(async (name) => [name, await resolveExercise(name)] as const)).then((pairs) => {
      if (cancelled) return;
      const map = new Map<string, Exercise>();
      for (const [name, ex] of pairs) if (ex) map.set(name, ex);
      setResolved(map);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (!program) {
    return (
      <div className="min-h-screen pb-28 max-w-lg mx-auto flex flex-col gap-4" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
        <Nav />
        <div className="flex items-center gap-3 px-4 pt-3">
          <BackButton variant="plain" />
        </div>
        <p className="px-4 text-sm" style={{ color: "var(--color-neutral-500)" }}>
          Program not found.
        </p>
      </div>
    );
  }

  const level = EXPLORE_LEVEL_OPTIONS.find((o) => o.value === program.level)!;
  const equipment = EXPLORE_EQUIPMENT_OPTIONS.find((o) => o.value === program.equipment)!;
  const goal = EXPLORE_GOAL_OPTIONS.find((o) => o.value === program.goal)!;

  async function handleSave(program: ExploreProgram) {
    setSaving(true);
    setError(null);
    try {
      const days: CustomRoutineDay[] = program.routines.map((day) => ({
        label: day.label,
        exercises: day.exercises
          .map((ex) => {
            const exercise = resolved.get(ex.name);
            if (!exercise) return null;
            const targetReps = parseTargetReps(ex.reps);
            return {
              exerciseId: exercise.id,
              sets: Array.from({ length: ex.sets }, () => ({ targetReps })),
            };
          })
          .filter((ex): ex is NonNullable<typeof ex> => ex !== null),
      }));

      if (days.some((d) => d.exercises.length === 0)) {
        setError("Some exercises in this program couldn't be matched to the library yet. Try again in a moment.");
        setSaving(false);
        return;
      }

      await createCustomProgram({ name: program.name, days });
      setSaved(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className={`min-h-screen ${hasFloatingBar ? "pb-[184px]" : "pb-28"} max-w-lg mx-auto flex flex-col gap-5`} style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <Nav />
      <div className="sticky top-0 z-20 flex items-center gap-3 px-4 pt-3 pb-2" style={{ background: "var(--color-bg)" }}>
        <BackButton variant="plain" />
        <div className="text-[20px] font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          Program
        </div>
      </div>

      <div className="px-4 flex flex-col gap-5">
        <div
          className="w-full aspect-square rounded-[24px] flex items-center justify-center"
          style={{ background: "var(--color-neutral-900)", border: "1px solid var(--color-neutral-800)" }}
        >
          <Compass size={64} weight="duotone" color="var(--color-accent)" />
        </div>

        <span className="text-2xl font-semibold leading-tight" style={{ fontFamily: "var(--font-display)" }}>
          {program.name}
        </span>

        <button
          onClick={() => handleSave(program)}
          disabled={saving || saved}
          className="w-full h-[52px] rounded-full text-[15px] font-semibold flex items-center justify-center gap-2"
          style={{ background: saved ? "var(--color-neutral-800)" : "var(--neon)", color: saved ? "var(--color-neutral-400)" : "#0a0a0a" }}
        >
          <FloppyDisk size={18} weight="bold" />
          {saved ? "Saved to Splits" : saving ? "Saving…" : "Save as Split"}
        </button>
        {error && (
          <p className="text-sm" style={{ color: "var(--danger)" }}>
            {error}
          </p>
        )}

        <p className="text-sm leading-relaxed" style={{ color: "var(--color-neutral-400)" }}>
          A {level.label.toLowerCase()} program built around {equipment.label.toLowerCase()} equipment, focused on {goal.label.toLowerCase()}, split
          across {program.routineCount} routines a week.
        </p>

        <div className="grid grid-cols-2 gap-x-4 gap-y-4">
          <BadgeStat Icon={level.Icon} label={level.label} />
          <BadgeStat Icon={equipment.Icon} label={equipment.label} />
          <BadgeStat Icon={goal.Icon} label={goal.label} />
          <BadgeStat Icon={ClipboardText} label={`${program.routineCount} Routines`} />
        </div>
      </div>

      <div className="h-px" style={{ background: "var(--color-neutral-800)" }} />

      <div className="px-4 flex flex-col gap-4">
        <span className="text-lg font-semibold" style={{ color: "var(--color-neutral-500)" }}>
          Routines
        </span>
        {program.routines.map((day) => (
          <div key={day.label} className="rounded-[18px] overflow-hidden" style={{ background: "var(--color-surface)" }}>
            <div className="px-4 py-3" style={{ borderBottom: "1px solid var(--color-neutral-800)" }}>
              <span className="text-[15px] font-semibold">{day.label}</span>
            </div>
            {day.exercises.map((ex, i) => {
              const exercise = resolved.get(ex.name);
              return (
                <button
                  key={ex.name + i}
                  onClick={() => exercise && navigate(`/exercise/${exercise.id}`)}
                  disabled={!exercise}
                  className="w-full flex items-center gap-3 px-4 py-3 text-left"
                  style={{ borderTop: i > 0 ? "1px solid var(--color-neutral-800)" : undefined }}
                >
                  <div className="w-11 h-11 shrink-0">
                    <EntityImage name={ex.name} imageUrl={exercise?.imageUrl} thumbPath={exercise?.thumbPath} demoImageUrl={exercise?.demoImageUrl} />
                  </div>
                  <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                    <span className="text-[14px] leading-tight">{ex.name}</span>
                    <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                      Rest {ex.restSec}s
                    </span>
                  </div>
                  <span
                    className="shrink-0 text-xs font-semibold px-2.5 py-1 rounded-full"
                    style={{ background: "var(--color-neutral-900)", color: "var(--color-accent)" }}
                  >
                    {ex.sets} × {ex.reps}
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

function BadgeStat({ Icon, label }: { Icon: typeof ClipboardText; label: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <Icon size={20} color="var(--color-text)" />
      <span className="text-[15px]">{label}</span>
    </div>
  );
}
