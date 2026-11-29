import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Link as LinkIcon, Star } from "@phosphor-icons/react";
import { favoriteTip, getTip, TipDetail as TipDetailDto, unfavoriteTip } from "../api";
import { BackButton } from "../components/BackButton";
import { Nav } from "../components/Nav";
import { getTipIcon } from "../lib/tipIcons";
import { useActiveWorkoutBar } from "../lib/useActiveWorkoutBar";

// Reached from the tips library's category list, or straight from Home's
// daily-tip card — either way, this is the one page that actually shows the
// full body and the source citation at the bottom.
export default function TipDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const hasFloatingBar = useActiveWorkoutBar();
  const [tip, setTip] = useState<TipDetailDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    getTip(id)
      .then(setTip)
      .catch((e) => setError(e.message));
  }, [id]);

  function toggleFavorite() {
    if (!tip) return;
    const next = !tip.isFavorite;
    setTip({ ...tip, isFavorite: next });
    (next ? favoriteTip(tip.id) : unfavoriteTip(tip.id)).catch(() => {});
  }

  const Icon = tip ? getTipIcon(tip.category.icon) : null;

  return (
    <div
      className={`min-h-screen ${hasFloatingBar ? "pb-[184px]" : "pb-28"} max-w-lg mx-auto flex flex-col gap-5 animate-gt-page`}
      style={{ background: "var(--color-bg)", color: "var(--color-text)" }}
    >
      <Nav />
      <div className="sticky top-0 z-20 flex items-center gap-3 px-4 pt-3 pb-2" style={{ background: "var(--color-bg)" }}>
        <BackButton variant="plain" />
        {tip && (
          <button
            onClick={() => navigate(`/tips/category/${tip.category.id}`)}
            className="text-sm font-semibold truncate"
            style={{ color: "var(--color-neutral-500)" }}
          >
            {tip.category.name}
          </button>
        )}
      </div>

      {error && (
        <p className="text-sm px-4" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      {tip && Icon && (
        <div className="px-4 flex flex-col gap-5">
          <div className="flex flex-col items-center gap-3 pt-2">
            <span
              className="w-16 h-16 rounded-full flex items-center justify-center shrink-0"
              style={{ background: `color-mix(in oklab, ${tip.category.color} 22%, var(--color-neutral-900))` }}
            >
              <Icon size={30} weight="duotone" color={tip.category.color} />
            </span>
            <h1 className="text-2xl font-semibold text-center leading-tight" style={{ fontFamily: "var(--font-display)" }}>
              {tip.title}
            </h1>
            <button
              onClick={toggleFavorite}
              aria-label={tip.isFavorite ? "Unstar tip" : "Star tip"}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full"
              style={{ background: "var(--color-surface)" }}
            >
              <Star size={15} weight={tip.isFavorite ? "fill" : "regular"} color={tip.isFavorite ? "#facc15" : "var(--color-neutral-500)"} />
              <span className="text-[12px] font-semibold" style={{ color: tip.isFavorite ? "#facc15" : "var(--color-neutral-500)" }}>
                {tip.isFavorite ? "Favorited" : "Add to favorites"}
              </span>
            </button>
          </div>

          <p className="text-[15px] leading-relaxed" style={{ color: "var(--color-neutral-300)" }}>
            {tip.body}
          </p>

          <div className="rounded-2xl p-3.5 flex items-start gap-2.5" style={{ background: "var(--color-surface)" }}>
            <LinkIcon size={15} className="mt-0.5 shrink-0" color="var(--color-neutral-500)" />
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: "var(--color-neutral-500)" }}>
                Source
              </span>
              {tip.sourceUrl ? (
                <a href={tip.sourceUrl} target="_blank" rel="noreferrer" className="text-[13px] font-medium underline" style={{ color: "var(--color-accent)" }}>
                  {tip.source}
                </a>
              ) : (
                <span className="text-[13px] font-medium" style={{ color: "var(--color-neutral-300)" }}>
                  {tip.source}
                </span>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
