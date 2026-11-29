import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { CaretRight, Star } from "@phosphor-icons/react";
import { favoriteTip, getTipCategory, TipCategoryDetail, unfavoriteTip } from "../api";
import { BackButton } from "../components/BackButton";
import { Nav } from "../components/Nav";
import { getTipIcon } from "../lib/tipIcons";
import { useActiveWorkoutBar } from "../lib/useActiveWorkoutBar";

export default function TipCategoryPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const hasFloatingBar = useActiveWorkoutBar();
  const [category, setCategory] = useState<TipCategoryDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    getTipCategory(id)
      .then(setCategory)
      .catch((e) => setError(e.message));
  }, [id]);

  // Favorites bubble to the top (server already sorts this way); toggling
  // re-sorts locally too, same optimistic-update shape as ExercisePicker's star.
  function toggleFavorite(tipId: string, isFavorite: boolean) {
    setCategory((c) => {
      if (!c) return c;
      const tips = c.tips.map((t) => (t.id === tipId ? { ...t, isFavorite: !isFavorite } : t));
      tips.sort((a, b) => Number(b.isFavorite) - Number(a.isFavorite));
      return { ...c, tips };
    });
    (isFavorite ? unfavoriteTip(tipId) : favoriteTip(tipId)).catch(() => {});
  }

  const Icon = category ? getTipIcon(category.icon) : null;

  return (
    <div
      className={`min-h-screen ${hasFloatingBar ? "pb-[184px]" : "pb-28"} max-w-lg mx-auto flex flex-col gap-4 animate-gt-page`}
      style={{ background: "var(--color-bg)", color: "var(--color-text)" }}
    >
      <Nav />
      <div className="sticky top-0 z-20 flex items-center gap-3 px-4 pt-3 pb-2" style={{ background: "var(--color-bg)" }}>
        <BackButton variant="plain" />
        {category && Icon && (
          <span
            className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
            style={{ background: `color-mix(in oklab, ${category.color} 22%, var(--color-neutral-900))` }}
          >
            <Icon size={18} weight="duotone" color={category.color} />
          </span>
        )}
        <div className="flex-1 min-w-0 text-[22px] font-semibold truncate" style={{ fontFamily: "var(--font-display)" }}>
          {category?.name ?? "Tips"}
        </div>
      </div>

      {error && (
        <p className="text-sm px-4" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      <div className="px-4 rounded-[20px] overflow-hidden flex flex-col" style={{ background: "var(--color-surface)" }}>
        {category?.tips.map((t, i) => (
          <div
            key={t.id}
            className="w-full flex items-center gap-1 px-2"
            style={{ borderTop: i > 0 ? "1px solid var(--color-neutral-800)" : undefined }}
          >
            <button
              onClick={(e) => {
                e.stopPropagation();
                toggleFavorite(t.id, t.isFavorite);
              }}
              aria-label={t.isFavorite ? "Unstar tip" : "Star tip"}
              className="p-2.5 shrink-0"
            >
              <Star size={16} weight={t.isFavorite ? "fill" : "regular"} color={t.isFavorite ? "#facc15" : "var(--color-neutral-600)"} />
            </button>
            <button onClick={() => navigate(`/tips/${t.id}`)} className="flex-1 min-w-0 flex items-center gap-3 py-3.5 text-left">
              <span className="flex-1 min-w-0 text-[15px] font-medium truncate">{t.title}</span>
              <CaretRight size={14} color="var(--color-neutral-600)" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
