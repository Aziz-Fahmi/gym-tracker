import { memo, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { PlayCircle, Image as ImageIcon } from "@phosphor-icons/react";
import { ActivityLogDto, BodyMetricLogDto, listActivityLogs, SessionDto } from "../api";
import { getWorkoutName } from "../lib/workoutActions";
import { dayKey } from "./RangeCalendar";
import { EmptyState } from "./FeedSection";
import { MediaViewer } from "./MediaViewer";

interface MediaEntry {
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
}: {
  sessions: SessionDto[];
  query: string;
  muscles: string[];
  rangeStart?: number | null;
  rangeEnd?: number | null;
  // Progress photos attached to a bodyweight entry — shown in the gallery
  // under the day they were logged, same as a workout/activity photo.
  bodyLogs?: BodyMetricLogDto[];
}) {
  const navigate = useNavigate();
  const [activityLogs, setActivityLogs] = useState<ActivityLogDto[]>([]);
  // Index into `flat` (below) of the currently-open item, or null if closed.
  // Kept in sync with MediaViewer's own index via `onIndexChange` so swiping
  // between photos updates which workout/activity "view source" points at.
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);

  useEffect(() => {
    listActivityLogs().then(setActivityLogs).catch(() => {});
  }, []);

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
      for (const m of sessionMedia) {
        entries.push({
          url: m.url,
          type: m.type,
          date,
          monthKey: `${date.getFullYear()}-${date.getMonth()}`,
          monthLabel: date.toLocaleDateString(undefined, { month: "long", year: "numeric" }),
          href: `/session/${s.id}?readonly=1`,
        });
      }
    }
    if (!muscles.length) {
      for (const l of activityLogs) {
        if (l.status !== "completed" || !l.media?.length) continue;
        if (!inRange(l.date)) continue;
        if (q && !l.activity.name.toLowerCase().includes(q)) continue;
        const date = new Date(l.date);
        for (const m of l.media) {
          entries.push({
            url: m.url,
            type: m.type,
            date,
            monthKey: `${date.getFullYear()}-${date.getMonth()}`,
            monthLabel: date.toLocaleDateString(undefined, { month: "long", year: "numeric" }),
            href: `/activity/${l.id}?readonly=1`,
          });
        }
      }
      // Bodyweight progress photos — not tied to a muscle group or a
      // searchable name, so these only show up with both filters empty.
      if (!q) {
        for (const l of bodyLogs) {
          if (!l.imageUrl || !inRange(l.date)) continue;
          const date = new Date(l.date);
          entries.push({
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
      {groups.map((g) => (
        <div key={g.label} className="flex flex-col gap-2 animate-gt-rise">
          <div className="flex items-baseline justify-between">
            <span className="text-[15px] font-semibold">{g.label}</span>
            <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
              {g.items.length}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-[3px]">
            {g.items.map((item, i) => (
              <button
                key={i}
                onClick={() => setViewerIndex(flat.indexOf(item))}
                className="relative overflow-hidden"
                style={{
                  aspectRatio: "1",
                  borderRadius: 6,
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
                {item.type === "video" && (
                  <span className="absolute top-1.5 right-1.5 flex items-center gap-1 text-[10px] font-semibold text-white">
                    <PlayCircle size={14} weight="fill" />
                  </span>
                )}
                <span className="absolute left-1.5 bottom-1.5 text-[10px] font-semibold" style={{ color: "var(--color-neutral-200)" }}>
                  {item.date.toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                </span>
              </button>
            ))}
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
    </div>
  );
});
