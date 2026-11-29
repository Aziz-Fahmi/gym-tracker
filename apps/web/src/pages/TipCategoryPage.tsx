import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { CaretRight } from "@phosphor-icons/react";
import { getTipCategory, TipCategoryDetail } from "../api";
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
          <button
            key={t.id}
            onClick={() => navigate(`/tips/${t.id}`)}
            className="w-full flex items-center gap-3 px-4 py-3.5 text-left"
            style={{ borderTop: i > 0 ? "1px solid var(--color-neutral-800)" : undefined }}
          >
            <span className="flex-1 min-w-0 text-[15px] font-medium truncate">{t.title}</span>
            <CaretRight size={14} color="var(--color-neutral-600)" />
          </button>
        ))}
      </div>
    </div>
  );
}
