import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getTipCategories, TipCategorySummary } from "../api";
import { BackButton } from "../components/BackButton";
import { Nav } from "../components/Nav";
import { getTipIcon } from "../lib/tipIcons";
import { useActiveWorkoutBar } from "../lib/useActiveWorkoutBar";

// Standalone library page (not nested inside Exercise Library) — a grid of
// categories, icon+color first per the app's design language, each opening
// to its own tip list. Reachable from Workout hub, the exercise library, and
// Home's daily-tip card.
export default function TipsLibrary() {
  const navigate = useNavigate();
  const hasFloatingBar = useActiveWorkoutBar();
  const [categories, setCategories] = useState<TipCategorySummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getTipCategories()
      .then(setCategories)
      .catch((e) => setError(e.message));
  }, []);

  return (
    <div
      className={`min-h-screen ${hasFloatingBar ? "pb-[184px]" : "pb-28"} max-w-lg mx-auto flex flex-col gap-4 animate-gt-page`}
      style={{ background: "var(--color-bg)", color: "var(--color-text)" }}
    >
      <Nav />
      <div className="sticky top-0 z-20 flex items-center gap-3 px-4 pt-3 pb-2" style={{ background: "var(--color-bg)" }}>
        <BackButton variant="plain" />
        <div className="flex-1 min-w-0 text-[28px] font-semibold truncate" style={{ fontFamily: "var(--font-display)" }}>
          Tips
        </div>
      </div>

      {error && (
        <p className="text-sm px-4" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      <div className="px-4 grid grid-cols-2 gap-2.5">
        {categories?.map((c, i) => {
          const Icon = getTipIcon(c.icon);
          return (
            <button
              key={c.id}
              onClick={() => navigate(`/tips/category/${c.id}`)}
              className="rounded-[20px] p-4 flex flex-col gap-3 text-left animate-gt-rise active:scale-95 transition-transform duration-150"
              style={{ background: "var(--color-surface)", animationDelay: `${i * 30}ms` }}
            >
              <span
                className="w-11 h-11 rounded-full flex items-center justify-center shrink-0"
                style={{ background: `color-mix(in oklab, ${c.color} 22%, var(--color-neutral-900))` }}
              >
                <Icon size={22} weight="duotone" color={c.color} />
              </span>
              <div className="flex flex-col gap-0.5">
                <span className="text-[15px] font-semibold leading-tight">{c.name}</span>
                <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                  {c.tipCount} tip{c.tipCount === 1 ? "" : "s"}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
