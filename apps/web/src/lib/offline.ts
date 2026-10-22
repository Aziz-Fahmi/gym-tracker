// Offline support: a localStorage-backed cache of GET responses (so the app
// still renders with last-seen data when there's no signal), plus a queue of
// mutations made while offline that gets replayed in order once back online.
//
// Writes use client-generated ids (crypto.randomUUID()) instead of waiting
// for the server to assign one. That's what makes queuing work at all: a
// workout started offline needs its session id immediately so the next call
// (add an entry, log a set) can reference it, long before that create has
// synced. The server accepts a client-supplied id and upserts on it (see
// sessions.ts), so replaying the same create twice — e.g. a retry after a
// flaky connection — is harmless.
import type { Exercise } from "@gym-tracker/shared";
import type { SessionDto, ActivityDto, ActivityLogDto } from "../api";

const CACHE_PREFIX = "gt-cache:";
const EXERCISE_CACHE_KEY = "gt-cache-exercises-by-id";
const ACTIVITY_CACHE_KEY = "gt-cache-activities-by-id";
const SESSION_INDEX_KEY = "gt-cache-session-index";
const QUEUE_KEY = "gt-offline-queue";

export interface QueuedOp {
  id: string;
  path: string;
  method: string;
  body: unknown;
  createdAt: number;
}

function readJson<T>(key: string): T | undefined {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Quota already full — most likely from the bulky `/sessions` cache
    // written before media was stripped out of it (see stripMediaForCache).
    // Drop that one specifically and retry once rather than giving up
    // silently forever, so a phone that's already in this state recovers on
    // its own the next time anything tries to cache a response.
    try {
      localStorage.removeItem(CACHE_PREFIX + "/sessions");
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Still full — offline support degrades gracefully to "no cache".
    }
  }
}

// A session's `mediaUrl` is a raw base64 data URL (photos/short videos sent
// straight from the client, see api.ts's saveMedia) — anywhere from a few
// hundred KB to a few MB each. Caching that for every session, every time
// `/sessions` or `/sessions/:id` is fetched, is what actually blows through
// localStorage's ~5-10MB-per-origin quota on phones ("Failed to execute
// 'setItem' ... exceeded the quota"), not the rest of the cached data put
// together. Offline viewing doesn't need the photo/video replayed, just the
// workout data, so it's dropped before anything touches localStorage.
function stripMediaForCache(session: SessionDto): SessionDto {
  return session.mediaUrl ? { ...session, mediaUrl: null, mediaType: null } : session;
}

// ---- Generic GET response cache ----
export function getCachedResponse<T>(path: string): T | undefined {
  return readJson<T>(CACHE_PREFIX + path);
}

// Drops a cached GET response outright rather than patching it — used when a
// write invalidates a cache entry whose shape isn't worth reconstructing
// locally (e.g. saving a new profile picture means every session/activity
// author embedded in the cached /feed response is now stale). The next GET
// does a real fetch, or if that also fails while offline, just gets nothing
// instead of silently serving the pre-change data.
export function clearCachedResponse(path: string) {
  try {
    localStorage.removeItem(CACHE_PREFIX + path);
  } catch {
    // ignore
  }
}

// The exercise library (~1,300 rows, each with per-language instructions) is
// fetched from many pages (WorkoutHub, Profile, MuscleRecovery, PowerSplit,
// PRTable...) — re-serializing and re-writing the whole thing to localStorage
// on every single one of those mounts, every navigation, was real, repeated
// main-thread work for identical data. Skip the rewrite once this tab has
// already cached this exact count this session; a mid-session edit to an
// *existing* exercise's content (length unchanged) won't refresh the cache
// until reload, which is an acceptable tradeoff for not blocking every page
// visit on a multi-hundred-KB JSON stringify that almost always produces the
// same bytes.
let lastCachedExerciseCount = -1;

