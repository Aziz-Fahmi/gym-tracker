import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { Exercise } from "@gym-tracker/shared";
import { ArrowLeft, Barbell, Star } from "@phosphor-icons/react";
import { favoriteExercise, getExercises, unfavoriteExercise } from "../api";
import { BackButton } from "../components/BackButton";
import { Nav } from "../components/Nav";
import { EntityImage } from "../components/EntityImage";
import { EmptyState } from "../components/FeedSection";
import { useActiveWorkoutBar } from "../lib/useActiveWorkoutBar";
import { saveReturnScroll } from "../lib/returnScroll";
import { useT } from "../i18n/I18nContext";

// Off the Workout hub, not nested inside Exercise Library — a dedicated
// browse page for the "stretches" muscleGroups tag (see
// import-stretches-section.ts), split into the same two tiles the warm-up/
// cooldown card already uses: dynamic warm-ups (do-before-lifting, rep-based,
// isTimed=false) and static stretches (hold-for-time, isTimed=true).
// Mirrors Exercise Library's own tile-grid-then-drilldown pattern so the two
// browsing experiences feel the same, just scoped to one category instead of
// by muscle.
export default function StretchesPage() {
  const navigate = useNavigate();
  const { t, tRaw } = useT();
  const hasFloatingBar = useActiveWorkoutBar();
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [activeGroup, setActiveGroup] = useState<"dynamic" | "static" | null>(null);

  useEffect(() => {
    getExercises({ muscleGroup: "stretches" })
      .then(setExercises)
      .catch((e) => setError(e.message));
  }, []);

  const dynamicList = exercises.filter((e) => !e.isTimed);
  const staticList = exercises.filter((e) => e.isTimed);
  const activeList = activeGroup === "dynamic" ? dynamicList : activeGroup === "static" ? staticList : [];

  async function handleToggleFavorite(ex: Exercise) {
    setExercises((prev) => prev.map((e) => (e.id === ex.id ? { ...e, isFavorite: !ex.isFavorite } : e)));
    try {
      if (ex.isFavorite) await unfavoriteExercise(ex.id);
      else await favoriteExercise(ex.id);
    } catch {
      setExercises((prev) => prev.map((e) => (e.id === ex.id ? { ...e, isFavorite: ex.isFavorite } : e)));
    }
  }

  function goToDetail(ex: Exercise) {
    saveReturnScroll();
    navigate(`/exercise/${ex.id}`);
  }

  return (
    <div className={`min-h-screen ${hasFloatingBar ? "pb-[184px]" : "pb-28"} max-w-lg mx-auto flex flex-col gap-4 animate-gt-page`} style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <Nav />
      <div className="sticky top-0 z-20 flex items-center gap-3 px-4 pt-3 pb-2" style={{ background: "var(--color-bg)" }}>
        <BackButton variant="plain" />
        <div className="flex-1 min-w-0 text-[28px] font-semibold truncate" style={{ fontFamily: "var(--font-display)" }}>
          {tRaw("muscles.stretches")}
        </div>
      </div>

      {error && (
        <p className="text-sm px-4" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      <div className="px-4 flex flex-col gap-3">
        {!activeGroup ? (
          exercises.length > 0 ? (
            <div className="grid grid-cols-2 gap-2">
              {([
                ["dynamic", "Dynamic warm-ups", dynamicList],
                ["static", "Static stretches", staticList],
              ] as const).map(([key, label, list], i) => {
                const cover = list.find((e) => e.imageUrl) ?? list.find((e) => e.demoImageUrl ?? e.thumbPath) ?? list[0];
                if (!cover) return null;
                return (
                  <button
                    key={key}
                    onClick={() => setActiveGroup(key)}
                    className="relative overflow-hidden rounded-[22px] animate-gt-rise active:scale-95 transition-transform duration-150"
                    style={{ aspectRatio: "1", animationDelay: `${i * 30}ms` }}
                  >
                    <div className="absolute inset-0">
                      <EntityImage name={cover.name} imageUrl={cover.imageUrl} thumbPath={cover.thumbPath} demoImageUrl={cover.demoImageUrl} />
                    </div>
                    <span
                      className="absolute inset-x-0 bottom-0 p-3 flex items-end justify-between gap-1.5"
                      style={{ background: "linear-gradient(to top, var(--color-bg), transparent)", paddingTop: 28 }}
                    >
                      <span className="text-base font-semibold" style={{ color: "var(--color-text)" }}>
                        {label}
                      </span>
                      <span
                        className="min-w-[26px] h-[26px] px-2 rounded-full text-xs font-bold flex items-center justify-center"
                        style={{ background: "var(--neon)", color: "#0a0a0a" }}
                      >
                        {list.length}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <EmptyState icon={Barbell} title={t("library.noExercisesFound")} message={t("library.noExercisesFoundDesc")} />
          )
        ) : (
          <>
            <button
              onClick={() => setActiveGroup(null)}
              className="flex items-center gap-1.5 text-left animate-gt-slide-r active:scale-[0.98] transition-transform duration-150"
            >
              <ArrowLeft size={15} style={{ color: "var(--color-neutral-500)" }} />
              <span className="text-lg font-semibold">{activeGroup === "dynamic" ? "Dynamic warm-ups" : "Static stretches"}</span>
              <span className="text-sm" style={{ color: "var(--color-neutral-500)" }}>
                · {activeList.length} {t("library.exercisesWord")}
              </span>
            </button>
            <div className="grid grid-cols-2 gap-2">
              {activeList.map((ex, i) => (
                <div
                  key={ex.id}
                  onClick={() => goToDetail(ex)}
                  className="relative rounded-2xl p-2.5 flex flex-col gap-2 min-w-0 cursor-pointer active:scale-95 transition-transform duration-150 animate-gt-rise"
                  style={{ background: "var(--color-surface)", animationDelay: `${Math.min(i, 12) * 25}ms` }}
                >
                  <div className="relative w-full aspect-square mb-0 rounded-xl overflow-hidden">
                    <EntityImage name={ex.name} imageUrl={ex.imageUrl} thumbPath={ex.thumbPath} demoImageUrl={ex.demoImageUrl} />
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleFavorite(ex);
                      }}
                      aria-label={ex.isFavorite ? t("library.unfavorite") : t("library.favorite")}
                      className="absolute top-1.5 left-1.5 w-6 h-6 rounded-full flex items-center justify-center"
                      style={{ background: "rgba(10,10,10,0.55)" }}
                    >
                      <Star size={14} weight={ex.isFavorite ? "fill" : "regular"} color={ex.isFavorite ? "#facc15" : "#fff"} />
                    </button>
                  </div>
                  <span className="text-sm font-medium leading-tight truncate">{ex.name}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
