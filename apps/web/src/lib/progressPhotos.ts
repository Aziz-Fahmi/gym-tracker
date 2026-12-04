import { ActivityLogDto, BodyMetricLogDto, SessionDto } from "../api";

export interface ProgressPhotoPoint {
  id: string;
  date: string;
  weight: number | null;
  imageUrl: string;
}

// Every still photo eligible for the progress-photo comparator — every
// workout session photo (not just the cover), every standalone activity
// photo, and every bodyweight-log photo. Shared by GallerySection (so a
// gallery tile's id lines up with the comparator's) and the Bodyweight
// card's "Compare" entry point, so neither list can silently drift from
// what Gallery itself shows. Videos are excluded — a before/after slider
// needs two still images.
export function collectProgressPhotos(sessions: SessionDto[], activityLogs: ActivityLogDto[], bodyLogs: BodyMetricLogDto[]): ProgressPhotoPoint[] {
  const points: ProgressPhotoPoint[] = [];
  for (const s of sessions) {
    if (s.status !== "completed") continue;
    const media = s.media ?? (s.mediaUrl ? [{ url: s.mediaUrl, type: s.mediaType ?? "image" }] : []);
    media.forEach((m, i) => {
      if (m.type === "video") return;
      points.push({ id: `session-${s.id}-${i}`, date: s.date, weight: null, imageUrl: m.url });
    });
  }
  for (const l of activityLogs) {
    if (l.status !== "completed" || !l.media?.length) continue;
    l.media.forEach((m, i) => {
      if (m.type === "video") return;
      points.push({ id: `activity-${l.id}-${i}`, date: l.date, weight: null, imageUrl: m.url });
    });
  }
  for (const l of bodyLogs) {
    if (!l.imageUrl) continue;
    points.push({ id: `body-${l.id}`, date: l.date, weight: l.weight, imageUrl: l.imageUrl });
  }
  return points;
}
