import type { Exercise, Program, SessionStatus } from "@gym-tracker/shared";
import {
  getCachedResponse,
  setCachedResponse,
  queueMutation,
  getCachedExercise,
  findSessionIdForEntry,
  findSessionIdForSet,
  patchCachedSession,
  rememberNewEntry,
  rememberNewSet,
  getCachedActivity,
  patchCachedActivityLog,
} from "./lib/offline";

interface RequestOptions extends RequestInit {
  // Only used for non-GET requests: how to synthesize a response when the
  // network is unreachable, so the caller gets something usable immediately
  // while the real write waits in the offline queue. See lib/offline.ts.
  offlineFallback?: () => unknown;
  // Skip both reading and writing the localStorage GET-response cache for
  // this call — for responses too big to be worth (or safe to) persist there
  // (see listSessionsMedia). A failed fetch for one of these just comes back
  // empty instead of falling back to a stale cached copy.
  skipCache?: boolean;
  // Override REQUEST_TIMEOUT_MS for calls known to be unusually large (e.g.
  // listSessionsMedia's base64 photo payload), which legitimately need longer
  // than the default budget on a slow connection.
  timeoutMs?: number;
}

// A relayed Tailscale connection over a flaky mobile link doesn't always fail
// cleanly — a request can just hang forever instead of erroring, which
// otherwise means the only way to recover is a manual full-page reload (each
// one gets a fresh connection attempt). A hard timeout turns that silent hang
// into a real, retryable failure.
// Public Funnel clients (no Tailscale installed, like a user's phone on
// plain WiFi/mobile data) go through an extra relay hop that a direct
// Tailscale connection skips — slower and less consistent, so this needs
// more headroom than a LAN/tailnet request ever would.
const REQUEST_TIMEOUT_MS = 20000;
const RETRY_COUNT = 2;
const RETRY_DELAY_MS = 800;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchOnce(path: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(`/api${path}`, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function request<T>(path: string, options?: RequestOptions): Promise<T> {
  const { offlineFallback, skipCache, timeoutMs, ...init } = options ?? {};
  const method = (init.method ?? "GET").toUpperCase();
  // Only GETs are safely retryable without a caller-side idempotency concern
  // — a failed write already goes through the offline queue below instead.
  const attempts = method === "GET" ? 1 + RETRY_COUNT : 1;
  try {
    let res: Response | undefined;
    for (let attempt = 0; attempt < attempts; attempt++) {
      try {
        res = await fetchOnce(
          path,
          { ...init, headers: { "Content-Type": "application/json", ...init.headers } },
          timeoutMs ?? REQUEST_TIMEOUT_MS
        );
        break;
      } catch (e) {
        const isLastAttempt = attempt === attempts - 1;
        const isNetworkError = e instanceof TypeError || (e instanceof DOMException && e.name === "AbortError");
        if (!isNetworkError || isLastAttempt) throw e;
        await sleep(RETRY_DELAY_MS);
      }
    }
    if (!res) throw new Error("Request failed");
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error ?? `Request failed: ${res.status}`);
    }
    if (res.status === 204) return undefined as T;
    const data = await res.json();
    if (method === "GET" && !skipCache) setCachedResponse(path, data);
    return data;
  } catch (e) {
    // fetch() throws a TypeError when the network is unreachable (dropped
    // signal, Tailscale down, etc.) and an AbortError once the timeout above
    // fires — both distinct from the Error thrown above for a real HTTP error
    // response, which should still surface normally rather than silently
    // falling back to stale data.
    const isNetworkError = e instanceof TypeError || (e instanceof DOMException && e.name === "AbortError");
    if (isNetworkError) {
      if (method === "GET" && !skipCache) {
        const cached = getCachedResponse<T>(path);
        if (cached !== undefined) return cached;
      } else if (offlineFallback) {
        queueMutation({ path, method, body: init.body ? JSON.parse(init.body as string) : undefined });
        return offlineFallback() as T;
      }
      // Nothing cached to fall back to and nothing queueable — surface a
      // message a user can actually act on instead of the raw browser
      // string ("signal is aborted without reason", "Failed to fetch"),
      // which pages like Profile render directly on-screen verbatim.
      console.error(`Network error for ${method} ${path}:`, e);
      throw new Error("Connection timed out — check your signal and try again");
    }
    throw e;
  }
}

// ---- Auth ----
export type AuthUser = { id: string; email: string; handle: string | null; name: string; isAdmin: boolean };
export type ImpersonatedBy = { name: string; handle: string | null; email: string };
export const getAuthStatus = () =>
  request<{ authenticated: boolean; user?: AuthUser; impersonatedBy?: ImpersonatedBy | null }>("/auth/me");
export const login = (email: string, password: string) =>
  request<{ authenticated: boolean; user: AuthUser }>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