export function setCachedResponse(path: string, data: unknown) {
  if (/^\/exercises(\?.*)?$/.test(path) && Array.isArray(data) && data.length === lastCachedExerciseCount) {
    return;
  }
  if (path === "/sessions" && Array.isArray(data)) {
    writeJson(CACHE_PREFIX + path, (data as SessionDto[]).map(stripMediaForCache));
  } else if (/^\/sessions\/[^/]+$/.test(path)) {
    writeJson(CACHE_PREFIX + path, stripMediaForCache(data as SessionDto));
  } else {
    writeJson(CACHE_PREFIX + path, data);
  }
  if (path === "/sessions" && Array.isArray(data)) indexSessions(data as SessionDto[]);
  else if (/^\/sessions\/[^/]+$/.test(path)) indexSessions([data as SessionDto]);
  else if (/^\/exercises(\?.*)?$/.test(path) && Array.isArray(data)) cacheExercises(data as Exercise[]);
  else if (/^\/activities(\?.*)?$/.test(path) && Array.isArray(data)) cacheActivities(data as ActivityDto[]);
  else if (path === "/activity-logs" && Array.isArray(data)) cacheActivities((data as ActivityLogDto[]).map((l) => l.activity));
  else if (/^\/activity-logs\/[^/]+$/.test(path)) cacheActivities([(data as ActivityLogDto).activity]);
}

// ---- Exercise-by-id lookup (needed to synthesize EntryDto.exercise offline) ----
function cacheExercises(exercises: Exercise[]) {
  lastCachedExerciseCount = exercises.length;
  const map: Record<string, Exercise> = {};
  for (const ex of exercises) map[ex.id] = ex;
  writeJson(EXERCISE_CACHE_KEY, map);
}

export function getCachedExercise(id: string): Exercise | undefined {
  const map = readJson<Record<string, Exercise>>(EXERCISE_CACHE_KEY) ?? {};
  return map[id];
}

// ---- Activity-by-id lookup (needed to synthesize ActivityLogDto.activity offline) ----
function cacheActivities(activities: ActivityDto[]) {
  const map = readJson<Record<string, ActivityDto>>(ACTIVITY_CACHE_KEY) ?? {};
  for (const a of activities) map[a.id] = a;
  writeJson(ACTIVITY_CACHE_KEY, map);
}

export function getCachedActivity(id: string): ActivityDto | undefined {
  const map = readJson<Record<string, ActivityDto>>(ACTIVITY_CACHE_KEY) ?? {};
  return map[id];
}

// Applies an optimistic change directly to the cached /activity-logs/:id
// entry, mirroring patchCachedSession below.
export function patchCachedActivityLog(id: string, patch: (log: ActivityLogDto) => ActivityLogDto) {
  const path = `/activity-logs/${id}`;
  const current = getCachedResponse<ActivityLogDto>(path);
  if (!current) return;
  setCachedResponse(path, patch(current));
}

// ---- Session index: entryId -> sessionId, setId -> {sessionId, entryId} ----
// so a mutation that only knows an entryId/setId (addSet, patchSet, ...) can
// find and optimistically patch the right cached /sessions/:id entry.
interface SessionIndex {
  entryToSession: Record<string, string>;
  setToEntry: Record<string, string>;
}

function loadIndex(): SessionIndex {
  return readJson<SessionIndex>(SESSION_INDEX_KEY) ?? { entryToSession: {}, setToEntry: {} };
}

function indexSessions(sessions: SessionDto[]) {
  const idx = loadIndex();
  for (const s of sessions) {
    cacheExercises(s.entries.map((e) => e.exercise));
    for (const e of s.entries) {
      idx.entryToSession[e.id] = s.id;
      for (const set of e.sets) idx.setToEntry[set.id] = e.id;
    }
  }
  writeJson(SESSION_INDEX_KEY, idx);
}

export function findSessionIdForEntry(entryId: string): string | undefined {
  return loadIndex().entryToSession[entryId];
}

