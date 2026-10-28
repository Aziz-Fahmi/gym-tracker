import { useEffect, useMemo, useState } from "react";
import { Stack, Trash, Warning } from "@phosphor-icons/react";
import {
  deleteUnusedMarkedExercises,
  ExerciseDuplicateClusterDto,
  getExerciseDuplicates,
  getMarkedExercises,
  MarkedExerciseDto,
} from "../api";
import { BackButton } from "../components/BackButton";
import { EntityImage } from "../components/EntityImage";
import { EmptyState } from "../components/FeedSection";
import { useConfirm } from "../components/ConfirmDialog";

type Tab = "duplicates" | "flagged";

// Read-only review screen for the "clean up the library" effort — proposes
// groups of near-duplicate exercises (same primary muscle + equipment,
// similar name) computed server-side, so the user can browse them before
// deciding what, if anything, gets hidden or deleted. The "Flagged" tab
// surfaces exercises marked for removal and lets an admin bulk-delete the
// ones that turned out to be unused (server refuses to delete any still in
// use, returning them in `keptInUse` instead).
export default function AdminExerciseDuplicates() {
  const { confirm, dialog } = useConfirm();
  const [tab, setTab] = useState<Tab>("duplicates");
  const [clusters, setClusters] = useState<ExerciseDuplicateClusterDto[] | null>(null);
  const [marked, setMarked] = useState<MarkedExerciseDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [result, setResult] = useState<{ deletedCount: number; keptCount: number } | null>(null);

  useEffect(() => {
    getExerciseDuplicates()
      .then(setClusters)
      .catch((e) => setError((e as Error).message));
    getMarkedExercises()
      .then(setMarked)
      .catch((e) => setError((e as Error).message));
  }, []);

  const totalExercises = useMemo(() => clusters?.reduce((sum, c) => sum + c.exercises.length, 0) ?? 0, [clusters]);
  const unusedMarked = useMemo(() => marked?.filter((m) => m.usageCount === 0) ?? [], [marked]);

  async function handleDeleteUnused() {
    const ok = await confirm(`Delete ${unusedMarked.length} unused flagged exercise${unusedMarked.length === 1 ? "" : "s"}? This can't be undone.`);
    if (!ok) return;
    setDeleting(true);
    try {
      const res = await deleteUnusedMarkedExercises();
      setMarked((list) => list && list.filter((m) => !res.deleted.some((d) => d.id === m.id)));
      setResult({ deletedCount: res.deleted.length, keptCount: res.keptInUse.length });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="min-h-screen max-w-lg mx-auto flex flex-col gap-4 pb-10" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <div className="sticky top-0 z-20 flex flex-col gap-3 px-4 pt-[18px] pb-3" style={{ background: "var(--color-bg)" }}>
        <div className="flex items-center gap-3">
          <BackButton variant="plain" />
          <div className="text-[22px] font-semibold leading-tight" style={{ fontFamily: "var(--font-display)" }}>
            Exercise cleanup
          </div>
        </div>
        <div className="flex gap-2 pl-[52px]">
          {(
            [
              ["duplicates", `Duplicates${clusters ? ` (${clusters.length})` : ""}`],
              ["flagged", `Flagged${marked ? ` (${marked.length})` : ""}`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className="h-8 px-3.5 rounded-full text-[13px] font-semibold"
              style={{
                background: tab === key ? "var(--color-accent)" : "var(--color-surface)",
                color: tab === key ? "#0a0a0a" : "var(--color-text)",
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {tab === "duplicates" && clusters && (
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

      {tab === "duplicates" && (
        <>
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
        </>
      )}

      {tab === "flagged" && (
        <div className="flex flex-col gap-3 px-4">
          {!marked && !error && (
            <p className="text-sm" style={{ color: "var(--color-neutral-500)" }}>
              Loading…
            </p>
          )}

          {marked && marked.length === 0 && (
            <EmptyState icon={Stack} title="Nothing flagged" message="No exercises are currently marked for removal." />
          )}

          {result && (
            <div className="rounded-[14px] px-3.5 py-2.5 text-[13px]" style={{ background: "var(--color-surface)", color: "var(--color-neutral-400)" }}>
              Deleted {result.deletedCount}, kept {result.keptCount} still in use.
            </div>
          )}

          {unusedMarked.length > 0 && (
            <button
              onClick={handleDeleteUnused}
              disabled={deleting}
              className="h-11 rounded-[14px] text-sm font-semibold flex items-center justify-center gap-1.5"
              style={{ background: "color-mix(in oklab, var(--danger) 16%, transparent)", color: "var(--danger)" }}
            >
              <Trash size={15} weight="bold" />
              {deleting ? "Deleting…" : `Delete ${unusedMarked.length} unused`}
            </button>
          )}

          {marked?.map((ex) => (
            <div key={ex.id} className="flex items-center gap-2.5 p-1.5 rounded-2xl" style={{ background: "var(--color-surface)" }}>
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
      )}
      {dialog}
    </div>
  );
}
