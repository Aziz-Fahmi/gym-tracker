import { memo, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { PlayCircle, Image as ImageIcon, CheckCircle, X } from "@phosphor-icons/react";
import { ActivityLogDto, BodyMetricLogDto, listActivityLogs, SessionDto } from "../api";
import { getWorkoutName } from "../lib/workoutActions";
import { collectProgressPhotos } from "../lib/progressPhotos";
import { dayKey } from "./RangeCalendar";
import { EmptyState } from "./FeedSection";
import { MediaViewer } from "./MediaViewer";
import { ProgressPhotoCompare } from "./ProgressPhotoCompare";

interface MediaEntry {
  // Lines up with collectProgressPhotos' id scheme, so a tile picked here in
  // compare mode maps straight onto that same photo in the comparator's full
  // (unfiltered) pool.
  id: string;
  url: string;
  type: "image" | "video";
  date: Date;
  monthKey: string;
  monthLabel: string;
  // Tapping a gallery item opens the workout/activity it came from (per the
  // design's `openRec`), not a standalone lightbox — these point back to it.
  href: string;
}

// Gallery view for Home's List/Gallery toggle — every workout/activity photo
// or video, grouped by month, newest month first. Ported from the design
// handoff's `V.gal` (Gym Tracker App.dc.html ~L1195).
export const GallerySection = memo(function GallerySection({
  sessions,
  query,
  muscles,
  rangeStart = null,
  rangeEnd = null,
  bodyLogs = [],
  unit = "kg",
}: {
  sessions: SessionDto[];
  query: string;
  muscles: string[];
  rangeStart?: number | null;
  rangeEnd?: number | null;
  // Progress photos attached to a bodyweight entry — shown in the gallery
  // under the day they were logged, same as a workout/activity photo.
  bodyLogs?: BodyMetricLogDto[];
  // Only needed to label a bodyweight photo's weight inside the compare
  // view opened from here.
  unit?: string;
}) {
  const navigate = useNavigate();
  const [activityLogs, setActivityLogs] = useState<ActivityLogDto[]>([]);
  // Index into `flat` (below) of the currently-open item, or null if closed.
  // Kept in sync with MediaViewer's own index via `onIndexChange` so swiping
  // between photos updates which workout/activity "view source" points at.
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  // "Compare" mode — tapping a tile selects it (up to 2) instead of opening
  // the viewer, so a lifter can pick a before/after pair straight out of
  // photos they're already looking at here, instead of only reaching the
  // comparator via the Bodyweight card.
  const [compareMode, setCompareMode] = useState(false);
  const [compareSelection, setCompareSelection] = useState<string[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);

  useEffect(() => {
    listActivityLogs().then(setActivityLogs).catch(() => {});
  }, []);

  // The comparator's full photo pool — independent of this gallery's own
  // query/muscle/date filters, so picking "Compare" still lets the compare
  // view step through or re-pick from every logged photo, not just the ones
  // currently on screen.
  const allProgressPhotos = useMemo(() => collectProgressPhotos(sessions, activityLogs, bodyLogs), [sessions, activityLogs, bodyLogs]);

  // Rebuilding this (filtering/sorting/grouping every session + activity log)
  // used to happen inline in the render body — meaning selecting a photo
  // (`setLightbox`, pure local state) re-ran this whole pass every time just
  // to open the lightbox, which is the actual cause of "selecting a picture
  // is laggy". Memoized so it only recomputes when the inputs that could
  // actually change the result do.
  const { groups, flat } = useMemo(() => {
    function inRange(iso: string): boolean {
      if (rangeStart == null) return true;
      const k = dayKey(new Date(iso));
      return rangeEnd != null ? k >= rangeStart && k <= rangeEnd : k === rangeStart;
    }

    const q = query.trim().toLowerCase();
    const entries: MediaEntry[] = [];

    for (const s of sessions) {
      if (s.status !== "completed" || !s.mediaUrl) continue;
      if (!inRange(s.date)) continue;
      const musclesInSession = s.entries.flatMap((e) => e.exercise.muscleGroups);
      if (muscles.length && !muscles.some((m) => musclesInSession.includes(m))) continue;
      if (q && !getWorkoutName(s).toLowerCase().includes(q) && !s.entries.some((e) => e.exercise.name.toLowerCase().includes(q))) continue;
      const date = new Date(s.date);
      // Every photo from the session's gallery gets its own tile (not just the
      // cover) — `media` falls back to a single-item list built from the legacy
      // mediaUrl/mediaType for sessions saved before multi-photo shipped.
      const sessionMedia = s.media ?? [{ url: s.mediaUrl, type: s.mediaType ?? "image" }];
      sessionMedia.forEach((m, i) => {
        entries.push({
          id: `session-${s.id}-${i}`,
          url: m.url,
          type: m.type,
          date,
          monthKey: `${date.getFullYear()}-${date.getMonth()}`,
          monthLabel: date.toLocaleDateString(undefined, { month: "long", year: "numeric" }),
          href: `/session/${s.id}?readonly=1`,
        });
      });
    }
    if (!muscles.length) {
      for (const l of activityLogs) {
        if (l.status !== "completed" || !l.media?.length) continue;
        if (!inRange(l.date)) continue;
        if (q && !l.activity.name.toLowerCase().includes(q)) continue;
        const date = new Date(l.date);
        l.media.forEach((m, i) => {
          entries.push({
            id: `activity-${l.id}-${i}`,
            url: m.url,
            type: m.type,
            date,
            monthKey: `${date.getFullYear()}-${date.getMonth()}`,
            monthLabel: date.toLocaleDateString(undefined, { month: "long", year: "numeric" }),
            href: `/activity/${l.id}?readonly=1`,
          });
        });
      }
      // Bodyweight progress photos — not tied to a muscle group or a
      // searchable name, so these only show up with both filters empty.
      if (!q) {
        for (const l of bodyLogs) {
          if (!l.imageUrl || !inRange(l.date)) continue;
          const date = new Date(l.date);
          entries.push({
            id: `body-${l.id}`,
            url: l.imageUrl,
            type: "image",
            date,
            monthKey: `${date.getFullYear()}-${date.getMonth()}`,
            monthLabel: date.toLocaleDateString(undefined, { month: "long", year: "numeric" }),
            href: "/progress",
          });
        }
      }
    }

    entries.sort((a, b) => b.date.getTime() - a.date.getTime());

    const result: Array<{ label: string; items: MediaEntry[] }> = [];
    for (const e of entries) {
      const existing = result.find((g) => g.items[0]?.monthKey === e.monthKey);
      if (existing) existing.items.push(e);
      else result.push({ label: e.monthLabel, items: [e] });
    }
    // Same order the grid renders in (sorted, grouped) — lets swiping in the
    // viewer walk through every loaded photo/video in on-screen order,
    // instead of being stuck on the single tile that was tapped.
    return { groups: result, flat: entries };
  }, [sessions, query, muscles, rangeStart, rangeEnd, activityLogs, bodyLogs]);

  const canCompare = allProgressPhotos.length >= 2;

  function toggleCompareMode() {
    setCompareMode((v) => !v);
    setCompareSelection([]);
  }

  function handleTileClick(item: MediaEntry, index: number) {
    if (!compareMode) {
      setViewerIndex(index);
      return;
    }
    if (item.type === "video") return;
    setCompareSelection((prev) => {
      if (prev.includes(item.id)) return prev.filter((id) => id !== item.id);
      const next = [...prev, item.id];
      return next.length > 2 ? next.slice(1) : next;
    });
  }

  const comparePair = useMemo(() => {
    if (compareSelection.length !== 2) return null;
    const [x, y] = compareSelection.map((id) => allProgressPhotos.find((p) => p.id === id)!).sort((p, q) => new Date(p.date).getTime() - new Date(q.date).getTime());
    return x && y ? { aId: x.id, bId: y.id } : null;
  }, [compareSelection, allProgressPhotos]);

  if (groups.length === 0) {
    const hasFilters = Boolean(query.trim() || muscles.length || rangeStart != null);
    return hasFilters ? (
      <EmptyState icon={ImageIcon} title="No matches" message="Nothing matches these filters. Try a wider date range or fewer muscles." />
    ) : (
      <EmptyState icon={ImageIcon} title="No photos or videos yet" message="Add a photo or clip from the workout recap and it lands here, sorted by month." />
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {canCompare && (
        <div className="flex items-center justify-end">
          <button
            onClick={toggleCompareMode}
            className="h-8 px-3 rounded-full text-xs font-semibold flex items-center gap-1.5"
            style={{
              background: compareMode ? "color-mix(in oklab, var(--color-accent) 16%, transparent)" : "var(--color-surface)",
              color: compareMode ? "var(--color-accent)" : "var(--color-text)",
            }}
          >
            {compareMode ? <X size={13} weight="bold" /> : null}
            {compareMode ? "Cancel" : "Compare"}
          </button>
        </div>
      )}
      {groups.map((g) => (
        <div key={g.label} className="flex flex-col gap-2 animate-gt-rise">
          <div className="flex items-baseline justify-between">
            <span className="text-[15px] font-semibold">{g.label}</span>
            <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
              {g.items.length}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-[3px]">
            {g.items.map((item, i) => {
              const selected = compareSelection.includes(item.id);
              const disabledForCompare = compareMode && item.type === "video";
              return (
                <button
                  key={i}
                  onClick={() => handleTileClick(item, flat.indexOf(item))}
                  className="relative overflow-hidden"
                  style={{
                    aspectRatio: "1",
                    borderRadius: 6,
                    opacity: disabledForCompare ? 0.35 : 1,
                    boxShadow: selected ? "0 0 0 2px var(--neon)" : undefined,
                    // These are full-resolution base64 photos with no real
                    // thumbnail generated server-side — decoding dozens of them
                    // at once is the actual cost here, not the grid layout.
                    // `content-visibility` skips layout/paint/decode work
                    // entirely for tiles that haven't scrolled into view yet,
                    // same idea as virtualizing the grid without the
                    // implementation cost of an actual virtualizer. Has to sit
                    // on this wrapper (not the <img> itself) — content-
                    // visibility only skips an element's descendants.
                    contentVisibility: "auto",
                    containIntrinsicSize: "120px 120px",
                  } as React.CSSProperties}
                >
                  {item.type === "video" ? (
                    <video src={item.url} className="w-full h-full object-cover" muted preload="metadata" />
                  ) : (
                    <img src={item.url} alt="" className="w-full h-full object-cover" loading="lazy" decoding="async" />
                  )}
                  {item.type === "video" && !compareMode && (
                    <span className="absolute top-1.5 right-1.5 flex items-center gap-1 text-[10px] font-semibold text-white">
                      <PlayCircle size={14} weight="fill" />
                    </span>
                  )}
                  {selected && (
                    <span className="absolute top-1.5 right-1.5" style={{ color: "var(--neon)" }}>
                      <CheckCircle size={18} weight="fill" />
                    </span>
                  )}
                  <span className="absolute left-1.5 bottom-1.5 text-[10px] font-semibold" style={{ color: "var(--color-neutral-200)" }}>
                    {item.date.toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
      {viewerIndex != null && flat[viewerIndex] && (
        <MediaViewer
          items={flat.map((e) => ({ url: e.url, type: e.type }))}
          initialIndex={viewerIndex}
          onIndexChange={setViewerIndex}
          onClose={() => setViewerIndex(null)}
          onOpenSource={() => navigate(flat[viewerIndex].href)}
          sourceLabel={
            flat[viewerIndex].href.startsWith("/activity/") ? "View activity" : flat[viewerIndex].href === "/progress" ? "View progress" : "View workout"
          }
        />
      )}
      {compareMode && comparePair && (
        <div
          className="fixed left-0 right-0 bottom-0 z-30 px-4 pt-3 animate-gt-rise"
          style={{ background: "var(--color-surface)", borderTop: "1px solid var(--color-neutral-800)", paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}
        >
          <div className="max-w-lg mx-auto">
            <button
              onClick={() => setCompareOpen(true)}
              className="w-full h-11 rounded-full text-sm font-semibold flex items-center justify-center gap-2"
              style={{ background: "var(--neon)", color: "#0a0a0a" }}
            >
              Compare these 2 photos
            </button>
          </div>
        </div>
      )}
      {compareOpen && comparePair && (
        <ProgressPhotoCompare
          photos={allProgressPhotos}
          unit={unit}
          initialPair={comparePair}
          onClose={() => {
            setCompareOpen(false);
            setCompareMode(false);
            setCompareSelection([]);
          }}
        />
      )}
    </div>
  );
});