export function findSessionIdForSet(setId: string): { sessionId: string; entryId: string } | undefined {
  const idx = loadIndex();
  const entryId = idx.setToEntry[setId];
  if (!entryId) return undefined;
  const sessionId = idx.entryToSession[entryId];
  if (!sessionId) return undefined;
  return { sessionId, entryId };
}

function rememberEntry(entryId: string, sessionId: string) {
  const idx = loadIndex();
  idx.entryToSession[entryId] = sessionId;
  writeJson(SESSION_INDEX_KEY, idx);
}

function rememberSet(setId: string, entryId: string) {
  const idx = loadIndex();
  idx.setToEntry[setId] = entryId;
  writeJson(SESSION_INDEX_KEY, idx);
}

// Applies an optimistic change directly to the cached /sessions/:id entry so
// that a GET immediately after a queued offline write (the app's usual
// "mutate, then reload" pattern) sees the change instead of stale data.
export function patchCachedSession(sessionId: string, patch: (session: SessionDto) => SessionDto) {
  const path = `/sessions/${sessionId}`;
  const current = getCachedResponse<SessionDto>(path);
  if (!current) return;
  setCachedResponse(path, patch(current));
}

export function rememberNewEntry(sessionId: string, entryId: string) {
  rememberEntry(entryId, sessionId);
}

export function rememberNewSet(entryId: string, setId: string) {
  rememberSet(setId, entryId);
}

// ---- Mutation queue ----
type Listener = () => void;
const listeners = new Set<Listener>();

function notify() {
  listeners.forEach((l) => l());
}

export function onQueueChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function loadQueue(): QueuedOp[] {
  return readJson<QueuedOp[]>(QUEUE_KEY) ?? [];
}

function saveQueue(queue: QueuedOp[]) {
  writeJson(QUEUE_KEY, queue);
  notify();
}

export function getQueueLength(): number {
  return loadQueue().length;
}

export function queueMutation(op: { path: string; method: string; body: unknown }): void {
  const queue = loadQueue();
  queue.push({ id: crypto.randomUUID(), ...op, createdAt: Date.now() });
  saveQueue(queue);
}

let flushing = false;

// Replays queued writes in the order they were made. Stops at the first one
// that still can't reach the network (keeping it and everything after it
// queued for the next attempt) so a session that comes back online mid-sync
// doesn't replay a workout's sets out of order.
export async function flushQueue(): Promise<{ synced: number; failed: number }> {
  if (flushing) return { synced: 0, failed: 0 };
  flushing = true;
  let synced = 0;
  let failed = 0;
  try {
    let queue = loadQueue();
    while (queue.length > 0) {
      const op = queue[0];
      try {
        const res = await fetch(`/api${op.path}`, {
          method: op.method,
          headers: { "Content-Type": "application/json" },
          body: op.body !== undefined ? JSON.stringify(op.body) : undefined,
        });
        if (!res.ok && res.status < 500) {
          // A definitive rejection (bad request, 404 on something since
          // deleted, etc.) — retrying it verbatim will never succeed, so drop
          // it and move on rather than blocking everything behind it forever.
          failed++;
        } else if (!res.ok) {
          break; // server-side hiccup — leave it queued, try again later
        } else {
          synced++;
        }
        queue = queue.slice(1);
        saveQueue(queue);
      } catch {
        break; // still offline — stop here, keep the rest queued
      }
    }
  } finally {
    flushing = false;
  }
  return { synced, failed };
}

if (typeof window !== "undefined") {
  window.addEventListener("online", () => void flushQueue());
  // Belt-and-suspenders: `online` doesn't fire on Tailscale/VPN drops that
  // leave the OS network interface up but the actual backend unreachable —
  // poll occasionally whenever there's something waiting to go out.
  setInterval(() => {
    if (getQueueLength() > 0) void flushQueue();
  }, 20000);
}
