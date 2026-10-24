import { useEffect, useMemo, useState } from "react";
import { Stack, Warning } from "@phosphor-icons/react";
import { ExerciseDuplicateClusterDto, getExerciseDuplicates } from "../api";
import { BackButton } from "../components/BackButton";
import { EntityImage } from "../components/EntityImage";
import { EmptyState } from "../components/FeedSection";

// Read-only review screen for the "clean up the library" effort — proposes
// groups of near-duplicate exercises (same primary muscle + equipment,
// similar name) computed server-side, so the user can browse them before
// deciding what, if anything, gets hidden or deleted. Nothing on this page
// mutates data yet; it's purely "let me see them first."
export default function AdminExerciseDuplicates() {
  const [clusters, setClusters] = useState<ExerciseDuplicateClusterDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getExerciseDuplicates()
      .then(setClusters)
      .catch((e) => setError((e as Error).message));
  }, []);

  const totalExercises = useMemo(() => clusters?.reduce((sum, c) => sum + c.exercises.length, 0) ?? 0, [clusters]);

  return (
    <div className="min-h-screen max-w-lg mx-auto flex flex-col gap-4 pb-10" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <div className="sticky top-0 z-20 flex flex-col gap-1 px-4 pt-[18px] pb-3" style={{ background: "var(--color-bg)" }}>
        <div className="flex items-center gap-3">
          <BackButton variant="plain" />
          <div className="text-[22px] font-semibold leading-tight" style={{ fontFamily: "var(--font-display)" }}>
            Possible duplicates
          </div>
        </div>
        {clusters && (
          <span className="text-[13px] pl-[52px]" style={{ color: "var(--color-neutral-400)" }}>
            {clusters.length} group{clusters.length === 1 ? "" : "s"} · {totalExercises} exercises involved
          </span>
        )}
      </div>

      {error && (
        <p className="text-sm px-4" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      {!clusters && !error && (
        <p className="text-sm px-4" style={{ color: "var(--color-neutral-500)" }}>
          Scanning the library…
        </p>
      )}

      {clusters && clusters.length === 0 && (
        <div className="px-4">
          <EmptyState icon={Stack} title="No obvious duplicates found" message="The library looks clean by this heuristic." />
        </div>
      )}

      <div className="flex flex-col gap-3 px-4">
        {clusters?.map((cluster, i) => (
          <div key={i} className="rounded-[20px] p-3 flex flex-col gap-2" style={{ background: "var(--color-surface)" }}>
            <span className="text-[11px] font-semibold uppercase tracking-wide px-0.5" style={{ color: "var(--color-neutral-500)" }}>
              Group of {cluster.exercises.length}
            </span>
            <div className="flex flex-col gap-1.5">
              {cluster.exercises.map((ex) => (
                <div key={ex.id} className="flex items-center gap-2.5 p-1.5 rounded-2xl" style={{ background: "var(--color-neutral-900)" }}>
                  <span className="w-12 h-12 rounded-xl shrink-0 overflow-hidden" style={{ background: "var(--color-neutral-800)" }}>
                    <EntityImage name={ex.name} imageUrl={ex.imageUrl} thumbPath={ex.thumbPath} demoImageUrl={ex.demoImageUrl} />
                  </span>
                  <span className="flex-1 min-w-0 flex flex-col gap-0.5">
                    <span className="text-[14px] font-medium leading-snug line-clamp-2">{ex.name}</span>
                    <span className="text-xs capitalize" style={{ color: "var(--color-neutral-500)" }}>
                      {ex.equipment ?? "no equipment"} · {ex.category}
                    </span>
                  </span>
                  {ex.usageCount > 0 ? (
                    <span
                      className="shrink-0 flex items-center gap-1 h-6 px-2 rounded-full text-[11px] font-semibold"
                      style={{ background: "color-mix(in oklab, var(--danger) 16%, transparent)", color: "var(--danger)" }}
                      title="Used in a routine, session, favorite, training max, or PR table somewhere"
                    >
                      <Warning size={11} weight="bold" />
                      used {ex.usageCount}×
                    </span>
                  ) : (
                    <span
                      className="shrink-0 h-6 px-2 rounded-full text-[11px] font-semibold flex items-center"
                      style={{ background: "var(--color-neutral-800)", color: "var(--color-neutral-500)" }}
                    >
                      unused
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