export const signup = (input: { email: string; password: string; inviteCode: string }) =>
  request<{ authenticated: boolean; user: AuthUser }>("/auth/signup", {
    method: "POST",
    body: JSON.stringify({ ...input, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
  });
export const logout = () => request<{ authenticated: boolean }>("/auth/logout", { method: "POST" });
export const returnToAdmin = () =>
  request<{ authenticated: boolean; user: AuthUser }>("/auth/return-to-admin", { method: "POST" });

// ---- Exercises ----
export const getExercises = (params?: string | { search?: string; muscleGroup?: string; equipment?: string }) => {
  const opts = typeof params === "string" ? { search: params } : params ?? {};
  const q = new URLSearchParams();
  if (opts.search) q.set("search", opts.search);
  if (opts.muscleGroup) q.set("muscleGroup", opts.muscleGroup);
  if (opts.equipment) q.set("equipment", opts.equipment);
  const qs = q.toString();
  return request<Exercise[]>(`/exercises${qs ? `?${qs}` : ""}`);
};

export const createExercise = (body: {
  name: string;
  category: string;
  muscleGroups: string[];
  equipment?: string;
  isTimed?: boolean;
  imageUrl?: string | null;
}) => request<Exercise>("/exercises", { method: "POST", body: JSON.stringify(body) });

export const updateExercise = (
  id: string,
  body: {
    name?: string;
    category?: string;
    muscleGroups?: string[];
    equipment?: string | null;
    isTimed?: boolean;
    imageUrl?: string | null;
  }
) => request<Exercise>(`/exercises/${id}`, { method: "PATCH", body: JSON.stringify(body) });

export const deleteExercise = (id: string) => request<void>(`/exercises/${id}`, { method: "DELETE" });

export const favoriteExercise = (id: string) => request<void>(`/exercises/${id}/favorite`, { method: "POST" });
export const unfavoriteExercise = (id: string) => request<void>(`/exercises/${id}/favorite`, { method: "DELETE" });

// The last rest duration explicitly set for each exercise (any workout),
// used to seed that exercise's rest timer instead of always falling back to
// the single global default — see schema.prisma's ExerciseRestDefault.
export const getExerciseRestDefaults = () => request<Record<string, number>>("/exercises/rest-defaults");
export const setExerciseRestDefault = (exerciseId: string, seconds: number) =>
  request<{ exerciseId: string; seconds: number }>(`/exercises/${exerciseId}/rest-default`, { method: "PUT", body: JSON.stringify({ seconds }) });
// Coaching flow — sets the CLIENT's rest default, not the admin's own.
export const setAdminUserExerciseRestDefault = (userId: string, exerciseId: string, seconds: number) =>
  request<{ exerciseId: string; seconds: number }>(`/admin/users/${userId}/exercises/${exerciseId}/rest-default`, {
    method: "PUT",
    body: JSON.stringify({ seconds }),
  });
// Coaching flow — the CLIENT's current rest times, not the admin's own.
export const getAdminUserExerciseRestDefaults = (userId: string) => request<Record<string, number>>(`/admin/users/${userId}/exercises/rest-defaults`);

// Admin-only "tag for cleanup review" toggle, set via the Exercise Library
// page's multi-select mode — see schema.prisma's Exercise.markedForRemoval.
export const setExerciseMarkedForRemoval = (id: string, marked: boolean) =>
  request<{ id: string; markedForRemoval: boolean }>(`/exercises/${id}/mark-removal`, { method: "PATCH", body: JSON.stringify({ marked }) });

// ---- Activities (cardio: distance/time based) ----
export interface ActivityDto {
  id: string;
  name: string;
  icon: string | null;
  imageUrl: string | null;
  imageUrls: string[] | null;
  hasDistance: boolean;
  isCustom: boolean;
  createdById: string | null;
  isFavorite: boolean;
}

export interface ActivityMediaItem {
  url: string;
  type: "image" | "video";
}

// One line in the "how you earned it" breakdown on the post-finish XP
// animation. `kind` picks the icon/color; mirrors apps/server/src/lib/rank.ts.
export interface XpGainBreakdownItem {
  label: string;
  amount: number;
  kind: "workout" | "activity" | "pr" | "streak";
}

export interface LevelBadge {
  name: string;
  minLevel: number;
  color: string;
  gradientFrom: string;
  gradientTo: string;
  icon: string;
}

// Only present on a PATCH that actually transitions a session/activity log
// into "completed" — null on every other PATCH (editing notes, etc.).
export interface XpGainResult {
  breakdown: XpGainBreakdownItem[];
  totalGained: number;
  levelBefore: number;
  levelAfter: number;
  leveledUp: boolean;
  // Only true on an actual badge-tier change (e.g. Novice -> Grinder) —
  // see rank.ts's identical comment. Drives the bigger celebration burst;
  // an ordinary level-up within the same tier only gets the inline bar.
  tierChanged: boolean;
  xpIntoLevel: number;
  xpForNextLevel: number;
  badge: LevelBadge;
  weekStreak: number;
  xpMultiplier: number;
}

export interface ActivityLogDto {
  id: string;
  userId: string;
  activityId: string;
  activity: ActivityDto;
  sessionId: string | null;
  name: string | null;
  date: string;
  status: SessionStatus;
  durationSec: number | null;
  targetDurationSec: number | null;
  distance: number | null;
  distanceUnit: string | null;
  notes: string | null;
  finishedAt: string | null;
  // This log's own finish photos/videos — separate from `activity.imageUrls`,
  // which is the library entry's (e.g. "Cycling") generic icon/photos.
  media: ActivityMediaItem[] | null;
  // Only present on GET /activity-logs/:id and the feed — not on list/create
  // responses, which don't need it and would mean N extra count queries.
  likeCount?: number;
  commentCount?: number;
  likedByMe?: boolean;
  previewComment?: { id: string; text: string; user: CommentAuthor } | null;
  // Only present on a PATCH that transitions this log into "completed".
  xpGain?: XpGainResult | null;
}

export const getActivities = (search?: string) =>
  request<ActivityDto[]>(`/activities${search ? `?search=${encodeURIComponent(search)}` : ""}`);

export const createActivity = (body: {
  name: string;
  icon?: string | null;
  imageUrl?: string | null;
  imageUrls?: string[] | null;
  hasDistance?: boolean;
}) => request<ActivityDto>("/activities", { method: "POST", body: JSON.stringify(body) });

export const updateActivity = (
  id: string,
  body: { name?: string; icon?: string | null; imageUrl?: string | null; imageUrls?: string[] | null; hasDistance?: boolean }
) => request<ActivityDto>(`/activities/${id}`, { method: "PATCH", body: JSON.stringify(body) });

export const deleteActivity = (id: string) => request<void>(`/activities/${id}`, { method: "DELETE" });

export const favoriteActivity = (id: string) => request<void>(`/activities/${id}/favorite`, { method: "POST" });
export const unfavoriteActivity = (id: string) => request<void>(`/activities/${id}/favorite`, { method: "DELETE" });

export const listActivityLogs = () => request<ActivityLogDto[]>("/activity-logs");

export const getActivityLog = (id: string) => request<ActivityLogDto>(`/activity-logs/${id}`);

export const startActivityLog = (
  activityId: string,
  sessionId?: string,
  overrides?: {
    targetDurationSec?: number | null;
    // The rest only exist for faithful CSV re-import of historical activity logs.
    date?: string;
    status?: SessionStatus;
    finishedAt?: string | null;
    durationSec?: number | null;
    distance?: number | null;
    notes?: string | null;
  }
) => {
  const id = crypto.randomUUID();
  return request<ActivityLogDto>("/activity-logs", {
    method: "POST",
    body: JSON.stringify({ activityId, sessionId, id, ...overrides }),
    offlineFallback: (): ActivityLogDto => ({
      id,
      userId: "",
      activityId,
      activity: getCachedActivity(activityId) ??
        ({ id: activityId, name: "Activity", icon: null, imageUrl: null, imageUrls: null, hasDistance: true, isCustom: false, createdById: null } as ActivityDto),
      sessionId: sessionId ?? null,
      name: null,
      date: overrides?.date ?? new Date().toISOString(),
      status: overrides?.status ?? "in_progress",
      durationSec: overrides?.durationSec ?? null,
      targetDurationSec: overrides?.targetDurationSec ?? null,
      distance: overrides?.distance ?? null,
      distanceUnit: null,
      notes: overrides?.notes ?? null,
      finishedAt: overrides?.finishedAt ?? null,
      media: null,
    }),
  });
};

export const updateActivityLog = (
  id: string,
  body: Partial<{
    distance: number | null;
    durationSec: number | null;
    targetDurationSec: number | null;
    notes: string | null;
    status: SessionStatus;
    media: ActivityMediaItem[] | null;
    date: string;
    name: string | null;
    activityId: string;
  }>
) =>
  request<ActivityLogDto>(`/activity-logs/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
    offlineFallback: (): ActivityLogDto | undefined => {
      const current = getCachedResponse<ActivityLogDto>(`/activity-logs/${id}`);
      if (!current) return undefined;
      const updated: ActivityLogDto = {
        ...current,
        ...body,
        finishedAt: body.status === "completed" ? new Date().toISOString() : current.finishedAt,
      };
      patchCachedActivityLog(id, () => updated);
      return updated;
    },
  });

export const deleteActivityLog = (id: string) =>
  request<void>(`/activity-logs/${id}`, { method: "DELETE", offlineFallback: () => undefined });

// ---- Programs ----
export const getPrograms = () => request<Program[]>("/programs");
export const getProgram = (id: string) => request<ProgramDetail>(`/programs/${id}`);
export const getResolvedDay = (dayId: string) =>
  request<ResolvedDay>(`/programs/days/${dayId}/resolved`);
export const favoriteProgram = (id: string) => request<void>(`/programs/${id}/favorite`, { method: "POST" });
export const unfavoriteProgram = (id: string) => request<void>(`/programs/${id}/favorite`, { method: "DELETE" });

export interface ProgramDetail extends Program {
  // Coaching "block" option (type: "custom" only) — see Program.blockWeeks's
  // schema comment. null = flat/indefinite, today's default for every
  // non-Bodybuilding-coaching split.
  blockWeeks: number | null;
  blockStartedAt: string | null;
  weeks: Array<{
    id: string;
    weekNumber: number;
    isDeload: boolean;
    label: string | null;
    days: Array<{
      id: string;
      dayNumber: number;
      label: string | null;
      exerciseSlots?: Array<{
        id: string;
        orderIndex: number;
        exercise: Exercise | null;
        notes: string | null;
        sets: Array<{
          id: string;
          setNumber: number;
          targetReps: number | null;
          fixedWeight: number | null;
          percentOfTM: number | null;
          isAmrap: boolean;
          isWarmup: boolean;
          isDropset: boolean;
          targetRpe: number | null;
          targetRir: number | null;
        }>;
      }>;
      activities?: Array<{
        id: string;
        activityId: string;
        targetDurationSec: number | null;
        activity: ActivityDto;
      }>;
    }>;
  }>;
}

export const deleteProgram = (id: string) => request<void>(`/programs/${id}`, { method: "DELETE" });

export const updateProgramMeta = (id: string, body: { name?: string; description?: string | null }) =>
  request<Program>(`/programs/${id}`, { method: "PATCH", body: JSON.stringify(body) });

export interface CustomRoutineSet {
  targetReps: number;
  fixedWeight?: number | null;
  // A fraction (0.65, 0.75, ...) of the lift's *current* training max,
  // resolved dynamically when a workout starts (see GET
  // /programs/days/:id/resolved). Not used by the block builder: a block
  // spans several mesocycles with a *different* planned training max each,
  // which dynamic same-exercise resolution can't represent correctly — it
  // bakes each mesocycle's target into `fixedWeight` instead and leaves this
  // null, which also avoids the resolver's percentOfTM-wins-if-set override.
  percentOfTM?: number | null;
  isWarmup?: boolean;
  isDropset?: boolean;
  isAmrap?: boolean;
  targetRpe?: number | null;
  targetRir?: number | null;
}

export interface CustomRoutineDay {
  label: string;
  exercises: Array<{
    exerciseId: string;
    notes?: string | null;
    // One entry per set, in order — each set can have its own target reps
    // and (optionally) a fixed weight.
    sets: CustomRoutineSet[];
  }>;
  // Planned cardio/activity work for this day (e.g. "Cycling, 20 min").
  activities?: Array<{ activityId: string; targetDurationSec?: number | null }>;
}

export const createCustomProgram = (body: {
  name: string;
  description?: string;
  days: CustomRoutineDay[];
  // Admin-only — see routes/programs.ts POST /custom. Builds the routine
  // under this user's account instead of the caller's own; silently ignored
  // server-side if the caller isn't an admin.
  userId?: string;
  // Coaching "block" option — see Program.blockWeeks's schema comment.
  blockWeeks?: number | null;
}) => request<ProgramDetail>("/programs/custom", { method: "POST", body: JSON.stringify(body) });

export const duplicateProgram = (id: string, targetUserId?: string, name?: string) =>
  request<Program>(`/programs/${id}/duplicate`, { method: "POST", body: JSON.stringify({ targetUserId, name }) });

export const updateCustomProgram = (
  id: string,
  body: { name: string; description?: string; days: CustomRoutineDay[]; blockWeeks?: number | null }
) => request<ProgramDetail>(`/programs/${id}/custom`, { method: "PUT", body: JSON.stringify(body) });

export const addDayToProgram = (programId: string, day: CustomRoutineDay) =>
  request<ProgramDetail>(`/programs/${programId}/days`, { method: "POST", body: JSON.stringify(day) });

// Replaces a single custom-routine day's exercises/sets/activities in place —
// "apply today's changes to this day" when finishing a session started from
// a routine. Only works when the owning program is type "custom".
export const applyProgramDayChanges = (dayId: string, day: CustomRoutineDay) =>
  request<ProgramDetail["weeks"][number]["days"][number]>(`/programs/days/${dayId}`, { method: "PUT", body: JSON.stringify(day) });

export interface BlockWeekInput {
  weekNumber: number;
  isDeload: boolean;
  label?: string | null;
  days: CustomRoutineDay[];
}

export const createBlockProgram = (body: { name: string; description?: string; weeks: BlockWeekInput[] }) =>
  request<ProgramDetail>("/programs/block", { method: "POST", body: JSON.stringify(body) });

// ---- Training maxes (block builder's %TM progression) ----
export interface TrainingMaxDto {
  id: string;
  exerciseId: string;
  value: number;
  effectiveDate: string;
  note: string | null;
  exercise: Exercise;
}

export const getTrainingMaxes = () => request<{ current: TrainingMaxDto[]; history: TrainingMaxDto[] }>("/training-maxes");

export const createTrainingMax = (body: { exerciseId: string; value: number; note?: string }) =>
  request<TrainingMaxDto>("/training-maxes", { method: "POST", body: JSON.stringify(body) });

export interface ResolvedDay {
  dayId: string;
  dayNumber: number;
  label: string | null;
  week: { weekNumber: number; isDeload: boolean; label: string | null };
  slots: Array<{
    id: string;
    exercise: Exercise;
    notes: string | null;
    supersetGroup: string | null;
    sets: Array<{
      id: string;
      setNumber: number;
      percentOfTM: number | null;
      targetReps: number | null;
      isAmrap: boolean;
      isWarmup: boolean;
      isDropset: boolean;
      targetRpe: number | null;
      targetRir: number | null;
      resolvedWeight: number | null;
    }>;
  }>;
  activities: Array<{ id: string; activity: ActivityDto; targetDurationSec: number | null }>;
}

// ---- Sessions ----
export interface SetLogDto {
  id: string;
  setNumber: number;
  weight: number;
  reps: number;
  plannedReps?: number | null;
  plannedWeight?: number | null;
  rpe: number | null;
  rir: number | null;
  isWarmup: boolean;
  isAmrap: boolean;
  isDropset: boolean;
  isDone: boolean;
  prBadges: number[]; // subset of [1,3,5] — which rep-max PRs this set just set
}

export interface EntryDto {
  id: string;
  exerciseId: string;
  exercise: Exercise;
  orderIndex: number;
  injuryFlag: boolean;
  notes: string | null;
  supersetGroup: string | null;
  sets: SetLogDto[];
}

export interface SessionDto {
  id: string;
  userId: string;
  programId: string | null;
  programDayId: string | null;
  programDayLabel: string | null;
  name: string | null;
  date: string;
  status: SessionStatus;
  notes: string | null;
  finishedAt: string | null;
  // The list endpoint (listSessions) always nulls these out and sets
  // `hasMedia` instead — see sessions.ts. Only the single-session detail
  // fetch (getSession) returns the real bytes. Use listSessionsMedia() /
  // mergeSessionMedia() to fill them in for views (Gallery, progress photos,
  // the feed) that need thumbnails from the list.
  mediaUrl: string | null;
  mediaType: "image" | "video" | null;
  // The finish-workout gallery — item 0 always mirrors mediaUrl/mediaType
  // above, so anything only reading those two still works unmodified; this
  // is the ordered full set for the Instagram-style multi-photo carousel.
  media: SessionMediaItem[] | null;
  hasMedia?: boolean;
  entries: EntryDto[];
  activityLogs: ActivityLogDto[];
  // Only present on GET /sessions/:id and the feed — see ActivityLogDto's
  // identical comment.
  likeCount?: number;
  commentCount?: number;
  likedByMe?: boolean;
  previewComment?: { id: string; text: string; user: CommentAuthor } | null;
  // Only present on a PATCH that transitions this session into "completed".
  xpGain?: XpGainResult | null;
}

export interface SessionMediaItem {
  url: string;
  type: "image" | "video";
}

// Every mutation below sends its own client-generated `id` and, when the
// network is unreachable, queues the write and hands back a synthesized
// object built from the request body plus whatever's in the local cache —
// good enough for the app's own "mutate, then reload from cache" pattern
// (see ActiveSession.tsx's `load(id)` after every action) to keep working
// offline. The server honors a client-supplied id by upserting on it (see
// sessions.ts), so a queued op that eventually replays twice is harmless.
export const createSession = (body: {
  programId?: string;
  programDayId?: string;
  notes?: string;
  // Overrides below only exist for faithful CSV re-import of historical sessions.
  date?: string;
  status?: SessionStatus;
  finishedAt?: string | null;
  name?: string;
}) => {
  const id = crypto.randomUUID();
  return request<SessionDto>("/sessions", {
    method: "POST",
    body: JSON.stringify({ ...body, id }),
    offlineFallback: (): SessionDto => ({
      id,
      userId: "",
      programId: body.programId ?? null,
      programDayId: body.programDayId ?? null,
      programDayLabel: null,
      name: body.name ?? null,
      date: body.date ?? new Date().toISOString(),
      status: body.status ?? "in_progress",
      notes: body.notes ?? null,
      finishedAt: body.finishedAt ?? null,
      mediaUrl: null,
      mediaType: null,
      media: null,
      entries: [],
      activityLogs: [],
    }),
  });
};

export const getSession = (id: string) => request<SessionDto>(`/sessions/${id}`);

export const listSessions = (opts?: { programId?: string }) => {
  const q = opts?.programId ? `?programId=${encodeURIComponent(opts.programId)}` : "";
  return request<SessionDto[]>(`/sessions${q}`);
};

export interface SessionMediaDto {
  id: string;
  mediaUrl: string;
  mediaType: "image" | "video" | null;
  media: SessionMediaItem[] | null;
}

// Fetched separately from listSessions() — see sessions.ts for why — and
// deliberately not written through the usual GET response cache (would just
// reintroduce the localStorage quota-exceeded crash the cache was stripped of
// media to avoid in the first place). Callers merge it into a session list
// client-side with mergeSessionMedia; if this fails (slow link, offline),
// views just render without thumbnails instead of failing to load at all.
export const listSessionsMedia = () => request<SessionMediaDto[]>("/sessions/media", { skipCache: true, timeoutMs: 30000 });

export function mergeSessionMedia<T extends SessionDto>(sessions: T[], media: SessionMediaDto[]): T[] {
  const byId = new Map(media.map((m) => [m.id, m]));
  return sessions.map((s) => {
    const m = byId.get(s.id);
    return m ? { ...s, mediaUrl: m.mediaUrl, mediaType: m.mediaType, media: m.media, hasMedia: true } : s;
  });
}

export const deleteSession = (id: string) =>
  request<void>(`/sessions/${id}`, { method: "DELETE", offlineFallback: () => undefined });

export const deleteEntry = (entryId: string) => {
  const sessionId = findSessionIdForEntry(entryId);
  return request<void>(`/sessions/entries/${entryId}`, {
    method: "DELETE",
    offlineFallback: () => {
      if (sessionId) {
        patchCachedSession(sessionId, (s) => ({ ...s, entries: s.entries.filter((e) => e.id !== entryId) }));
      }
      return undefined;
    },
  });
};

export const patchSession = (
  id: string,
  body: {
    notes?: string;
    status?: SessionStatus;
    name?: string | null;
    mediaUrl?: string | null;
    mediaType?: "image" | "video" | null;
    media?: SessionMediaItem[] | null;
    finishedAt?: string;
    date?: string;
  }
) =>
  request<SessionDto>(`/sessions/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
    offlineFallback: (): SessionDto | undefined => {
      const current = getCachedResponse<SessionDto>(`/sessions/${id}`);
      if (!current) return undefined;
      const updated: SessionDto = {
        ...current,
        ...body,
        finishedAt: body.finishedAt ?? (body.status === "completed" ? new Date().toISOString() : current.finishedAt),
      };
      setCachedResponse(`/sessions/${id}`, updated);
      return updated;
    },
  });

export const addEntry = (sessionId: string, body: { exerciseId: string; orderIndex?: number }) => {
  const id = crypto.randomUUID();
  return request<EntryDto>(`/sessions/${sessionId}/entries`, {
    method: "POST",
    body: JSON.stringify({ ...body, id }),
    offlineFallback: (): EntryDto => {
      const entry: EntryDto = {
        id,
        exerciseId: body.exerciseId,
        exercise: getCachedExercise(body.exerciseId) ?? ({ id: body.exerciseId, name: "Exercise" } as Exercise),
        orderIndex: body.orderIndex ?? 0,
        injuryFlag: false,
        notes: null,
        supersetGroup: null,
        sets: [],
      };
      rememberNewEntry(sessionId, id);
      patchCachedSession(sessionId, (s) => ({ ...s, entries: [...s.entries, entry] }));
      return entry;
    },
  });
};

// Bulk-adds several exercises (each with its default sets already resolved)
// in a single request instead of the N-exercise * M-set sequence of
// individual addEntry/addSet round trips — see the server route's own
// comment for why that sequential version was the ~5s delay on starting a
// routine workout. No offline fallback: this only ever fires once, right as
// a routine workout starts, and queuing 20-30 individual mutations for later
// sync wouldn't actually be better than just surfacing the error.
export const addEntriesBulk = (
  sessionId: string,
  entries: Array<{
    exerciseId: string;
    supersetGroup?: string | null;
    sets: Array<{
      weight: number;
      reps: number;
      isAmrap?: boolean;
      isWarmup?: boolean;
      isDropset?: boolean;
      plannedReps?: number | null;
      plannedWeight?: number | null;
    }>;
  }>
) => request<{ ok: true }>(`/sessions/${sessionId}/entries/bulk`, { method: "POST", body: JSON.stringify({ entries }) });

// Persists a live workout's superset pairing back onto the routine day it
// came from (custom routines only — see ActiveSession's linkSuperset),
// keyed by exerciseId since that's what's in hand at the call site.
export const setDaySupersetGroups = (dayId: string, groups: Record<string, string | null>) =>
  request<{ ok: true }>(`/programs/days/${dayId}/superset-groups`, { method: "PATCH", body: JSON.stringify({ groups }) });

export const patchEntry = (
  entryId: string,
  body: { injuryFlag?: boolean; notes?: string; supersetGroup?: string | null; exerciseId?: string; orderIndex?: number }
) => {
  const sessionId = findSessionIdForEntry(entryId);
  return request<EntryDto>(`/sessions/entries/${entryId}`, {
    method: "PATCH",
    body: JSON.stringify(body),
    offlineFallback: (): EntryDto | undefined => {
      const session = sessionId ? getCachedResponse<SessionDto>(`/sessions/${sessionId}`) : undefined;
      const existing = session?.entries.find((e) => e.id === entryId);
      if (!session || !existing) return undefined;
      const updated: EntryDto = {
        ...existing,
        ...body,
        exercise: body.exerciseId ? getCachedExercise(body.exerciseId) ?? existing.exercise : existing.exercise,
      };
      patchCachedSession(sessionId!, (s) => ({ ...s, entries: s.entries.map((e) => (e.id === entryId ? updated : e)) }));
      return updated;
    },
  });
};

export const addSet = (
  entryId: string,
  body: {
    weight: number;
    reps: number;
    rpe?: number | null;
    rir?: number | null;
    isWarmup?: boolean;
    isAmrap?: boolean;
    isDropset?: boolean;
  }
) => {
  const id = crypto.randomUUID();
  const sessionId = findSessionIdForEntry(entryId);
  return request<SetLogDto>(`/sessions/entries/${entryId}/sets`, {
    method: "POST",
    body: JSON.stringify({ ...body, id }),
    offlineFallback: (): SetLogDto => {
      const session = sessionId ? getCachedResponse<SessionDto>(`/sessions/${sessionId}`) : undefined;
      const existing = session?.entries.find((e) => e.id === entryId);
      const set: SetLogDto = {
        id,
        setNumber: (existing?.sets.reduce((max, s) => Math.max(max, s.setNumber), 0) ?? 0) + 1,
        weight: body.weight,
        reps: body.reps,
        rpe: body.rpe ?? null,
        rir: body.rir ?? null,
        isWarmup: body.isWarmup ?? false,
        isAmrap: body.isAmrap ?? false,
        isDropset: body.isDropset ?? false,
        isDone: false,
        prBadges: [],
      };
      rememberNewSet(entryId, id);
      if (sessionId) {
        patchCachedSession(sessionId, (s) => ({
          ...s,
          entries: s.entries.map((e) => (e.id === entryId ? { ...e, sets: [...e.sets, set] } : e)),
        }));
      }
      return set;
    },
  });
};

export const patchSet = (setId: string, body: Partial<SetLogDto>) => {
  const located = findSessionIdForSet(setId);
  return request<SetLogDto>(`/sessions/sets/${setId}`, {
    method: "PATCH",
    body: JSON.stringify(body),
    offlineFallback: (): SetLogDto | undefined => {
      if (!located) return undefined;
      const session = getCachedResponse<SessionDto>(`/sessions/${located.sessionId}`);
      const entry = session?.entries.find((e) => e.id === located.entryId);
      const existing = entry?.sets.find((s) => s.id === setId);
      if (!existing) return undefined;
      // PR badges require comparing against full lift history, which isn't
      // available offline — they're dropped here and will show up once the
      // queued write syncs and the session is refetched for real.
      const updated: SetLogDto = { ...existing, ...body, prBadges: existing.prBadges };
      patchCachedSession(located.sessionId, (s) => ({
        ...s,
        entries: s.entries.map((e) =>
          e.id === located.entryId ? { ...e, sets: e.sets.map((st) => (st.id === setId ? updated : st)) } : e
        ),
      }));
      return updated;
    },
  });
};

export const deleteSet = (setId: string) => {
  const located = findSessionIdForSet(setId);
  return request<void>(`/sessions/sets/${setId}`, {
    method: "DELETE",
    offlineFallback: () => {
      if (located) {
        patchCachedSession(located.sessionId, (s) => ({
          ...s,
          entries: s.entries.map((e) => (e.id === located.entryId ? { ...e, sets: e.sets.filter((st) => st.id !== setId) } : e)),
        }));
      }
      return undefined;
    },
  });
};

export const reorderSets = (entryId: string, order: string[]) =>
  request<SetLogDto[]>(`/sessions/entries/${entryId}/sets/reorder`, { method: "POST", body: JSON.stringify({ order }) });

// ---- Progress ----
export const getLastTimedSet = (exerciseId: string, excludeSessionId?: string) =>
  request<{ seconds: number | null; date: string | null }>(
    `/progress/last-timed-set/${exerciseId}${excludeSessionId ? `?excludeSessionId=${excludeSessionId}` : ""}`
  );

export const getLastBestSet = (exerciseId: string, excludeSessionId?: string) =>
  request<{ weight: number | null; reps: number | null }>(
    `/progress/last-best-set/${exerciseId}${excludeSessionId ? `?excludeSessionId=${excludeSessionId}` : ""}`
  );

export interface ExerciseHistoryRow {
  sessionId: string;
  sessionName: string | null;
  date: string;
  best: number;
  topWeight: number;
  topReps: number;
  bestSetWeight: number;
  bestSetReps: number;
  bestSetVolume: number;
  volume: number;
  isPR: boolean;
  prBadges: number[]; // subset of [1,3,5] actually earned during this session's sets
  sets: Array<{ weight: number; reps: number }>;
}

export const getExerciseHistory = (exerciseId: string) =>
  request<ExerciseHistoryRow[]>(`/progress/exercise-history/${exerciseId}`);

export interface RepMaxRow {
  exerciseId: string;
  oneRM: number | null;
  // The actual heaviest true single-rep set ever logged (not an Epley
  // estimate) — null until the user has logged a real 1-rep set.
  oneRMActual: number | null;
  threeRM: number | null;
  fiveRM: number | null;
}

export const getRepMaxes = (exerciseIds: string[]) =>
  exerciseIds.length
    ? request<RepMaxRow[]>(`/progress/rep-maxes?exerciseIds=${exerciseIds.map(encodeURIComponent).join(",")}`)
    : Promise.resolve<RepMaxRow[]>([]);

export interface StrengthGrowthRow {
  exerciseId: string;
  name: string;
  baseline: number;
  current: number;
  growthPct: number;
}

export const getStrengthGrowth = (period: { days: number } | { from: string; to: string }) => {
  const qs = "from" in period ? `from=${encodeURIComponent(period.from)}&to=${encodeURIComponent(period.to)}` : `days=${period.days}`;
  return request<{ overallGrowthPct: number | null; exercises: StrengthGrowthRow[] }>(`/progress/strength-growth?${qs}`);
};

export interface VolumeRow {
  weekStart: string;
  muscleGroup: string;
  volume: number;
}

export const getVolume = (weeks: number) => request<VolumeRow[]>(`/progress/volume?weeks=${weeks}`);

export const getExercise = (id: string) => request<Exercise>(`/exercises/${id}`);

// ---- Body Metrics ----
export interface BodyMetricLogDto {
  id: string;
  date: string;
  weight: number | null;
  bodyFatPct: number | null;
  measurements: Record<string, number> | null;
  imageUrl: string | null;
}

export const getBodyMetrics = () => request<BodyMetricLogDto[]>("/body-metrics");

export const addBodyMetric = (body: {
  date?: string;
  weight?: number;
  bodyFatPct?: number;
  measurements?: Record<string, number>;
  imageUrl?: string | null;
}) => {
  const id = crypto.randomUUID();
  return request<BodyMetricLogDto>("/body-metrics", {
    method: "POST",
    body: JSON.stringify({ ...body, id }),
    offlineFallback: (): BodyMetricLogDto => {
      const log: BodyMetricLogDto = {
        id,
        date: body.date ?? new Date().toISOString(),
        weight: body.weight ?? null,
        bodyFatPct: body.bodyFatPct ?? null,
        measurements: body.measurements ?? null,
        imageUrl: body.imageUrl ?? null,
      };
      const list = getCachedResponse<BodyMetricLogDto[]>("/body-metrics") ?? [];
      setCachedResponse("/body-metrics", [...list, log]);
      return log;
    },
  });
};

export const updateBodyMetric = (
  id: string,
  body: { weight?: number | null; bodyFatPct?: number | null; measurements?: Record<string, number> | null; date?: string; imageUrl?: string | null }
) =>
  request<BodyMetricLogDto>(`/body-metrics/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
    offlineFallback: (): BodyMetricLogDto | undefined => {
      const list = getCachedResponse<BodyMetricLogDto[]>("/body-metrics") ?? [];
      const existing = list.find((m) => m.id === id);
      if (!existing) return undefined;
      const updated = { ...existing, ...body };
      setCachedResponse("/body-metrics", list.map((m) => (m.id === id ? updated : m)));
      return updated;
    },
  });

export const deleteBodyMetric = (id: string) =>
  request<void>(`/body-metrics/${id}`, {
    method: "DELETE",
    offlineFallback: () => {
      const list = getCachedResponse<BodyMetricLogDto[]>("/body-metrics") ?? [];
      setCachedResponse("/body-metrics", list.filter((m) => m.id !== id));
      return undefined;
    },
  });

// ---- User (account + parameters) ----
export interface UserDto {
  id: string;
  email: string;
  createdAt: string;
  unit: string;
  distanceUnit: string;
  lengthUnit: string;
  language: string;
  // Target workouts/week for the Progress-tab ring — cross-device.
  weeklyGoal: number;
  name: string | null;
  age: number | null;
  bio: string | null;
  sex: string | null;
  birthday: string | null;
  heightCm: number | null;
  pictureUrl: string | null;
  prTableExerciseIds: string[] | null;
  cardExerciseIds: string[] | null;
  cardBackground: string | null;
  cardColor: string | null;
  handle: string | null;
  visibility: "public" | "private";
  isAdmin: boolean;
  isPremium: boolean;
  // "bodybuilding" | "powerlifting" | null — which Plan Builder program this
  // account is on, set by an admin when granting premium. Gates which card
  // WorkoutHub's Plan Builder sheet shows.
  premiumTrack: "bodybuilding" | "powerlifting" | "both" | null;
  experienceLevel: "beginner" | "intermediate" | "advanced";
  xp: number;
  // Coaching (Bodybuilding section) — the Program id currently assigned as
  // this user's active bodybuilding split, if any. See routes/admin.ts's
  // /bodybuilding-program and BodybuildingHub.tsx.
  bodybuildingProgramId: string | null;
  // Home's daily-tip card dismissed by the user.
  hideDailyTip: boolean;
}

export const getUser = () => request<UserDto>("/user");

// ---- Rank (XP/level + strength standards) ----
export type StrengthTier = "untrained" | "beginner" | "novice" | "intermediate" | "advanced" | "elite" | "pro" | "freak";

export interface RankLiftImage {
  name: string;
  imageUrl: string | null;
  thumbPath: string | null;
  demoImageUrl: string | null;
}

export interface RankLift {
  key: "squat" | "bench" | "deadlift" | "ohp";
  label: string;
  exerciseId: string | null;
  bestE1rm: number | null;
  tier: StrengthTier;
  image: RankLiftImage | null;
}

export interface LevelBadge {
  name: string;
  minLevel: number;
  color: string;
  gradientFrom: string;
  gradientTo: string;
  icon: string;
}

export interface LevelLadderRung {
  minLevel: number;
  maxLevel: number;
  xpRequired: number;
  badge: LevelBadge;
}

export interface RankXpBreakdown {
  finishedWorkouts: number;
  finishedActivities: number;
  prBadgeCount: number;
  perFinishedWorkout: number;
  perFinishedActivity: number;
  perPrBadge: number;
}

export interface RankLiftStandards {
  ratios: Record<RankLift["key"], number[]>; // [beginner, novice, intermediate, advanced, elite] 1RM/bodyweight cutoffs
  femaleScale: number;
  tierNames: StrengthTier[];
  sex: string | null;
}

export interface RankSnapshot {
  xp: number;
  level: number;
  xpIntoLevel: number;
  xpForNextLevel: number;
  badge: LevelBadge;
  levelLadder: LevelLadderRung[];
  xpBreakdown: RankXpBreakdown;
  liftStandards: RankLiftStandards;
  weekStreak: number;
  xpMultiplier: number;
  bodyweightKg: number | null;
  lifts: RankLift[];
}

export const getRank = () => request<RankSnapshot>("/rank");

export const updateUser = (
  body: Partial<{
    email: string;
    name: string | null;
    age: number | null;
    bio: string | null;
    sex: string | null;
    birthday: string | null;
    heightCm: number | null;
    pictureUrl: string | null;
    unit: string;
    distanceUnit: string;
    lengthUnit: string;
    language: string;
    weeklyGoal: number;
    prTableExerciseIds: string[] | null;
    cardExerciseIds: string[] | null;
    cardBackground: string | null;
    cardColor: string | null;
    handle: string;
    visibility: "public" | "private";
    experienceLevel: "beginner" | "intermediate" | "advanced";
    hideDailyTip: boolean;
  }>
) => request<UserDto>("/user", { method: "PATCH", body: JSON.stringify(body) });

export const deleteUserProfile = () => request<UserDto>("/user/profile", { method: "DELETE" });

export const changePassword = (currentPassword: string, newPassword: string) =>
  request<{ ok: boolean }>("/user/password", { method: "POST", body: JSON.stringify({ currentPassword, newPassword }) });

// ---- Public profiles / follows ----
// Narrower than UserDto — only the fields a profile view (UserCard, PR
// table) actually needs; a public/followed account never exposes
// email/units/language to other users.
export interface PublicUserDto {
  id: string;
  handle: string | null;
  name: string | null;
  bio: string | null;
  age: number | null;
  sex: string | null;
  birthday: string | null;
  heightCm: number | null;
  pictureUrl: string | null;
  visibility: "public" | "private";
  prTableExerciseIds: string[] | null;
  cardExerciseIds: string[] | null;
  cardBackground: string | null;
  cardColor: string | null;
  isPremium: boolean;
}

export interface PublicProfile {
  handle: string;
  name: string | null;
  pictureUrl: string | null;
  visibility: "public" | "private";
  isSelf: boolean;
  followStatus: "none" | "pending" | "accepted";
  profile: PublicUserDto | null;
}

export const getPublicProfile = (handle: string) => request<PublicProfile>(`/users/${handle}`);
export const getPublicUserSessions = (handle: string) => request<Array<SessionDto & { author: FeedAuthor | null }>>(`/users/${handle}/sessions`);
export const getPublicUserPrograms = (handle: string) => request<Program[]>(`/users/${handle}/programs`);
export const getPublicUserRank = (handle: string) => request<{ level: number; badge: LevelBadge }>(`/users/${handle}/rank`);
export const followUser = (handle: string) =>
  request<{ status: "pending" | "accepted" }>(`/users/${handle}/follow`, { method: "POST" });
export const unfollowUser = (handle: string) => request<void>(`/users/${handle}/follow`, { method: "DELETE" });

export interface FollowRequest {
  id: string;
  createdAt: string;
  follower: { id: string; handle: string | null; name: string | null; pictureUrl: string | null };
  isFollowingBack: boolean;
}
export const getFollowRequests = (offset = 0, limit = 10) =>
  request<{ items: FollowRequest[]; hasMore: boolean }>(`/follows/requests?offset=${offset}&limit=${limit}`, { skipCache: true });
export const acceptFollowRequest = (id: string) => request<void>(`/follows/requests/${id}/accept`, { method: "POST" });
export const rejectFollowRequest = (id: string) => request<void>(`/follows/requests/${id}/reject`, { method: "POST" });
export const removeFollower = (followerId: string) => request<void>(`/follows/followers/${followerId}`, { method: "DELETE" });

export interface FollowerEntry {
  id: string;
  createdAt: string;
  follower: { id: string; handle: string | null; name: string | null; pictureUrl: string | null };
  isFollowingBack: boolean;
}
export const getFollowers = (offset = 0, limit = 10) =>
  request<{ items: FollowerEntry[]; hasMore: boolean }>(`/follows/followers?offset=${offset}&limit=${limit}`, { skipCache: true });

// ---- Trash ----
// Deleting a routine/workout/activity log soft-deletes it server-side instead
// of removing it outright — these list/restore it. See server's lib/trash.ts
// for the 30-day retention window and auto-purge.
export interface TrashedProgram {
  id: string;
  name: string;
  deletedAt: string;
  daysRemaining: number;
}
export interface TrashedSession {
  id: string;
  name: string | null;
  date: string;
  deletedAt: string;
  daysRemaining: number;
}
export interface TrashedActivityLog {
  id: string;
  activityName: string;
  date: string;
  deletedAt: string;
  daysRemaining: number;
}
export interface TrashData {
  programs: TrashedProgram[];
  sessions: TrashedSession[];
  activityLogs: TrashedActivityLog[];
}
export type TrashType = "programs" | "sessions" | "activity-logs";

export const getTrash = () => request<TrashData>("/trash");
export const restoreTrashItem = (type: TrashType, id: string) =>
  request<void>(`/trash/${type}/${id}/restore`, { method: "POST" });

// ---- Feed (self + accepted follows) ----
export interface FeedAuthor {
  id: string;
  handle: string | null;
  name: string | null;
  pictureUrl: string | null;
}
export interface FeedResponse {
  sessions: Array<SessionDto & { author: FeedAuthor | null }>;
  activityLogs: Array<ActivityLogDto & { author: FeedAuthor | null }>;
}
export const getFeed = () => request<FeedResponse>("/feed");

// ---- Social (likes/comments on a session or standalone activity log) ----
export type PostTarget = "session" | "activity";

export interface CommentAuthor {
  id: string;
  handle: string | null;
  name: string | null;
  pictureUrl: string | null;
}
export interface CommentDto {
  id: string;
  userId: string;
  text: string;
  createdAt: string;
  user: CommentAuthor;
  parentId: string | null;
  likeCount: number;
  likedByMe: boolean;
  // Only present on top-level comments — one level of nesting.
  replies?: CommentDto[];
}
export interface LikesResponse {
  count: number;
  likedByMe: boolean;
  likers: CommentAuthor[];
}

export const toggleLike = (target: PostTarget, id: string) =>
  request<{ liked: boolean; count: number }>("/social/like", { method: "POST", body: JSON.stringify({ target, id }) });

export const getLikes = (target: PostTarget, id: string) =>
  request<LikesResponse>(`/social/likes?target=${target}&id=${id}`);

export const getComments = (target: PostTarget, id: string) =>
  request<CommentDto[]>(`/social/comments?target=${target}&id=${id}`, { skipCache: true });

export const postComment = (target: PostTarget, id: string, text: string, parentId?: string) =>
  request<CommentDto>("/social/comments", { method: "POST", body: JSON.stringify({ target, id, text, parentId }) });

export const toggleCommentLike = (commentId: string) =>
  request<{ liked: boolean; count: number }>(`/social/comments/${commentId}/like`, { method: "POST" });

export const deleteComment = (commentId: string) => request<void>(`/social/comments/${commentId}`, { method: "DELETE" });

// ---- Notifications (likes/comments on your posts — separate from the
// follow-request/followers lists in follows.ts, which stay locally-seen) ----
export interface NotificationDto {
  id: string;
  type: "like" | "comment" | "commentReply" | "commentLike" | "powerSplitWeekCompleted" | "bodybuildingWeekCompleted" | "bodybuildingSplitUpdated" | "weekUpdated";
  actor: CommentAuthor;
  sessionId: string | null;
  activityLogId: string | null;
  commentText: string | null;
  // "powerSplitWeekCompleted"/"bodybuildingWeekCompleted"/"weekUpdated" —
  // which week, so the "Update their next week" button (coach side) and the
  // "your new week is ready" card (client side) can deep-link straight in.
  // powerSplitWeekNumber doubles as the week number for all three types.
  powerSplitBlockId: string | null;
  powerSplitWeekNumber: number | null;
  bodybuildingProgramId: string | null;
  read: boolean;
  // "powerSplitWeekCompleted"/"bodybuildingWeekCompleted" only — set once
  // the admin taps "Mark updated". Locked: no more action, kept as history.
  resolved: boolean;
  createdAt: string;
}
export const getNotifications = (section: "activity" | "coaching", offset = 0, limit = 10, actorId?: string) =>
  request<{ items: NotificationDto[]; hasMore: boolean }>(
    `/notifications?section=${section}&offset=${offset}&limit=${limit}${actorId ? `&actorId=${actorId}` : ""}`,
    { skipCache: true }
  );
// Distinct lifters with an open Coaching notification — drives the
// Coaching tab's user filter dropdown.
export const getCoachingActors = () => request<CommentAuthor[]>("/notifications/coaching-actors", { skipCache: true });
export const getUnreadNotificationCount = () => request<{ count: number }>("/notifications/unread-count");
export const markNotificationsRead = () => request<void>("/notifications/read", { method: "POST" });
export const deleteNotification = (id: string) => request<void>(`/notifications/${id}`, { method: "DELETE" });
// The admin's "I've prepped their next week" action on a Coaching
// notification — notifies the lifter their new week is ready and locks
// this one (resolved: true) as history instead of removing it.
export const resolveWeekNotification = (id: string) => request<NotificationDto>(`/notifications/${id}/resolve-week`, { method: "POST" });

// ---- Find friends ----
export interface UserSearchResult {
  id: string;
  handle: string;
  name: string | null;
  pictureUrl: string | null;
  visibility: "public" | "private";
  followStatus: "none" | "pending" | "accepted";
}
export const searchUsers = (search?: string, limit?: number) => {
  const q = new URLSearchParams();
  if (search) q.set("search", search);
  if (limit) q.set("limit", String(limit));
  const qs = q.toString();
  return request<UserSearchResult[]>(`/users${qs ? `?${qs}` : ""}`);
};

export interface FriendEntry {
  id: string;
  handle: string | null;
  name: string | null;
  pictureUrl: string | null;
  visibility: "public" | "private";
}
export const getFriends = () => request<FriendEntry[]>("/users/me/friends");
export const getBlockedUsers = () => request<FriendEntry[]>("/users/me/blocked");
export const blockUser = (handle: string) => request<{ blocked: true }>(`/users/${handle}/block`, { method: "POST" });
export const unblockUser = (handle: string) => request<void>(`/users/${handle}/block`, { method: "DELETE" });

// ---- Invites (admin only) ----
export interface InviteDto {
  id: string;
  code: string;
  note: string | null;
  expiresAt: string | null;
  usedAt: string | null;
  usedBy: { id: string; email: string; handle: string | null } | null;
}
export const getInvites = () => request<InviteDto[]>("/invites");
export const createInvite = (body: { note?: string; expiresInDays?: number }) =>
  request<InviteDto>("/invites", { method: "POST", body: JSON.stringify(body) });
export const deleteInvite = (id: string) => request<void>(`/invites/${id}`, { method: "DELETE" });

// ---- Admin user directory (admin only) ----
export interface AdminUserDto {
  id: string;
  email: string;
  handle: string | null;
  name: string | null;
  pictureUrl: string | null;
  visibility: "public" | "private";
  isAdmin: boolean;
  isPremium: boolean;
  premiumTrack: string | null;
  createdAt: string;
  hasPassword: boolean;
  bodybuildingProgram: { id: string; name: string } | null;
  workoutCount: number;
  followerCount: number;
  followingCount: number;
  lastWorkoutAt: string | null;
}
export const getAdminUsers = () => request<AdminUserDto[]>("/admin/users");
export const setUserAdmin = (id: string, isAdmin: boolean) =>
  request<{ id: string; isAdmin: boolean }>(`/admin/users/${id}/admin`, { method: "PATCH", body: JSON.stringify({ isAdmin }) });
export type PremiumTrack = "bodybuilding" | "powerlifting" | "both";
export const setUserPremium = (id: string, isPremium: boolean, track?: PremiumTrack) =>
  request<{ id: string; isPremium: boolean; premiumTrack: PremiumTrack | null }>(`/admin/users/${id}/premium`, {
    method: "PATCH",
    body: JSON.stringify({ isPremium, track }),
  });

// This user's own custom routines — the coaching "Create split" flow's
// "choose one of their existing splits" import source.
export interface AdminSplitDto {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  blockWeeks: number | null;
}
export const getAdminUserPrograms = (id: string) => request<AdminSplitDto[]>(`/admin/users/${id}/programs`);

export interface AdminTrashedSplitDto {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  deletedAt: string;
}
export const getAdminUserProgramsTrash = (id: string) => request<AdminTrashedSplitDto[]>(`/admin/users/${id}/programs/trash`);
export const restoreAdminUserProgram = (id: string, programId: string) =>
  request<void>(`/admin/users/${id}/programs/${programId}/restore`, { method: "POST" });

// Read-only session history for a client's coaching split — lets an admin
// view their bodybuilding weeks/sheet/health screens (via forUserId, same
// pages the client sees) without impersonating them.
export const getAdminUserSessions = (id: string, opts?: { programId?: string }) => {
  const q = opts?.programId ? `?programId=${encodeURIComponent(opts.programId)}` : "";
  return request<SessionDto[]>(`/admin/users/${id}/sessions${q}`);
};

// This client's own PRs (same shape as self-service getRepMaxes) — the
// coaching split builder's RPE display reads `oneRM` per exercise off this
// to estimate how hard a prescribed weight/reps will land for them.
export const getAdminUserRepMaxes = (id: string, exerciseIds: string[]) =>
  exerciseIds.length
    ? request<RepMaxRow[]>(`/admin/users/${id}/rep-maxes?exerciseIds=${exerciseIds.map(encodeURIComponent).join(",")}`)
    : Promise.resolve<RepMaxRow[]>([]);

// This client's own per-session exercise history (same shape as
// self-service getExerciseHistory) — ExerciseDetail reads this instead when
// opened with ?forUserId=... from the coaching split builder's "View in
// library" menu item, so the coach sees the client's history, not their own.
export const getAdminUserExerciseHistory = (id: string, exerciseId: string) =>
  request<ExerciseHistoryRow[]>(`/admin/users/${id}/exercise-history/${exerciseId}`);

export interface AdminUserDetailDto {
  id: string;
  email: string;
  handle: string | null;
  name: string | null;
  pictureUrl: string | null;
  bio: string | null;
  age: number | null;
  sex: string | null;
  birthday: string | null;
  heightCm: number | null;
  visibility: "public" | "private";
  isAdmin: boolean;
  isPremium: boolean;
  premiumTrack: PremiumTrack | null;
  experienceLevel: "beginner" | "intermediate" | "advanced";
  createdAt: string;
  hasPassword: boolean;
  unit: string;
  language: string;
  timezone: string | null;
  workoutCount: number;
  followerCount: number;
  followingCount: number;
  bodyMetricCount: number;
  invitesCreatedCount: number;
  invitedBy: { id: string; email: string; handle: string | null; name: string | null } | null;
  recentSessions: Array<{
    id: string;
    date: string;
    finishedAt: string | null;
    name: string | null;
    entryCount: number;
    // "Powerlifting Split", the Bodybuilding program's name, or null for a
    // plain/freeform workout not tied to any structured split.
    splitLabel: string | null;
  }>;
  bodybuildingProgram: { id: string; name: string; createdAt: string } | null;
}
export const getAdminUser = (id: string) => request<AdminUserDetailDto>(`/admin/users/${id}`);
export interface AdminPowerSplitBlockDto {
  id: string;
  blockNumber: number;
  maxes: PsBlockSummary["maxes"];
  startedAt: string;
}
export const getAdminUserPowerSplitBlock = (id: string) => request<AdminPowerSplitBlockDto | null>(`/admin/users/${id}/power-split-block`);

// Assigns (programId: string) or clears (programId: null) a user's active
// Bodybuilding coaching split — see routes/admin.ts for the "replace, don't
// stack" semantics.
export const setUserBodybuildingProgram = (id: string, programId: string | null) =>
  request<{ id: string; bodybuildingProgram: { id: string; name: string; createdAt: string } | null }>(
    `/admin/users/${id}/bodybuilding-program`,
    { method: "POST", body: JSON.stringify({ programId }) }
  );

export interface AdminEditableFields {
  name?: string | null;
  handle?: string;
  bio?: string | null;
  visibility?: "public" | "private";
  age?: number | null;
  sex?: string | null;
  birthday?: string | null;
}
export const updateAdminUser = (id: string, fields: AdminEditableFields) =>
  request<{ id: string; name: string | null; handle: string | null; bio: string | null; visibility: "public" | "private"; age: number | null; sex: string | null; birthday: string | null }>(
    `/admin/users/${id}`,
    { method: "PATCH", body: JSON.stringify(fields) }
  );

export interface AdminAuditLogDto {
  id: string;
  field: string;
  oldValue: string | null;
  newValue: string | null;
  createdAt: string;
  admin: { id: string; handle: string | null; name: string | null; email: string };
}
export const getAdminAuditLog = (id: string) => request<AdminAuditLogDto[]>(`/admin/users/${id}/audit`);

// The admin-assisted "password reset" — there's no email-sending service
// configured for a self-service forgot-password flow, so this is the real
// available option when someone's locked out.
export const resetUserPassword = (id: string, newPassword: string) =>
  request<{ ok: true }>(`/admin/users/${id}/reset-password`, { method: "POST", body: JSON.stringify({ newPassword }) });

// "View as this user" — swaps the admin's session for the target user's so
// the app can be checked from their point of view (e.g. a newly-assigned
// split). Pairs with returnToAdmin() above to restore the admin session.
export const impersonateUser = (id: string) =>
  request<{ authenticated: boolean; user: AuthUser }>(`/admin/users/${id}/impersonate`, { method: "POST" });

// Proposed groups of likely-duplicate library exercises, for an admin to
// browse before deciding what (if anything) to hide or delete — purely
// advisory, computed fresh server-side each call.
export interface ExerciseDuplicateDto {
  id: string;
  name: string;
  category: string;
  equipment: string | null;
  imageUrl: string | null;
  thumbPath: string | null;
  demoImageUrl: string | null;
  usageCount: number;
}
export interface ExerciseDuplicateClusterDto {
  exercises: ExerciseDuplicateDto[];
}
export const getExerciseDuplicates = () => request<ExerciseDuplicateClusterDto[]>("/admin/exercise-duplicates");

export interface MarkedExerciseDto {
  id: string;
  name: string;
  category: string;
  equipment: string | null;
  imageUrl: string | null;
  thumbPath: string | null;
  demoImageUrl: string | null;
  isCustom: boolean;
  usageCount: number;
}
export const getMarkedExercises = () => request<MarkedExerciseDto[]>("/admin/marked-exercises");
export const deleteUnusedMarkedExercises = () =>
  request<{ deleted: Array<{ id: string; name: string }>; keptInUse: Array<{ id: string; name: string; usageCount: number }> }>(
    "/admin/marked-exercises/delete-unused",
    { method: "POST" }
  );

// Global admin-edit feed (every account, not just one) — backs the
// dashboard's Audit Log card.
export interface AdminAuditEntryDto {
  id: string;
  field: string;
  oldValue: string | null;
  newValue: string | null;
  createdAt: string;
  admin: { id: string; handle: string | null; name: string | null; email: string };
  target: { id: string; handle: string | null; name: string | null; email: string };
}
export const getAdminAuditFeed = () => request<AdminAuditEntryDto[]>("/admin/audit");

// ---- 4-Day Powerlifting Split ----
// Types mirror packages/shared/src/powerSplit/types.ts — not re-imported from
// there because the server's toClientBlock() response shape (plain JSON,
// dates as strings) differs slightly from the engine's in-memory Block type.
export type PsLiftId = "squat" | "bench" | "deadlift" | "ohp";
export type PsDayId = 1 | 2 | 3 | 4;
export type PsLineId =
  | "d1_squat_work"
  | "d1_bench_work"
  | "d1_incline_bench"
  | "d2_paused_bench"
  | "d2_deadlift_work"
  | "d3_squat_top"
  | "d3_bench_top"
  | "d3_ohp"
  | "d4_deadlift_top"
  | "d4_close_grip_bench";
export type PsSetGroupKey = "work" | "top" | "backoff" | "ramp1" | "ramp2" | "single";

export interface PsPlateSettings {
  unit: "kg" | "lb";
  barWeightHalf: number;
  smallestPlateHalf: number;
  dumbbellStepHalf: number;
  cableStepHalf: number;
}
export interface PsMaxes {
  benchHalf: number;
  squatHalf: number;
  deadliftHalf: number;
  ohpHalf: number;
}
export interface PsBumpSetting {
  minHalf: number;
  maxHalf: number;
}
export interface PsBumpSettings {
  bench: PsBumpSetting;
  squat: PsBumpSetting;
  deadlift: PsBumpSetting;
  ohp: PsBumpSetting;
}
export interface PsSetGroup {
  key: PsSetGroupKey;
  sets: number;
  reps: number;
  repRangeMax?: number;
  weightHalf: number;
  targetPercent: number | null;
  actualPercent: number | null;
  prescribedRir: number | null;
  estimatedRir: number | null;
  isAmrap?: boolean;
  isWarmup?: boolean;
  isDropset?: boolean;
  calcChain: string;
  flatNote?: string;
  staggeredNote?: string;
  overrideApplied?: boolean;
}
export interface PsExerciseBlock {
  exerciseName: string;
  note?: string;
  dayId: PsDayId;
  lineId: PsLineId | null;
  isMainLift: boolean;
  liftId: PsLiftId | null;
  groups: PsSetGroup[];
  // Explicit display-role override for a hand-added/recategorized row — see
  // lib/powerSplitDisplay.ts's roleForExercise.
  displayRole?: "Main" | "Accessory" | "Bodybuilding";
}
export type PsWeekType = "wave" | "extension" | "deload";
export interface PsWeek {
  weekNumber: number;
  type: PsWeekType;
  locked: boolean;
  days: Record<PsDayId, PsExerciseBlock[]>;
}
export interface PsOverride {
  id: string;
  exerciseName: string;
  lineId: PsLineId | null;
  setGroup: PsSetGroupKey | "all groups";
  fromWeek: number;
  deltaHalf: number;
  repsDelta?: number;
  scope: "week" | "week-and-following" | "whole-block";
  includeDeload?: boolean;
  createdAt: string;
}
// The lifter's own saved warm-up-set-count habit for one exercise (main
// lift or accessory), learned from a live workout — reviewed and confirmed
// in the Finish-workout screen, see ActiveSession.tsx.
export interface PsWarmupPref {
  id: string;
  exerciseName: string;
  sets: number;
  // A fixed warm-up weight that stays the same every week instead of
  // scaling off that week's working weight — accessories only, see
  // WarmupPref in packages/shared for why a main lift ignores this.
  fixedWeightHalf?: number | null;
  fromWeek: number;
  createdAt: string;
}
// The lifter's own saved exercise order for one day, learned from a live
// workout — same review flow as PsWarmupPref above.
export interface PsExerciseOrderPref {
  id: string;
  dayId: PsDayId;
  order: string[];
  fromWeek: number;
  createdAt: string;
}
// Carries forward from fromWeek onward (every later week, including future
// extension weeks) — unlike weekOverrides, which never propagates past the
// one week it targets. See the shared ExerciseAddition type's comment.
export interface PsExerciseAddition {
  id: string;
  dayId: PsDayId;
  exercise: PsExerciseBlock;
  fromWeek: number;
  createdAt: string;
  insertAfter?: string | null;
}
export interface PsExerciseRemoval {
  id: string;
  dayId: PsDayId;
  exerciseName: string;
  fromWeek: number;
  createdAt: string;
}
export interface PsBlock {
  id: string;
  blockNumber: number;
  schemaVersion: number;
  ruleSetVersion: number;
  plates: PsPlateSettings;
  maxes: PsMaxes;
  bumps: PsBumpSettings;
  extensionWeeksTaken: number;
  overrides: PsOverride[];
  warmupPrefs: PsWarmupPref[];
  exerciseOrderPrefs: PsExerciseOrderPref[];
  lockedWeekNumbers: number[];
  // Hand-edited (week, day) snapshots — keyed by `${weekNumber}-${dayId}`.
  // Presence of a key is what drives the day view's "Reset to generated"
  // action; see PowerSplitBlock.tsx.
  weekOverrides: Record<string, PsExerciseBlock[]>;
  exerciseAdditions: PsExerciseAddition[];
  exerciseRemovals: PsExerciseRemoval[];
  version: number;
  startedAt: string;
  closedAt: string | null;
  weeks: PsWeek[];
}
export interface PsBlockSummary {
  id: string;
  blockNumber: number;
  maxes: PsMaxes;
  extensionWeeksTaken: number;
  startedAt: string;
  closedAt: string | null;
}
export interface PsLiftSummary {
  lift: PsLiftId;
  decision: "clean" | "grind" | "missed";
  oldMaxHalf: number;
  newMaxHalf: number;
  e1rmHalf: number | null;
  warning?: boolean;
}
export interface PsHistoryEntry {
  id: string;
  blockId: string;
  blockNumber: number;
  liftSummaries: PsLiftSummary[];
}

export const listPowerSplitBlocks = (forUserId?: string) => request<PsBlockSummary[]>(`/power-split/blocks${forUserId ? `?forUserId=${forUserId}` : ""}`);
export const getPowerSplitBlock = (id: string, forUserId?: string) => request<PsBlock>(`/power-split/blocks/${id}${forUserId ? `?forUserId=${forUserId}` : ""}`);
export const deletePowerSplitBlock = (id: string, forUserId?: string) =>
  request<void>(`/power-split/blocks/${id}${forUserId ? `?forUserId=${forUserId}` : ""}`, { method: "DELETE" });
export const createPowerSplitBlock = (
  body: {
    plates: { unit: "kg" | "lb"; barKg: number; smallestPlateKg: number; dumbbellStepKg: number; cableStepKg: number };
    maxesKg: { bench: number; squat: number; deadlift: number; ohp: number };
    bumps?: PsBumpSettings;
    // Seeds the new block with starting overrides — e.g. the accessory/
    // bodybuilding "too easy/too hard" feedback collected when closing the
    // previous block (see CloseSheet in PowerSplitBlock.tsx).
    overrides?: PsOverride[];
    // Seeds the new block with the previous block's learned warm-up-set
    // counts (same reasoning as `overrides` above).
    warmupPrefs?: PsWarmupPref[];
    // Seeds the new block with the previous block's learned exercise
    // order per day (same reasoning as `warmupPrefs` above).
    exerciseOrderPrefs?: PsExerciseOrderPref[];
  },
  forUserId?: string
) => request<PsBlock>(`/power-split/blocks${forUserId ? `?forUserId=${forUserId}` : ""}`, { method: "POST", body: JSON.stringify(body) });
export const addPowerSplitWeek = (id: string, expectedVersion?: number) =>
  request<PsBlock>(`/power-split/blocks/${id}/add-week`, { method: "POST", body: JSON.stringify({ expectedVersion }) });
export const removePowerSplitWeek = (id: string) =>
  request<PsBlock>(`/power-split/blocks/${id}/remove-week`, { method: "POST" });
export const editPowerSplitSet = (
  id: string,
  body: {
    exerciseName: string;
    lineId: PsLineId | null;
    setGroup: PsSetGroupKey | "all groups";
    fromWeek: number;
    currentWeightHalf: number;
    editedWeightHalf: number;
    // Reps/seconds edit for bodyweight accessories — see powerSplit.ts route
    // comment. Omit both for a plain weight edit.
    currentReps?: number;
    editedReps?: number;
    scope: "week" | "week-and-following" | "whole-block";
    includeDeload?: boolean;
  }
) => request<PsBlock>(`/power-split/blocks/${id}/edit`, { method: "POST", body: JSON.stringify(body) });
export const setPowerSplitWarmupPref = (
  id: string,
  body: { exerciseName: string; sets: number; fromWeek: number; fixedWeightHalf?: number | null },
  forUserId?: string
) => request<PsBlock>(`/power-split/blocks/${id}/warmup-prefs${forUserId ? `?forUserId=${forUserId}` : ""}`, { method: "POST", body: JSON.stringify(body) });
export const setPowerSplitExerciseOrder = (
  id: string,
  body: { dayId: PsDayId; order: string[]; fromWeek: number },
  forUserId?: string
) => request<PsBlock>(`/power-split/blocks/${id}/exercise-order${forUserId ? `?forUserId=${forUserId}` : ""}`, { method: "POST", body: JSON.stringify(body) });
// Hand-fixes one day's exercises for exactly one week — never propagates to
// any other week or day (no `scope`, unlike editPowerSplitSet above).
export const setPowerSplitWeekOverride = (id: string, body: { weekNumber: number; dayId: PsDayId; exercises: PsExerciseBlock[] }) =>
  request<PsBlock>(`/power-split/blocks/${id}/week-override`, { method: "POST", body: JSON.stringify(body) });
export const resetPowerSplitWeekOverride = (id: string, weekNumber: number) =>
  request<PsBlock>(`/power-split/blocks/${id}/week-override/${weekNumber}`, { method: "DELETE" });
// A hand-added exercise that keeps existing from fromWeek onward (every
// later week, including future extension weeks) — unlike
// setPowerSplitWeekOverride above, which never propagates.
export const addPowerSplitExerciseAddition = (
  id: string,
  body: { dayId: PsDayId; fromWeek: number; exercise: PsExerciseBlock; insertAfter?: string | null }
) => request<PsBlock>(`/power-split/blocks/${id}/exercise-addition`, { method: "POST", body: JSON.stringify(body) });
export const addPowerSplitExerciseRemoval = (id: string, body: { dayId: PsDayId; fromWeek: number; exerciseName: string }) =>
  request<PsBlock>(`/power-split/blocks/${id}/exercise-removal`, { method: "POST", body: JSON.stringify(body) });
export const changePowerSplitPlates = (id: string, smallestPlateKg: number) =>
  request<PsBlock & { snappedOverrides: string[] }>(`/power-split/blocks/${id}/plate-change`, {
    method: "POST",
    body: JSON.stringify({ smallestPlateKg }),
  });
export const closePowerSplitBlock = (id: string, liftSummaries: PsLiftSummary[]) =>
  request<PsBlock>(`/power-split/blocks/${id}/close`, { method: "POST", body: JSON.stringify({ liftSummaries }) });
export const getPowerSplitHistory = (forUserId?: string) => request<PsHistoryEntry[]>(`/power-split/history${forUserId ? `?forUserId=${forUserId}` : ""}`);
export const undoPowerSplit = (id: string, forUserId?: string) =>
  request<PsBlock>(`/power-split/blocks/${id}/undo${forUserId ? `?forUserId=${forUserId}` : ""}`, { method: "POST" });
export const deactivatePowerSplitBlock = (userId: string, blockId: string) =>
  request<{ id: string; closedAt: string }>(`/admin/users/${userId}/power-split-block/${blockId}/deactivate`, { method: "POST" });
export const redoPowerSplit = (id: string) => request<PsBlock>(`/power-split/blocks/${id}/redo`, { method: "POST" });

// ---------- Web Push (rest-end alert, see lib/pushNotifications.ts) ----------
export const getVapidPublicKey = () => request<{ publicKey: string | null }>("/push/vapid-public-key");
export const subscribePush = (sub: { endpoint: string; keys: { p256dh: string; auth: string } }) =>
  request<void>("/push/subscribe", { method: "POST", body: JSON.stringify(sub) });
export const scheduleRestEndPush = (key: string, delaySeconds: number, exerciseName: string | null) =>
  request<void>("/push/schedule-rest-end", { method: "POST", body: JSON.stringify({ key, delaySeconds, exerciseName }) });
export const cancelRestEndPush = (key: string) => request<void>("/push/cancel-rest-end", { method: "POST", body: JSON.stringify({ key }) });

// ---------- Tips library ----------
export interface TipCategorySummary {
  id: string;
  name: string;
  icon: string;
  color: string;
  order: number;
  tipCount: number;
}
export interface TipCategoryDetail {
  id: string;
  name: string;
  icon: string;
  color: string;
  tips: { id: string; title: string; isFavorite: boolean }[];
}
export interface TipCategoryRef {
  id: string;
  name: string;
  icon: string;
  color: string;
}
export interface TipDetail {
  id: string;
  title: string;
  body: string;
  source: string;
  sourceUrl: string | null;
  isFavorite?: boolean; // absent on /tips/daily, which isn't tied to one user's favorite state
  category: TipCategoryRef;
}

export const getTipCategories = () => request<TipCategorySummary[]>("/tips/categories");
export const getTipCategory = (id: string) => request<TipCategoryDetail>(`/tips/categories/${id}`);
export const getDailyTip = () => request<TipDetail | null>("/tips/daily");
export const getTip = (id: string) => request<TipDetail>(`/tips/${id}`);
export const favoriteTip = (id: string) => request<void>(`/tips/${id}/favorite`, { method: "POST" });
export const unfavoriteTip = (id: string) => request<void>(`/tips/${id}/favorite`, { method: "DELETE" });

export const createTipCategory = (body: { name: string; icon: string; color: string; order?: number }) =>
  request<TipCategorySummary>("/tips/categories", { method: "POST", body: JSON.stringify(body) });
export const updateTipCategory = (id: string, body: { name?: string; icon?: string; color?: string; order?: number }) =>
  request<TipCategorySummary>(`/tips/categories/${id}`, { method: "PATCH", body: JSON.stringify(body) });
export const deleteTipCategory = (id: string) => request<void>(`/tips/categories/${id}`, { method: "DELETE" });

export const createTip = (body: { categoryId: string; title: string; body: string; source: string; sourceUrl?: string | null; order?: number }) =>
  request<TipDetail>("/tips", { method: "POST", body: JSON.stringify(body) });
export const updateTip = (
  id: string,
  body: { categoryId?: string; title?: string; body?: string; source?: string; sourceUrl?: string | null; order?: number }
) => request<TipDetail>(`/tips/${id}`, { method: "PATCH", body: JSON.stringify(body) });
export const deleteTip = (id: string) => request<void>(`/tips/${id}`, { method: "DELETE" });
