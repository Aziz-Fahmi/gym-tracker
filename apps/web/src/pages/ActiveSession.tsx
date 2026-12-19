import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import type { Exercise, ProgramType, RirStatus } from "@gym-tracker/shared";
import { halfToKg, kgToHalf, rirStatus } from "@gym-tracker/shared";
import { round1 } from "../lib/powerSplitDisplay";
import { isDevInstance } from "../lib/devInstance";
import { ArrowCounterClockwise, ArrowElbowDownRight, ArrowsClockwise, Bicycle, Camera, CaretLeft, CaretRight, Check, CheckCircle, Circle, DotsSixVertical, Fire, GearSix, Link, MagnifyingGlass, Minus, Pause, PencilSimple, Play, Plus, Clock, Sparkle, Star, Timer, Trash, TrendUp, Trophy, Warning, Wind, X } from "@phosphor-icons/react";
import {
  ActivityDto,
  ActivityLogDto,
  addEntriesBulk,
  addEntry,
  addSet,
  deleteActivityLog,
  deleteEntry,
  deleteSession,
  deleteSet,
  editPowerSplitSet,
  EntryDto,
  getActivities,
  getExerciseRestDefaults,
  getExercises,
  getLastBestSet,
  getLastTimedSet,
  getPowerSplitBlock,
  getProgram,
  getResolvedDay,
  getSession,
  getUser,
  listPowerSplitBlocks,
  patchEntry,
  patchSession,
  patchSet,
  PsBlock,
  PsDayId,
  PsLineId,
  PsWarmupPref,
  reorderSets,
  setPowerSplitExerciseOrder,
  setPowerSplitWarmupPref,
  ResolvedDay,
  SessionDto,
  SessionMediaItem,
  setExerciseRestDefault,
  SetLogDto,
  setDaySupersetGroups,
  startActivityLog,
  updateActivityLog,
} from "../api";
import {
  applySessionChangesToDay,
  DayChanges,
  dayHasAnyChanges,
  getDayChanges,
  isPowerSplitBlockWorkout,
  parsePowerSplitSessionName,
  workoutHierarchyLines,
} from "../lib/workoutActions";
import { CommentsSheet, SocialBar } from "../components/SocialActions";
import { ActivityDurationPicker, formatHoursMinutes } from "../components/ActivityDurationPicker";
import { getActivityIcon } from "../lib/activityIcons";
import { ImageCropper } from "../components/ImageCropper";
import { BackButton } from "../components/BackButton";
import { safeSetItem } from "../lib/safeStorage";
import { useConfirm } from "../components/ConfirmDialog";
import { MediaViewer } from "../components/MediaViewer";
import { RestDurationPicker } from "../components/RestDurationPicker";
import { DEFAULT_WORKOUT_SETTINGS, WorkoutSettings, WorkoutSettingsSheet } from "../components/WorkoutSettingsSheet";
import { EntityImage } from "../components/EntityImage";
import { SetRow } from "../components/SetRow";
import { SetType, SetTypeSheet } from "../components/SetTypeSheet";
import { SwipeToDelete } from "../components/SwipeToDelete";
import { PRCelebration } from "../components/PRCelebration";
import { XpGainCard, LevelUpBurst } from "../components/XpGain";
import { DropdownMenu } from "../components/DropdownMenu";
import { DISTANCE_MAX_LENGTH, isAtCharLimit, isInvalidNumberKey, NAME_MAX_LENGTH, NOTES_MAX_LENGTH, useCharLimitWarning } from "../lib/inputLimits";
import { InlineFieldWarning, Toast } from "../components/Toast";
import { SingleDatePickerModal } from "../components/SingleDatePickerModal";
import { getWorkoutName } from "../lib/workoutActions";
import { useActiveWorkoutBar } from "../lib/useActiveWorkoutBar";
import { saveReturnScroll, consumeReturnScroll } from "../lib/returnScroll";
import { hapticSetComplete, hapticFinishWorkout, hapticPR } from "../lib/haptics";
import { playSetCompleteSound, playRestEndSound } from "../lib/sound";
import { ensurePushSubscribed, scheduleRestEndPush, cancelRestEndPush } from "../lib/pushNotifications";
import { DistanceUnit, formatCompactWeight, lbsToKg, toDisplayDistance, toDisplayWeight, toStoredDistance, useUserUnits, WeightUnit } from "../lib/units";
import {
  clearWorkoutNotification,
  onWorkoutNotificationAction,
  requestNotificationPermission,
  showWorkoutNotification,
  showRestEndNotification,
  showInactivityReminderNotification,
} from "../lib/workoutNotification";

function measureTextarea(el: HTMLTextAreaElement) {
  el.style.height = "auto";
  el.style.height = `${el.scrollHeight}px`;
}

// Notes fields auto-grow to fit their content instead of offering a manual
// resize handle — call on mount (as a ref callback) and on every keystroke
// (onInput) so the height always matches what's actually typed.
export function resizeTextarea(el: HTMLTextAreaElement | null) {
  if (!el) return;
  measureTextarea(el);
  // The ref callback fires the instant this textarea mounts, which can be
  // mid-animation (an exercise card expanding, a swipe transition settling)
  // — scrollHeight measured while the box's real layout hasn't landed yet
  // under-counts pre-filled notes, clipping them until something else
  // forces a remount (e.g. swiping the card away and back). Same fix as the
  // scroll-restore race elsewhere in this file: a single measurement isn't
  // enough, so retry over ~400ms to catch layout settling late, same window
  // used for the custom "Saira" webfont (narrower fallback-font metrics
  // under-measure the same way on a cold load). Cheap no-ops once things
  // have already settled, which is every other call (every keystroke).
  // Not cleaned up on unmount — these are short (<=400ms) one-shot timers
  // guarded by isConnected, and a callback ref's return value isn't wired up
  // as a cleanup function until React 19 (this app is on 18).
  window.setTimeout(() => el.isConnected && measureTextarea(el), 150);
  window.setTimeout(() => el.isConnected && measureTextarea(el), 400);
  if (typeof document !== "undefined" && document.fonts) {
    document.fonts.ready.then(() => el.isConnected && measureTextarea(el));
  }
}

// Warmup sets don't count toward the working-set numbering — the first working
// set is "1" regardless of how many warmups preceded it. They're also always
// displayed first regardless of the order they were created/toggled in (e.g.
// tapping an existing set's label to mark it as warmup shouldn't leave it
// sitting wherever it was in the list) — `Array.prototype.sort` is stable, so
// this only moves warmups to the front without disturbing relative order
// within each group.
// Read directly from localStorage (rather than through React state) so a
// removal made immediately before calling `load()` is guaranteed to be seen —
// state updates are async/batched, but a session's `load()` call right after
// deleting an entry can't wait for a re-render first.
function getRemovedSlotIds(sessionId: string): string[] {
  try {
    return JSON.parse(localStorage.getItem(`gym-tracker-removed-slots-${sessionId}`) ?? "[]");
  } catch {
    return [];
  }
}

function withSetLabels(sets: SetLogDto[]): Array<SetLogDto & { label: string }> {
  const ordered = sets.slice().sort((a, b) => Number(b.isWarmup) - Number(a.isWarmup));
  let workingCount = 0;
  return ordered.map((s) => {
    if (s.isWarmup) return { ...s, label: "W" };
    workingCount += 1;
    return { ...s, label: String(workingCount) };
  });
}

// A tinted icon circle shared by every activity-card flavor (pending,
// in-progress, completed) — always the user's own app accent color, same as
// every other activity-icon render site (feed, picker, detail header). A
// per-activity hashed tint (see tintForSeed) used to be used here instead,
// to make cards for different activities read as visually distinct, but
// that meant a given activity's icon could land on a color totally
// unrelated to (and clashing with) the user's chosen app color — e.g. an
// activity whose hash happened to land on "neon" showed a bright
// yellow-green badge even for a user who'd picked violet everywhere else.
function ActivityIconBadge({ activity }: { activity: ActivityDto }) {
  const Icon = getActivityIcon(activity);
  return (
    <span
      className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
      style={{
        background: "color-mix(in oklab, var(--color-accent) 20%, var(--color-surface))",
        border: "1px solid color-mix(in oklab, var(--color-accent) 38%, transparent)",
      }}
    >
      <Icon size={16} color="var(--color-accent)" />
    </span>
  );
}

export function SessionActivityCard({
  log,
  distanceUnit,
  readOnly,
  // Defaults true — every call site inside a live workout is always the
  // owner's own session; only ActiveActivity's standalone page (reachable
  // read-only from someone else's feed/profile post) ever passes false.
  isOwner = true,
  onFinish,
  onUncomplete,
  onSaveDetails,
  onUpdateDuration,
  onDiscard,
  onReplace,
}: {
  log: ActivityLogDto;
  distanceUnit: DistanceUnit;
  readOnly: boolean;
  isOwner?: boolean;
  onFinish: (log: ActivityLogDto, distance: string, notes: string) => void;
  // Tapping the completed card's check again reverts it to in-progress —
  // same toggle-back behavior as a SetRow's "Mark set done" button, instead
  // of completing being a one-way door the way it was before.
  onUncomplete: (log: ActivityLogDto) => void | Promise<void>;
  onSaveDetails: (log: ActivityLogDto, distance: string, notes: string) => void | Promise<void>;
  onUpdateDuration: (log: ActivityLogDto, sec: number | null) => void;
  onDiscard: (log: ActivityLogDto) => void | Promise<void>;
  // Only passed from the live-workout list (not ActiveActivity's standalone
  // single-activity page, where "replace" has nothing to swap it against) —
  // its presence is what switches the header to the 3-dot Replace/Remove
  // menu instead of the plain inline discard button.
  onReplace?: (log: ActivityLogDto) => void;
}) {
  const [distance, setDistance] = useState("");
  const [notes, setNotes] = useState(log.notes ?? "");
  const [editingDuration, setEditingDuration] = useState(false);
  // "type=number" silently swallows a typed letter with no feedback at all,
  // which reads as the field being broken rather than working as intended —
  // this nudge makes the rejection visible instead of silent. Same for notes
  // hitting its maxLength, and distance hitting DISTANCE_MAX_LENGTH (number
  // inputs ignore the `maxlength` HTML attribute entirely, so that one has to
  // be enforced and warned about by hand). Both render as an
  // InlineFieldWarning (see Toast.tsx for why that's a self-dismissing
  // anchored bubble, not the shared Toast).
  const [distanceWarning, setDistanceWarning] = useState(false);
  function handleDistanceKeyDown(e: { key: string; ctrlKey: boolean; metaKey: boolean }) {
    if (isInvalidNumberKey(e) || isAtCharLimit(distance.length, DISTANCE_MAX_LENGTH, e)) setDistanceWarning(true);
  }
  function handleDistanceChange(value: string) {
    if (value.length > DISTANCE_MAX_LENGTH) return;
    setDistance(value);
  }
  const [notesWarning, setNotesWarning] = useState(false);
  function handleNotesKeyDown(e: { key: string; ctrlKey: boolean; metaKey: boolean }) {
    if (isAtCharLimit(notes.length, NOTES_MAX_LENGTH, e)) setNotesWarning(true);
  }
  // A tap-happy discard button (no visible loading state otherwise) is the
  // easiest way to fire onDiscard twice — the first delete succeeds, the
  // second 404s on an already-gone row. Disabling right away blocks that
  // regardless of whether the confirm dialog inside onDiscard gets cancelled.
  const [discarding, setDiscarding] = useState(false);
  async function handleDiscardClick() {
    setDiscarding(true);
    try {
      await onDiscard(log);
    } finally {
      setDiscarding(false);
    }
  }
  // One toggle, same as a SetRow's "mark done" check — tapping it flips
  // completed<->not-completed in place. No separate "in-progress" layout to
  // jump to (there used to be one, with its own live timer and Stop/Resume
  // button): that only ever got reached via this exact toggle inside a live
  // workout, so tapping the check a second time now really does "just
  // uncheck the box, that's it" instead of swapping the whole card out.
  const [toggling, setToggling] = useState(false);
  async function handleToggleComplete() {
    setToggling(true);
    try {
      if (isInProgress) await onFinish(log, distance, notes);
      else await onUncomplete(log);
    } finally {
      setToggling(false);
    }
  }
  const isInProgress = log.status === "in_progress";
  const showDistance = log.activity.hasDistance;
  const initialDistance = log.distance != null ? String(toDisplayDistance(log.distance, distanceUnit)) : "";
  // Saves silently on blur — no floating Save button. A visible Save bar
  // sitting over the workout for the entire time any field was edited was
  // more intrusive than useful; committing the moment the field loses focus
  // (same as the exercise-entry notes box's own onBlur save) is quieter and
  // still never leaves an edit un-persisted.
  function handleDetailsBlur() {
    if (readOnly) return;
    if (notes !== (log.notes ?? "") || (showDistance && distance !== initialDistance)) {
      onSaveDetails(log, distance, notes);
    }
  }

  // `distanceUnit` comes from the parent's own async user-preferences fetch
  // and may resolve after this card first mounts — recompute rather than
  // freezing the display to whatever unit was default at mount time.
  useEffect(() => {
    if (log.distance != null) setDistance(String(toDisplayDistance(log.distance, distanceUnit)));
  }, [log.distance, distanceUnit]);

  const showNotes = !readOnly || isOwner;
  // mx-4 + 18px radius — matches a collapsed exercise row's own inset/radius
  // exactly (the shape an activity card actually sits next to most of the
  // time in a live workout), not the focused/expanded exercise card's wider
  // 22px/10px-inset shape.
  const cardBody = (
    <div className="rounded-[18px] p-3.5 flex flex-col gap-2.5" style={{ background: "var(--color-surface)" }}>
      <div className="flex items-center gap-2.5">
        <ActivityIconBadge activity={log.activity} />
        <span className="flex-1 text-[15px] font-semibold">{log.activity.name}</span>
        {!readOnly && (
          <DropdownMenu
            items={[
              ...(onReplace ? [{ label: "Replace activity", icon: <ArrowsClockwise size={16} />, onSelect: () => onReplace(log) }] : []),
              { label: "Remove activity", icon: <Trash size={16} />, danger: true, onSelect: handleDiscardClick },
            ]}
          />
        )}
      </div>
      {(showNotes || showDistance) && (
        // px-1.5 matches the bottom duration/check row's own p-1.5 inset, so
        // this row's left/right edges line up with that row's instead of
        // extending past it.
        <div className="flex items-start gap-2 px-1.5">
          {showNotes && (
            <div className="relative min-w-0" style={{ flex: showDistance ? "0 1 70%" : "1 1 100%" }}>
              <div className="rounded-xl overflow-hidden" style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-neutral-900)" }}>
                <textarea
                  placeholder="Notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  onKeyDown={handleNotesKeyDown}
                  onBlur={handleDetailsBlur}
                  onInput={(e) => resizeTextarea(e.currentTarget)}
                  ref={resizeTextarea}
                  readOnly={readOnly}
                  rows={1}
                  maxLength={NOTES_MAX_LENGTH}
                  className="gt-plain-textarea w-full px-3 py-2.5 text-[13px] outline-none resize-none block"
                  style={{ background: "transparent", color: "var(--color-neutral-400)", maxHeight: 40, overflowY: "auto", boxSizing: "border-box" }}
                />
              </div>
              {notesWarning && <InlineFieldWarning message={`${NOTES_MAX_LENGTH} character limit`} onDone={() => setNotesWarning(false)} />}
            </div>
          )}
          {showDistance && (
            <div className="relative shrink-0" style={{ flex: showNotes ? "0 1 30%" : "1 1 100%" }}>
              <input
                type="number"
                inputMode="decimal"
                placeholder="Distance"
                value={distance}
                onChange={(e) => handleDistanceChange(e.target.value)}
                onKeyDown={handleDistanceKeyDown}
                onBlur={handleDetailsBlur}
                readOnly={readOnly}
                className="w-full h-[42px] px-3 rounded-xl text-sm outline-none min-w-0"
                style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-neutral-900)", color: "var(--color-text)" }}
              />
              {distanceWarning && <InlineFieldWarning message="Numbers only" onDone={() => setDistanceWarning(false)} />}
            </div>
          )}
        </div>
      )}
      <div
        className="grid items-center gap-1 p-1.5 rounded-2xl transition-colors duration-300"
        style={{
          gridTemplateColumns: "minmax(0,1fr) 44px",
          background: isInProgress ? "transparent" : "color-mix(in srgb, var(--neon) 10%, transparent)",
        }}
      >
        {readOnly ? (
          <span className="h-12 rounded-xl flex items-center justify-center text-[16px] font-semibold" style={{ fontFamily: "var(--font-display)", color: "var(--color-text)" }}>
            {formatHoursMinutes(Math.round((log.durationSec ?? 0) / 60))}
          </span>
        ) : (
          <button
            onClick={() => setEditingDuration(true)}
            className="h-12 rounded-xl flex items-center justify-center text-[16px] font-semibold"
            style={{ background: "var(--color-neutral-900)", fontFamily: "var(--font-display)", color: "var(--color-text)" }}
          >
            {formatHoursMinutes(Math.round((log.durationSec ?? 0) / 60))}
          </button>
        )}
        {readOnly ? (
          <span
            className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0"
            style={{
              border: isInProgress ? "1px solid var(--color-neutral-700)" : "none",
              background: isInProgress ? "transparent" : "var(--neon)",
              color: isInProgress ? "var(--color-neutral-600)" : "#0a0a0a",
            }}
          >
            <Check size={18} weight="bold" />
          </span>
        ) : (
          // Same reset-to-untouched look as SetRow's own "mark done" check —
          // unchecking doesn't leave a dimmed/highlighted leftover, it goes
          // back to exactly how it looked before the activity was ever
          // completed (outlined, transparent, no tinted background behind it).
          <button
            key={isInProgress ? "undone" : "done"}
            onClick={handleToggleComplete}
            disabled={toggling}
            aria-label={isInProgress ? "Mark activity done" : "Mark activity not done"}
            className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 transition-transform active:scale-90 disabled:opacity-60 ${!isInProgress ? "animate-gt-pop" : ""}`}
            style={{
              border: isInProgress ? "1px solid var(--color-neutral-700)" : "none",
              background: isInProgress ? "transparent" : "var(--neon)",
              color: isInProgress ? "var(--color-neutral-600)" : "#0a0a0a",
            }}
          >
            <Check size={18} weight="bold" />
          </button>
        )}
      </div>
      {editingDuration && (
        <ActivityDurationPicker
          initialMinutes={Math.round((log.durationSec ?? 0) / 60)}
          onDone={(m) => {
            onUpdateDuration(log, m * 60);
            setEditingDuration(false);
          }}
          onCancel={() => setEditingDuration(false)}
        />
      )}
    </div>
  );

  // Swipe-left reveals a delete button — same convention as SetRow's own
  // rows — instead of a dedicated always-visible X button competing with
  // the check button for space. Read-only viewers (someone else's feed
  // post) can't discard anything, so they get the plain card with no swipe
  // affordance.
  return (
    <div className="mx-4">
      {readOnly ? cardBody : (
        <SwipeToDelete onDelete={handleDiscardClick} compact radius={18}>
          {cardBody}
        </SwipeToDelete>
      )}
    </div>
  );
}

// Sensible starting pick for each card — the lifter can swap to anything in
// their activity library from the "Change" picker below, these just save a
// search on the common case.
const WARMUP_DEFAULT_ACTIVITY_NAME = "Treadmill";
const FINISHER_DEFAULT_ACTIVITY_NAME = "Cycling";

interface WarmupMove {
  name: string;
  // Real photo/GIF pulled from the same gymvisual exercise media already
  // mirrored at /api/media/exercises for the library — picked because a
  // match actually exists there, not invented. Several "textbook" warm-up
  // names (arm circles, leg swings, hip openers, band pull-aparts) have no
  // real match in either exercise source we have, so this list sticks to
  // moves that do.
  thumb: string;
  gif: string;
}
const DYNAMIC_WARMUP_MOVES: WarmupMove[] = [
  { name: "Walking lunges", thumb: "/api/media/exercises/images/1460-IZVHb27.jpg", gif: "/api/media/exercises/videos/1460-IZVHb27.gif" },
  { name: "Wrist circles", thumb: "/api/media/exercises/images/1428-2zNKRUB.jpg", gif: "/api/media/exercises/videos/1428-2zNKRUB.gif" },
  { name: "Ankle circles", thumb: "/api/media/exercises/images/1368-uL9CsKm.jpg", gif: "/api/media/exercises/videos/1368-uL9CsKm.gif" },
  { name: "High knees", thumb: "/api/media/exercises/images/3655-J9zIWig.jpg", gif: "/api/media/exercises/videos/3655-J9zIWig.gif" },
  { name: "Inchworm", thumb: "/api/media/exercises/images/1471-ZgsNQ6d.jpg", gif: "/api/media/exercises/videos/1471-ZgsNQ6d.gif" },
  { name: "World's Greatest Stretch", thumb: "/api/media/exercises/images/1604-DFGXwZr.jpg", gif: "/api/media/exercises/videos/1604-DFGXwZr.gif" },
];
const STATIC_STRETCH_MOVES: WarmupMove[] = [
  { name: "Hamstring stretch", thumb: "/api/media/exercises/images/1511-99rWm7w.jpg", gif: "/api/media/exercises/videos/1511-99rWm7w.gif" },
  { name: "Quad stretch", thumb: "/api/media/exercises/images/0613-BWnJR72.jpg", gif: "/api/media/exercises/videos/0613-BWnJR72.gif" },
  { name: "Chest & shoulder stretch", thumb: "/api/media/exercises/images/1271-Uto7l43.jpg", gif: "/api/media/exercises/videos/1271-Uto7l43.gif" },
  { name: "Hip flexor stretch", thumb: "/api/media/exercises/images/1559-2LQkNPW.jpg", gif: "/api/media/exercises/videos/1559-2LQkNPW.gif" },
  { name: "Lat stretch", thumb: "/api/media/exercises/images/1346-f38OEuO.jpg", gif: "/api/media/exercises/videos/1346-f38OEuO.gif" },
  { name: "Calf stretch", thumb: "/api/media/exercises/images/1377-m0tCHqc.jpg", gif: "/api/media/exercises/videos/1377-m0tCHqc.gif" },
];
// Curated, gym-basic cardio machines only (no ski erg/judo/etc.) — shown as
// quick-pick chips under "Change" so swapping the suggestion is a single tap
// instead of a full search. "Browse more" still reaches the whole library.
const WARMUP_COOLDOWN_QUICK_PICK_NAMES = ["Treadmill", "Stationary Bike", "Elliptical", "Cycling", "Rowing Machine"];

interface WarmupCardState {
  selectedActivityId: string | null;
  activityAdded: boolean;
  activityMinutes: number;
  activityDone: boolean;
  checked: string[];
}

// Lifted out of WarmupCooldownCard and persisted (localStorage, keyed by
// session id) for the same reason warmupResolved/warmupShown already are —
// "+ Add exercise" navigates to ExercisePickerPage and back, which is a real
// route change that remounts ActiveSession and would otherwise wipe any
// plain useState the card held (the activity picked, its done state, which
// checklist items were ticked).
function useWarmupCardState(storageKey: string | null, defaultMinutes: number) {
  const [state, setState] = useState<WarmupCardState>(() => {
    if (storageKey) {
      try {
        const raw = localStorage.getItem(storageKey);
        if (raw) return JSON.parse(raw) as WarmupCardState;
      } catch {
        // fall through to defaults
      }
    }
    return { selectedActivityId: null, activityAdded: false, activityMinutes: defaultMinutes, activityDone: false, checked: [] };
  });
  useEffect(() => {
    if (!storageKey) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
    } catch {
      // non-critical — worst case this resets on reload
    }
  }, [storageKey, state]);
  return [state, setState] as const;
}

// The warm-up (start of workout) and cooldown (once every exercise is done)
// suggestion card — same shape for both, just flipped content: a light-cardio
// activity pick with an Add button, plus a non-logged checklist of moves
// (dynamic warm-ups before lifting, static stretches after). Deliberately
// NOT turned into trackable sets/reps — these are reminders, not something
// worth cluttering the workout's actual logged data with.
function WarmupCooldownCard({
  kind,
  options,
  defaultActivity,
  defaultMinutes,
  onDismiss,
  cardState,
  onCardStateChange,
  onBrowseMore,
}: {
  kind: "warmup" | "cooldown";
  // The full activity library — only used to resolve whatever the lifter
  // picked (quick-pick chip or the full "Browse more" page), not rendered
  // as a search grid here anymore.
  options: ActivityDto[];
  defaultActivity: ActivityDto;
  defaultMinutes: number;
  onDismiss: () => void;
  cardState: WarmupCardState;
  onCardStateChange: (patch: Partial<WarmupCardState>) => void;
  onBrowseMore: () => void;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [durationPickerOpen, setDurationPickerOpen] = useState(false);
  const moves = kind === "warmup" ? DYNAMIC_WARMUP_MOVES : STATIC_STRETCH_MOVES;
  const Icon = kind === "warmup" ? Fire : Wind;
  const title = kind === "warmup" ? "Warm up" : "Finisher";
  const description =
    kind === "warmup"
      ? `Start with ${defaultMinutes} min of light cardio, low intensity, to get your blood flowing.`
      : `Finish with ${defaultMinutes}+ min of light cardio to bring your heart rate back down.`;
  const movesLabel = kind === "warmup" ? "Dynamic warm-ups" : "Static stretches";
  const selected = (cardState.selectedActivityId && options.find((o) => o.id === cardState.selectedActivityId)) || defaultActivity;
  const activityAdded = cardState.activityAdded;
  const activityMinutes = cardState.activityMinutes;
  const activityDone = cardState.activityDone;
  const checked = new Set(cardState.checked);
  const SelectedIcon = getActivityIcon(selected);
  // Default activity plus a couple of other basic gym-cardio machines, so
  // swapping the suggestion is a single tap — "Browse more" still reaches
  // the whole activity library for anything else.
  const quickPicks = (() => {
    const seen = new Set<string>();
    const list: ActivityDto[] = [];
    for (const name of [defaultActivity.name, ...WARMUP_COOLDOWN_QUICK_PICK_NAMES]) {
      const match = options.find((o) => o.name === name);
      if (match && !seen.has(match.id)) {
        seen.add(match.id);
        list.push(match);
        if (list.length === 3) break;
      }
    }
    return list;
  })();

  return (
    <div className="mx-4 rounded-[20px] p-3.5 flex flex-col gap-3" style={{ background: "var(--color-surface)", border: "1px solid var(--color-neutral-800)" }}>
      <div className="flex items-center gap-2.5">
        <span
          className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
          style={{ background: "color-mix(in oklab, var(--neon) 16%, transparent)", color: "var(--neon)" }}
        >
          <Icon size={18} weight="duotone" />
        </span>
        <div className="flex-1 min-w-0 flex flex-col">
          <span className="text-[15px] font-semibold">{title}</span>
          <span className="text-xs" style={{ color: "var(--color-neutral-400)" }}>
            {description}
          </span>
        </div>
        <button
          onClick={onDismiss}
          aria-label="Dismiss"
          className="w-7 h-7 rounded-full flex items-center justify-center shrink-0"
          style={{ color: "var(--color-neutral-500)" }}
        >
          <X size={14} />
        </button>
      </div>

      {activityAdded ? (
        <div className="flex items-center gap-2 rounded-2xl p-2" style={{ background: "var(--color-neutral-900)" }}>
          <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ background: "var(--color-neutral-800)" }}>
            <SelectedIcon size={16} color={activityDone ? "var(--neon)" : "var(--color-accent)"} />
          </span>
          <span
            className="flex-1 min-w-0 text-sm font-medium truncate"
            style={{ color: activityDone ? "var(--color-neutral-500)" : "var(--color-text)", textDecoration: activityDone ? "line-through" : undefined }}
          >
            {selected.name}
          </span>
          <button
            onClick={() => setDurationPickerOpen(true)}
            className="text-xs font-semibold px-2.5 h-8 rounded-full shrink-0"
            style={{ background: "var(--color-neutral-800)", color: "var(--color-text)" }}
          >
            {formatHoursMinutes(activityMinutes)}
          </button>
          <button
            onClick={() => onCardStateChange({ activityDone: !activityDone })}
            aria-label={activityDone ? "Mark not done" : "Mark done"}
            className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
            style={{ background: activityDone ? "var(--neon)" : "var(--color-neutral-800)", color: activityDone ? "#0a0a0a" : "var(--color-neutral-400)" }}
          >
            <Check size={14} weight="bold" />
          </button>
          <button
            onClick={() => onCardStateChange({ activityAdded: false, activityDone: false })}
            aria-label="Remove"
            className="w-7 h-7 rounded-full flex items-center justify-center shrink-0"
            style={{ color: "var(--color-neutral-500)" }}
          >
            <X size={13} />
          </button>
          {durationPickerOpen && (
            <ActivityDurationPicker
              initialMinutes={activityMinutes}
              onDone={(m) => {
                onCardStateChange({ activityMinutes: m });
                setDurationPickerOpen(false);
              }}
              onCancel={() => setDurationPickerOpen(false)}
            />
          )}
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-2xl p-2" style={{ background: "var(--color-neutral-900)" }}>
          <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ background: "var(--color-neutral-800)" }}>
            <SelectedIcon size={16} color="var(--color-accent)" />
          </span>
          <span className="flex-1 min-w-0 text-sm font-medium truncate">{selected.name}</span>
          <button
            onClick={() => setPickerOpen((v) => !v)}
            className="text-xs font-semibold px-2.5 h-8 rounded-full shrink-0"
            style={{ color: "var(--color-accent)", background: "var(--color-accent-900)" }}
          >
            Change
          </button>
          <button
            onClick={() => onCardStateChange({ activityMinutes: defaultMinutes, activityAdded: true })}
            className="h-8 px-3 rounded-full text-xs font-semibold flex items-center gap-1 shrink-0"
            style={{ background: "var(--neon)", color: "#0a0a0a" }}
          >
            <Plus size={13} weight="bold" /> Add
          </button>
        </div>
      )}

      {!activityAdded && pickerOpen && (
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap gap-1.5">
            {quickPicks.map((opt) => {
              const OptIcon = getActivityIcon(opt);
              const on = opt.id === selected.id;
              return (
                <button
                  key={opt.id}
                  onClick={() => {
                    onCardStateChange({ selectedActivityId: opt.id });
                    setPickerOpen(false);
                  }}
                  className="h-9 px-3 rounded-full flex items-center gap-1.5 text-xs font-semibold shrink-0"
                  style={{ background: on ? "var(--neon)" : "var(--color-neutral-900)", color: on ? "#0a0a0a" : "var(--color-text)" }}
                >
                  <OptIcon size={14} />
                  {opt.name}
                </button>
              );
            })}
          </div>
          <button
            onClick={onBrowseMore}
            className="h-9 px-3 rounded-xl text-xs font-semibold text-left"
            style={{ background: "var(--color-neutral-900)", color: "var(--color-accent)" }}
          >
            Browse more…
          </button>
        </div>
      )}

      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold" style={{ color: "var(--color-neutral-400)" }}>
            {movesLabel}
          </span>
          {checked.size < moves.length && (
            <button
              onClick={() => onCardStateChange({ checked: moves.map((m) => m.name) })}
              className="text-xs font-semibold"
              style={{ color: "var(--color-accent)" }}
            >
              Complete all
            </button>
          )}
        </div>
        <div className="flex flex-col gap-1">
          {moves.map((move) => {
            const done = checked.has(move.name);
            return (
              <button
                key={move.name}
                onClick={() => {
                  const next = new Set(checked);
                  if (next.has(move.name)) next.delete(move.name);
                  else next.add(move.name);
                  onCardStateChange({ checked: Array.from(next) });
                }}
                className="flex items-center gap-2 h-11 px-1 text-left text-sm"
                style={{ color: done ? "var(--color-neutral-500)" : "var(--color-text)" }}
              >
                <img
                  src={move.thumb}
                  alt=""
                  className="w-8 h-8 rounded-lg object-cover shrink-0"
                  style={{ background: "var(--color-neutral-900)", opacity: done ? 0.5 : 1 }}
                />
                <span className="flex-1 min-w-0 truncate" style={{ textDecoration: done ? "line-through" : undefined }}>
                  {move.name}
                </span>
                {done ? <CheckCircle size={16} weight="fill" color="var(--neon)" /> : <Circle size={16} color="var(--color-neutral-600)" />}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// An activity picked for this session but not logged yet — same shape as an
// exercise entry card: icon + name header, notes right underneath, then a
// single "set" row for the duration. Tapping the duration opens the same
// roulette-style picker used elsewhere (ActivityDurationPicker), picked in
// minutes but displayed as hours+minutes past 60. Complete/Delete match
// SetRow's Check/X buttons exactly.
function PendingActivityCard({
  activity,
  initialMinutes = 0,
  initialDistance = "",
  distanceUnit,
  onComplete,
  onDismiss,
  onReplace,
  onDraftChange,
  onDragPointerDown,
  rowRef,
  isDragging,
}: {
  activity: ActivityDto;
  initialMinutes?: number;
  initialDistance?: string;
  distanceUnit: DistanceUnit;
  onComplete: (sec: number, notes: string, distance: string) => void;
  // Reorders among sibling pending activities (e.g. a warm-up pick above the
  // Power Split finisher) — only passed when there's more than one, same
  // drag-handle convention as exercise entries/sets elsewhere on this page.
  onDragPointerDown?: (e: React.PointerEvent) => void;
  rowRef?: (el: HTMLDivElement | null) => void;
  isDragging?: boolean;
  onDismiss: () => void;
  onReplace: () => void;
  // Mirrors the in-progress duration/notes/distance up to the parent so a
  // card left untouched (picked, never tapped "Complete") can still be
  // auto-finished with whatever was entered when the workout itself is
  // finished — without this, the draft only ever lived in this card's own
  // state and vanished.
  onDraftChange?: (minutes: number, notes: string, distance: string) => void;
}) {
  const [minutes, setMinutes] = useState(initialMinutes);
  const [notes, setNotes] = useState("");
  const [distance, setDistance] = useState(initialDistance);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [completing, setCompleting] = useState(false);
  // Same silent-drop-on-letter/at-limit problem as the logged activity cards
  // — see SessionActivityCard's own distanceWarning/notesWarning.
  const [distanceWarning, setDistanceWarning] = useState(false);
  function handleDistanceKeyDown(e: { key: string; ctrlKey: boolean; metaKey: boolean }) {
    if (isInvalidNumberKey(e) || isAtCharLimit(distance.length, DISTANCE_MAX_LENGTH, e)) setDistanceWarning(true);
  }
  const [notesWarning, setNotesWarning] = useState(false);
  function handleNotesKeyDown(e: { key: string; ctrlKey: boolean; metaKey: boolean }) {
    if (isAtCharLimit(notes.length, NOTES_MAX_LENGTH, e)) setNotesWarning(true);
  }
  const showDistance = activity.hasDistance;

  const cardBody = (
    <div className="rounded-[18px] p-3.5 flex flex-col gap-2.5" style={{ background: "var(--color-surface)" }}>
      <div className="flex items-center gap-2.5">
        {onDragPointerDown && (
          <span
            onPointerDown={onDragPointerDown}
            aria-label="Drag to reorder"
            className="shrink-0 -ml-1 flex items-center justify-center w-6 h-9"
            style={{ color: "var(--color-neutral-600)", touchAction: "none" }}
          >
            <DotsSixVertical size={16} weight="bold" />
          </span>
        )}
        <ActivityIconBadge activity={activity} />
        <span className="flex-1 text-[15px] font-semibold">{activity.name}</span>
        <DropdownMenu
          items={[
            { label: "Replace activity", icon: <ArrowsClockwise size={16} />, onSelect: onReplace },
            { label: "Remove activity", icon: <Trash size={16} />, danger: true, onSelect: onDismiss },
          ]}
        />
      </div>
      <div className="flex items-start gap-2 px-1.5">
        <div className="relative min-w-0" style={{ flex: showDistance ? "0 1 70%" : "1 1 100%" }}>
          <div className="rounded-xl overflow-hidden" style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-neutral-900)" }}>
            <textarea
              placeholder="Notes"
              value={notes}
              onChange={(e) => {
                setNotes(e.target.value);
                onDraftChange?.(minutes, e.target.value, distance);
              }}
              onKeyDown={handleNotesKeyDown}
              onInput={(e) => resizeTextarea(e.currentTarget)}
              ref={resizeTextarea}
              rows={1}
              maxLength={NOTES_MAX_LENGTH}
              className="gt-plain-textarea w-full px-3 py-2.5 text-[13px] outline-none resize-none block"
              style={{ background: "transparent", color: "var(--color-neutral-400)", maxHeight: 40, overflowY: "auto", boxSizing: "border-box" }}
            />
          </div>
          {notesWarning && <InlineFieldWarning message={`${NOTES_MAX_LENGTH} character limit`} onDone={() => setNotesWarning(false)} />}
        </div>
        {showDistance && (
          <div className="relative shrink-0" style={{ flex: "0 1 30%" }}>
            <input
              type="number"
              inputMode="decimal"
              placeholder="Distance"
              value={distance}
              onChange={(e) => {
                if (e.target.value.length > DISTANCE_MAX_LENGTH) return;
                setDistance(e.target.value);
                onDraftChange?.(minutes, notes, e.target.value);
              }}
              onKeyDown={handleDistanceKeyDown}
              className="w-full h-[42px] px-3 rounded-xl text-sm outline-none min-w-0"
              style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-neutral-900)", color: "var(--color-text)" }}
            />
            {distanceWarning && <InlineFieldWarning message="Numbers only" onDone={() => setDistanceWarning(false)} />}
          </div>
        )}
      </div>
      <div className="grid items-center gap-1 p-1.5 rounded-2xl" style={{ gridTemplateColumns: "minmax(0,1fr) 44px" }}>
        <button
          onClick={() => setPickerOpen(true)}
          className="h-12 rounded-xl flex items-center justify-center text-[16px] font-semibold"
          style={{ background: "var(--color-neutral-900)", fontFamily: "var(--font-display)", color: "var(--color-text)" }}
        >
          {formatHoursMinutes(minutes)}
        </button>
        <button
          onClick={async () => {
            setCompleting(true);
            await onComplete(minutes * 60, notes, distance);
          }}
          disabled={completing}
          aria-label="Complete activity"
          className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0"
          style={{ background: "var(--neon)", color: "#0a0a0a" }}
        >
          <Check size={18} weight="bold" />
        </button>
      </div>
      {pickerOpen && (
        <ActivityDurationPicker
          initialMinutes={minutes}
          onDone={(m) => {
            setMinutes(m);
            onDraftChange?.(m, notes, distance);
            setPickerOpen(false);
          }}
          onCancel={() => setPickerOpen(false)}
        />
      )}
    </div>
  );

  // Swipe-left-to-delete, same as the logged activity cards above — the
  // dropdown's "Remove activity" stays too, as a slower but more discoverable
  // fallback for anyone who hasn't noticed the swipe gesture yet.
  return (
    <div className="mx-4" ref={rowRef} style={{ transition: isDragging ? "none" : undefined }}>
      <SwipeToDelete onDelete={onDismiss} compact radius={18}>
        {cardBody}
      </SwipeToDelete>
    </div>
  );
}

// Thumbnail strip for the workout's photo/video gallery — tap a tile to open
// it full-screen in MediaViewer (swipeable/zoomable from there), tap the "+"
// tile to add more. Shared between the in-progress "Workout media" card and
// the post-finish summary, which otherwise duplicated this exact markup.
function MediaThumbStrip({
  items,
  readOnly,
  busy,
  onView,
  onRemove,
  onAddFiles,
  large = false,
}: {
  items: SessionMediaItem[];
  readOnly: boolean;
  busy: boolean;
  onView: (index: number) => void;
  onRemove: (index: number) => void;
  onAddFiles: (files: FileList) => void;
  // The live-workout "Workout media" card used fixed 96x96 square tiles even
  // with just one photo, leaving most of the card's width empty next to the
  // full-width "Add exercise"/"Add Activity" pill buttons right below it —
  // visually tiny/squashed by comparison. `large` makes tiles flex to fill
  // the row (so a single photo spans the full width, matching those
  // buttons) with a wider, less square aspect ratio. The post-finish summary
  // modal keeps the original compact square tiles (default `large={false}`).
  large?: boolean;
}) {
  const tileClass = large
    ? "relative flex-1 min-w-[120px] rounded-2xl overflow-hidden"
    : "relative shrink-0 w-24 h-24 rounded-2xl overflow-hidden";
  const tileStyle = large ? { background: "#000", aspectRatio: "4 / 3" } : { background: "#000" };
  return (
    <div className={large ? "flex gap-2 flex-wrap" : "flex gap-2 overflow-x-auto"}>
      {items.map((item, i) => (
        <div key={i} className={tileClass} style={tileStyle}>
          <button onClick={() => onView(i)} aria-label="View media" className="w-full h-full">
            {item.type === "video" ? (
              <video src={item.url} className="w-full h-full object-cover" muted />
            ) : (
              <img src={item.url} alt="Workout" className="w-full h-full object-cover" />
            )}
          </button>
          {!readOnly && (
            <button
              onClick={() => onRemove(i)}
              disabled={busy}
              aria-label="Remove photo"
              className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full flex items-center justify-center"
              style={{ background: "rgba(10,10,10,.75)", color: "#f4f4f0" }}
            >
              <X size={13} weight="bold" />
            </button>
          )}
        </div>
      ))}
      {!readOnly &&
        (large ? (
          <label
            className="w-full h-11 rounded-full flex items-center justify-center gap-1.5 text-sm cursor-pointer"
            style={{ border: "1px dashed var(--color-neutral-700)", color: "var(--color-neutral-300)" }}
          >
            <Camera size={16} />
            {busy ? "Uploading…" : "Add photo"}
            <input
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              disabled={busy}
              onChange={(e) => {
                if (e.target.files?.length) onAddFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </label>
        ) : (
          <label
            className="shrink-0 w-24 h-24 rounded-2xl flex flex-col items-center justify-center gap-1 text-xs cursor-pointer"
            style={{ border: "1px dashed var(--color-neutral-700)", color: "var(--color-neutral-300)" }}
          >
            <Camera size={18} />
            {busy ? "Uploading…" : "Add"}
            <input
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              disabled={busy}
              onChange={(e) => {
                if (e.target.files?.length) onAddFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </label>
        ))}
    </div>
  );
}

// Power Split block days are auto-named by the block/week/day they belong to
// ("Day 2 — Block 3, Week 1") — the name carries real structural meaning
// (which day of which week of which block), so letting it be freely
// overwritten would desync it from that structure. Custom-routine and
// freeform sessions have no such constraint.

// Accessory/bodybuilding sets in a Power Split day aren't %TM-based (unlike
// the main lift), so there's no mechanism carrying a weight you actually
// lifted forward into next week's same day — the block always re-prescribes
// week 1's hardcoded accessory weight unless an explicit Override exists.
// This compares what got logged against what the block's day template says
// to let the lifter opt each differing exercise into an Override at finish
// time, instead of it silently reverting next week. Originally
// accessory-only ("main lifts are %TM-driven — out of scope"); extended
// 2026-10-31 to cover main lifts too, since a lifter adjusting a barbell
// top/backoff set away from its %TM target wants the same "carry this
// forward?" choice.
interface AccessoryWeightDiff {
  exerciseName: string;
  lineId: PsLineId | null;
  setGroupKey: "work" | "top" | "backoff" | "ramp1" | "ramp2" | "single";
  // "reps" for bodyweight accessories that progress by rep/second count
  // instead of load (Hanging Leg Hip Raise, Weighted Front Plank — their
  // planned weight is always 0, so diffing weight could never catch
  // anything logged differently). Added 2026-11-02.
  metric: "weight" | "reps";
  plannedWeightHalf: number;
  loggedWeightKg: number;
  plannedReps: number;
  loggedReps: number;
  carryForward: boolean;
}

function computeAccessoryWeightDiffs(session: SessionDto, block: PsBlock, dayId: number, weekNumber: number): AccessoryWeightDiff[] {
  const week = block.weeks.find((w) => w.weekNumber === weekNumber);
  if (!week) return [];
  const dayBlocks = week.days[dayId as keyof typeof week.days] ?? [];
  const diffs: AccessoryWeightDiff[] = [];
  for (const ex of dayBlocks) {
    const entry = session.entries.find((e) => e.exercise.name === ex.exerciseName);
    if (!entry) continue;

    if (ex.isMainLift) {
      // A main lift day can carry several distinct %TM groups (e.g. a top
      // set followed by lighter backoff sets, or warmups before either) —
      // each needs its own diff so an edited top set doesn't get averaged/
      // masked against a heavier or lighter backoff group. Groups map onto
      // logged sets positionally against the FULL `entry.sets` array (same
      // convention as mainLiftPlannedSets above, which flattens ALL groups
      // including warmups — no FK from a SetLog back to its PsSetGroup).
      // An earlier version of this sliced from a warmup-pre-filtered sets
      // array while still advancing `pos` by warmup groups' set counts,
      // double-removing warmups and misaligning every exercise that has any
      // (paused bench, incline bench, close-grip bench, ...).
      let pos = 0;
      for (const g of ex.groups) {
        const groupSets = entry.sets.slice(pos, pos + g.sets);
        pos += g.sets;
        if (g.isWarmup) continue;
        const groupLoggedSets = groupSets.filter((s) => s.weight > 0);
        if (groupLoggedSets.length === 0) continue;
        const plannedKg = halfToKg(g.weightHalf);
        const loggedKg = Math.max(...groupLoggedSets.map((s) => s.weight));
        if (Math.abs(loggedKg - plannedKg) < 0.5) continue;
        diffs.push({
          exerciseName: ex.exerciseName,
          lineId: ex.lineId,
          setGroupKey: g.key,
          metric: "weight",
          plannedWeightHalf: g.weightHalf,
          loggedWeightKg: loggedKg,
          plannedReps: g.reps,
          loggedReps: Math.max(...groupLoggedSets.map((s) => s.reps)),
          carryForward: true,
        });
      }
      continue;
    }

    // Accessories don't use a "work" key at all (every group is tagged
    // "single", with a warmup group — roughly half the real weight —
    // sometimes prepended) unlike main lifts, so the comparison baseline has
    // to be the heaviest NON-warmup group, mirroring how `loggedKg` below is
    // computed. Comparing against `groups[0]` (which earlier broke this)
    // could silently grab the warmup group instead of the real work weight.
    const nonWarmupGroups = ex.groups.filter((g) => !g.isWarmup);
    const workGroup = nonWarmupGroups.reduce<typeof nonWarmupGroups[number] | null>(
      (max, g) => (!max || g.weightHalf > max.weightHalf ? g : max),
      null
    );
    if (!workGroup) continue;

    // Bodyweight accessories (Hanging Leg Hip Raise, Weighted Front Plank)
    // carry no load at all — every group's weightHalf is 0, so there's
    // nothing for the weight comparison below to ever catch. Their
    // week-to-week progression is a rep (or second, reusing the same
    // SetLog.reps field every timed set in the app already reuses for
    // duration) count instead — diff on that.
    if (workGroup.weightHalf === 0) {
      const loggedNonWarmupSets = entry.sets.filter((s) => !s.isWarmup);
      if (loggedNonWarmupSets.length === 0) continue;
      const plannedReps = workGroup.reps;
      const loggedReps = Math.max(...loggedNonWarmupSets.map((s) => s.reps));
      if (Math.abs(loggedReps - plannedReps) < 1) continue;
      diffs.push({
        exerciseName: ex.exerciseName,
        lineId: ex.lineId,
        setGroupKey: workGroup.key,
        metric: "reps",
        plannedWeightHalf: 0,
        loggedWeightKg: 0,
        plannedReps,
        loggedReps,
        carryForward: true,
      });
      continue;
    }

    const loggedNonWarmup = entry.sets.filter((s) => !s.isWarmup && s.weight > 0);
    const plannedKg = halfToKg(workGroup.weightHalf);
    // Compares against the heaviest non-warmup logged set — the single
    // number a lifter means by "I did this heavier/lighter today."
    if (loggedNonWarmup.length === 0) continue;
    const loggedKg = Math.max(...loggedNonWarmup.map((s) => s.weight));
    if (Math.abs(loggedKg - plannedKg) < 0.5) continue;
    diffs.push({
      exerciseName: ex.exerciseName,
      lineId: ex.lineId,
      setGroupKey: workGroup.key,
      metric: "weight",
      plannedWeightHalf: workGroup.weightHalf,
      loggedWeightKg: loggedKg,
      plannedReps: workGroup.reps,
      loggedReps: Math.max(...loggedNonWarmup.map((s) => s.reps)),
      carryForward: true,
    });
  }
  return diffs;
}

// A warm-up added or removed this session, for any exercise (main lift or
// accessory) — reviewed at Finish time alongside the weight diffs above,
// rather than saved immediately mid-workout, so there's one consistent
// place to carry it forward (or not). Counting is a plain tally of logged
// `isWarmup` sets, not a positional match against plan groups, so it's
// unaffected by the lifter having reordered sets within the exercise.
interface PsWarmupCountDiff {
  exerciseName: string;
  plannedCount: number;
  loggedCount: number;
  carryForward: boolean;
  // A fixed warm-up weight, detected only on an accessory (never a main
  // lift — its warm-up is meant to scale with the training max, not freeze)
  // and only when every logged warm-up set on it used the same weight —
  // otherwise there's no single number to offer saving. Independent toggle
  // from `carryForward` above: the lifter might want to keep next week's
  // count the same but still freeze the weight, or vice versa.
  weightDiffKg: { plannedKg: number | null; loggedKg: number } | null;
  carryForwardWeight: boolean;
}

function computePsWarmupCountDiffs(session: SessionDto, block: PsBlock, dayId: number, weekNumber: number): PsWarmupCountDiff[] {
  const week = block.weeks.find((w) => w.weekNumber === weekNumber);
  if (!week) return [];
  const dayBlocks = week.days[dayId as keyof typeof week.days] ?? [];
  const diffs: PsWarmupCountDiff[] = [];
  for (const ex of dayBlocks) {
    const entry = session.entries.find((e) => e.exercise.name === ex.exerciseName);
    if (!entry) continue;
    const plannedWarmups = ex.groups.filter((g) => g.isWarmup);
    const plannedCount = plannedWarmups.reduce((n, g) => n + g.sets, 0);
    const loggedWarmupSets = entry.sets.filter((s) => s.isWarmup);
    const loggedCount = loggedWarmupSets.length;
    const countChanged = plannedCount !== loggedCount;

    let weightDiffKg: PsWarmupCountDiff["weightDiffKg"] = null;
    if (!ex.isMainLift && loggedWarmupSets.length > 0) {
      const distinctLoggedWeights = new Set(loggedWarmupSets.map((s) => s.weight));
      if (distinctLoggedWeights.size === 1) {
        const loggedKg = loggedWarmupSets[0].weight;
        const plannedKg = plannedWarmups[0] ? halfToKg(plannedWarmups[0].weightHalf) : null;
        if (plannedKg == null || Math.abs(plannedKg - loggedKg) >= 0.5) {
          weightDiffKg = { plannedKg, loggedKg };
        }
      }
    }

    if (countChanged || weightDiffKg) {
      diffs.push({ exerciseName: ex.exerciseName, plannedCount, loggedCount, carryForward: countChanged, weightDiffKg, carryForwardWeight: weightDiffKg != null });
    }
  }
  return diffs;
}

// The day's exercises reordered this session — e.g. Deadlift moved after
// Dumbbell Bench Press — reviewed the same way as the warm-up count diffs
// above. One diff per day (not per exercise), since "reorder" is a single
// change to the whole list. Exercises the lifter skipped this session are
// left out of the comparison entirely, so skipping something never reads
// as a reorder.
interface PsOrderDiff {
  dayId: number;
  fromOrder: string[];
  toOrder: string[];
  carryForward: boolean;
}

function computePsOrderDiff(session: SessionDto, block: PsBlock, dayId: number, weekNumber: number): PsOrderDiff | null {
  const week = block.weeks.find((w) => w.weekNumber === weekNumber);
  if (!week) return null;
  const dayBlocks = week.days[dayId as keyof typeof week.days] ?? [];
  const plannedNames = dayBlocks.map((ex) => ex.exerciseName);
  const plannedSet = new Set(plannedNames);
  const loggedNames = session.entries.filter((e) => plannedSet.has(e.exercise.name)).map((e) => e.exercise.name);
  const loggedSet = new Set(loggedNames);
  const plannedFiltered = plannedNames.filter((n) => loggedSet.has(n));
  if (plannedFiltered.length < 2) return null;
  const changed = plannedFiltered.some((n, i) => n !== loggedNames[i]);
  if (!changed) return null;
  return { dayId, fromOrder: plannedFiltered, toOrder: loggedNames, carryForward: true };
}

interface PlannedSetInfo {
  percent: number | null;
  // What the plan's `percent` was computed against — lets the %TM column
  // re-derive the *actual* percent live as the logged weight is edited away
  // from the target, instead of freezing on the original plan value.
  plannedWeightKg: number | null;
  rpeLabel: string | null;
  rpeStatus: RirStatus | null;
}

// A PsSetGroup's `sets` count can be >1 (several consecutive literal sets
// sharing one target/RPE) and there's no FK from a SetLog back to a
// PsSetGroup, so matching is positional — but only among WORKING sets.
// Warmup groups are dropped entirely: warmups are never %TM/RPE-prescribed,
// so a warmup set logged in the app should never show those columns, and
// including them here would also shift every working set's index by however
// many warmups preceded it. The caller indexes into this by the set's own
// working-set number (1, 2, 3…, from `withSetLabels`), not its raw position
// in the session's `sets` array — that position shifts whenever a new set
// (warmup or working) is inserted ahead of others, which used to misalign
// every planned lookup behind the insertion point.
function mainLiftPlannedSets(block: PsBlock, dayId: number, weekNumber: number, exerciseName: string): PlannedSetInfo[] | null {
  const week = block.weeks.find((w) => w.weekNumber === weekNumber);
  if (!week) return null;
  const dayBlocks = week.days[dayId as keyof typeof week.days] ?? [];
  const ex = dayBlocks.find((e) => e.isMainLift && e.exerciseName === exerciseName);
  if (!ex) return null;
  const flat: PlannedSetInfo[] = [];
  for (const g of ex.groups) {
    if (g.isWarmup) continue;
    const rpe = g.prescribedRir != null ? round1(10 - g.prescribedRir) : null;
    const info: PlannedSetInfo = {
      percent: g.actualPercent,
      plannedWeightKg: halfToKg(g.weightHalf),
      rpeLabel: rpe != null ? String(rpe) : null,
      rpeStatus: g.estimatedRir != null ? rirStatus(g.estimatedRir) : null,
    };
    for (let i = 0; i < g.sets; i++) flat.push(info);
  }
  return flat;
}

// A logged set the user manually added beyond this exercise's prescribed
// count (e.g. an extra top-set rep) has no plan entry of its own — repeat
// the last prescribed working set's %TM/RPE rather than showing nothing,
// since it's almost always meant as "one more at the same target."
function plannedForSet(planned: PlannedSetInfo[] | null, set: SetLogDto & { label: string }): PlannedSetInfo | null {
  if (!planned || planned.length === 0 || set.isWarmup) return null;
  const workingNumber = Number(set.label);
  if (!Number.isFinite(workingNumber) || workingNumber < 1) return null;
  const idx = Math.min(workingNumber - 1, planned.length - 1);
  return planned[idx];
}

// Locked set-row column ratios and focused-card layout — hand-tuned
// on-device and reported back, same numbers as components/SetRow.tsx.
const SET_ROW_COL_FR = { weight: 1.7, reps: 1, tm: 1, rpe: 0.5 }; // must mirror SetRow.tsx's COL_FR
const LOCKED_CARD_LAYOUT = { iconSize: 70, titleFontSize: 20, timerFontSize: 15, buttonScale: 1.4, cardPaddingY: 14, cardRadius: 22 };

export default function ActiveSession() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  // Opened from Home's feed (`?readonly=1`) — view-only, matching what's
  // actually logged, with every mutating control hidden. Editing a workout is
  // only reachable from Profile's "Previous workouts" list.
  const [searchParams] = useSearchParams();
  const readOnly = searchParams.get("readonly") === "1";
  // Exercise/activity picking now happens on their own dedicated pages
  // (ExercisePickerPage / AddActivityPickerPage) instead of an inline
  // overlay — they hand back their pick via navigate state the same way
  // WorkoutBuilderPage's own "pickedExerciseIds" round trip already works.
  useEffect(() => {
    const state = location.state as {
      pickedExerciseIds?: string[];
      pickedExercises?: Exercise[];
      pickedActivity?: ActivityDto;
      meta?: { replaceEntryId?: string; warmupCooldownPick?: "warmup" | "cooldown" };
    } | null;
    if (!state?.pickedExerciseIds?.length && !state?.pickedActivity) return;
    const replaceEntryId = state.meta?.replaceEntryId;
    const warmupCooldownPick = state.meta?.warmupCooldownPick;
    if (warmupCooldownPick && state.pickedActivity) {
      // Came back from the warm-up/finisher card's "Browse more" — resolve
      // into that card's own persisted state, not the generic pending-
      // activities list (this pick is still just a lightweight suggestion).
      const patch = warmupCooldownPick === "warmup" ? patchWarmupCardState : patchCooldownCardState;
      patch({ selectedActivityId: state.pickedActivity.id });
      navigate({ pathname: location.pathname, search: location.search }, { replace: true });
      return;
    }
    if (replaceEntryId && state.pickedExercises?.[0]) {
      // Came back from "replace exercise" (a full-page library pick, not the
      // inline swap picker) — repoint that specific entry instead of adding
      // a new one.
      handleReplaceFromPicker(replaceEntryId, state.pickedExercises[0]);
    } else if (state.pickedExercises?.length) {
      // The picker already had the full objects in hand — use them directly
      // instead of re-fetching the whole library just to look up ids we
      // already know. Only falls back to a fetch if an older/other caller
      // only sent ids (e.g. WorkoutBuilderPage's own round trip).
      handleAddExercises(state.pickedExercises);
    } else if (state.pickedExerciseIds?.length) {
      getExercises()
        .then((all) => {
          const chosen = all.filter((e) => state.pickedExerciseIds!.includes(e.id));
          if (chosen.length) handleAddExercises(chosen);
        })
        .catch((e) => setError((e as Error).message));
    }
    if (state.pickedActivity) handleSelectFreeformActivity(state.pickedActivity);
    navigate({ pathname: location.pathname, search: location.search }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state]);
  // Set by the feed's PR achievement chip ("New 5RM PR" → tap it, land here
  // with that exact exercise already opened) instead of a generic session
  // link that drops you at the top of a possibly long workout.
  const highlightExerciseId = searchParams.get("highlightExercise");
  const highlightAppliedRef = useRef(false);
  // Set by Block Health's per-set rows — same deep-link idea as
  // highlightExercise above, but down to the exact set, so a lifter tapping
  // a missed set there lands on that literal row instead of just the
  // exercise it belongs to.
  const highlightSetId = searchParams.get("highlightSet");
  // Block Health already knows whether this set hit its planned reps —
  // passed through so the flash itself reads as pass/fail at a glance
  // instead of a neutral "here's the row" highlight every time.
  const highlightSetStatus = searchParams.get("highlightSetStatus");
  const highlightSetAppliedRef = useRef(false);
  const { confirm, dialog } = useConfirm();
  const { weightUnit, distanceUnit } = useUserUnits();
  // Viewing/editing a session that isn't the globally active one (e.g. a
  // past workout, or this one in read-only mode) still has the OTHER
  // workout's FloatingWorkoutBar floating on top — reserve the same extra
  // bottom space every other page does, so it doesn't cover "Add activity"/
  // "Add photo" near the bottom.
  const hasFloatingBar = useActiveWorkoutBar();
  const [session, setSession] = useState<SessionDto | null>(null);
  const [resolvedDay, setResolvedDay] = useState<ResolvedDay | null>(null);
  const [programType, setProgramType] = useState<ProgramType | null>(null);
  const [dayChangesState, setDayChangesState] = useState<"pending" | "applying" | "applied" | "skipped">("pending");
  const [error, setError] = useState<string | null>(null);
  const scrollRestoredRef = useRef(false);
  // Like/comment state for the completed-workout social bar at the bottom —
  // seeded from the GET response, then owned locally so a like/comment
  // doesn't need a full session reload to reflect.
  const [selfId, setSelfId] = useState<string | null>(null);
  const [likeCount, setLikeCount] = useState(0);
  const [commentCount, setCommentCount] = useState(0);
  const [likedByMe, setLikedByMe] = useState(false);
  const [showComments, setShowComments] = useState(false);
  useEffect(() => {
    getUser()
      .then((u) => setSelfId(u.id))
      .catch(() => {});
  }, []);

  // Every notes field on this page (exercise-entry notes, activity-card
  // notes) only saves on blur — fine for switching focus to another field,
  // but a phone lock or app-switch mid-sentence doesn't reliably fire blur
  // before the page gets frozen, silently losing whatever was typed. Force
  // a blur (which runs that field's own existing save) the moment the page
  // is about to go out of view, instead of waiting for one that might never
  // come.
  useEffect(() => {
    function flushFocusedNotes() {
      const active = document.activeElement;
      if (active instanceof HTMLTextAreaElement) active.blur();
    }
    function onVisibilityChange() {
      if (document.hidden) flushFocusedNotes();
    }
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", flushFocusedNotes);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", flushFocusedNotes);
    };
  }, []);
  useEffect(() => {
    if (!session) return;
    setLikeCount(session.likeCount ?? 0);
    setCommentCount(session.commentCount ?? 0);
    setLikedByMe(session.likedByMe ?? false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.id]);

  // Restores scroll position after returning from "View in library" on an
  // exercise row, or "Replace activity" — both a real route change, so this
  // page unmounts/remounts.
  useEffect(() => {
    if (scrollRestoredRef.current || !session) return;
    scrollRestoredRef.current = true;
    const y = consumeReturnScroll();
    if (!y) return;
    const scrollToTarget = () => window.scrollTo(0, y);
    // A single rAF isn't always enough — session.entries renders synchronously,
    // but per-exercise async data (previous records, images) can still grow
    // the page's real height after that first paint. Restoring immediately
    // against a still-short page clamps the scroll to whatever max it allows
    // at that instant (often near the top on a long workout with an
    // in-progress exercise further up), and nothing re-applies it once the
    // rest of the content streams in and the page actually grows tall enough.
    // Re-trying a couple more times over the next moment catches that.
    requestAnimationFrame(() => requestAnimationFrame(scrollToTarget));
    const t1 = window.setTimeout(scrollToTarget, 150);
    const t2 = window.setTimeout(scrollToTarget, 400);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [session]);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [editingDate, setEditingDate] = useState(false);
  // Inactivity reminder — compares real timestamps on every tick rather than
  // relying on one long-lived setTimeout, which browsers throttle/suspend in
  // a backgrounded tab. A plain timer could miss the 10-minute mark entirely
  // (or fire wildly late) while the tab is hidden; checking elapsed wall-clock
  // time on each (possibly delayed) tick still gets it right whenever the tab
  // next runs. `fireCountRef` counts how many 10-minute reminders have
  // already fired since the last real update — dismissing the banner doesn't
  // reset it, so staying idle keeps getting reminded every 10 minutes (20,
  // 30, ...) instead of going silent after the first one. Only
  // `markActivity` resets it, since that's what actually means "no longer
  // idle."
  const lastActivityAtRef = useRef(Date.now());
  const inactivityFireCountRef = useRef(0);
  const [showInactivityReminder, setShowInactivityReminder] = useState(false);
  const INACTIVITY_THRESHOLD_MS = 10 * 60 * 1000;

  function markActivity() {
    lastActivityAtRef.current = Date.now();
    inactivityFireCountRef.current = 0;
    setShowInactivityReminder(false);
  }
  const [showInfoModal, setShowInfoModal] = useState(false);
  // Whether the name/stats header follows you while scrolling — a plain
  // per-session UI preference (not worth a DB column), on by default.
  const headerStickyStorageKey = `gym-tracker-header-sticky-${id}`;
  const [headerSticky, setHeaderSticky] = useState(() => {
    if (!id) return true;
    try {
      const raw = sessionStorage.getItem(headerStickyStorageKey);
      return raw === null ? true : raw === "1";
    } catch {
      return true;
    }
  });
  useEffect(() => {
    if (!id) return;
    try {
      sessionStorage.setItem(headerStickyStorageKey, headerSticky ? "1" : "0");
    } catch {
      // non-critical
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [headerSticky, id]);
  // Session-scoped pause — persisted the same way restTimers/workoutSettings
  // are, since there's no DB column for it. `accumMs` is every past pause's
  // duration added up; `pausedAt` (while paused) is the start of the current
  // one, so elapsed time can subtract "time spent paused" without ever
  // touching `session.date` itself.
  const pauseStorageKey = `gym-tracker-pause-${id}`;
  const [pauseState, setPauseState] = useState<{ paused: boolean; pausedAt: number | null; accumMs: number }>(() => {
    if (!id) return { paused: false, pausedAt: null, accumMs: 0 };
    try {
      const raw = sessionStorage.getItem(pauseStorageKey);
      return raw ? JSON.parse(raw) : { paused: false, pausedAt: null, accumMs: 0 };
    } catch {
      return { paused: false, pausedAt: null, accumMs: 0 };
    }
  });
  useEffect(() => {
    if (!id) return;
    try {
      sessionStorage.setItem(pauseStorageKey, JSON.stringify(pauseState));
    } catch {
      // non-critical — worst case the pause state resets on next load
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pauseState, id]);
  function togglePause() {
    setPauseState((prev) => {
      if (prev.paused) {
        const extra = prev.pausedAt ? Date.now() - prev.pausedAt : 0;
        return { paused: false, pausedAt: null, accumMs: prev.accumMs + extra };
      }
      return { ...prev, paused: true, pausedAt: Date.now() };
    });
  }
  const [editingDuration, setEditingDuration] = useState(false);
  const [previousRecords, setPreviousRecords] = useState<Record<string, number | null>>({});
  const [celebration, setCelebration] = useState<{ badges: number[]; exerciseName: string } | null>(null);
  const [lastBestSets, setLastBestSets] = useState<Record<string, { weight: number; reps: number } | null>>({});
  // Persisted the same way pauseState is (sessionStorage, keyed by session
  // id) — plain useState/useRef here used to mean leaving this page (e.g.
  // tapping into another exercise's detail, or just backgrounding/returning)
  // fully unmounted it and silently reset a running timed-set stopwatch to
  // zero, since a fresh mount gets fresh refs/state with no memory of what
  // was running before.
  const timingStorageKey = `gym-tracker-timing-${id}`;
  const [timingState, setTimingState] = useState<{ setId: string | null; startedAt: number | null; accumMs: number; paused: boolean }>(() => {
    if (!id) return { setId: null, startedAt: null, accumMs: 0, paused: false };
    try {
      const raw = sessionStorage.getItem(timingStorageKey);
      return raw ? JSON.parse(raw) : { setId: null, startedAt: null, accumMs: 0, paused: false };
    } catch {
      return { setId: null, startedAt: null, accumMs: 0, paused: false };
    }
  });
  useEffect(() => {
    if (!id) return;
    try {
      sessionStorage.setItem(timingStorageKey, JSON.stringify(timingState));
    } catch {
      // non-critical — worst case the running timer resets on next load
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timingState, id]);
  const [editingTimeSetId, setEditingTimeSetId] = useState<string | null>(null);
  // Timed sets have no SetTypeSheet entry point at all (their row has no
  // spare column for a tappable type badge like SetRow's) — this is a
  // top-level id instead, same pattern as editingTimeSetId, so tapping the
  // set's number/label opens the same sheet (type + Move up/down + Remove)
  // non-timed sets already get.
  const [timedTypeSheetSetId, setTimedTypeSheetSetId] = useState<string | null>(null);
  // Which exercise entry's notes box is currently showing the "character
  // limit reached" nudge — that textarea is uncontrolled (defaultValue +
  // onBlur save), so there's no per-entry `notes` state to key this off of
  // other than the entry id itself.
  const [notesWarningEntryId, setNotesWarningEntryId] = useState<string | null>(null);
  const [timerNow, setTimerNow] = useState(Date.now());
  const [pendingFreeformActivities, setPendingFreeformActivities] = useState<
    { key: string; activity: ActivityDto; minutes: number; notes: string; distance: string }[]
  >([]);
  const pendingActivityRef = useRef<HTMLDivElement>(null);
  // Every Power Split block-day workout gets a finisher activity seeded as a
  // pending activity card right after the last exercise — same as picking it
  // via "+ Add Activity" — so it's visible and editable throughout the
  // workout instead of being silently logged only at Finish. Defaults to
  // "Cycling, 10 min" until the lifter swaps it for something else and opts
  // (via the finish-review prompt) to keep that as the new default, saved in
  // `workoutSettings.psFinisherActivity`.
  const psCyclingSeededRef = useRef(false);
  // What got seeded this session — compared against what's actually left in
  // `pendingFreeformActivities`/logged by finish time to detect a swap, and
  // checked by `handleDismissFreeformActivity`/`handleReplaceSessionActivity`
  // so dismissing or replacing THIS specific card (not some unrelated
  // freeform activity) can mark it resolved below. `key` is only ever set
  // within the mount that actually created the pending card — after a
  // remount there's no live pending entry for it to match against anyway.
  const psSeededFinisherRef = useRef<{ key?: string; id: string; name: string; icon: string | null } | null>(null);
  // Both persisted past a remount (sessionStorage, not state/refs) — "Replace"
  // navigates away to the activity picker and back, which fully unmounts
  // this page and loses everything in-memory (`pendingFreeformActivities`,
  // the refs above). Without these:
  //  - the seed effect below has no way to tell "the lifter deliberately got
  //    rid of this" from "fresh page load, nothing's happened yet" and would
  //    just re-seed the default finisher alongside whatever was just picked
  //    as its replacement — two cards instead of one.
  //  - the finish-review swap-detection effect would have no record of what
  //    the ORIGINAL seeded activity even was once `psSeededFinisherRef` reset
  //    to null on remount, so it could never recognize a swap happened at
  //    all — the "keep this as your finisher?" prompt just silently never
  //    appeared.
  const psFinisherResolvedStorageKey = id ? `gym-tracker-ps-finisher-resolved-${id}` : null;
  const psFinisherSeedStorageKey = id ? `gym-tracker-ps-finisher-seed-${id}` : null;
  useEffect(() => {
    if (!session || readOnly) return;
    if (psCyclingSeededRef.current) return;
    if (!isPowerSplitBlockWorkout(session)) return;
    // Restore what was originally seeded, even on a mount that won't reseed
    // the card itself (resolved) — the finish-review diff still needs it.
    if (!psSeededFinisherRef.current && psFinisherSeedStorageKey) {
      try {
        const raw = sessionStorage.getItem(psFinisherSeedStorageKey);
        if (raw) psSeededFinisherRef.current = JSON.parse(raw);
      } catch {
        // non-critical — worst case the finish-review swap prompt just won't fire
      }
    }
    if (psFinisherResolvedStorageKey && localStorage.getItem(psFinisherResolvedStorageKey) === "1") {
      psCyclingSeededRef.current = true;
      return;
    }
    const preferred = workoutSettings.psFinisherActivity;
    const fallbackName = preferred?.name ?? "Cycling";
    // Reopening an already-finished/in-progress session that already has
    // this logged for real shouldn't add a second, duplicate pending one.
    if (session.activityLogs.some((l) => l.activity.name === fallbackName)) return;
    psCyclingSeededRef.current = true;
    getActivities(fallbackName)
      .then((matches) => {
        const activity = matches.find((a) => a.name === fallbackName) ?? matches[0];
        if (!activity) return;
        const key = crypto.randomUUID();
        const seed = { key, id: activity.id, name: activity.name, icon: activity.icon };
        psSeededFinisherRef.current = seed;
        try {
          if (psFinisherSeedStorageKey) sessionStorage.setItem(psFinisherSeedStorageKey, JSON.stringify({ id: seed.id, name: seed.name, icon: seed.icon }));
        } catch {
          // non-critical — worst case the finish-review swap prompt just won't fire after a remount
        }
        setPendingFreeformActivities((prev) => (prev.some((p) => p.activity.id === activity.id) ? prev : [...prev, { key, activity, minutes: preferred?.minutes ?? 10, notes: "", distance: "" }]));
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.id]);
  // Once every set in the workout is checked off, there's always one more
  // thing to do — either a pending activity (e.g. the cycling finisher) or
  // just tapping Finish. Surface whichever one applies: scroll down to the
  // activity card so it isn't missed below the fold, or (handled where
  // Finish itself renders) glow the button instead.
  const allSetsJustDone =
    !!session && session.entries.length > 0 && session.entries.every((e) => e.sets.length > 0 && e.sets.every((s) => s.isDone));
  useEffect(() => {
    if (!allSetsJustDone || readOnly || pendingFreeformActivities.length === 0) return;
    pendingActivityRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [allSetsJustDone, readOnly, pendingFreeformActivities.length]);
  // The full activity library — the warm-up/cooldown cards' "Change" picker
  // can swap to anything here, not just a short basic-cardio list.
  const [warmupCooldownActivities, setWarmupCooldownActivities] = useState<ActivityDto[]>([]);
  useEffect(() => {
    getActivities().then(setWarmupCooldownActivities).catch(() => {});
  }, []);
  const warmupDefaultActivity =
    warmupCooldownActivities.find((a) => a.name === WARMUP_DEFAULT_ACTIVITY_NAME) ?? warmupCooldownActivities[0];
  const cooldownDefaultActivity =
    warmupCooldownActivities.find((a) => a.name === FINISHER_DEFAULT_ACTIVITY_NAME) ?? warmupCooldownActivities[0];
  // The activity picked/added/done state and checklist progress for each
  // card — lifted out of WarmupCooldownCard and persisted so "+ Add
  // exercise" (a real route change to ExercisePickerPage and back) doesn't
  // wipe it out from under the lifter.
  const warmupCardStateKey = id ? `gym-tracker-warmup-card-${id}` : null;
  const cooldownCardStateKey = id ? `gym-tracker-cooldown-card-${id}` : null;
  const [warmupCardState, setWarmupCardStateRaw] = useWarmupCardState(warmupCardStateKey, 5);
  const [cooldownCardState, setCooldownCardStateRaw] = useWarmupCardState(cooldownCardStateKey, 10);
  function patchWarmupCardState(patch: Partial<WarmupCardState>) {
    setWarmupCardStateRaw((prev) => ({ ...prev, ...patch }));
  }
  function patchCooldownCardState(patch: Partial<WarmupCardState>) {
    setCooldownCardStateRaw((prev) => ({ ...prev, ...patch }));
  }
  // Each card is fully dismissed (the X) at most once per session —
  // localStorage, not state, so it survives the navigate-away-and-back
  // remount the same way the Power Split finisher's resolved flag does.
  // The activity pick/checklist inside the card is NOT tracked here — it's
  // a lightweight reminder (see WarmupCooldownCard), self-contained and
  // reset on remount same as any other local component state.
  const warmupResolvedKey = id ? `gym-tracker-warmup-resolved-${id}` : null;
  const cooldownResolvedKey = id ? `gym-tracker-cooldown-resolved-${id}` : null;
  const [warmupResolved, setWarmupResolved] = useState(() => !!warmupResolvedKey && localStorage.getItem(warmupResolvedKey) === "1");
  const [cooldownResolved, setCooldownResolved] = useState(() => !!cooldownResolvedKey && localStorage.getItem(cooldownResolvedKey) === "1");
  function markWarmupResolved() {
    if (warmupResolvedKey) {
      try {
        localStorage.setItem(warmupResolvedKey, "1");
      } catch {
        // non-critical — worst case the card reappears after a reload
      }
    }
    setWarmupResolved(true);
  }
  function markCooldownResolved() {
    if (cooldownResolvedKey) {
      try {
        localStorage.setItem(cooldownResolvedKey, "1");
      } catch {
        // non-critical — worst case the card reappears after a reload
      }
    }
    setCooldownResolved(true);
  }
  // "At the beginning" — only while nothing's been logged yet this session;
  // once a single set is checked off, re-showing "start with light cardio"
  // would just be in the way of a workout already under way.
  const noSetsLoggedYet = session ? session.entries.every((e) => e.sets.every((s) => !s.isDone)) : true;
  const sessionInProgress = session?.status === "in_progress";
  // Drag-to-reorder among sibling pending activities (e.g. a freshly-added
  // warm-up pick sitting above the Power Split finisher) — same rAF/
  // slot-math pattern as the exercise-entry and set drag handles above,
  // just reordering this plain client-side array directly instead of
  // PATCHing a server orderIndex, since nothing here is logged yet.
  const [draggingPendingKey, setDraggingPendingKey] = useState<string | null>(null);
  const [pendingDragOrder, setPendingDragOrder] = useState<string[] | null>(null);
  const pendingDragStateRef = useRef<{ key: string } | null>(null);
  const pendingRowRefs = useRef(new Map<string, HTMLElement>());
  const displayedPendingActivities = pendingDragOrder
    ? pendingDragOrder.map((k) => pendingFreeformActivities.find((p) => p.key === k)).filter((p): p is (typeof pendingFreeformActivities)[number] => !!p)
    : pendingFreeformActivities;
  function handlePendingActivityDragPointerDown(key: string, e: React.PointerEvent) {
    e.stopPropagation();
    e.preventDefault();
    if (pendingDragStateRef.current) return;
    const pointerId = e.pointerId;
    const order = pendingFreeformActivities.map((p) => p.key);
    const index = order.indexOf(key);
    const elOrNull = pendingRowRefs.current.get(key);
    if (!elOrNull || index < 0) return;
    const el: HTMLElement = elOrNull;

    const startRect = el.getBoundingClientRect();
    const neighborKey = order[index + 1] ?? order[index - 1];
    const neighborEl = neighborKey ? pendingRowRefs.current.get(neighborKey) : undefined;
    const slotHeight = neighborEl ? Math.abs(neighborEl.getBoundingClientRect().top - startRect.top) || startRect.height + 12 : startRect.height + 12;
    const startOrder = order;
    const n = startOrder.length;
    const posOrder = startOrder.map((_, i) => i);
    let currentSlot = index;

    pendingDragStateRef.current = { key };
    setDraggingPendingKey(key);
    const startY = e.clientY;
    let latestY = e.clientY;
    let rafId: number | null = null;
    const DRAG_ARM_PX = 8;
    let armed = false;
    let armY = 0;

    el.style.transition = "none";
    el.style.zIndex = "10";
    el.style.position = "relative";
    el.style.boxShadow = "var(--shadow-md)";

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function processFrame() {
      rafId = null;
      if (!pendingDragStateRef.current) return;
      const y = latestY;
      if (!armed) {
        if (Math.abs(y - startY) < DRAG_ARM_PX) {
          el.style.transform = `translateY(${y - startY}px) scale(1.02)`;
          return;
        }
        armed = true;
        armY = y;
      }
      let desiredSlot = index + Math.round((y - armY) / slotHeight);
      if (desiredSlot < 0) desiredSlot = 0;
      if (desiredSlot > n - 1) desiredSlot = n - 1;

      if (desiredSlot !== currentSlot) {
        const originalIdx = posOrder[currentSlot];
        posOrder.splice(currentSlot, 1);
        posOrder.splice(desiredSlot, 0, originalIdx);
        currentSlot = desiredSlot;
        setPendingDragOrder(posOrder.map((i) => startOrder[i]));
      }

      const committedShift = (currentSlot - index) * slotHeight;
      el.style.transform = `translateY(${y - startY - committedShift}px) scale(1.02)`;
    }

    function onMove(ev: PointerEvent) {
      if (ev.pointerId !== pointerId || !pendingDragStateRef.current) return;
      ev.preventDefault();
      latestY = ev.clientY;
      if (rafId == null) rafId = requestAnimationFrame(processFrame);
    }

    function onUp(ev: PointerEvent) {
      if (ev.pointerId !== pointerId) return;
      pendingDragStateRef.current = null;
      if (rafId != null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      setDraggingPendingKey(null);
      document.body.style.overflow = prevOverflow;
      el.style.transition = "none";
      el.style.transform = "";
      el.style.boxShadow = "";
      el.style.position = "";
      el.style.zIndex = "";
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);

      const finalOrder = posOrder.map((i) => startOrder[i]);
      setPendingDragOrder(null);
      setPendingFreeformActivities((prev) => finalOrder.map((k) => prev.find((p) => p.key === k)).filter((p): p is (typeof prev)[number] => !!p));
    }

    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }
  // Restored from localStorage so navigating away (e.g. to Home via the
  // floating bar) and back doesn't reset the page to the first exercise —
  // the whole page unmounts/remounts on that round trip, so plain React
  // state can't survive it the way it does for in-page focus changes.
  const [focusedEntryId, setFocusedEntryId] = useState<string | null>(() => {
    try {
      return id ? localStorage.getItem(`gym-tracker-focus-${id}`) : null;
    } catch {
      return null;
    }
  });
  // Drag-to-reorder the collapsed exercise list — pointer-events based (not a
  // gesture library) to stay dependency-free, same convention as SwipeToDelete.
  // `dragOrder` is the live-reordered entry-id array shown while dragging;
  // `null` means "use the server's orderIndex" (the normal, non-dragging state).
  const [draggingEntryId, setDraggingEntryId] = useState<string | null>(null);
  const [dragOrder, setDragOrder] = useState<string[] | null>(null);
  // Guards against a second pointerdown starting a new drag while one's
  // already in flight (e.g. a touchscreen laptop firing both a real touch
  // pointer sequence and a synthetic compatibility-mouse one for one
  // physical drag — same fix as WorkoutBuilderPage's own drag handle).
  const dragStateRef = useRef<{ entryId: string } | null>(null);
  const rowRefs = useRef(new Map<string, HTMLElement>());
  // Same grip-handle drag-to-reorder, one level down: sets within a single
  // entry. `dragSetOrder` only ever applies to the one entry mid-drag (keyed
  // by entryId) since two entries' sets can never be mid-drag at once.
  const [draggingSetId, setDraggingSetId] = useState<string | null>(null);
  const [dragSetOrder, setSetDragOrder] = useState<{ entryId: string; order: string[] } | null>(null);
  const setDragStateRef = useRef<{ entryId: string; setId: string } | null>(null);
  const setRowRefs = useRef(new Map<string, HTMLElement>());
  // Tapping a collapsed exercise expands it in place, but on a long workout
  // that card can land well below the viewport (or above it, scrolled past) —
  // without this it reads as "nothing happened" / "jumped to the top" rather
  // than opening the exercise you actually tapped.
  const focusedCardRef = useRef<HTMLDivElement>(null);
  // Height of the sticky header (name/Finish row + date + stats grid) —
  // measured so the scroll-into-view effect below can keep the focused
  // card's top edge clear of it instead of tucking the exercise name/photo
  // underneath, which is what `block: "center"` alone did.
  const stickyHeaderRef = useRef<HTMLDivElement>(null);
  // The stats grid (Duration/Sets/Volume) has its own, independently
  // toggleable sticky-ness (headerSticky) — separate from the title/Finish
  // row above it, which always stays stuck. Measured so the stats grid's
  // own `top` offset lines it up directly under the title row, and so the
  // scroll-into-view effect below can account for its height too, only when
  // it's actually stuck.
  const statsGridRef = useRef<HTMLDivElement>(null);
  const [titleBarHeight, setTitleBarHeight] = useState(0);
  useEffect(() => {
    function measure() {
      if (stickyHeaderRef.current) setTitleBarHeight(stickyHeaderRef.current.getBoundingClientRect().height);
    }
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [session?.name]);
  const scrollFrameRef = useRef<number | null>(null);
  // Which way the focused exercise last moved — drives the slide-in direction
  // on the open card (ported from the design's `focusDir`/`slideAnim`): 1 when
  // moving to a later exercise (slides in from the right), -1 for an earlier
  // one (from the left), 0 for a direct jump from the collapsed-row list (no
  // directional slide, just a fade).
  const [focusDir, setFocusDir] = useState<0 | 1 | -1>(0);
  // Which exercise is currently choosing a superset partner — opens a picker
  // listing every other exercise in the session (not just the next one), so
  // the user picks who to link with.
  const [linkPickerForEntryId, setLinkPickerForEntryId] = useState<string | null>(null);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const [showFinishSummary, setShowFinishSummary] = useState(false);
  // Shown on top of the finish summary, once, only on an actual tier
  // change — a routine finish just gets the inline XP card.
  const [showLevelUpBurst, setShowLevelUpBurst] = useState(false);
  // Shown first, as soon as "Finish" is tapped — the unfinished-set count
  // and the day-change diff, with a way back to the workout, before
  // anything is actually committed.
  const [showFinishReview, setShowFinishReview] = useState(false);
  // The Power Split block this session belongs to, fetched once as soon as
  // the session loads (not just at finish) — the live set rows need it for
  // the %TM/RPE columns below, and the finish-review accessory diff reuses
  // this same fetch instead of hitting the API again.
  const [psLiveBlock, setPsLiveBlock] = useState<PsBlock | null>(null);
  const [psLiveDayId, setPsLiveDayId] = useState<number | null>(null);
  const [psLiveWeekNumber, setPsLiveWeekNumber] = useState<number | null>(null);
  useEffect(() => {
    if (!session) return;
    const parsed = parsePowerSplitSessionName(session);
    if (!parsed) {
      setPsLiveBlock(null);
      return;
    }
    listPowerSplitBlocks()
      .then((summaries) => summaries.find((b) => b.blockNumber === parsed.blockNumber))
      .then((summary) => (summary ? getPowerSplitBlock(summary.id) : null))
      .then((block) => {
        if (!block) return;
        setPsLiveBlock(block);
        setPsLiveDayId(parsed.dayId);
        setPsLiveWeekNumber(parsed.weekNumber);
      })
      .catch(() => {});
  }, [session?.id]);
  // Power Split weight carry-forward (accessories AND main lifts) — only
  // computed/shown for block-day sessions; null means "not applicable or
  // still loading".
  const [psAccessoryDiffs, setPsAccessoryDiffs] = useState<AccessoryWeightDiff[] | null>(null);
  // Warm-up count and exercise-order changes — reviewed in the same Finish
  // screen as the weight diffs above, instead of an immediate mid-workout
  // toast, so there's one place to confirm every "carry this forward?"
  // decision before the workout actually ends.
  const [psWarmupDiffs, setPsWarmupDiffs] = useState<PsWarmupCountDiff[] | null>(null);
  const [psOrderDiff, setPsOrderDiff] = useState<PsOrderDiff | null>(null);
  useEffect(() => {
    if (!showFinishReview || !session || !psLiveBlock || psLiveDayId == null || psLiveWeekNumber == null) return;
    setPsAccessoryDiffs(computeAccessoryWeightDiffs(session, psLiveBlock, psLiveDayId, psLiveWeekNumber));
    setPsWarmupDiffs(computePsWarmupCountDiffs(session, psLiveBlock, psLiveDayId, psLiveWeekNumber));
    setPsOrderDiff(computePsOrderDiff(session, psLiveBlock, psLiveDayId, psLiveWeekNumber));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showFinishReview]);
  // Power Split finisher swap — if the seeded finisher activity (Cycling, or
  // whatever's already saved as the preferred one) got swapped for a
  // different single activity this session, offer to remember that choice
  // for future Power Split workouts. Only fires when exactly one freeform
  // activity (pending or logged) remains and it isn't the seeded one —
  // anything more ambiguous (the seeded one is still there, or several
  // activities were logged) is left alone rather than guessed at.
  const [psFinisherSwap, setPsFinisherSwap] = useState<{
    from: { id: string; name: string; icon: string | null };
    to: { id: string; name: string; icon: string | null; minutes: number };
    keep: boolean;
  } | null>(null);
  useEffect(() => {
    if (!showFinishReview || !session) return;
    const seeded = psSeededFinisherRef.current;
    if (!seeded || !isPowerSplitBlockWorkout(session)) {
      setPsFinisherSwap(null);
      return;
    }
    const touched = [
      ...session.activityLogs.map((l) => ({ id: l.activityId, name: l.activity.name, icon: l.activity.icon, minutes: Math.round((l.durationSec ?? 0) / 60) })),
      ...pendingFreeformActivities.map((p) => ({ id: p.activity.id, name: p.activity.name, icon: p.activity.icon, minutes: p.minutes })),
    ];
    if (touched.some((a) => a.id === seeded.id) || touched.length !== 1) {
      setPsFinisherSwap(null);
      return;
    }
    const to = touched[0];
    setPsFinisherSwap({ from: seeded, to, keep: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showFinishReview]);
  // Full-screen overlays — lock background scroll while open, same as every
  // other modal/overlay in the app.
  useEffect(() => {
    if (!showFinishSummary && !showFinishReview) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [showFinishSummary, showFinishReview]);
  const [mediaBusy, setMediaBusy] = useState(false);
  // Sequential crop/zoom/rotate step for newly-picked photos — one file at a
  // time via ImageCropper (same tool bodyweight/avatar photos already use),
  // with the rest of a multi-select queued up in `cropQueueRef` and brought
  // in one after another as each crop finishes or is skipped.
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const cropQueueRef = useRef<File[]>([]);
  // Which photo/video in the gallery is open full-screen — null means closed.
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  // Per-exercise rest duration, session-scoped — but seeded from
  // `exerciseRestDefaults` below (each exercise's own remembered value,
  // persisted server-side) rather than starting empty every time, so e.g.
  // Bench Press's 3-minute rest carries over into the next workout instead
  // of resetting to the one global default.
  const [restDurations, setRestDurations] = useState<Record<string, number>>({});
  const [exerciseRestDefaults, setExerciseRestDefaultsState] = useState<Record<string, number>>({});
  useEffect(() => {
    getExerciseRestDefaults()
      .then(setExerciseRestDefaultsState)
      .catch(() => {});
  }, []);
  // Seeds each entry's rest duration from its exercise's remembered default
  // the first time it's seen — `restOwnerId` collapses a superset to its
  // shared key, and the `ownerId in next` check means this never clobbers a
  // value already set earlier in this same session (manually, or by an
  // earlier run of this same effect).
  useEffect(() => {
    if (!session) return;
    setRestDurations((prev) => {
      let next = prev;
      for (const entry of session.entries) {
        const ownerId = restOwnerId(entry.id);
        if (ownerId in next) continue;
        const def = exerciseRestDefaults[entry.exerciseId];
        if (def == null) continue;
        if (next === prev) next = { ...prev };
        next[ownerId] = def;
      }
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, exerciseRestDefaults]);
  // These are the user's standing preferences (default rest, auto-start-rest,
  // overload hints, supersets), not this one workout's — a single localStorage
  // key shared across every session, so whatever's changed in the sheet here
  // carries forward into every future workout until touched again, rather
  // than resetting each time (and rather than being lost once the tab closes,
  // the way sessionStorage would).
  const settingsStorageKey = "gym-tracker-workout-settings";
  const [workoutSettings, setWorkoutSettings] = useState<WorkoutSettings>(() => {
    try {
      const raw = localStorage.getItem(settingsStorageKey);
      return raw ? { ...DEFAULT_WORKOUT_SETTINGS, ...JSON.parse(raw) } : DEFAULT_WORKOUT_SETTINGS;
    } catch {
      return DEFAULT_WORKOUT_SETTINGS;
    }
  });
  const [showSettingsSheet, setShowSettingsSheet] = useState(false);
  useEffect(() => {
    try {
      localStorage.setItem(settingsStorageKey, JSON.stringify(workoutSettings));
    } catch {
      // non-critical — worst case this preference change doesn't stick
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workoutSettings]);
  // Once a card has actually appeared this session, it stays up — as a
  // record of what was suggested/added/checked off — even once the
  // condition that first triggered it is no longer true (the lifter logs
  // their first real set, or un-checks a set that had made the workout read
  // as fully done). Only the X actually hides it. Persisted so "shown"
  // survives the navigate-away-and-back remount too, same as "resolved".
  const warmupShownKey = id ? `gym-tracker-warmup-shown-${id}` : null;
  const cooldownShownKey = id ? `gym-tracker-cooldown-shown-${id}` : null;
  const [warmupShown, setWarmupShown] = useState(() => !!warmupShownKey && localStorage.getItem(warmupShownKey) === "1");
  const [cooldownShown, setCooldownShown] = useState(() => !!cooldownShownKey && localStorage.getItem(cooldownShownKey) === "1");
  const canShowWarmup = !readOnly && sessionInProgress && workoutSettings.suggestWarmupCooldown && !warmupResolved && warmupCooldownActivities.length > 0;
  const canShowCooldown = !readOnly && sessionInProgress && workoutSettings.suggestWarmupCooldown && !cooldownResolved && warmupCooldownActivities.length > 0;
  useEffect(() => {
    if (warmupShown || !canShowWarmup || !noSetsLoggedYet) return;
    if (warmupShownKey) {
      try {
        localStorage.setItem(warmupShownKey, "1");
      } catch {
        // non-critical
      }
    }
    setWarmupShown(true);
  }, [warmupShown, canShowWarmup, noSetsLoggedYet, warmupShownKey]);
  useEffect(() => {
    if (cooldownShown || !canShowCooldown || !allSetsJustDone) return;
    if (cooldownShownKey) {
      try {
        localStorage.setItem(cooldownShownKey, "1");
      } catch {
        // non-critical
      }
    }
    setCooldownShown(true);
  }, [cooldownShown, canShowCooldown, allSetsJustDone, cooldownShownKey]);
  // Hidden from real users until this feature is properly finished — stays
  // visible on the dev instance to keep working on it.
  const showWarmupCard = canShowWarmup && warmupShown && isDevInstance();
  const showCooldownCard = canShowCooldown && cooldownShown && isDevInstance();
  // Rest timers live here (keyed by entry id), NOT inside ExerciseRestTimer —
  // that component only ever renders for the focused exercise, so if it owned
  // the countdown itself, switching focus to a different exercise mid-rest
  // would unmount it and silently kill the timer. Keeping the state here lets
  // a timer keep ticking in the background no matter which exercise is
  // currently expanded.
  //
  // Each timer stores an absolute `endsAt` timestamp (while running) rather
  // than a decrementing counter, and is mirrored to sessionStorage (not
  // localStorage — see below) keyed by session id. A counter reset to 0 the
  // moment this component unmounted — navigating back to Home and returning
  // to the session silently lost every running rest timer. An absolute end
  // time survives both the unmount and a full page reload: `remaining` is
  // always derived as `endsAt - now`, so it reads correctly no matter how
  // long the component was gone. `remaining` on the stored record itself is
  // only authoritative while `paused`.
  //
  // sessionStorage, not localStorage: localStorage is shared with the
  // offline-cache layer (lib/offline.ts), which can legitimately fill the
  // ~5-10MB per-origin quota on a phone with enough workout history —
  // `safeSetItem` swallows that quota error on purpose (so it can't crash the
  // page), but that meant a full write failure here was silent too: the
  // in-memory timer kept counting down fine for the rest of that visit (so
  // completing a set and watching the bar appear always worked), but nothing
  // actually reached storage, so navigating away and back read back nothing
  // and the bar was simply gone. sessionStorage has its own, separate quota
  // that this app barely touches, and still covers the actual use case here
  // (surviving an in-app navigate-away-and-back within the same tab/session).
  const restStorageKey = `gym-tracker-rest-timers-${id}`;
  const [restTimers, setRestTimers] = useState<Record<string, { endsAt: number; remaining: number; paused: boolean }>>(() => {
    if (!id) return {};
    try {
      return JSON.parse(sessionStorage.getItem(restStorageKey) ?? "{}");
    } catch {
      return {};
    }
  });
  const [restTick, setRestTick] = useState(Date.now());
  // Holds the entry id being edited (not the owner id) so this can be
  // opened either from the floating rest bar (via barOwnerId, which IS an
  // owner id already) or from any exercise card ahead of time — before the
  // user has even completed a set on it — via the card's own menu.
  const [editingRestDurationFor, setEditingRestDurationFor] = useState<string | null>(null);

  // Program-day exercises are normally auto-re-added by `load()` whenever
  // they're missing from the session (so a freshly-started session gets its
  // whole day populated). That auto-add would silently resurrect a program
  // exercise the user just deleted on their next load/reload, so explicitly
  // removed ones are tracked here (persisted per-session, same pattern as the
  // rest timers above) and `load()` skips re-adding anything in this set.
  const removedSlotsStorageKey = `gym-tracker-removed-slots-${id}`;
  const [removedSlotExerciseIds, setRemovedSlotExerciseIds] = useState<string[]>(() => {
    if (!id) return [];
    try {
      return JSON.parse(localStorage.getItem(removedSlotsStorageKey) ?? "[]");
    } catch {
      return [];
    }
  });

  useEffect(() => {
    if (!id) return;
    if (removedSlotExerciseIds.length === 0) localStorage.removeItem(removedSlotsStorageKey);
    else safeSetItem(removedSlotsStorageKey, JSON.stringify(removedSlotExerciseIds));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [removedSlotExerciseIds, id]);

  const removedActivitiesStorageKey = `gym-tracker-removed-activities-${id}`;
  const [removedActivityIds, setRemovedActivityIds] = useState<string[]>(() => {
    if (!id) return [];
    try {
      return JSON.parse(localStorage.getItem(removedActivitiesStorageKey) ?? "[]");
    } catch {
      return [];
    }
  });

  useEffect(() => {
    if (!id) return;
    if (removedActivityIds.length === 0) localStorage.removeItem(removedActivitiesStorageKey);
    else safeSetItem(removedActivitiesStorageKey, JSON.stringify(removedActivityIds));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [removedActivityIds, id]);

  useEffect(() => {
    if (!id) return;
    try {
      if (Object.keys(restTimers).length === 0) sessionStorage.removeItem(restStorageKey);
      else sessionStorage.setItem(restStorageKey, JSON.stringify(restTimers));
    } catch (e) {
      console.warn(`sessionStorage.setItem("${restStorageKey}") failed — continuing without it`, e);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restTimers, id]);

  function liveRemaining(t: { endsAt: number; remaining: number; paused: boolean }): number {
    return t.paused ? t.remaining : Math.max(0, Math.ceil((t.endsAt - restTick) / 1000));
  }

  // A superset shares one rest timer, attributed to the LAST exercise in the
  // group — ported from the design's `gOwn` (`ex.ss ? w.exercises.filter(e =>
  // e.ss === ex.ss).slice(-1)[0] : ex`). You only actually rest once you've
  // worked through every exercise in the rotation, so starting/pausing/
  // skipping rest from ANY member of a group operates on that one shared key,
  // and every member's UI reads the same key for display.
  function restOwnerId(entryId: string): string {
    const entry = session?.entries.find((e) => e.id === entryId);
    if (!entry?.supersetGroup) return entryId;
    const group = session!.entries.filter((e) => e.supersetGroup === entry.supersetGroup).sort((a, b) => a.orderIndex - b.orderIndex || a.id.localeCompare(b.id));
    return group[group.length - 1]?.id ?? entryId;
  }

  function startRest(entryId: string) {
    const ownerId = restOwnerId(entryId);
    const seconds = restDurations[ownerId] ?? workoutSettings.defaultRestSeconds;
    // Replace the whole record rather than merging — only one rest timer
    // should ever be running. Completing several sets back-to-back (e.g.
    // two different exercises within the same couple of seconds) used to
    // leave each exercise's own timer running concurrently, with the bar
    // arbitrarily picking whichever had the most time left; now the most
    // recently completed set always wins and is the only one counting down.
    setRestTimers((prev) => {
      // The server-side scheduled push is keyed per owner and outlives this
      // local state — replacing the record here without also canceling
      // whichever OTHER owner's push was still pending left it firing later
      // regardless, arriving as a "rest's over" notification for a timer the
      // app had already silently abandoned (and the UI no longer shows) once
      // you'd moved on to a different exercise.
      Object.keys(prev).forEach((id) => {
        if (id !== ownerId) cancelRestEndPush(id);
      });
      return { [ownerId]: { endsAt: Date.now() + seconds * 1000, remaining: seconds, paused: false } };
    });
    scheduleRestEndPush(ownerId, seconds, session?.entries.find((e) => e.id === ownerId)?.exercise.name ?? null);
  }

  function skipRest(entryId: string) {
    const ownerId = restOwnerId(entryId);
    setRestTimers((prev) => {
      if (!(ownerId in prev)) return prev;
      const next = { ...prev };
      delete next[ownerId];
      return next;
    });
    cancelRestEndPush(ownerId);
  }

  function setRestDuration(entryId: string, seconds: number) {
    const ownerId = restOwnerId(entryId);
    setRestDurations((prev) => ({ ...prev, [ownerId]: seconds }));
    setRestTimers((prev) => {
      const t = prev[ownerId];
      if (!t) return prev;
      return { ...prev, [ownerId]: t.paused ? { ...t, remaining: seconds } : { ...t, endsAt: Date.now() + seconds * 1000, remaining: seconds } };
    });
    // Only an ACTIVE countdown has a pending push to reschedule — editing
    // the default for next time (no timer running yet) has nothing to push.
    if (restTimers[ownerId] && !restTimers[ownerId].paused) {
      scheduleRestEndPush(ownerId, seconds, session?.entries.find((e) => e.id === ownerId)?.exercise.name ?? null);
    }
    // This is the one explicit "set rest time" edit — remembered against the
    // exercise itself (not just this entry/session) so it's the default
    // again next time, anywhere. The superset-shared owner's own exercise is
    // what gets credited, same as what the UI displays/edits.
    const ownerExerciseId = session?.entries.find((e) => e.id === ownerId)?.exerciseId;
    if (ownerExerciseId) {
      setExerciseRestDefaultsState((prev) => ({ ...prev, [ownerExerciseId]: seconds }));
      setExerciseRestDefault(ownerExerciseId, seconds).catch(() => {});
    }
  }

  // +/- 15s nudges the ACTIVE countdown directly (unlike setRestDuration,
  // which also changes what the next rest will default to) — floors at 1s
  // rather than letting it hit 0, since hitting 0 here would instantly expire
  // the timer instead of just shortening it.
  function adjustRest(entryId: string, deltaSeconds: number) {
    const ownerId = restOwnerId(entryId);
    setRestTimers((prev) => {
      const t = prev[ownerId];
      if (!t) return prev;
      const current = liveRemaining(t);
      const next = Math.max(1, current + deltaSeconds);
      scheduleRestEndPush(ownerId, next, session?.entries.find((e) => e.id === ownerId)?.exercise.name ?? null);
      return { ...prev, [ownerId]: t.paused ? { ...t, remaining: next } : { ...t, endsAt: Date.now() + next * 1000, remaining: next } };
    });
  }

  // One interval for the whole in-progress session (not per-timer) — re-ticks
  // the clock used to derive `liveRemaining` and drops any timer that's
  // finished. Tied only to session status, so it isn't torn down/rebuilt by
  // focus changes or by timers starting/stopping.
  useEffect(() => {
    if (!session || session.status !== "in_progress") return;
    // Deliberately does NOT delete expired timers — an expired-but-still-
    // present entry is what lets the bottom bar keep showing "rest's over,
    // here's your next set" (rather than just vanishing) even across a
    // navigate-away-and-back round trip, since restTimers is the one piece of
    // rest state that's mirrored to sessionStorage. `liveRemaining` already
    // clamps at 0, and `skipRest`/a fresh `startRest` are what actually clear
    // an entry out.
    const interval = window.setInterval(() => setRestTick(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [session?.status]);

  const focusedRestTimer = focusedEntryId ? restTimers[restOwnerId(focusedEntryId)] : undefined;
  const restRemaining = focusedRestTimer ? liveRemaining(focusedRestTimer) : null;

  // The floating bottom rest bar tracks whichever rest timer is actually
  // running — NOT whichever exercise happens to be focused/expanded right
  // now. It used to be scoped to `focusedEntryId`, which made it vanish any
  // time focus moved away from the resting exercise (collapsing that card,
  // swiping to another one, or — since `focusedEntryId` is restored from
  // localStorage on remount and can legitimately differ from whichever
  // exercise started the rest — simply navigating away and back). Picking
  // the longest-remaining active timer (same approach as the always-on
  // FloatingWorkoutBar) means the bar reflects the real rest state
  // regardless of what's on screen.
  const activeRestEntry = Object.entries(restTimers)
    .map(([ownerId, t]) => ({ ownerId, remaining: liveRemaining(t) }))
    .filter((x) => x.remaining > 0)
    .sort((a, b) => b.remaining - a.remaining)[0];
  // When nothing's actively counting down, fall back to whichever timer most
  // recently expired (highest `endsAt`) — NOT `Object.keys(restTimers)[0]`,
  // which is just insertion order. Rest timers are deliberately never deleted
  // once expired (see the comment above), so by the second exercise of the
  // workout that "first key" was some long-earlier exercise, not the one that
  // just finished resting — showing its (likely already fully logged) sets as
  // "all done" instead of the new one's.
  const mostRecentlyEndedOwnerId = Object.entries(restTimers)
    .filter(([, t]) => !t.paused)
    .sort((a, b) => b[1].endsAt - a[1].endsAt)[0]?.[0];
  const barOwnerId = activeRestEntry?.ownerId ?? mostRecentlyEndedOwnerId ?? null;
  const barIsActive = !!activeRestEntry;
  const barJustEnded = !barIsActive && barOwnerId != null;
  // Fires exactly once on the false->true edge, not on every render while
  // still ended — the ref tracks the previous value so a re-render from an
  // unrelated state change (e.g. the 1s rest tick) doesn't replay the sound.
  const prevBarJustEndedRef = useRef(false);
  useEffect(() => {
    if (barJustEnded && !prevBarJustEndedRef.current) {
      playRestEndSound();
      // Covers being out of the app/screen locked when rest ends — the
      // in-app sound above only reaches you if the tab's actually open.
      showRestEndNotification(barEntry?.exercise.name);
    }
    prevBarJustEndedRef.current = barJustEnded;
  }, [barJustEnded]);
  const barEntry = barOwnerId ? session?.entries.find((e) => e.id === barOwnerId) : undefined;
  // A superset's rest timer is keyed to the LAST exercise in the group
  // (restOwnerId), but that exercise can finish its own sets before its
  // partner(s) do — checking only its sets claimed "all done" the moment
  // IT ran out, even with a whole other exercise's sets still pending.
  // Search every group member (in order) for the first undone set instead.
  const barGroup = barEntry?.supersetGroup
    ? session?.entries.filter((e) => e.supersetGroup === barEntry.supersetGroup).sort((a, b) => a.orderIndex - b.orderIndex || a.id.localeCompare(b.id)) ?? []
    : barEntry
    ? [barEntry]
    : [];
  let nextSetForBar: ReturnType<typeof withSetLabels>[number] | undefined;
  let nextSetEntryForBar: EntryDto | undefined;
  for (const e of barGroup) {
    const found = withSetLabels(e.sets).find((s) => !s.isDone);
    if (found) {
      nextSetForBar = found;
      nextSetEntryForBar = e;
      break;
    }
  }

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    load(id, () => cancelled);
    return () => {
      cancelled = true;
    };
  }, [id]);

  // Only one exercise is shown in full at a time — the rest collapse to a
  // single summary row. Default focus to the first exercise, and if that one
  // gets removed/finished away, fall back to whatever is now first.
  useEffect(() => {
    if (!session) return;
    const sorted = session.entries.slice().sort((a, b) => a.orderIndex - b.orderIndex || a.id.localeCompare(b.id));
    if (sorted.length === 0) {
      setFocusedEntryId(null);
      return;
    }
    if (!focusedEntryId || !sorted.some((e) => e.id === focusedEntryId)) {
      setFocusDir(0);
      setFocusedEntryId(sorted[0].id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.entries]);

  // Deep-link from the feed's PR chip (or the exercise history list's "jump
  // to this workout") — jump straight to the exercise that earned the PR
  // instead of whatever the normal default-focus logic above would have
  // picked. Applied once per page load (not every time `entries` happens to
  // change) so manually moving focus away from it afterward sticks.
  useEffect(() => {
    if (!session || !highlightExerciseId || highlightAppliedRef.current) return;
    const entry = session.entries.find((e) => e.exerciseId === highlightExerciseId);
    if (!entry) return;
    highlightAppliedRef.current = true;
    setFocusDir(0);
    setFocusedEntryId(entry.id);
    // `setFocusedEntryId` is a no-op re-render (not a real state change) if
    // this exact session was ever opened before in this browser with this
    // same exercise already the last-focused one (focusedEntryId's initial
    // state restores from localStorage) — a very real case for a *completed*
    // session, since whatever was focused the moment the lifter hit Finish
    // is exactly what gets persisted. The scroll effect below only reacts to
    // `focusedEntryId` actually *changing*, so on that no-op visit it never
    // reruns at all, and the page is left wherever the SPA route change
    // happened to leave window.scrollY (client-side routing doesn't reset
    // scroll to 0 the way a real page load does) — which can easily land
    // mid-card, well past this exercise's own header. Scheduling the same
    // scroll-and-correct sequence here too, unconditionally, means this
    // deep link always re-positions the page regardless of whether the
    // focus state itself changed.
    const frame1 = requestAnimationFrame(() => {
      const frame2 = requestAnimationFrame(() => scrollToFocusedCardRef.current());
      deepLinkScrollFrameRef.current = frame2;
    });
    deepLinkScrollFrameRef.current = frame1;
    const correction1 = window.setTimeout(() => scrollToFocusedCardRef.current(), 250);
    const correction2 = window.setTimeout(() => scrollToFocusedCardRef.current(), 700);
    return () => {
      if (deepLinkScrollFrameRef.current != null) cancelAnimationFrame(deepLinkScrollFrameRef.current);
      window.clearTimeout(correction1);
      window.clearTimeout(correction2);
    };
  }, [session, highlightExerciseId]);

  // Once the highlighted exercise's card has expanded (above) and this
  // exact set's row exists in the DOM, scroll to it and flash it briefly.
  // Polls instead of relying on a single effect tick — the card's own
  // expand/scroll runs a couple of rAFs after focus changes, so the row
  // isn't guaranteed to exist yet the instant this effect first fires.
  useEffect(() => {
    if (!session || !highlightSetId || highlightSetAppliedRef.current) return;
    let attempts = 0;
    let timeoutId: number;
    const tryFlash = () => {
      const el = document.getElementById(`set-${highlightSetId}`);
      if (el) {
        highlightSetAppliedRef.current = true;
        el.scrollIntoView({ block: "center" });
        // Starts as a bright flash so the exact row is unmistakable, then
        // settles down to a dim persistent tint instead of fading away to
        // nothing — the set stays visibly marked (pass/fail color) for as
        // long as the page is open, not just for the first couple seconds.
        const flashColor = highlightSetStatus === "missed" ? "var(--danger)" : "var(--neon)";
        el.style.borderRadius = "16px";
        el.style.transition = "background-color 1.2s ease";
        el.style.backgroundColor = `color-mix(in srgb, ${flashColor} 28%, transparent)`;
        window.setTimeout(() => {
          el.style.transition = "background-color 1.8s ease";
          el.style.backgroundColor = `color-mix(in srgb, ${flashColor} 20%, transparent)`;
        }, 2600);
        return;
      }
      attempts++;
      if (attempts < 20) timeoutId = window.setTimeout(tryFlash, 100);
    };
    timeoutId = window.setTimeout(tryFlash, 300);
    return () => window.clearTimeout(timeoutId);
  }, [session, highlightSetId]);

  // The actual scroll-to-focused-card calculation, kept in a ref (not state)
  // so the deep-link effect above can invoke the latest version of it
  // directly and unconditionally — it can't just depend on `focusedEntryId`
  // changing the way the effect below does, since restoring a previously-
  // persisted focus that happens to already equal the deep-linked exercise
  // is a legitimate no-op re-render, and the page still needs repositioning
  // on that visit.
  const scrollToFocusedCardRef = useRef(() => {});
  scrollToFocusedCardRef.current = () => {
    const card = focusedCardRef.current;
    if (!card) return;
    // `block: "center"` used to let the sticky header overlay the top of
    // the newly-focused card (its name/photo would land underneath the
    // header since scrollIntoView has no idea a sticky element is
    // covering part of the viewport) — reserving the header's real
    // height as scroll-margin and scrolling to "start" instead keeps the
    // exercise's top actually visible. Computed and applied as a manual
    // `window.scrollTo` rather than CSS `scroll-margin-top` +
    // `scrollIntoView` — some mobile browsers (older Android WebView/
    // Safari builds) don't honor scroll-margin on an element scrolled via
    // `scrollIntoView`, so the card landed flush with the viewport top,
    // hidden under the sticky header, until the user scrolled down a bit
    // more by hand to clear it. Computing the target scroll position
    // directly has no such dependency.
    const headerHeight =
      (stickyHeaderRef.current?.getBoundingClientRect().height ?? 0) +
      (headerSticky ? statsGridRef.current?.getBoundingClientRect().height ?? 0 : 0);
    const cardTop = card.getBoundingClientRect().top + window.scrollY;
    // Instant, not "smooth" — stepping forward collapses the
    // previously-focused card above the new target in the very same
    // paint this scroll reacts to. A *smooth* scroll samples its target
    // position across several frames while that collapse is still
    // settling, so the scroll distance itself kept changing mid-flight —
    // compounded with the new card's own `gt-slide-l` CSS entrance
    // animation running at the same time, two independently-animating
    // motions stacked and read as a jarring crop/zoom. An instant jump
    // has nothing to desync from; the slide-in animation alone already
    // carries the sense of motion.
    window.scrollTo({ top: Math.max(0, cardTop - headerHeight - 12), behavior: "auto" });
  };
  const deepLinkScrollFrameRef = useRef<number | null>(null);

  // Scroll whichever exercise just became focused into view — tapping a
  // collapsed row far down the list expands it in place, not at the top, so
  // the page needs to follow it there rather than leaving the user looking at
  // whatever used to be on screen.
  useEffect(() => {
    if (!focusedEntryId) return;
    // Double rAF, not one — stepping focus FORWARD (to a later exercise)
    // collapses the previously-focused card, which usually sits ABOVE the
    // new target in the list, shrinking it from a full card down to a small
    // row in the very same render. A single rAF could fire before that
    // collapse had actually been painted/laid out, so the scroll target was
    // measured against the old (taller) layout and landed short — stepping
    // BACKWARD never showed this, since what collapses there sits BELOW the
    // new target and doesn't move it. The extra frame waits for that layout
    // to settle first (same pattern used for ExerciseLibraryPage's scroll
    // restore, for the same class of reason).
    const frame1 = requestAnimationFrame(() => {
      const frame2 = requestAnimationFrame(() => scrollToFocusedCardRef.current());
      scrollFrameRef.current = frame2;
    });
    scrollFrameRef.current = frame1;
    return () => {
      if (scrollFrameRef.current != null) cancelAnimationFrame(scrollFrameRef.current);
    };
  }, [focusedEntryId]);

  useEffect(() => {
    if (!id) return;
    try {
      if (focusedEntryId) safeSetItem(`gym-tracker-focus-${id}`, focusedEntryId);
      else localStorage.removeItem(`gym-tracker-focus-${id}`);
    } catch {
      // ignore — worst case focus just doesn't survive a remount
    }
  }, [id, focusedEntryId]);

  // Called from the "Finished — next exercise" button, and automatically
  // once an exercise's last set is checked off: collapses the current
  // exercise and expands the next one that still has work left. Skips past
  // any already-fully-done entry instead of landing on it — with a
  // superset or a reordered list it's easy for the literal next-in-order
  // entry to already be finished, which previously meant auto-advance
  // dumped the user right onto a done exercise instead of continuing to
  // one they actually still need to do (or, if that done entry happened to
  // be last, straight to the "finish workout" state despite real sets
  // still remaining earlier in the list).
  function focusNextEntry(currentEntryId: string) {
    if (!session) return;
    const sorted = session.entries.slice().sort((a, b) => a.orderIndex - b.orderIndex || a.id.localeCompare(b.id));
    const currentIndex = sorted.findIndex((e) => e.id === currentEntryId);
    const next = sorted.slice(currentIndex + 1).find((e) => e.sets.some((s) => !s.isDone));
    setFocusDir(1);
    setFocusedEntryId(next ? next.id : null);
  }

  // Prev/next caret buttons + swipe inside the open card — ported from the
  // design's `goF(d)` (Gym Tracker App.dc.html ~L1283): moves focus by one
  // position in either direction without closing back to the collapsed list.
  function stepFocus(currentEntryId: string, direction: 1 | -1) {
    if (!session) return;
    const sorted = session.entries.slice().sort((a, b) => a.orderIndex - b.orderIndex || a.id.localeCompare(b.id));
    const currentIndex = sorted.findIndex((e) => e.id === currentEntryId);
    const nextIndex = currentIndex + direction;
    if (nextIndex < 0 || nextIndex >= sorted.length) return;
    setFocusDir(direction);
    setFocusedEntryId(sorted[nextIndex].id);
  }

  // Grip-handle drag-to-reorder for the collapsed exercise list — rAF-
  // throttled with direct DOM transform mutation for the dragged row, same
  // technique as WorkoutBuilderPage's plan-list drag. The previous version
  // called `setDragOrder` (a full re-render/re-sort of every collapsed row)
  // on EVERY raw pointermove event, which fires far faster than the screen
  // can paint — on a list of 8-12 exercises that was enough dropped frames
  // to read as "the drag isn't smooth, it blocks/stalls partway through".
  // Now the expensive reorder only happens when the target slot actually
  // changes; the per-pixel follow-the-finger motion is a plain style mutation
  // that never touches React at all.
  function handleDragHandlePointerDown(entryId: string, e: React.PointerEvent) {
    e.stopPropagation();
    e.preventDefault();
    if (dragStateRef.current) return;
    const pointerId = e.pointerId;
    const order = sortedEntries.map((en) => en.id);
    const index = order.indexOf(entryId);
    const elOrNull = rowRefs.current.get(entryId);
    if (!elOrNull || index < 0) return;
    const el: HTMLElement = elOrNull;

    const startRect = el.getBoundingClientRect();
    const neighborId = order[index + 1] ?? order[index - 1];
    const neighborEl = neighborId ? rowRefs.current.get(neighborId) : undefined;
    const slotHeight = neighborEl ? Math.abs(neighborEl.getBoundingClientRect().top - startRect.top) || startRect.height + 8 : startRect.height + 8;
    const startOrder = order;
    const n = startOrder.length;
    const posOrder = startOrder.map((_, i) => i); // indices into startOrder, in current visual order
    let currentSlot = index;

    dragStateRef.current = { entryId };
    setDraggingEntryId(entryId);
    const startY = e.clientY;
    let latestY = e.clientY;
    let rafId: number | null = null;
    // A plain tap on the handle still fires a pointermove or two from natural
    // touch jitter — without a minimum-movement deadzone, that jitter alone
    // could cross the rounding boundary into the next slot and commit a
    // one-slot reorder on what the user experienced as just a tap. Below this
    // threshold the row visually follows the finger (so a real drag still
    // feels immediate) but never commits a slot change. Once armed, slot math
    // switches to a delta from the Y position *at the moment of arming*
    // rather than the original absolute-position formula (anchored off a
    // `getBoundingClientRect()` snapshot taken before any touch feedback/
    // scroll settling) — that absolute anchor could already be a few px off
    // by the time real movement starts, which was enough on some rows to put
    // the very first post-arm frame on the wrong side of the rounding
    // boundary and commit a slot change immediately on arming. Anchoring to
    // the live pointer at arm time means the first slot change always
    // requires a full slotHeight of movement beyond that point, with no
    // dependency on the earlier measurement being pixel-perfect.
    const DRAG_ARM_PX = 8;
    let armed = false;
    let armY = 0;

    el.style.transition = "none";
    el.style.zIndex = "10";
    el.style.position = "relative";
    el.style.boxShadow = "var(--shadow-md)";

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function processFrame() {
      rafId = null;
      if (!dragStateRef.current) return;
      const y = latestY;
      if (!armed) {
        if (Math.abs(y - startY) < DRAG_ARM_PX) {
          el.style.transform = `translateY(${y - startY}px) scale(1.02)`;
          return;
        }
        armed = true;
        armY = y;
      }
      let desiredSlot = index + Math.round((y - armY) / slotHeight);
      if (desiredSlot < 0) desiredSlot = 0;
      if (desiredSlot > n - 1) desiredSlot = n - 1;

      if (desiredSlot !== currentSlot) {
        const originalIdx = posOrder[currentSlot];
        posOrder.splice(currentSlot, 1);
        posOrder.splice(desiredSlot, 0, originalIdx);
        currentSlot = desiredSlot;
        setDragOrder(posOrder.map((i) => startOrder[i]));
      }

      const committedShift = (currentSlot - index) * slotHeight;
      el.style.transform = `translateY(${y - startY - committedShift}px) scale(1.02)`;
    }

    function onMove(ev: PointerEvent) {
      if (ev.pointerId !== pointerId || !dragStateRef.current) return;
      ev.preventDefault();
      latestY = ev.clientY;
      if (rafId == null) rafId = requestAnimationFrame(processFrame);
    }

    async function onUp(ev: PointerEvent) {
      if (ev.pointerId !== pointerId) return;
      dragStateRef.current = null;
      if (rafId != null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      setDraggingEntryId(null);
      document.body.style.overflow = prevOverflow;
      // No transition on the snap-back — the sibling rows already reflowed
      // instantly (no transition of their own), so animating only the
      // dropped row's return-to-zero made it visibly drift into place after
      // everything else had settled, reading as the list still being in motion.
      el.style.transition = "none";
      el.style.transform = "";
      el.style.boxShadow = "";
      el.style.position = "";
      el.style.zIndex = "";
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);

      const finalOrder = posOrder.map((i) => startOrder[i]);
      setDragOrder(null);
      if (!id || !session) return;
      const changed = finalOrder.some((eid, idx) => session.entries.find((se) => se.id === eid)?.orderIndex !== idx);
      if (!changed) return;
      try {
        await Promise.all(finalOrder.map((eid, idx) => patchEntry(eid, { orderIndex: idx })));
        await load(id);
      } catch (err) {
        setError((err as Error).message);
      }
    }

    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  // Identical rAF-throttled grip-handle drag as handleDragHandlePointerDown
  // above, one level down — reorders one entry's own sets instead of the
  // whole entry list. Commits via the reorder endpoint on drop since
  // `setNumber` (not array position) is what actually drives display/
  // logging order server-side — see handleMoveSet's version of this same
  // endpoint call.
  function handleSetDragPointerDown(entryId: string, order: string[], setId: string, e: React.PointerEvent) {
    e.stopPropagation();
    e.preventDefault();
    if (setDragStateRef.current) return;
    const pointerId = e.pointerId;
    const index = order.indexOf(setId);
    const elOrNull = setRowRefs.current.get(setId);
    if (!elOrNull || index < 0) return;
    const el: HTMLElement = elOrNull;

    const startRect = el.getBoundingClientRect();
    const neighborId = order[index + 1] ?? order[index - 1];
    const neighborEl = neighborId ? setRowRefs.current.get(neighborId) : undefined;
    const slotHeight = neighborEl ? Math.abs(neighborEl.getBoundingClientRect().top - startRect.top) || startRect.height + 6 : startRect.height + 6;
    const startOrder = order;
    const n = startOrder.length;
    const posOrder = startOrder.map((_, i) => i);
    let currentSlot = index;

    setDragStateRef.current = { entryId, setId };
    setDraggingSetId(setId);
    const startY = e.clientY;
    let latestY = e.clientY;
    let rafId: number | null = null;
    const DRAG_ARM_PX = 8;
    let armed = false;
    let armY = 0;

    el.style.transition = "none";
    el.style.zIndex = "10";
    el.style.position = "relative";
    el.style.boxShadow = "var(--shadow-md)";

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function processFrame() {
      rafId = null;
      if (!setDragStateRef.current) return;
      const y = latestY;
      if (!armed) {
        if (Math.abs(y - startY) < DRAG_ARM_PX) {
          el.style.transform = `translateY(${y - startY}px) scale(1.02)`;
          return;
        }
        armed = true;
        armY = y;
      }
      let desiredSlot = index + Math.round((y - armY) / slotHeight);
      if (desiredSlot < 0) desiredSlot = 0;
      if (desiredSlot > n - 1) desiredSlot = n - 1;

      if (desiredSlot !== currentSlot) {
        const originalIdx = posOrder[currentSlot];
        posOrder.splice(currentSlot, 1);
        posOrder.splice(desiredSlot, 0, originalIdx);
        currentSlot = desiredSlot;
        setSetDragOrder({ entryId, order: posOrder.map((i) => startOrder[i]) });
      }

      const committedShift = (currentSlot - index) * slotHeight;
      el.style.transform = `translateY(${y - startY - committedShift}px) scale(1.02)`;
    }

    function onMove(ev: PointerEvent) {
      if (ev.pointerId !== pointerId || !setDragStateRef.current) return;
      ev.preventDefault();
      latestY = ev.clientY;
      if (rafId == null) rafId = requestAnimationFrame(processFrame);
    }

    async function onUp(ev: PointerEvent) {
      if (ev.pointerId !== pointerId) return;
      setDragStateRef.current = null;
      if (rafId != null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      setDraggingSetId(null);
      document.body.style.overflow = prevOverflow;
      el.style.transition = "none";
      el.style.transform = "";
      el.style.boxShadow = "";
      el.style.position = "";
      el.style.zIndex = "";
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);

      const finalOrder = posOrder.map((i) => startOrder[i]);
      setSetDragOrder(null);
      if (!id || finalOrder.every((sid, idx) => startOrder[idx] === sid)) return;
      markActivity();
      try {
        await reorderSets(entryId, finalOrder);
        await load(id);
      } catch (err) {
        setError((err as Error).message);
      }
    }

    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  // Swipe handling for the open card's header area — ported from the design's
  // `sw`/`swEnd` (same section): a horizontal drag past 50px that's clearly
  // more horizontal than vertical (so a vertical scroll doesn't misfire it)
  // steps focus the same as the caret buttons.
  function handleSwipeStart(entryId: string, x: number, y: number) {
    swipeStartRef.current = { x, y };
  }
  function handleSwipeEnd(entryId: string, x: number, y: number) {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (!start) return;
    const dx = x - start.x;
    const dy = y - start.y;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.4) stepFocus(entryId, dx < 0 ? 1 : -1);
  }

  // Ask for notification permission as soon as a workout is actually running
  // — asking earlier (e.g. on page load for a not-yet-started session) would
  // fire the browser prompt before the user has any reason to grant it.
  // Subscribing to push right after is what lets the rest-end alert reach
  // this device even while the app's backgrounded/closed.
  useEffect(() => {
    if (session?.status !== "in_progress") return;
    requestNotificationPermission().then((granted) => {
      if (granted) ensurePushSubscribed();
    });
  }, [session?.status]);

  // Round the live countdown to the nearest 5s for notification purposes —
  // updating a shown notification every single second is unnecessary churn
  // (and risks Android treating rapid-fire updates as reason to re-alert);
  // the in-app UI already shows the exact second-by-second countdown.
  const restRemainingRounded = restRemaining == null || restRemaining <= 0 ? null : Math.max(5, Math.ceil(restRemaining / 5) * 5);

  // Keep the phone's notification shade in sync with whatever set the focused
  // exercise is currently on — this is the "live" notification the user asked
  // for (app name / exercise / set+weight+reps / Complete+Skip actions), a
  // rest countdown in place of that while the timer is actually running, or
  // an "all done here" status once every set in the focused exercise is
  // checked off. This is always exactly one `showWorkoutNotification` call
  // that updates the same tag in place — it deliberately never closes the
  // notification just because there's nothing to show for a moment, since
  // closing and later re-creating a tag'd notification counts as "new" to
  // Android and can make it alert again despite `silent: true`.
  useEffect(() => {
    if (!session || session.status !== "in_progress") return;
    const entry = session.entries.find((e) => e.id === focusedEntryId);
    if (!entry) {
      clearWorkoutNotification().catch(() => {});
      return;
    }
    const labeled = withSetLabels(entry.sets);
    const currentSet = labeled.find((s) => !s.isDone);

    // Keeping the notification shade in sync is a nice-to-have riding along
    // on every set completion, not something that should ever be able to
    // take the whole page down with it — a rejected promise from the
    // Notifications API (unsupported option combo, permission edge case,
    // etc.) is swallowed here instead of surfacing as an app-wide crash.
    const notify =
      currentSet && restRemainingRounded == null
        ? showWorkoutNotification({
            exerciseName: entry.exercise.name,
            entryId: entry.id,
            sessionId: session.id,
            status: {
              kind: "set",
              setLabel: currentSet.label,
              weight: toDisplayWeight(currentSet.weight, weightUnit),
              weightUnit,
              reps: currentSet.reps,
              setId: currentSet.id,
            },
          })
        : restRemainingRounded != null
          ? showWorkoutNotification({
              exerciseName: entry.exercise.name,
              entryId: entry.id,
              sessionId: session.id,
              status: { kind: "resting", remainingSeconds: restRemainingRounded },
            })
          : showWorkoutNotification({
              exerciseName: entry.exercise.name,
              entryId: entry.id,
              sessionId: session.id,
              status: { kind: "done" },
            });
    notify.catch((e) => console.error("Workout notification update failed", e));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.entries, session?.status, focusedEntryId, weightUnit, restRemainingRounded]);

  // Relay taps on the notification's action buttons back into the same
  // handlers the on-page UI already uses, so "Complete set" starts the real
  // rest timer and "Skip" advances focus exactly like the in-app buttons do.
  useEffect(() => {
    return onWorkoutNotificationAction((message) => {
      const entryId = message.data.entryId as string | undefined;
      const setId = message.data.setId as string | undefined;
      if (!entryId) return;
      const entry = session?.entries.find((e) => e.id === entryId);
      if (message.action === "complete" && entry && setId) {
        const set = entry.sets.find((s) => s.id === setId);
        if (set) handleToggleSetDone(entryId, set);
      } else if (message.action === "skip-rest") {
        skipRest(entryId);
      } else if (message.action === "skip") {
        focusNextEntry(entryId);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  useEffect(() => {
    if (!session) return;
    // A completed session's duration is fixed (date → finishedAt) — no
    // ticking needed, and nothing else was ever setting this for a finished
    // session, so the "Duration" stat silently read its 0 initial value
    // forever whenever this page was opened on an already-completed workout
    // (e.g. from Profile or from a Gallery photo's "View workout" button).
    if (session.status !== "in_progress") {
      const endedAt = session.finishedAt ? new Date(session.finishedAt).getTime() : new Date(session.date).getTime();
      setElapsedSeconds(Math.max(0, Math.floor((endedAt - new Date(session.date).getTime()) / 1000)));
      return;
    }
    const startedAt = new Date(session.date).getTime();
    const tick = () => {
      const now = Date.now();
      const livePauseMs = pauseState.paused && pauseState.pausedAt ? now - pauseState.pausedAt : 0;
      const elapsedMs = now - startedAt - pauseState.accumMs - livePauseMs;
      setElapsedSeconds(Math.max(0, Math.floor(elapsedMs / 1000)));
    };
    tick();
    const interval = window.setInterval(tick, 1000);
    return () => window.clearInterval(interval);
  }, [session?.date, session?.status, session?.finishedAt, pauseState]);

  // Fetch the "previous record" (last logged time from an earlier session)
  // for every timed exercise currently in this workout, once each.
  useEffect(() => {
    if (!session) return;
    const timedExerciseIds = Array.from(
      new Set(session.entries.filter((e) => e.exercise.isTimed).map((e) => e.exerciseId))
    ).filter((exId) => !(exId in previousRecords));
    if (timedExerciseIds.length === 0) return;
    timedExerciseIds.forEach((exId) => {
      getLastTimedSet(exId, session.id)
        .then((r) => setPreviousRecords((prev) => ({ ...prev, [exId]: r.seconds })))
        .catch(() => setPreviousRecords((prev) => ({ ...prev, [exId]: null })));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.entries]);

  // Same pattern, for the "Last time · X, Try Y" progressive-overload hint on
  // weighted (non-timed) exercises — fetched per exercise, once each.
  useEffect(() => {
    if (!session) return;
    const weightedExerciseIds = Array.from(
      new Set(session.entries.filter((e) => !e.exercise.isTimed).map((e) => e.exerciseId))
    ).filter((exId) => !(exId in lastBestSets));
    if (weightedExerciseIds.length === 0) return;
    weightedExerciseIds.forEach((exId) => {
      getLastBestSet(exId, session.id)
        .then((r) => setLastBestSets((prev) => ({ ...prev, [exId]: r.weight != null && r.reps != null ? { weight: r.weight, reps: r.reps } : null })))
        .catch(() => setLastBestSets((prev) => ({ ...prev, [exId]: null })));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.entries]);

  useEffect(() => {
    if (!timingState.setId || timingState.paused) return;
    const interval = window.setInterval(() => setTimerNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [timingState.setId, timingState.paused]);

  // "Still training?" reminder — only while actually in progress; stops
  // outright (interval cleared) the moment the workout ends, and resets
  // whenever markActivity() sees a real update. Checked every 15s rather
  // than every second since a few seconds' slop on a 10-minute threshold is
  // invisible to the user and this is cheap either way.
  useEffect(() => {
    if (!session || session.status !== "in_progress") return;
    lastActivityAtRef.current = Date.now();
    inactivityFireCountRef.current = 0;
    setShowInactivityReminder(false);
    const checkInactivity = () => {
      const nextThreshold = INACTIVITY_THRESHOLD_MS * (inactivityFireCountRef.current + 1);
      if (Date.now() - lastActivityAtRef.current < nextThreshold) return;
      inactivityFireCountRef.current += 1;
      setShowInactivityReminder(true);
      showInactivityReminderNotification().catch(() => {});
    };
    const interval = window.setInterval(checkInactivity, 15000);
    return () => window.clearInterval(interval);
  }, [session?.id, session?.status]);

  function startSetTimer(setId: string, entryId?: string) {
    setTimingState({ setId, startedAt: Date.now(), accumMs: 0, paused: false });
    setTimerNow(Date.now());
    // Starting the next timed set means any rest you were still "in" is
    // over in practice — leaving the countdown running behind it just left
    // a stale rest bar/notification ticking down for no reason.
    if (entryId) skipRest(entryId);
  }

  // Pause/resume only ever touch the clock, never the server — the elapsed
  // time is only actually saved once the set is marked done (see
  // handleToggleSetDone's isCurrentlyTiming branch below), same as it
  // always was for a timed set that was never paused.
  function pauseSetTimer() {
    setTimingState((prev) => {
      const extra = prev.startedAt != null ? Date.now() - prev.startedAt : 0;
      return { ...prev, startedAt: null, accumMs: prev.accumMs + extra, paused: true };
    });
  }

  function resumeSetTimer() {
    setTimingState((prev) => ({ ...prev, startedAt: Date.now(), paused: false }));
    setTimerNow(Date.now());
  }

  // Direct numeric edit of a timed set's recorded duration — the path used
  // when editing a completed workout, where there's no live clock to re-run.
  async function handleEditSetTime(setId: string, totalSeconds: number) {
    setEditingTimeSetId(null);
    markActivity();
    try {
      await patchSet(setId, { reps: Math.max(0, totalSeconds) });
      if (id) await load(id);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // An activity is logged the same way a set is: picking it from "+ Add
  // Activity" only selects which activity (no time entry yet) — it then sits
  // as its own pending card (PendingActivityCard) where the duration is
  // picked via the roulette and notes can be entered, same as an exercise,
  // before tapping Complete actually records it. Each pick gets its own
  // `key` (not the activity's own id) so picking the same activity more than
  // once — or picking one you already logged earlier in this workout —
  // always adds a new pending card instead of silently doing nothing.
  function handleSelectFreeformActivity(activity: ActivityDto) {
    setPendingFreeformActivities((prev) => [...prev, { key: crypto.randomUUID(), activity, minutes: 0, notes: "", distance: "" }]);
  }

  // See `psFinisherResolvedStorageKey`'s comment above — persists past a
  // remount so the seed effect never brings the default finisher back after
  // it's been deliberately dismissed or replaced.
  function markPsFinisherResolved() {
    if (!psFinisherResolvedStorageKey) return;
    try {
      localStorage.setItem(psFinisherResolvedStorageKey, "1");
    } catch {
      // non-critical — worst case the default finisher reappears after a reload
    }
  }

  function handleDismissFreeformActivity(key: string) {
    if (key === psSeededFinisherRef.current?.key) markPsFinisherResolved();
    setPendingFreeformActivities((prev) => prev.filter((p) => p.key !== key));
  }

  // "Replace activity" for all three activity-card flavors — removes the old
  // one (no confirm for a still-pending/planned pick, since nothing's been
  // logged yet; a confirm for an already-logged one, since it may carry
  // notes/duration worth not losing by accident) then sends the lifter to
  // the same picker "+ Add Activity" uses, so the replacement becomes a
  // fresh pending card to fill in rather than trying to silently carry the
  // old one's duration/notes across — those rarely make sense for a
  // different activity anyway (e.g. Cycling's distance field vs Jump Rope's).
  function handleReplaceFreeformActivity(key: string, excludeId: string) {
    handleDismissFreeformActivity(key);
    saveReturnScroll();
    navigate("/activities/pick", { state: { returnTo: `/session/${id}`, excludeIds: [excludeId] } });
  }

  function handleReplacePlannedActivity(activityId: string) {
    handleDismissPlannedActivity(activityId);
    saveReturnScroll();
    navigate("/activities/pick", { state: { returnTo: `/session/${id}`, excludeIds: [activityId] } });
  }

  async function handleReplaceSessionActivity(log: ActivityLogDto) {
    if (!id) return;
    const ok = await confirm(`Replace ${log.activity.name}? It'll be removed and you'll pick a new activity.`, "Replace");
    if (!ok) return;
    if (log.activityId === psSeededFinisherRef.current?.id) markPsFinisherResolved();
    const isPlannedActivity = resolvedDay?.activities.some((a) => a.activity.id === log.activityId) ?? false;
    try {
      if (isPlannedActivity) {
        const next = removedActivityIds.includes(log.activityId) ? removedActivityIds : [...removedActivityIds, log.activityId];
        safeSetItem(removedActivitiesStorageKey, JSON.stringify(next));
        setRemovedActivityIds(next);
      }
      try {
        await deleteActivityLog(log.id);
      } catch (e) {
        if (!/not found/i.test((e as Error).message)) throw e;
      }
      saveReturnScroll();
      navigate("/activities/pick", { state: { returnTo: `/session/${id}`, excludeIds: [log.activityId] } });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function handleCompleteFreeformActivity(key: string, activity: ActivityDto, sec: number, notes: string, distance: string) {
    if (!id) return;
    markActivity();
    hapticSetComplete();
    playSetCompleteSound();
    try {
      const now = new Date().toISOString();
      await startActivityLog(activity.id, id, {
        status: "completed",
        durationSec: sec,
        finishedAt: now,
        date: isInProgress ? now : session?.date,
        notes: notes.trim() || null,
        distance: distance ? toStoredDistance(Number(distance), distanceUnit) : null,
      });
      setPendingFreeformActivities((prev) => prev.filter((p) => p.key !== key));
      await load(id);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // Applies a patched ActivityLogDto straight into session state — no full
  // getSession()+getResolvedDay()+getProgram() reload. That chain (what
  // `load()` does) was the actual source of the visible delay on every
  // check/uncheck tap: the button sat waiting on 2-3 sequential network
  // round trips before the checkmark even moved. A single PATCH response
  // already has everything needed to patch the one log in place.
  function patchSessionActivityLog(updated: ActivityLogDto) {
    setSession((prev) => (prev ? { ...prev, activityLogs: prev.activityLogs.map((l) => (l.id === updated.id ? updated : l)) } : prev));
  }

  async function handleFinishSessionActivity(log: ActivityLogDto, distance: string, notes: string) {
    if (!id) return;
    markActivity();
    hapticSetComplete();
    playSetCompleteSound();
    // Optimistic — flip to completed locally right away, same as a SetRow's
    // own check toggle, instead of waiting on the PATCH to resolve first.
    patchSessionActivityLog({ ...log, status: "completed", notes: notes.trim() || null });
    try {
      // Re-completing after an uncheck must not touch durationSec — there's
      // no live timer driving it anymore (see SessionActivityCard), so
      // whatever's already saved (including anything the lifter edited via
      // the duration picker while unchecked) is the real value to keep.
      const updated = await updateActivityLog(log.id, {
        status: "completed",
        distance: distance ? toStoredDistance(Number(distance), distanceUnit) : null,
        notes: notes.trim() || null,
      });
      patchSessionActivityLog(updated);
    } catch (e) {
      setError((e as Error).message);
      load(id); // resync — the optimistic flip above may not match the server
    }
  }

  // Toggling the completed card's check back off — reverts status without
  // touching notes/distance/duration, same "nothing lost" guarantee as
  // unchecking a SetRow. `date` is left alone too: it stays wherever it was
  // originally started, same as a set's own weight/reps don't reset when you
  // uncheck and recheck it.
  async function handleUncompleteSessionActivity(log: ActivityLogDto) {
    if (!id) return;
    markActivity();
    patchSessionActivityLog({ ...log, status: "in_progress" });
    try {
      const updated = await updateActivityLog(log.id, { status: "in_progress" });
      patchSessionActivityLog(updated);
    } catch (e) {
      setError((e as Error).message);
      load(id);
    }
  }

  async function handleSaveSessionActivityDetails(log: ActivityLogDto, distance: string, notes: string) {
    if (!id) return;
    try {
      const updated = await updateActivityLog(log.id, {
        distance: distance ? toStoredDistance(Number(distance), distanceUnit) : null,
        notes: notes.trim() || null,
      });
      patchSessionActivityLog(updated);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function handleCompletePlannedActivity(activity: ActivityDto, sec: number, notes: string, distance: string) {
    if (!id) return;
    markActivity();
    hapticSetComplete();
    playSetCompleteSound();
    try {
      const now = new Date().toISOString();
      await startActivityLog(activity.id, id, {
        status: "completed",
        durationSec: sec,
        finishedAt: now,
        date: now,
        notes: notes.trim() || null,
        distance: distance ? toStoredDistance(Number(distance), distanceUnit) : null,
      });
      await load(id);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function handleDismissPlannedActivity(activityId: string) {
    const next = removedActivityIds.includes(activityId) ? removedActivityIds : [...removedActivityIds, activityId];
    safeSetItem(removedActivitiesStorageKey, JSON.stringify(next));
    setRemovedActivityIds(next);
  }

  async function handleUpdateSessionActivityDuration(log: ActivityLogDto, sec: number | null) {
    try {
      const updated = await updateActivityLog(log.id, { durationSec: sec ?? 0 });
      setSession((prev) => (prev ? { ...prev, activityLogs: prev.activityLogs.map((l) => (l.id === updated.id ? updated : l)) } : prev));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function handleDiscardSessionActivity(log: ActivityLogDto) {
    if (!id) return;
    const ok = await confirm(`Are you sure you want to discard this ${log.activity.name} entry?`);
    if (!ok) return;
    if (log.activityId === psSeededFinisherRef.current?.id) markPsFinisherResolved();
    const isPlannedActivity = resolvedDay?.activities.some((a) => a.activity.id === log.activityId) ?? false;
    try {
      if (isPlannedActivity) {
        // Without this, `load()`'s auto-start-missing-activities step would
        // just silently re-create this exact activity log on the very next
        // reload/refocus — this is what's recorded to stop that.
        const next = removedActivityIds.includes(log.activityId) ? removedActivityIds : [...removedActivityIds, log.activityId];
        safeSetItem(removedActivitiesStorageKey, JSON.stringify(next));
        setRemovedActivityIds(next);
      }
      try {
        await deleteActivityLog(log.id);
      } catch (e) {
        // Already gone server-side (e.g. a stale card left over from a
        // previous action) — the end result the user wants (card gone) is
        // the same either way, so just refresh instead of surfacing a 404.
        if (!/not found/i.test((e as Error).message)) throw e;
      }
      await load(id);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // For a program-day exercise, seed sets from the resolved %TM targets. For a
  // freeform addition: timed exercises (e.g. Plank) get 3 plain working sets
  // (no warmup — you don't "warm up" a hold-for-time move the same way);
  // everything else gets the standard 1 warmup + 2 working sets.
  function buildDefaultSetPayloads(exercise: { id: string; isTimed: boolean }, day: ResolvedDay | null) {
    const slot = day?.slots.find((s) => s.exercise.id === exercise.id);
    if (slot) {
      return slot.sets.map((target) => ({
        weight: target.resolvedWeight ?? 0,
        reps: target.targetReps ?? 0,
        isAmrap: target.isAmrap,
        isWarmup: target.isWarmup,
        isDropset: target.isDropset,
        plannedReps: target.targetReps ?? null,
        plannedWeight: target.resolvedWeight ?? null,
      }));
    }
    if (exercise.isTimed) {
      return [
        { weight: 0, reps: 0 },
        { weight: 0, reps: 0 },
        { weight: 0, reps: 0 },
      ];
    }
    return [
      { weight: 0, reps: 0, isWarmup: true },
      { weight: 0, reps: 0, isWarmup: false },
      { weight: 0, reps: 0, isWarmup: false },
    ];
  }

  // `isCancelled` guards against React 18 StrictMode's dev-only double-invoke
  // of effects: mount → cleanup → mount again fires this twice back-to-back.
  // Without a check here, both calls would see the same "no entries yet"
  // snapshot and both auto-add every program-day exercise — doubling every
  // exercise in the workout. The cleanup function below flips the first
  // call's flag before the second one starts, so only the surviving call
  // actually creates entries.
  async function load(sessionId: string, isCancelled: () => boolean = () => false): Promise<SessionDto | undefined> {
    try {
      const s = await getSession(sessionId);
      if (isCancelled()) return undefined;
      setSession(s);

      let day: ResolvedDay | null = null;
      if (s.programDayId) {
        try {
          day = await getResolvedDay(s.programDayId);
        } catch {
          // The routine day this session was started from has since been
          // edited/deleted (e.g. the day was removed from the routine, or
          // the whole routine was deleted) — the session itself is still
          // perfectly valid on its own, so don't fail the whole page load
          // over a dangling reference; just skip the "auto-add missing
          // exercises from the day" step below.
          day = null;
        }
        if (isCancelled()) return;
        setResolvedDay(day);
      }

      // Only a custom routine's day can be overwritten by "apply today's
      // changes" at finish time (a 531/generated program's %TM-based plan
      // isn't editable this way) — checked once here so the finish modal
      // doesn't need its own fetch.
      if (s.programId) {
        try {
          const program = await getProgram(s.programId);
          if (!isCancelled()) setProgramType(program.type);
        } catch {
          if (!isCancelled()) setProgramType(null);
        }
      }

      // Auto-add entries (with default sets) for the program day's exercises
      // that aren't logged yet — one bulk request instead of one addEntry +
      // one addSet per set, fully sequential, which is what made starting a
      // routine workout take ~5 seconds on a typical 8-exercise day versus a
      // standalone activity's single, instant POST.
      if (day) {
        const existingExerciseIds = new Set(s.entries.map((e) => e.exerciseId));
        const removedIds = new Set(getRemovedSlotIds(sessionId));
        const missingSlots = day.slots.filter((slot) => !existingExerciseIds.has(slot.exercise.id) && !removedIds.has(slot.exercise.id));
        if (missingSlots.length > 0) {
          await addEntriesBulk(
            sessionId,
            missingSlots.map((slot) => ({
              exerciseId: slot.exercise.id,
              supersetGroup: slot.supersetGroup,
              sets: buildDefaultSetPayloads(slot.exercise, day),
            }))
          );
          if (!isCancelled()) {
            const refreshed = await getSession(sessionId);
            setSession(refreshed);
            return refreshed;
          }
        }
      }
      return s;
    } catch (e) {
      if (!isCancelled()) setError((e as Error).message);
      return undefined;
    }
  }

  async function handleAddPlainSet(entryId: string) {
    markActivity();
    try {
      // Prefill from the last existing set (same weight/reps) instead of
      // 0/0 — most sets in a working set of 3+ repeat the same numbers, so
      // this saves re-typing them every time rather than making the user
      // start from scratch each set.
      const entry = session?.entries.find((e) => e.id === entryId);
      const lastSet = entry?.sets[entry.sets.length - 1];
      await addSet(entryId, { weight: lastSet?.weight ?? 0, reps: lastSet?.reps ?? 0 });
      if (id) await load(id);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function handleDeleteSet(setId: string) {
    const ok = await confirm("Are you sure you want to delete this set?");
    if (!ok) return;
    markActivity();
    try {
      await deleteSet(setId);
      if (id) await load(id);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // A set added mid-workout always lands last (see handleAddPlainSet) — this
  // is how it actually moves earlier, e.g. right after adding a 4th set the
  // lifter wants logged as the 2nd. `displayedOrder` is the caller's current
  // on-screen order (labeledSets — warmups first, same as what's rendered),
  // not the raw session.entries.sets array, so a move always swaps with
  // whatever's visually adjacent. Persists the whole new order via the
  // reorder endpoint, since `setNumber` — not array position — is what
  // actually drives display/logging order server-side.
  async function handleMoveSet(entryId: string, displayedOrder: string[], setId: string, direction: -1 | 1) {
    const order = displayedOrder.slice();
    const index = order.indexOf(setId);
    const swapWith = index + direction;
    if (index < 0 || swapWith < 0 || swapWith >= order.length) return;
    [order[index], order[swapWith]] = [order[swapWith], order[index]];
    markActivity();
    try {
      await reorderSets(entryId, order);
      if (id) await load(id);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function handleToggleSetDone(entryId: string, s: SetLogDto) {
    markActivity();
    const newDone = !s.isDone;
    if (newDone) {
      hapticSetComplete();
      playSetCompleteSound();
    }
    // Finishing a timed set that's actively being timed must stop the clock
    // in the same action — previously the "Finish set" check button only
    // patched `isDone`, leaving `timingSetId` set and the on-screen stopwatch
    // visibly still running even though the set was already marked done.
    const isCurrentlyTiming = timingState.setId === s.id;
    let optimisticReps = s.reps;
    if (isCurrentlyTiming) {
      const elapsedMs = timingState.accumMs + (timingState.startedAt != null ? Date.now() - timingState.startedAt : 0);
      setTimingState({ setId: null, startedAt: null, accumMs: 0, paused: false });
      optimisticReps = Math.max(1, Math.round(elapsedMs / 1000));
    }

    // Supersetted exercises with matching set counts are done back-to-back
    // as one unit — finishing (or un-finishing) one exercise's set N also
    // finishes set N of every other exercise in the group, so the pair
    // register as one combined set rather than needing the same tap twice.
    const entry = session?.entries.find((e) => e.id === entryId);
    let partnerSets: SetLogDto[] = [];
    if (entry?.supersetGroup && session) {
      const group = session.entries.filter((e) => e.supersetGroup === entry.supersetGroup);
      const sameCount = group.every((e) => e.sets.length === entry.sets.length);
      if (sameCount) {
        const idx = entry.sets.findIndex((x) => x.id === s.id);
        if (idx >= 0) {
          partnerSets = group
            .filter((e) => e.id !== entryId)
            .map((e) => e.sets[idx])
            .filter((set): set is SetLogDto => !!set && set.isDone !== newDone);
        }
      }
    }

    // Optimistic update — ticking a set off is the single most frequent tap
    // in a workout, and waiting on the PATCH round trip before flipping the
    // checkmark was a visible, laggy delay on every single tap. Apply the
    // new state locally right away; the PATCH below only needs to reconcile
    // prBadges once it resolves, and rolls back via a full reload on failure.
    setSession((prev) =>
      prev
        ? {
            ...prev,
            entries: prev.entries.map((e) => ({
              ...e,
              sets: e.sets.map((set) =>
                set.id === s.id
                  ? { ...set, isDone: newDone, reps: optimisticReps }
                  : partnerSets.some((p) => p.id === set.id)
                    ? { ...set, isDone: newDone }
                    : set
              ),
            })),
          }
        : prev
    );
    if (newDone && workoutSettings.autoStartRest) {
      // Only starting the timer on check, never on uncheck — shared once
      // per combined set via restOwnerId, so this fires only one timer
      // even though every exercise in the group just called it.
      startRest(entryId);
    }
    // Checking off the last set used to leave the user staring at a
    // "Finished, next exercise" button they had to tap themselves — now
    // that completion already advances focus automatically, so the moment
    // this was the final remaining set, move straight on. A brief pause
    // before the swap lets the just-completed checkmark actually register
    // visually — advancing in the very same frame (the old behavior) looked
    // so instant it didn't read as "that exercise just finished" at all.
    if (newDone && entry) {
      const entrySetsAfter = entry.sets.map((set) =>
        set.id === s.id ? { ...set, isDone: true } : partnerSets.some((p) => p.id === set.id) ? { ...set, isDone: true } : set
      );
      if (entrySetsAfter.every((set) => set.isDone)) {
        setTimeout(() => focusNextEntry(entryId), 550);
      }
    }

    try {
      const updated = isCurrentlyTiming
        ? await patchSet(s.id, { reps: optimisticReps, isDone: newDone })
        : await patchSet(s.id, { isDone: newDone });
      const updatedPartners = await Promise.all(partnerSets.map((p) => patchSet(p.id, { isDone: newDone })));
      if (newDone && updated.prBadges.length > 0) {
        hapticPR();
        setCelebration({ badges: updated.prBadges, exerciseName: entry?.exercise.name ?? "" });
      }
      // Merge the server's own response(s) straight into local state — the
      // optimistic values above already match in the common case, this just
      // picks up anything server-computed (prBadges aside) without a second
      // full GET-and-reparse round trip.
      const allUpdated = [updated, ...updatedPartners];
      setSession((prev) =>
        prev
          ? {
              ...prev,
              entries: prev.entries.map((e) => ({
                ...e,
                sets: e.sets.map((set) => allUpdated.find((u) => u.id === set.id) ?? set),
              })),
            }
          : prev
      );
    } catch (e) {
      setError((e as Error).message);
      // The optimistic state above is now wrong in ways too fiddly to
      // hand-unwind (partner sets, reps, focus) — reload from the server.
      if (id) await load(id);
    }
  }

// Weight/reps steppers commit a patch directly — see `SetRow` below.
  async function handleSetFieldChange(setId: string, data: Partial<Pick<SetLogDto, "weight" | "reps">>) {
    markActivity();
    try {
      const updated = await patchSet(setId, data);
      // Same reasoning as handleToggleSetDone: a weight/rep stepper tap is
      // one of the most frequent actions in a workout, so merge the PATCH's
      // own response locally instead of paying for a second full session
      // reload on every single tap.
      setSession((prev) =>
        prev ? { ...prev, entries: prev.entries.map((e) => ({ ...e, sets: e.sets.map((s) => (s.id === setId ? updated : s)) })) } : prev
      );
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // Classic double-progression: once a weight's working reps reach 8+, the
  // suggestion bumps the weight by one plate-ish increment and resets reps to
  // the same count; below that, it just asks for one more rep at the same
  // weight — ported from the design's `sugg` (Gym Tracker App.dc.html ~L1257).
  function computeOverloadSuggestion(top: { weight: number; reps: number }, unit: WeightUnit): { weight: number; reps: number } {
    const kgStep = unit === "lbs" ? lbsToKg(5) : 2.5;
    return top.reps >= 8 ? { weight: top.weight + kgStep, reps: top.reps } : { weight: top.weight, reps: top.reps + 1 };
  }

  // Sets every not-yet-done, non-warmup set in this exercise to the suggested
  // weight/reps in one shot — mirrors the design's `hintApply` exactly.
  async function applyOverloadHint(entry: EntryDto, suggestion: { weight: number; reps: number }) {
    const targets = entry.sets.filter((s) => !s.isWarmup && !s.isDone);
    try {
      await Promise.all(targets.map((s) => patchSet(s.id, { weight: suggestion.weight, reps: suggestion.reps })));
      if (id) await load(id);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // Tapping the set's own label badge cycles its type: Normal → Warmup →
  // Dropset → AMRAP → Normal. Labels are computed sequentially from isWarmup +
  // array order (see withSetLabels), so un-warming a set naturally gives it
  // the next real working-set number rather than needing a separate "set
  // number" field.
  async function handleSelectSetType(setId: string, type: SetType) {
    markActivity();
    const next = {
      isWarmup: type === "warmup",
      isDropset: type === "dropset",
      isAmrap: type === "amrap",
    };
    try {
      await patchSet(setId, next);
      if (id) await load(id);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function handleRemoveEntry(entry: EntryDto) {
    const ok = await confirm(`Are you sure you want to remove ${entry.exercise.name} from this workout?`);
    if (!ok) return;
    markActivity();
    const isProgramSlot = resolvedDay?.slots.some((s) => s.exercise.id === entry.exerciseId) ?? false;
    try {
      if (isProgramSlot && id) {
        // Without this, `load()`'s auto-add-missing-program-exercises step
        // would just silently re-create this exact exercise on the very next
        // reload/refocus — this is what's recorded to stop that.
        const next = removedSlotExerciseIds.includes(entry.exerciseId) ? removedSlotExerciseIds : [...removedSlotExerciseIds, entry.exerciseId];
        safeSetItem(removedSlotsStorageKey, JSON.stringify(next));
        setRemovedSlotExerciseIds(next);
      }
      await deleteEntry(entry.id);
      if (id) await load(id);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // Repoints this entry at a different exercise — e.g. "I picked Cable Bench
  // Press mid-workout but actually did Barbell Bench Press" — without
  // touching its already-logged sets, so the weight/reps you entered carry
  // straight over onto the new exercise instead of starting from scratch.
  // "Replace exercise" now sends the user to the full library (pre-filtered
  // to the muscle being replaced) instead of the cramped inline picker —
  // `entry.id` rides along as `meta.replaceEntryId` through the round trip
  // since this page fully unmounts/remounts for that navigation.
  function goReplaceExercise(entry: EntryDto) {
    const primaryMuscle = entry.exercise.primaryMuscleGroups?.[0] ?? entry.exercise.muscleGroups[0];
    saveReturnScroll();
    navigate("/workout/library/pick", {
      state: {
        returnTo: location.pathname + location.search,
        single: true,
        initialMuscleGroups: primaryMuscle ? [primaryMuscle] : undefined,
        excludeIds: [entry.exercise.id],
        meta: { replaceEntryId: entry.id },
      },
    });
  }

  async function handleReplaceFromPicker(entryId: string, newExercise: Exercise) {
    const current = session ?? (await load(id!));
    const entry = current?.entries.find((e) => e.id === entryId);
    if (entry) await handleSwapExercise(entry, newExercise);
  }

  async function handleSwapExercise(entry: EntryDto, newExercise: Exercise) {
    if (!id) return;
    const ok = await confirm(`Replace ${entry.exercise.name} with ${newExercise.name}? Its sets will carry over.`, "Replace");
    if (!ok) return;
    markActivity();
    const isProgramSlot = resolvedDay?.slots.some((s) => s.exercise.id === entry.exerciseId) ?? false;
    try {
      if (isProgramSlot) {
        // Same bookkeeping as removing a program-slot exercise — otherwise
        // `load()`'s "auto-add missing program exercises" step would just
        // silently re-create the exercise you swapped away from.
        const next = removedSlotExerciseIds.includes(entry.exerciseId) ? removedSlotExerciseIds : [...removedSlotExerciseIds, entry.exerciseId];
        safeSetItem(removedSlotsStorageKey, JSON.stringify(next));
        setRemovedSlotExerciseIds(next);
      }
      await patchEntry(entry.id, { exerciseId: newExercise.id });
      await load(id);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // Links an entry with a user-chosen partner (any other exercise in the
  // session, not just the next one in order) into the same superset group.
  // If either already belongs to a group, that group absorbs both (reusing
  // `a`'s group, falling back to `b`'s) rather than creating a second one, so
  // linking into an already-linked exercise extends that superset instead of
  // fragmenting it. There's no backend relation for this, just a shared
  // `supersetGroup` string id.
  // Persists a superset pairing onto the routine day it came from — same
  // "only a custom routine's day is editable this way" rule `load()`'s own
  // "apply today's changes" check follows (a 531/generated program's %TM
  // plan isn't user-editable). Fire-and-forget: the session itself (the
  // Promise.all(patchEntry) above) is the thing that actually matters this
  // workout, so a failure here shouldn't surface as an error to the user.
  function rememberSupersetOnDay(toUpdate: EntryDto[], groupId: string | null) {
    if (!resolvedDay || programType !== "custom") return;
    const groups = Object.fromEntries(toUpdate.map((e) => [e.exerciseId, groupId]));
    setDaySupersetGroups(resolvedDay.dayId, groups).catch(() => {});
  }

  async function linkSuperset(a: EntryDto, b: EntryDto) {
    if (!session) return;
    const groupId = a.supersetGroup ?? b.supersetGroup ?? crypto.randomUUID();
    const oldGroups = [a.supersetGroup, b.supersetGroup].filter((g): g is string => !!g);
    const toUpdate = session.entries.filter((e) => e.id === a.id || e.id === b.id || (e.supersetGroup && oldGroups.includes(e.supersetGroup)));
    try {
      await Promise.all(toUpdate.map((e) => patchEntry(e.id, { supersetGroup: groupId })));
      rememberSupersetOnDay(toUpdate, groupId);
      if (id) await load(id);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // Ported from the design's `unlinkSS(ei)` — removing one entry from a
  // superset dissolves the whole group if fewer than 2 would remain (a
  // "superset of one" isn't a superset), rather than leaving an orphan.
  async function unlinkSuperset(entry: EntryDto) {
    if (!session || !entry.supersetGroup) return;
    const groupId = entry.supersetGroup;
    const remaining = session.entries.filter((e) => e.supersetGroup === groupId && e.id !== entry.id);
    const toUpdate = remaining.length < 2 ? [entry, ...remaining] : [entry];
    try {
      await Promise.all(toUpdate.map((e) => patchEntry(e.id, { supersetGroup: null })));
      rememberSupersetOnDay(toUpdate, null);
      if (id) await load(id);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function saveEntryNotes(entry: EntryDto, notes: string) {
    try {
      await patchEntry(entry.id, { notes });
      // The textarea is uncontrolled (defaultValue, not value) — nothing
      // keeps `session` itself in sync with what got typed. Without this, a
      // `session` refetch/re-render any time after typing but before this
      // PATCH is reflected back could remount the textarea against the old
      // `entry.notes` still sitting in state, silently reverting whatever
      // was just typed.
      setSession((prev) => (prev ? { ...prev, entries: prev.entries.map((e) => (e.id === entry.id ? { ...e, notes } : e)) } : prev));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function handleAddExercises(exercises: Exercise[]) {
    if (!id) return;
    markActivity();
    try {
      // One bulk request instead of one addEntry + one addSet-per-set,
      // fully sequential — same fix `load()`'s own auto-add step already
      // uses, and for the same reason: sequential round trips per exercise
      // is what made adding even 2-3 exercises visibly slow.
      await addEntriesBulk(
        id,
        exercises.map((exercise) => ({ exerciseId: exercise.id, sets: buildDefaultSetPayloads(exercise, resolvedDay) }))
      );
      const refreshed = await load(id);
      // Jump straight to what was just added instead of leaving it to the
      // "default to the first exercise" effect — that effect resets focus to
      // the top whenever focusedEntryId is null, which is exactly its state
      // right after finishing the last exercise (focusNextEntry found no
      // next one). Without this, adding an exercise right then silently
      // scrolled the user back to the top of the list instead of to it.
      const addedExerciseIds = new Set(exercises.map((e) => e.id));
      const newEntry = refreshed?.entries.find((e) => addedExerciseIds.has(e.exerciseId));
      if (newEntry) {
        setFocusDir(1);
        setFocusedEntryId(newEntry.id);
      }
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function saveEditedDuration(totalMinutes: number) {
    if (!id || !session) {
      setEditingDuration(false);
      return;
    }
    const newFinishedAt = new Date(new Date(session.date).getTime() + totalMinutes * 60000).toISOString();
    try {
      const updated = await patchSession(id, { finishedAt: newFinishedAt });
      setSession(updated);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setEditingDuration(false);
    }
  }

  // Shown in the pre-finish review screen regardless of day-change status —
  // informational, doesn't block finishing.
  const unfinishedCount = session ? session.entries.reduce((sum, e) => sum + e.sets.filter((s) => !s.isDone).length, 0) : 0;

  // Only offered when this session came from a custom routine's day — a
  // 531/generated program's %TM-based plan isn't something "today's actual
  // weight" can overwrite. Rebuilds that day's exercises/sets/activities
  // from this session's final state (whatever was added, removed, or
  // changed), so starting the same day again shows today's numbers instead
  // of the original plan.
  const canApplyDayChanges = !!(session?.programId && session?.programDayId && programType === "custom");
  // Computed fresh each render, shown in the pre-finish review screen so the
  // "keep changes?" choice always comes with what will actually change —
  // and so an unexpected diff is visible/diagnosable instead of a blind
  // yes/no prompt that showed even when nothing had actually changed.
  const dayChanges: DayChanges | null = session && resolvedDay
    ? getDayChanges(
        session,
        resolvedDay,
        removedActivityIds,
        pendingFreeformActivities.map((p) => ({ activityId: p.activity.id, name: p.activity.name, icon: p.activity.icon }))
      )
    : null;
  const dayHasChanges = !!dayChanges && dayHasAnyChanges(dayChanges);

  // One-off confetti burst for the "Workout complete!" card — same visual
  // language as CelebrationOverlay's PR confetti, generated once since this
  // page only mounts for the one session being finished.
  const finishConfetti = useMemo(
    () =>
      Array.from({ length: 16 }, (_, i) => {
        const angle = (i / 16) * Math.PI * 2 + Math.random() * 0.4;
        const dist = 70 + Math.random() * 55;
        return {
          id: i,
          color: ["var(--neon)", "var(--color-accent)", "#f4f4f0"][i % 3],
          tx: Math.cos(angle) * dist,
          ty: Math.sin(angle) * dist,
          rot: Math.round((Math.random() - 0.5) * 360),
          delay: Math.random() * 0.08,
        };
      }),
    []
  );

  // Tapping "Finish" always opens the review screen below first — it shows
  // the unfinished-set count and the day-change diff (if any) with a way
  // back to the workout, instead of finishing immediately with no chance to
  // reconsider.
  async function commitFinish(applyChanges: boolean) {
    if (!id || !session) return;
    hapticFinishWorkout();
    setShowFinishReview(false);
    try {
      // Stop the clock on any activities (e.g. cycling) still running inside
      // this workout — finishing the workout finishes them too.
      for (const log of session.activityLogs) {
        if (log.status === "in_progress") {
          const elapsed = Math.max(0, Math.floor((Date.now() - new Date(log.date).getTime()) / 1000));
          await updateActivityLog(log.id, { status: "completed", durationSec: elapsed });
        }
      }
      // Any activity the user picked but never tapped "Complete" on would
      // otherwise vanish silently — the review screen just told them it
      // counts as an added change, so finishing has to actually save it with
      // whatever duration/notes were entered (0:00 if they never set one).
      for (const p of pendingFreeformActivities) {
        const now = new Date().toISOString();
        await startActivityLog(p.activity.id, id, {
          status: "completed",
          durationSec: p.minutes * 60,
          finishedAt: now,
          date: isInProgress ? now : session.date,
          notes: p.notes.trim() || null,
          distance: p.distance ? toStoredDistance(Number(p.distance), distanceUnit) : null,
        });
      }
      setPendingFreeformActivities([]);

      // Power Split: carry forward any accessory/main-lift weight the
      // lifter opted into, and log the chosen cycling/walking finisher —
      // both only ever apply to a block-day session, both independent of
      // the day-plan-diff machinery above (which is custom-routine-only).
      if (psAccessoryDiffs && psLiveBlock && psLiveWeekNumber != null) {
        for (const diff of psAccessoryDiffs) {
          if (!diff.carryForward) continue;
          try {
            await editPowerSplitSet(psLiveBlock.id, {
              exerciseName: diff.exerciseName,
              lineId: diff.lineId,
              setGroup: diff.setGroupKey,
              fromWeek: psLiveWeekNumber + 1,
              currentWeightHalf: diff.plannedWeightHalf,
              editedWeightHalf: diff.metric === "weight" ? kgToHalf(diff.loggedWeightKg) : diff.plannedWeightHalf,
              currentReps: diff.metric === "reps" ? diff.plannedReps : undefined,
              editedReps: diff.metric === "reps" ? diff.loggedReps : undefined,
              scope: "week-and-following",
            });
          } catch (e) {
            // A locked/past week or a stale block version shouldn't block
            // finishing the workout itself — surface it but keep going.
            setError((e as Error).message);
          }
        }
      }
      // Power Split: carry forward any warm-up-count and/or warm-up-weight
      // change the lifter opted into — covers accessories too, not just
      // main lifts (see computePsWarmupCountDiffs). The two toggle
      // independently, so a single write has to combine whichever one(s)
      // are on. When only the weight changed, `sets` still has to be sent
      // (every pref needs one) — the unchanged logged count is correct
      // there since count-unchanged is exactly what "only weight changed"
      // means. When only the count changed, an existing fixed weight (if
      // this exercise already had one saved from an earlier week) has to be
      // re-sent too, since saving a new pref replaces the old one outright —
      // without this, changing just the count would silently drop a
      // previously-saved fixed weight back to the ramped default.
      if (psWarmupDiffs && psLiveBlock && psLiveWeekNumber != null) {
        for (const diff of psWarmupDiffs) {
          if (!diff.carryForward && !diff.carryForwardWeight) continue;
          const existingPref = psLiveBlock.warmupPrefs
            .filter((p) => p.exerciseName === diff.exerciseName && p.fromWeek <= psLiveWeekNumber)
            .reduce((a, b) => (!a || b.fromWeek > a.fromWeek ? b : a), null as PsWarmupPref | null);
          try {
            await setPowerSplitWarmupPref(psLiveBlock.id, {
              exerciseName: diff.exerciseName,
              sets: diff.loggedCount,
              fromWeek: psLiveWeekNumber + 1,
              fixedWeightHalf: diff.carryForwardWeight
                ? kgToHalf(diff.weightDiffKg!.loggedKg)
                : existingPref?.fixedWeightHalf ?? null,
            });
          } catch (e) {
            setError((e as Error).message);
          }
        }
      }
      // Power Split: carry forward the exercise order the lifter rearranged
      // this session, e.g. moving Deadlift after Dumbbell Bench Press.
      if (psOrderDiff?.carryForward && psLiveBlock && psLiveWeekNumber != null) {
        try {
          await setPowerSplitExerciseOrder(psLiveBlock.id, {
            dayId: psOrderDiff.dayId as PsDayId,
            order: psOrderDiff.toOrder,
            fromWeek: psLiveWeekNumber + 1,
          });
        } catch (e) {
          setError((e as Error).message);
        }
      }
      if (psFinisherSwap?.keep) {
        setWorkoutSettings((prev) => ({
          ...prev,
          psFinisherActivity: { id: psFinisherSwap.to.id, name: psFinisherSwap.to.name, icon: psFinisherSwap.to.icon, minutes: psFinisherSwap.to.minutes || 10 },
        }));
      }

      const updated = await patchSession(id, { status: "completed" });
      setSession(updated);
      Object.keys(restTimers).forEach((ownerId) => cancelRestEndPush(ownerId));
      setRestTimers({});
      sessionStorage.removeItem(restStorageKey);
      sessionStorage.removeItem(timingStorageKey);
      localStorage.removeItem(`gym-tracker-focus-${id}`);
      clearWorkoutNotification();
      setShowFinishSummary(true);
      if (updated.xpGain?.tierChanged) setShowLevelUpBurst(true);
      // `updated` (not the pre-finish `session` closure) carries the
      // activity logs just created above — applying day changes off the
      // stale session would silently drop them from the saved plan.
      if (canApplyDayChanges && dayHasChanges) {
        if (applyChanges) await handleApplyDayChanges(updated);
        else setDayChangesState("skipped");
      }
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function handleApplyDayChanges(sessionArg?: SessionDto) {
    const s = sessionArg ?? session;
    if (!s?.programDayId) return;
    setDayChangesState("applying");
    try {
      if (!resolvedDay) return;
      await applySessionChangesToDay(s, s.programDayId, resolvedDay.label ?? getWorkoutName(s), resolvedDay, removedActivityIds);
      setDayChangesState("applied");
    } catch (e) {
      setError((e as Error).message);
      setDayChangesState("pending");
    }
  }

  // The full ordered gallery for this session — `media` is the source of
  // truth once it exists; a session saved before multi-photo shipped only has
  // the legacy single `mediaUrl`/`mediaType`, so that's the fallback. Adding
  // or removing a photo saves straight to the server as soon as that one
  // action completes (crop confirmed, or removal confirmed) — there used to
  // be a separate "Save photos" button for this, but once every edit already
  // goes through its own confirm/crop step, a second explicit save on top of
  // that is just a redundant tap.
  const mediaItems: SessionMediaItem[] =
    session?.media ?? (session?.mediaUrl ? [{ url: session.mediaUrl, type: session.mediaType ?? "image" }] : []);

  async function saveMediaItems(next: SessionMediaItem[]) {
    if (!id) return;
    setMediaBusy(true);
    try {
      const updated = await patchSession(id, { media: next.length ? next : null });
      setSession(updated);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setMediaBusy(false);
    }
  }

  // Multi-select: each picked photo gets its own crop/zoom/rotate pass
  // (queued up and shown one at a time) before landing in the gallery,
  // instead of being appended as-is — unlike the old single-cover-photo
  // crop this replaced, each photo's framing is its own, independent choice.
  function handleMediaFiles(files: FileList) {
    const [first, ...rest] = Array.from(files);
    if (!first) return;
    cropQueueRef.current = rest;
    setCropSrc(URL.createObjectURL(first));
  }

  function advanceCropQueue() {
    setCropSrc((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    const next = cropQueueRef.current.shift();
    if (next) setCropSrc(URL.createObjectURL(next));
  }

  function handleCropDone(dataUrl: string) {
    saveMediaItems([...mediaItems, { url: dataUrl, type: "image" }]);
    advanceCropQueue();
  }

  async function handleRemoveMediaAt(idx: number) {
    const ok = await confirm("Remove this photo?");
    if (!ok) return;
    saveMediaItems(mediaItems.filter((_, i) => i !== idx));
  }

  async function handleDiscardWorkout() {
    if (!id) return;
    const ok = await confirm("Are you sure you want to discard this workout? This can't be undone.");
    if (!ok) return;
    try {
      // Same cancellation finishing a workout already does (see commitFinish)
      // — without it, a discard mid-rest still left that rest's push alert
      // queued for a workout that's about to stop existing.
      Object.keys(restTimers).forEach((ownerId) => cancelRestEndPush(ownerId));
      await deleteSession(id);
      clearWorkoutNotification();
      try {
        localStorage.removeItem(`gym-tracker-focus-${id}`);
      } catch {
        // ignore
      }
      navigate("/");
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function saveEditDate(newDate: Date) {
    if (!id) return;
    try {
      const updated = await patchSession(id, { date: newDate.toISOString() });
      setSession(updated);
      setEditingDate(false);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (!session) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
        {error ? <p style={{ color: "var(--danger)" }}>{error}</p> : <p style={{ color: "var(--color-neutral-500)" }}>Loading…</p>}
      </div>
    );
  }

  const isInProgress = session.status === "in_progress";
  const totalVolume = session.entries.reduce(
    (sum, e) => sum + e.sets.reduce((s, set) => s + set.weight * set.reps, 0),
    0
  );
  const baseSortedEntries = session.entries.slice().sort((a, b) => a.orderIndex - b.orderIndex || a.id.localeCompare(b.id));
  // While a drag is in flight, `dragOrder` (entry ids) overrides the server
  // order for rendering so the list reflows live instead of snapping back
  // until the reorder PATCHes land.
  const sortedEntries = dragOrder
    ? (dragOrder.map((eid) => baseSortedEntries.find((e) => e.id === eid)).filter((e): e is EntryDto => !!e))
    : baseSortedEntries;
  // "Done" means every set on that exercise is checked off — same bar for
  // the whole workout, not per-exercise, so it reads as one clean "how far
  // through this workout am I" signal. Freeform activities attached to this
  // session (e.g. a Cycling log added alongside the lifting) count as one
  // unit each too — a session with 20 sets and 1 activity previously showed
  // "100%" the moment the sets were done even if that activity was still
  // sitting unlogged, which read as finished when it wasn't.
  const totalSetProgressCount = sortedEntries.reduce((sum, e) => sum + e.sets.length, 0) + session.activityLogs.length;
  const doneSetProgressCount =
    sortedEntries.reduce((sum, e) => sum + e.sets.filter((s) => s.isDone).length, 0) + session.activityLogs.filter((l) => l.status === "completed").length;
  // Notes are private — readOnly covers both "re-viewing your own past
  // workout" and "viewing someone else's via the feed/their profile"
  // (both use ?readonly=1), so it alone can't gate note visibility. Only
  // the session's own owner should ever see notes once a session is
  // read-only; a non-owner viewer gets the rest of the card but not this.
  const isOwner = session.userId === selfId;
  // A planned activity (from the routine/program day) that's never been
  // started has no activityLogs row at all, so it's invisible to the
  // totalSetProgressCount/doneSetProgressCount tally above — same blind
  // spot a freeform-but-unstarted activity has. Both must be empty, not
  // just freeform, before the workout actually reads as "fully done".
  const untouchedActivityCount =
    pendingFreeformActivities.length +
    (resolvedDay?.activities.filter((a) => !session.activityLogs.some((l) => l.activityId === a.activity.id) && !removedActivityIds.includes(a.activity.id)).length ?? 0);
  const hasUntouchedActivity = untouchedActivityCount > 0;
  // The bar's own denominator has to count these too, not just the
  // "fully done" glow below — otherwise adding a new exercise/activity
  // mid-workout (or just having one still pending) left the bar itself
  // sitting at 100% width while genuinely unfinished work was still on
  // screen, which read as "done" when it wasn't.
  const workoutProgress =
    totalSetProgressCount + untouchedActivityCount > 0 ? doneSetProgressCount / (totalSetProgressCount + untouchedActivityCount) : 0;
  const workoutFullyDone = totalSetProgressCount > 0 && doneSetProgressCount === totalSetProgressCount && !hasUntouchedActivity;

  // useActiveWorkoutBar() just answers "is some session of mine in progress"
  // — it has no idea which page it's being asked from. FloatingWorkoutBar
  // itself suppresses its own render on this exact page (own in-progress
  // session, not read-only — see its `location.pathname === targetPath`
  // check), so reserving space for it here too left a permanent gap with
  // nothing in it. Only count it when it could actually be floating over
  // this page: viewing read-only, or a session that isn't the in-progress
  // one (someone else's active workout bar can still be floating above it).
  const reservesFloatingBarSpace = hasFloatingBar && (readOnly || !isInProgress);

  return (
    <div
      className={`min-h-screen max-w-lg mx-auto flex flex-col gap-3.5 ${
        isInProgress && (barIsActive || barJustEnded)
          ? reservesFloatingBarSpace
            ? "pb-[200px]"
            : "pb-32"
          : !readOnly && !isInProgress
            ? reservesFloatingBarSpace
              ? "pb-[184px]"
              : "pb-28"
            : reservesFloatingBarSpace
              ? "pb-[112px]"
              : "pb-10"
      }`}
      style={{ background: "var(--color-bg)", color: "var(--color-text)" }}
    >
      {/* The name/Finish row (and the progress bar right under it) always
          stay stuck to the top — only the stats grid below has a
          user-toggleable sticky-ness. */}
      <div ref={stickyHeaderRef} className="sticky top-0 z-20 flex flex-col gap-2 pt-2.5 pb-2.5" style={{ background: "var(--color-bg)" }}>
        {/* items-stretch (not items-center) so Finish grows to match the
            title pill's real height instead of a hardcoded one — the pill is
            one line for a plain workout but two for a Block/Week/Day one
            (see hierarchy below), and a fixed height only ever matched the
            single-line case. BackButton keeps its own explicit h-9 either
            way, unaffected by stretch. */}
        <div className="flex items-stretch gap-1.5 px-4">
          <BackButton variant="plain" />
          <div className="flex-1 min-w-0">
            {/* The whole title row is one tap target for the workout-details
                popup (start time, live duration, pause, rename) — the colored
                text + chevron are what signal "this is tappable" now that the
                old duration chip (redundant with the popup's own) is gone. */}
            <button
              onClick={() => setShowInfoModal(true)}
              className="flex items-center gap-1.5 w-full min-w-0 text-left rounded-xl pl-3.5 pr-2.5 py-1.5"
              style={{ background: "color-mix(in oklab, var(--neon) 10%, var(--color-neutral-900))" }}
            >
              {(() => {
                const hierarchy = workoutHierarchyLines(session);
                if (!hierarchy) {
                  return (
                    <span className="flex-1 min-w-0 truncate text-xl font-semibold leading-tight" style={{ fontFamily: "var(--font-display)", color: "var(--color-accent)" }}>
                      {getWorkoutName(session)}
                    </span>
                  );
                }
                const [topLine, bottomLine] = hierarchy;
                return (
                  <span className="flex-1 min-w-0 flex flex-col">
                    <span className="truncate text-base font-semibold leading-tight" style={{ fontFamily: "var(--font-display)", color: "var(--color-accent)" }}>
                      {topLine}
                    </span>
                    <span className="flex items-center gap-1 pl-2 truncate text-[12px] font-medium" style={{ color: "var(--color-accent-200)" }}>
                      <ArrowElbowDownRight size={10} className="shrink-0" />
                      {bottomLine}
                    </span>
                  </span>
                );
              })()}
              {!readOnly && <PencilSimple size={12} weight="bold" color="var(--color-accent)" className="shrink-0" />}
              <CaretRight size={13} color="var(--color-accent)" className="shrink-0" />
            </button>
          </div>
          {isInProgress && !readOnly ? (
            <button
              onClick={() => setShowFinishReview(true)}
              className={`btn-primary flex items-center justify-center px-4 shrink-0 ${workoutFullyDone ? "animate-gt-pulse-glow" : ""}`}
              // The glow is a box-shadow ring that extends ~8px past the
              // button's own edge — close enough to the title pill (gap-1.5
              // = 6px) for the two to visually touch/overlap while glowing.
              // Only pad it out when the glow is actually on, so normal-state
              // spacing stays unchanged.
              style={{ borderRadius: 12, marginLeft: workoutFullyDone ? 8 : 0 }}
            >
              Finish
            </button>
          ) : (
            <span
              className="flex items-center justify-center text-xs font-semibold px-[11px] rounded-full shrink-0"
              style={{ background: "var(--color-accent-900)", color: "var(--color-accent-200)" }}
            >
              Completed
            </span>
          )}
        </div>

        {/* Workout progress — share of sets checked off across the whole
            workout, so it advances with every set logged rather than only
            jumping once an entire exercise is finished. Glows once
            everything's done, same treatment as the pause button's. */}
        {isInProgress && totalSetProgressCount > 0 && (
          <div className="px-4">
            {/* The glow itself is a box-shadow ring on the filled bar (see
                .animate-gt-pulse-glow), which extends OUTSIDE that bar's own
                box — putting the class on the inner fill while its
                overflow-hidden parent clips anything past the 5px track
                silently ate the whole effect. The class has to live on the
                outer track (which isn't itself clipped) for it to be visible. */}
            <div
              className={`h-[5px] rounded-full overflow-hidden ${workoutFullyDone ? "animate-gt-pulse-glow" : ""}`}
              style={{ background: "var(--color-neutral-800)" }}
            >
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{ width: `${Math.round(workoutProgress * 100)}%`, background: "var(--neon)" }}
              />
            </div>
          </div>
        )}
      </div>

      {showInactivityReminder && (
        <div className="flex items-center gap-2.5 rounded-2xl mx-4 p-3" style={{ background: "color-mix(in srgb, #e8b84b 14%, var(--color-neutral-900))" }}>
          <Warning size={16} weight="bold" color="#e8b84b" className="shrink-0" />
          <span className="flex-1 text-sm font-medium" style={{ color: "var(--color-text)" }}>
            Still training? No update in 10 minutes
          </span>
          <button
            onClick={() => setShowInactivityReminder(false)}
            aria-label="Dismiss"
            className="w-7 h-7 rounded-full flex items-center justify-center shrink-0"
            style={{ background: "var(--color-neutral-800)" }}
          >
            <X size={12} />
          </button>
        </div>
      )}

      {editingDate && (
        <SingleDatePickerModal initialDate={new Date(session.date)} onCancel={() => setEditingDate(false)} onConfirm={saveEditDate} />
      )}

      {/* Floating so it's always reachable without scrolling back up — this
          is a completed workout being edited after the fact (name/date/sets),
          and every field already auto-saves on change, so this button mainly
          exists as a confident "you're done" affordance that's hard to miss. */}
      {!readOnly &&
        !isInProgress &&
        createPortal(
          <div className="fixed bottom-6 inset-x-9 z-40 max-w-lg mx-auto">
            <button onClick={() => navigate(-1)} className="btn-primary w-full h-12 text-sm" style={{ boxShadow: "var(--shadow-md)" }}>
              Save
            </button>
          </div>,
          document.body
        )}

      {error && (
        <p className="text-sm px-4" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      <div
        ref={statsGridRef}
        className={`px-4 pb-2.5 ${headerSticky ? "sticky z-10" : ""}`}
        style={{ top: headerSticky ? titleBarHeight : undefined, background: "var(--color-bg)" }}
      >
        <div className="relative grid gap-1.5 rounded-[14px] p-2" style={{ gridTemplateColumns: "1.5fr 1fr 1fr", background: "var(--color-surface)" }}>
          <div className="flex flex-col gap-0.5">
            <span className="text-[10px]" style={{ color: "var(--color-neutral-500)" }}>
              Duration
            </span>
            <button
              onClick={!isInProgress && !readOnly ? () => setEditingDuration(true) : undefined}
              className="flex items-center gap-1.5"
              disabled={isInProgress || readOnly}
            >
              <Clock size={14} color="var(--color-accent)" />
              <span className="text-[16px] font-semibold" style={{ fontFamily: "var(--font-display)", color: "var(--color-accent)" }}>
                {formatElapsed(elapsedSeconds)}
              </span>
              {!isInProgress && !readOnly && <PencilSimple size={12} color="var(--color-neutral-500)" />}
            </button>
            {editingDuration && (
              <ActivityDurationPicker
                initialMinutes={Math.round(elapsedSeconds / 60)}
                onDone={saveEditedDuration}
                onCancel={() => setEditingDuration(false)}
              />
            )}
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-[10px]" style={{ color: "var(--color-neutral-500)" }}>
              Sets
            </span>
            <span className="text-[16px] font-semibold" style={{ fontFamily: "var(--font-display)" }}>
              {/* Only the sets actually checked off count as "done" — a
                  workout finished early (or one some sets never got ticked)
                  shouldn't read as if every planned set happened. Once
                  everything's done the fraction collapses to just the plain
                  total, same as before. */}
              {doneSetProgressCount < totalSetProgressCount ? `${doneSetProgressCount}/${totalSetProgressCount}` : totalSetProgressCount}
            </span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-[10px]" style={{ color: "var(--color-neutral-500)" }}>
            Volume
          </span>
          {/* The toggle sits at the end of this row, level with the stat
              numbers themselves, in the column's own trailing whitespace —
              Volume's text is shorter than its 1fr column, so there's room
              here without widening the card. */}
          <div className="flex items-center justify-between gap-1">
            <span className="text-[16px] font-semibold whitespace-nowrap" style={{ fontFamily: "var(--font-display)" }}>
              {formatCompactWeight(toDisplayWeight(totalVolume, weightUnit))} {weightUnit}
            </span>
            <button
              onClick={() => setHeaderSticky((v) => !v)}
              aria-label={headerSticky ? "Stop stats from following scroll" : "Make stats follow scroll"}
              title={headerSticky ? "Unpin stats" : "Pin stats"}
              className="shrink-0 w-6 h-6 rounded-full flex items-center justify-center"
              style={{ background: "var(--color-neutral-800)", border: "1px solid var(--color-neutral-700)", color: "var(--color-neutral-300)" }}
            >
              {headerSticky ? <Minus size={11} weight="bold" /> : <Plus size={11} weight="bold" />}
            </button>
          </div>
          </div>
        </div>
      </div>

      {showWarmupCard && (
        <WarmupCooldownCard
          kind="warmup"
          options={warmupCooldownActivities}
          defaultActivity={warmupDefaultActivity}
          defaultMinutes={5}
          onDismiss={markWarmupResolved}
          cardState={warmupCardState}
          onCardStateChange={patchWarmupCardState}
          onBrowseMore={() => navigate("/activities/pick", { state: { returnTo: `/session/${id}`, meta: { warmupCooldownPick: "warmup" } } })}
        />
      )}

      {sortedEntries.length === 0 && (
        <div className="px-5 flex flex-col gap-1">
          <div className="text-[17px] font-semibold">No exercises yet</div>
          <div className="text-[13px]" style={{ color: "var(--color-neutral-500)" }}>
            Add your first exercise to start logging sets.
          </div>
        </div>
      )}

      <div className="flex flex-col gap-2">
        {sortedEntries.map((entry, entryIndex) => {
          const orderedRawSets =
            dragSetOrder && dragSetOrder.entryId === entry.id
              ? (dragSetOrder.order.map((sid) => entry.sets.find((s) => s.id === sid)).filter((s): s is SetLogDto => !!s))
              : entry.sets;
          const labeledSets = withSetLabels(orderedRawSets);
          const plannedMainLiftSets =
            session && psLiveBlock && psLiveDayId != null && psLiveWeekNumber != null
              ? mainLiftPlannedSets(psLiveBlock, psLiveDayId, psLiveWeekNumber, entry.exercise.name)
              : null;
          const isFocused = focusedEntryId === entry.id;
          const unfinishedSetCount = entry.sets.filter((s) => !s.isDone).length;

          // Superset grouping — ported from the design's `ssIds`/`ssIdx`/
          // `grpE`/`gp` (Gym Tracker App.dc.html ~L1286-1293). `ssIds` orders
          // groups by first appearance so "Superset A" is always whichever
          // group shows up first in the workout, not an arbitrary id order.
          const ssIds = Array.from(new Set(sortedEntries.map((e) => e.supersetGroup).filter((g): g is string => !!g)));
          const ssIdx = entry.supersetGroup ? ssIds.indexOf(entry.supersetGroup) : -1;
          const groupMembers = entry.supersetGroup ? sortedEntries.filter((e) => e.supersetGroup === entry.supersetGroup) : [];
          const gp = groupMembers.findIndex((e) => e.id === entry.id);
          const prevSameGroup = entryIndex > 0 && sortedEntries[entryIndex - 1].supersetGroup === entry.supersetGroup && !!entry.supersetGroup;
          const nextSameGroup = entryIndex < sortedEntries.length - 1 && sortedEntries[entryIndex + 1].supersetGroup === entry.supersetGroup && !!entry.supersetGroup;
          const groupNext = groupMembers[gp + 1] ?? null;
          const ssShort = ssIdx >= 0 ? "ABCDEFGH"[ssIdx % 8] : "";
          const inSS = ssIdx >= 0;
          // Any other exercise not already in this one's superset group — the
          // user picks who to link with, instead of it always being whichever
          // exercise happens to come right after this one.
          const supersetCandidates = sortedEntries.filter((e) => e.id !== entry.id && !(entry.supersetGroup && e.supersetGroup === entry.supersetGroup));

          const lastBest = lastBestSets[entry.exerciseId];
          // A Power Split main lift (and its practice variants — Paused/
          // Close-Grip/Incline Bench are also `isMainLift`) already has its
          // own prescribed weight for this exact week/day; an overload
          // suggestion based on last time's numbers would just contradict
          // the plan. Only freeform/accessory exercises get the hint.
          const overloadSuggestion =
            isInProgress && workoutSettings.showOverloadHints && !entry.exercise.isTimed && !plannedMainLiftSets && lastBest
              ? computeOverloadSuggestion(lastBest, weightUnit)
              : null;
          const overloadApplied =
            !!overloadSuggestion &&
            entry.sets.filter((s) => !s.isWarmup).every((s) => Math.abs(s.weight - overloadSuggestion.weight) < 0.01 && s.reps === overloadSuggestion.reps);

          if (!isFocused) {
            const entryRest = restTimers[restOwnerId(entry.id)];
            const collapsedRadius = `${prevSameGroup ? "4px" : "18px"} ${prevSameGroup ? "4px" : "18px"} ${nextSameGroup ? "4px" : "18px"} ${nextSameGroup ? "4px" : "18px"}`;
            const isDragging = draggingEntryId === entry.id;
            return (
              <div
                key={entry.id}
                ref={(el) => {
                  if (el) rowRefs.current.set(entry.id, el);
                  else rowRefs.current.delete(entry.id);
                }}
                role="button"
                tabIndex={0}
                onClick={() => {
                  if (draggingEntryId) return;
                  setFocusDir(0);
                  setFocusedEntryId(entry.id);
                }}
                className="mx-4 flex items-center gap-3 px-3.5 py-3 text-left cursor-pointer"
                style={{
                  marginTop: prevSameGroup ? -6 : undefined,
                  borderRadius: collapsedRadius,
                  boxShadow: isDragging ? "var(--shadow-md)" : `inset 3px 0 0 ${inSS ? "var(--neon)" : "transparent"}`,
                  background: "var(--color-surface)",
                  // `transform` is deliberately never set here (not even
                  // conditionally) — the drag handler mutates it directly on
                  // the DOM node many times a second via rAF, and if React's
                  // style reconciliation ever touched this property too (even
                  // to the same conceptual value), an incidental re-render
                  // mid-drag — `setDragOrder` on a slot change, a 1s rest-timer
                  // tick, anything — would stomp the live transform and make
                  // the dragged row visibly stutter/snap instead of tracking
                  // the finger smoothly.
                  position: isDragging ? "relative" : undefined,
                  zIndex: isDragging ? 10 : undefined,
                  transition: isDragging ? "none" : "transform 0.15s ease",
                }}
              >
                {!readOnly && sortedEntries.length > 1 && (
                  <span
                    onClick={(e) => e.stopPropagation()}
                    onPointerDown={(e) => handleDragHandlePointerDown(entry.id, e)}
                    aria-label="Drag to reorder"
                    className="shrink-0 -ml-1 flex items-center justify-center w-7 h-9"
                    style={{ color: "var(--color-neutral-600)", touchAction: "none" }}
                  >
                    <DotsSixVertical size={16} weight="bold" />
                  </span>
                )}
                <span className="w-9 h-9 rounded-full flex items-center justify-center shrink-0" style={{ background: "var(--color-neutral-900)" }}>
                  <EntityImage name={entry.exercise.name} imageUrl={entry.exercise.imageUrl} thumbPath={entry.exercise.thumbPath} demoImageUrl={entry.exercise.demoImageUrl} />
                </span>
                <span className="flex-1 min-w-0 flex flex-col gap-0.5">
                  <span className="text-[15px] font-medium whitespace-nowrap overflow-hidden text-ellipsis">{entry.exercise.name}</span>
                  {entryRest && !entryRest.paused && liveRemaining(entryRest) > 0 && (
                    <span className="text-xs" style={{ color: "var(--color-accent)" }}>
                      Resting · {formatElapsed(liveRemaining(entryRest))}
                    </span>
                  )}
                </span>
                {inSS && (
                  <span
                    className="flex items-center gap-1 h-[22px] px-2 rounded-full text-[11px] font-bold shrink-0"
                    style={{ background: "var(--color-accent-900)", color: "var(--color-accent)" }}
                  >
                    <Link size={11} weight="bold" /> {ssShort}
                  </span>
                )}
                {/* Quick-start for timed exercises — starting a hold/stopwatch
                    set otherwise meant tapping to expand the card first, then
                    finding the small "Start" pill on the right set row. One
                    tap here starts the next pending set's timer directly and
                    opens the card to it. */}
                {!readOnly && isInProgress && entry.exercise.isTimed && unfinishedSetCount > 0 && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      const nextSet = entry.sets.find((s) => !s.isDone);
                      if (!nextSet) return;
                      startSetTimer(nextSet.id, entry.id);
                      setFocusDir(0);
                      setFocusedEntryId(entry.id);
                    }}
                    aria-label="Start timer"
                    className="shrink-0 w-7 h-7 rounded-full flex items-center justify-center"
                    style={{ background: "var(--color-accent-900)", color: "var(--color-accent)" }}
                  >
                    <Play size={12} weight="fill" />
                  </button>
                )}
                {isInProgress && unfinishedSetCount > 0 ? (
                  <span
                    className="flex items-center gap-1 h-[22px] px-2 rounded-full text-[11px] font-semibold shrink-0"
                    style={{ background: "color-mix(in oklab, var(--danger) 16%, transparent)", color: "var(--danger)" }}
                  >
                    <Warning size={11} weight="bold" /> {unfinishedSetCount} left
                  </span>
                ) : (
                  <span className="text-xs shrink-0" style={{ color: "var(--color-neutral-500)" }}>
                    {entry.sets.length} sets
                  </span>
                )}
              </div>
            );
          }

          const prevRecord = previousRecords[entry.exerciseId];
          const pagerDots = sortedEntries.map((e) => e.id === entry.id);

          return (
            <div
              key={entry.id}
              ref={focusedCardRef}
              className={focusDir === 1 ? "animate-gt-slide-l" : focusDir === -1 ? "animate-gt-slide-r" : "animate-gt-fade"}
              style={{
                marginLeft: 10,
                marginRight: 10,
                marginTop: prevSameGroup ? -6 : undefined,
                background: "var(--color-surface)",
                borderRadius: LOCKED_CARD_LAYOUT.cardRadius,
                padding: `${LOCKED_CARD_LAYOUT.cardPaddingY}px 0`,
                display: "flex",
                flexDirection: "column",
                gap: 12,
                boxShadow: `inset 0 0 0 1px ${inSS ? "var(--color-accent-700)" : "var(--color-neutral-800)"}`,
              }}
            >
              {sortedEntries.length > 1 && (
                <div className="flex items-center justify-center gap-2.5 px-3.5">
                  <button
                    onClick={() => stepFocus(entry.id, -1)}
                    disabled={entryIndex === 0}
                    aria-label="Previous exercise"
                    className="w-[30px] h-[30px] rounded-full flex items-center justify-center disabled:opacity-35"
                    style={{ background: "var(--color-neutral-900)", color: "var(--color-text)" }}
                  >
                    <CaretLeft size={13} weight="bold" />
                  </button>
                  <div className="flex items-center gap-1.5">
                    {pagerDots.map((active, i) => (
                      <span
                        key={i}
                        className="h-1.5 rounded-full"
                        style={{ width: active ? 18 : 6, background: active ? "var(--color-accent)" : "var(--color-neutral-700)", transition: "width .25s, background .25s" }}
                      />
                    ))}
                  </div>
                  <button
                    onClick={() => stepFocus(entry.id, 1)}
                    disabled={entryIndex === sortedEntries.length - 1}
                    aria-label="Next exercise"
                    className="w-[30px] h-[30px] rounded-full flex items-center justify-center disabled:opacity-35"
                    style={{ background: "var(--color-neutral-900)", color: "var(--color-text)" }}
                  >
                    <CaretRight size={13} weight="bold" />
                  </button>
                </div>
              )}

              <div
                className="flex items-center gap-2.5 px-3.5 cursor-pointer"
                style={{ touchAction: "pan-y" }}
                // Tapping the focused exercise's header collapses it back
                // into the list — a plain tap never reaches `stepFocus`
                // (handleSwipeEnd only acts past a 50px drag threshold), so
                // this can share the same row without fighting the
                // swipe-between-exercises gesture.
                onClick={() => setFocusedEntryId(null)}
                onPointerDown={(e) => e.pointerType === "mouse" && handleSwipeStart(entry.id, e.clientX, e.clientY)}
                onPointerUp={(e) => e.pointerType === "mouse" && handleSwipeEnd(entry.id, e.clientX, e.clientY)}
                onTouchStart={(e) => handleSwipeStart(entry.id, e.touches[0].clientX, e.touches[0].clientY)}
                onTouchEnd={(e) => handleSwipeEnd(entry.id, e.changedTouches[0].clientX, e.changedTouches[0].clientY)}
              >
                <span
                  className="rounded-xl flex items-center justify-center shrink-0"
                  style={{ width: LOCKED_CARD_LAYOUT.iconSize, height: LOCKED_CARD_LAYOUT.iconSize, background: "var(--color-neutral-900)" }}
                >
                  <EntityImage name={entry.exercise.name} imageUrl={entry.exercise.imageUrl} thumbPath={entry.exercise.thumbPath} demoImageUrl={entry.exercise.demoImageUrl} />
                </span>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold leading-snug line-clamp-2" style={{ fontSize: LOCKED_CARD_LAYOUT.titleFontSize }}>
                    {entry.exercise.name}
                  </div>
                  {entry.exercise.isTimed && (
                    <div className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                      {prevRecord ? `Previous: ${formatElapsed(prevRecord)}` : "No previous record"}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                  {/* Standalone, always-visible rest-time chip — set here
                      ahead of completing any set, rather than only via the
                      floating bar once a timer is already running. Reads
                      through restOwnerId, so every exercise in a superset
                      shows and edits the SAME shared duration, not one each. */}
                  <span className="shrink-0">
                    <button
                      onClick={() => setEditingRestDurationFor(entry.id)}
                      aria-label="Set rest time"
                      className="px-2.5 rounded-full flex items-center gap-1 font-semibold shrink-0"
                      style={{
                        height: Math.round(LOCKED_CARD_LAYOUT.timerFontSize * 2.5),
                        fontSize: LOCKED_CARD_LAYOUT.timerFontSize,
                        background: "var(--color-neutral-900)",
                        color: "var(--color-neutral-300)",
                      }}
                    >
                      <Timer size={LOCKED_CARD_LAYOUT.timerFontSize} weight="bold" />
                      {formatElapsed(restDurations[restOwnerId(entry.id)] ?? workoutSettings.defaultRestSeconds)}
                    </button>
                  </span>
                  <span className="shrink-0" style={{ transform: `scale(${LOCKED_CARD_LAYOUT.buttonScale})` }}>
                  <DropdownMenu
                    items={[
                      {
                        label: "View in library",
                        icon: <MagnifyingGlass size={16} />,
                        onSelect: () => {
                          saveReturnScroll();
                          navigate(`/exercise/${entry.exercise.id}`);
                        },
                      },
                      ...(!readOnly
                        ? [
                            {
                              label: "Swap exercise",
                              icon: <ArrowsClockwise size={16} />,
                              onSelect: () => goReplaceExercise(entry),
                            },
                          ]
                        : []),
                      ...(!readOnly
                        ? [
                            {
                              label: "Remove exercise",
                              icon: <Trash size={16} />,
                              danger: true,
                              onSelect: () => handleRemoveEntry(entry),
                            },
                          ]
                        : []),
                    ]}
                  />
                  </span>
                </div>
              </div>

              {(!readOnly || (isOwner && entry.notes)) && (
                // When this exercise has planned %TM/RPE columns, the header
                // labels for those live on this same row instead of a
                // separate row above the sets — the notes box starts flush
                // with the set-type column (same left edge as a plain
                // exercise's notes box) and spans type+weight+reps, with the
                // labels sitting to the right of it.
                <div
                  className={plannedMainLiftSets ? "grid items-center gap-1 px-3.5" : "px-3.5"}
                  style={
                    plannedMainLiftSets
                      ? {
                          gridTemplateColumns: `26px minmax(0,${SET_ROW_COL_FR.weight}fr) minmax(0,${SET_ROW_COL_FR.reps}fr) minmax(0,${SET_ROW_COL_FR.tm}fr) minmax(0,${SET_ROW_COL_FR.rpe}fr) 44px`,
                        }
                      : undefined
                  }
                >
                  <div className="relative" style={{ gridColumn: plannedMainLiftSets ? "span 3" : undefined }}>
                    <textarea
                      placeholder="Notes"
                      defaultValue={entry.notes ?? ""}
                      onBlur={(e) => saveEntryNotes(entry, e.target.value)}
                      onKeyDown={(e) => {
                        if (isAtCharLimit(e.currentTarget.value.length, NOTES_MAX_LENGTH, e)) setNotesWarningEntryId(entry.id);
                      }}
                      onInput={(e) => resizeTextarea(e.currentTarget)}
                      ref={resizeTextarea}
                      readOnly={readOnly}
                      rows={1}
                      maxLength={NOTES_MAX_LENGTH}
                      className="gt-plain-textarea w-full px-3 py-2.5 rounded-xl text-[13px] outline-none resize-none overflow-hidden"
                      style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-neutral-900)", color: "var(--color-neutral-400)" }}
                    />
                    {notesWarningEntryId === entry.id && (
                      <InlineFieldWarning message={`${NOTES_MAX_LENGTH} character limit`} onDone={() => setNotesWarningEntryId(null)} />
                    )}
                  </div>
                  {plannedMainLiftSets && (
                    <span className="text-[13px] font-semibold uppercase tracking-wide text-center" style={{ color: "var(--color-neutral-600)" }}>
                      %TM
                    </span>
                  )}
                  {plannedMainLiftSets && (
                    <span className="text-[13px] font-semibold uppercase tracking-wide text-center" style={{ color: "var(--color-neutral-600)" }}>
                      RPE
                    </span>
                  )}
                  {plannedMainLiftSets && <span />}
                </div>
              )}

              {inSS && (
                <div
                  className="mx-3 flex items-center gap-2 py-2 pl-3 pr-2 rounded-[14px]"
                  style={{ boxShadow: "inset 3px 0 0 var(--neon)", background: "var(--color-neutral-900)" }}
                >
                  <Link size={15} weight="bold" color="var(--color-accent)" />
                  <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                    <span className="text-[13px] font-semibold">
                      Superset {ssShort} · {gp + 1} of {groupMembers.length}
                    </span>
                    {isInProgress && groupNext && (
                      <span className="text-[11px]" style={{ color: "var(--color-neutral-400)" }}>
                        Rest starts after {groupNext.exercise.name}
                      </span>
                    )}
                  </div>
                  {isInProgress && (
                    <button
                      onClick={() => unlinkSuperset(entry)}
                      className="h-[30px] px-3 rounded-full text-xs"
                      style={{ border: "1px solid var(--color-neutral-700)", color: "var(--color-neutral-200)" }}
                    >
                      Unlink
                    </button>
                  )}
                </div>
              )}

              {overloadSuggestion && (
                <div
                  className="mx-3 flex items-center gap-2.5 py-2 pl-3 pr-2 rounded-2xl animate-gt-rise"
                  style={{ background: "var(--color-accent-900)" }}
                >
                  <TrendUp size={18} weight="fill" color="var(--color-accent)" />
                  <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                    <span className="text-xs" style={{ color: "var(--color-accent-200)" }}>
                      Last time · {toDisplayWeight(lastBest!.weight, weightUnit)} {weightUnit} × {lastBest!.reps}
                    </span>
                    <span className="text-sm font-semibold">
                      Try {toDisplayWeight(overloadSuggestion.weight, weightUnit)} {weightUnit} × {overloadSuggestion.reps}
                    </span>
                  </div>
                  {overloadApplied ? (
                    <span className="shrink-0 text-xs font-semibold flex items-center gap-1 pr-1.5" style={{ color: "var(--color-accent)" }}>
                      <Check size={13} weight="bold" /> Applied
                    </span>
                  ) : (
                    <button onClick={() => applyOverloadHint(entry, overloadSuggestion)} className="btn-primary shrink-0 h-[34px] px-3.5 text-[13px]">
                      Apply
                    </button>
                  )}
                </div>
              )}

              <div className="flex flex-col gap-1.5 px-2.5">
                {entry.exercise.isTimed
                  ? labeledSets.map((s, i) => {
                      const isTiming = timingState.setId === s.id;
                      const isTimingPaused = isTiming && timingState.paused;
                      const liveSeconds = isTiming
                        ? Math.max(0, Math.floor((timingState.accumMs + (isTimingPaused ? 0 : timerNow - (timingState.startedAt ?? timerNow))) / 1000))
                        : 0;
                      // A set being re-timed keeps `isDone` true the whole
                      // time (see the Replay comment below — pause/resume
                      // only ever touch the clock, never `isDone`), but it
                      // should read as actively running again, not still
                      // "done", while the clock is live.
                      const showDone = s.isDone && !isTiming;
                      // Nothing to complete yet until the clock has run at
                      // least once — the Complete button only appears once
                      // there's a Play/Pause cycle in flight or a prior run
                      // recorded, so the very first state is just one Play
                      // button instead of an always-present-but-pointless
                      // checkmark next to it.
                      const canComplete = isTiming || s.isDone;
                      const canDragSet = !readOnly && labeledSets.length > 1;
                      const timedRow = (
                        <div
                          className="grid items-center gap-2 p-2 rounded-2xl transition-colors duration-300"
                          style={{
                            gridTemplateColumns: `${canDragSet ? "20px " : ""}40px minmax(0,1fr) 48px 48px`,
                            background: showDone ? "color-mix(in srgb, var(--neon) 10%, transparent)" : "transparent",
                          }}
                        >
                          {canDragSet && (
                            <span
                              onClick={(e) => e.stopPropagation()}
                              onPointerDown={(e) => handleSetDragPointerDown(entry.id, labeledSets.map((ls) => ls.id), s.id, e)}
                              aria-label="Drag to reorder set"
                              className="h-10 flex items-center justify-center"
                              style={{ color: "var(--color-neutral-600)", touchAction: "none" }}
                            >
                              <DotsSixVertical size={14} weight="bold" />
                            </span>
                          )}
                          <button
                            onClick={() => setTimedTypeSheetSetId(s.id)}
                            disabled={readOnly}
                            aria-label="Select set type"
                            className="text-[17px] font-bold text-center"
                          >
                            {s.label}
                          </button>
                          <div className="flex items-center gap-2 h-12 px-2 rounded-xl" style={{ background: "var(--color-neutral-900)" }}>
                            {isTiming ? (
                              <span className="flex-1 text-[22px] font-semibold" style={{ fontFamily: "var(--font-display)", color: "var(--color-accent)" }}>
                                {formatElapsed(liveSeconds)}
                              </span>
                            ) : readOnly ? (
                              s.reps > 0 ? (
                                <span className="flex-1 text-left text-[22px] font-semibold" style={{ fontFamily: "var(--font-display)" }}>
                                  {formatElapsed(s.reps)}
                                </span>
                              ) : (
                                <span className="text-[13px]" style={{ color: "var(--color-neutral-500)" }}>
                                  Not timed
                                </span>
                              )
                            ) : isInProgress && !s.isDone ? (
                              <span
                                className="flex-1 text-left text-[22px] font-semibold"
                                style={{ fontFamily: "var(--font-display)", color: s.reps > 0 ? undefined : "var(--color-neutral-600)" }}
                              >
                                {formatElapsed(s.reps)}
                              </span>
                            ) : (
                              // Done (live) or editing a completed workout —
                              // either way there's a recorded time with
                              // nothing live to re-run, just a value to
                              // adjust — pencil pinned to the box's far right
                              // via `flex-1` on the time text pushing it there,
                              // opens the same roulette picker rest duration
                              // uses instead of a plain mm:ss text field.
                              <>
                                <span className="flex-1 text-left text-[22px] font-semibold" style={{ fontFamily: "var(--font-display)" }}>
                                  {s.reps > 0 ? formatElapsed(s.reps) : "Set time"}
                                </span>
                                {!readOnly && (
                                  <button
                                    onClick={() => setEditingTimeSetId(s.id)}
                                    aria-label="Edit time"
                                    className="shrink-0 w-7 h-7 rounded-full flex items-center justify-center"
                                    style={{ color: "var(--color-neutral-400)" }}
                                  >
                                    <PencilSimple size={14} weight="bold" />
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                          {/* Left slot: Play (not started) -> Pause/Resume
                              (actively timing) -> Replay (done). Only once
                              timing has actually started does the Complete
                              slot on the right appear at all — see
                              `canComplete` above — so the very first state a
                              set is in is just this one Play button, not two
                              buttons where one does nothing yet. Replay keeps
                              `isDone` true the whole time it re-runs (pause
                              and resume never touch it either), letting a
                              mistimed set be re-timed without un-completing
                              it first. */}
                          {!readOnly && isInProgress ? (
                            isTiming ? (
                              isTimingPaused ? (
                                <button
                                  onClick={resumeSetTimer}
                                  aria-label="Resume timer"
                                  className="w-12 h-12 rounded-2xl flex items-center justify-center"
                                  style={{ border: "1px solid var(--color-accent)", color: "var(--color-accent)" }}
                                >
                                  <Play size={18} weight="fill" />
                                </button>
                              ) : (
                                <button
                                  onClick={pauseSetTimer}
                                  aria-label="Pause timer"
                                  className="w-12 h-12 rounded-2xl flex items-center justify-center"
                                  style={{ border: "1px solid var(--color-accent)", color: "var(--color-accent)" }}
                                >
                                  <Pause size={18} weight="fill" />
                                </button>
                              )
                            ) : s.isDone ? (
                              <button
                                onClick={() => startSetTimer(s.id, entry.id)}
                                aria-label="Retime set"
                                className="w-12 h-12 rounded-2xl flex items-center justify-center"
                                style={{ border: "1px solid var(--color-accent)", color: "var(--color-accent)" }}
                              >
                                <ArrowCounterClockwise size={18} weight="bold" />
                              </button>
                            ) : (
                              <button
                                onClick={() => startSetTimer(s.id, entry.id)}
                                aria-label="Start timer"
                                className="w-12 h-12 rounded-2xl flex items-center justify-center"
                                style={{ border: "1px solid var(--color-accent)", color: "var(--color-accent)" }}
                              >
                                <Play size={18} weight="fill" />
                              </button>
                            )
                          ) : (
                            <span />
                          )}
                          {!readOnly && !canComplete ? (
                            <span />
                          ) : (
                          <button
                            key={showDone ? "done" : "undone"}
                            onClick={() => handleToggleSetDone(entry.id, s)}
                            disabled={readOnly}
                            aria-label="Mark set done"
                            className={`w-12 h-12 rounded-2xl flex items-center justify-center transition-transform active:scale-90 ${showDone ? "animate-gt-pop" : ""}`}
                            style={{
                              border: showDone ? "none" : "1px solid var(--color-neutral-700)",
                              background: showDone ? "var(--neon)" : "transparent",
                              color: showDone ? "#0a0a0a" : "var(--color-neutral-600)",
                            }}
                          >
                            <Check size={20} weight="bold" />
                          </button>
                          )}
                        </div>
                      );
                      return (
                        <div
                          key={s.id}
                          id={`set-${s.id}`}
                          ref={(el) => {
                            if (el) setRowRefs.current.set(s.id, el);
                            else setRowRefs.current.delete(s.id);
                          }}
                          style={{ transition: draggingSetId === s.id ? "none" : undefined }}
                        >
                          {readOnly ? timedRow : <SwipeToDelete onDelete={() => handleDeleteSet(s.id)}>{timedRow}</SwipeToDelete>}
                        </div>
                      );
                    })
                  : labeledSets.map((s, i) => (
                      <SetRow
                        key={s.id}
                        set={s}
                        weightUnit={weightUnit}
                        equipment={entry.exercise.equipment}
                        weightIncrementKg={workoutSettings.weightIncrementKg}
                        onToggleDone={() => handleToggleSetDone(entry.id, s)}
                        onSelectType={(type) => handleSelectSetType(s.id, type)}
                        onFieldChange={(data) => handleSetFieldChange(s.id, data)}
                        onDelete={() => handleDeleteSet(s.id)}
                        onMoveUp={!readOnly && i > 0 ? () => handleMoveSet(entry.id, labeledSets.map((ls) => ls.id), s.id, -1) : undefined}
                        onMoveDown={
                          !readOnly && i < labeledSets.length - 1 ? () => handleMoveSet(entry.id, labeledSets.map((ls) => ls.id), s.id, 1) : undefined
                        }
                        onDragPointerDown={
                          !readOnly && labeledSets.length > 1
                            ? (e) => handleSetDragPointerDown(entry.id, labeledSets.map((ls) => ls.id), s.id, e)
                            : undefined
                        }
                        rowRef={(el) => {
                          if (el) setRowRefs.current.set(s.id, el);
                          else setRowRefs.current.delete(s.id);
                        }}
                        isDragging={draggingSetId === s.id}
                        readOnly={readOnly}
                        planned={plannedForSet(plannedMainLiftSets, s)}
                      />
                    ))}
              </div>

              {!readOnly && (
                <div className="px-2.5">
                  <button
                    onClick={() => handleAddPlainSet(entry.id)}
                    className="w-full h-[42px] rounded-full text-sm flex items-center justify-center gap-1.5"
                    style={{ border: "1px dashed var(--color-neutral-700)", color: "var(--color-neutral-300)" }}
                  >
                    <Plus size={14} /> Add set
                  </button>
                </div>
              )}

              {isInProgress && workoutSettings.allowSupersets && supersetCandidates.length > 0 && (
                <div className="px-2.5">
                  {linkPickerForEntryId === entry.id ? (
                    <div className="rounded-2xl p-2 flex flex-col gap-1" style={{ background: "var(--color-neutral-900)" }}>
                      <div className="text-xs px-1.5 pb-1" style={{ color: "var(--color-neutral-500)" }}>
                        Superset with…
                      </div>
                      {supersetCandidates.map((candidate) => (
                        <button
                          key={candidate.id}
                          onClick={() => {
                            linkSuperset(entry, candidate);
                            setLinkPickerForEntryId(null);
                          }}
                          className="h-10 pl-1.5 pr-2.5 rounded-xl flex items-center gap-2 text-left text-sm overflow-hidden"
                          style={{ background: "var(--color-neutral-800)" }}
                        >
                          <span className="w-7 h-7 rounded-lg overflow-hidden shrink-0" style={{ background: "var(--color-neutral-900)" }}>
                            <EntityImage
                              name={candidate.exercise.name}
                              imageUrl={candidate.exercise.imageUrl}
                              thumbPath={candidate.exercise.thumbPath}
                              demoImageUrl={candidate.exercise.demoImageUrl}
                            />
                          </span>
                          <span className="min-w-0 whitespace-nowrap overflow-hidden text-ellipsis">{candidate.exercise.name}</span>
                        </button>
                      ))}
                      <button onClick={() => setLinkPickerForEntryId(null)} className="h-9 text-xs" style={{ color: "var(--color-neutral-400)" }}>
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => setLinkPickerForEntryId(entry.id)}
                      className="w-full h-10 rounded-full text-[13px] flex items-center justify-center gap-2 overflow-hidden"
                      style={{ border: "1px dashed var(--color-accent-700)", color: "var(--color-accent)" }}
                    >
                      <Link size={14} weight="bold" />
                      <span className="overflow-hidden text-ellipsis whitespace-nowrap">{inSS ? "Add exercise to superset" : "Superset with…"}</span>
                    </button>
                  )}
                </div>
              )}

            </div>
          );
        })}

        {showCooldownCard && (
          <WarmupCooldownCard
            kind="cooldown"
            options={warmupCooldownActivities}
            defaultActivity={cooldownDefaultActivity}
            defaultMinutes={10}
            onDismiss={markCooldownResolved}
            cardState={cooldownCardState}
            onCardStateChange={patchCooldownCardState}
            onBrowseMore={() => navigate("/activities/pick", { state: { returnTo: `/session/${id}`, meta: { warmupCooldownPick: "cooldown" } } })}
          />
        )}

        {session.activityLogs.map((log) => (
          <SessionActivityCard
            key={log.id}
            log={log}
            distanceUnit={distanceUnit}
            readOnly={readOnly}
            isOwner={isOwner}
            onFinish={handleFinishSessionActivity}
            onUncomplete={handleUncompleteSessionActivity}
            onSaveDetails={handleSaveSessionActivityDetails}
            onUpdateDuration={handleUpdateSessionActivityDuration}
            onDiscard={handleDiscardSessionActivity}
            onReplace={!readOnly ? handleReplaceSessionActivity : undefined}
          />
        ))}

        {!readOnly && pendingFreeformActivities.length > 0 && (
          <div ref={pendingActivityRef} className="flex flex-col gap-3">
            {displayedPendingActivities.map(({ key, activity, minutes, distance }) => (
              <PendingActivityCard
                key={key}
                activity={activity}
                initialMinutes={minutes}
                initialDistance={distance}
                distanceUnit={distanceUnit}
                onComplete={(sec, notes, distance) => handleCompleteFreeformActivity(key, activity, sec, notes, distance)}
                onDismiss={() => handleDismissFreeformActivity(key)}
                onReplace={() => handleReplaceFreeformActivity(key, activity.id)}
                onDraftChange={(minutes, notes, distance) =>
                  setPendingFreeformActivities((prev) => prev.map((p) => (p.key === key ? { ...p, minutes, notes, distance } : p)))
                }
                onDragPointerDown={
                  !readOnly && pendingFreeformActivities.length > 1 ? (e) => handlePendingActivityDragPointerDown(key, e) : undefined
                }
                rowRef={(el) => {
                  if (el) pendingRowRefs.current.set(key, el);
                  else pendingRowRefs.current.delete(key);
                }}
                isDragging={draggingPendingKey === key}
              />
            ))}
          </div>
        )}

        {!readOnly &&
          isInProgress &&
          resolvedDay?.activities
            .filter(
              (a) =>
                !session.activityLogs.some((l) => l.activityId === a.activity.id) && !removedActivityIds.includes(a.activity.id)
            )
            .map((a) => (
              <PendingActivityCard
                key={a.id}
                activity={a.activity}
                distanceUnit={distanceUnit}
                onComplete={(sec, notes, distance) => handleCompletePlannedActivity(a.activity, sec, notes, distance)}
                onDismiss={() => handleDismissPlannedActivity(a.activity.id)}
                onReplace={() => handleReplacePlannedActivity(a.activity.id)}
              />
            ))}
      </div>

      <div className="px-4 flex flex-col gap-2">
        {!readOnly && (
          <button
            onClick={() =>
              navigate("/workout/library/pick", {
                state: { returnTo: `/session/${id}`, excludeIds: session.entries.map((e) => e.exerciseId) },
              })
            }
            className="w-full h-12 rounded-full text-sm font-semibold flex items-center justify-center gap-1.5 transition-transform active:scale-[0.98]"
            style={{ background: "var(--neon)", color: "#0a0a0a" }}
          >
            <Plus size={15} weight="bold" /> Add exercise
          </button>
        )}

        {!readOnly && (
          <button
            onClick={() =>
              navigate("/activities/pick", {
                state: {
                  returnTo: `/session/${id}`,
                  // Logged, already-pending, and still-to-do planned activities
                  // are all "already in this workout" — picking any of them
                  // again would silently create a second log for the same
                  // activity instead of doing anything useful.
                  excludeIds: [
                    ...session.activityLogs.map((l) => l.activityId),
                    ...pendingFreeformActivities.map((p) => p.activity.id),
                    ...(resolvedDay?.activities
                      .filter((a) => !removedActivityIds.includes(a.activity.id))
                      .map((a) => a.activity.id) ?? []),
                  ],
                },
              })
            }
            className="w-full h-12 rounded-full text-sm flex items-center justify-center gap-1.5"
            style={{ border: "1px dashed var(--color-neutral-700)", color: "var(--color-neutral-300)" }}
          >
            <Bicycle size={16} /> Add Activity (e.g. cycling after the gym)
          </button>
        )}

        {(!readOnly || mediaItems.length > 0) && (
          <>
            <MediaThumbStrip
              items={mediaItems}
              readOnly={readOnly}
              busy={mediaBusy}
              onView={setViewerIndex}
              onRemove={handleRemoveMediaAt}
              onAddFiles={handleMediaFiles}
              large
            />
          </>
        )}

        {isInProgress && (
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowSettingsSheet(true)}
              className="flex-1 h-12 rounded-full text-sm font-medium flex items-center justify-center gap-1.5"
              style={{ border: "1px solid var(--color-neutral-700)", color: "var(--color-text)" }}
            >
              <GearSix size={14} /> Settings
            </button>
            <button
              onClick={handleDiscardWorkout}
              className="flex-1 h-12 rounded-full text-sm font-medium flex items-center justify-center gap-1.5"
              style={{ border: "1px solid var(--danger)", color: "var(--danger)" }}
            >
              <Trash size={14} /> Discard workout
            </button>
          </div>
        )}
      </div>

      {/* Only shown when viewing this workout as a social post (opened from
          the feed/profile, readOnly=1) — editing your own workout is a
          different context than viewing it as a post, so the like/comment
          UI has no business showing up there. */}
      {readOnly && session.status === "completed" && (
        <div className="px-4 flex flex-col gap-3">
          <SocialBar
            target="session"
            id={session.id}
            likeCount={likeCount}
            commentCount={commentCount}
            likedByMe={likedByMe}
            onLikeChange={(liked, count) => {
              setLikedByMe(liked);
              setLikeCount(count);
            }}
            onOpenComments={() => setShowComments(true)}
          />
        </div>
      )}
      {showComments && (
        <CommentsSheet
          target="session"
          id={session.id}
          selfId={selfId}
          isOwner={session.userId === selfId}
          onClose={() => setShowComments(false)}
          onCommentCountChange={setCommentCount}
        />
      )}

      {showSettingsSheet && (
        <WorkoutSettingsSheet settings={workoutSettings} onChange={setWorkoutSettings} onClose={() => setShowSettingsSheet(false)} />
      )}

      {showInfoModal && (
        <WorkoutInfoModal
          name={getWorkoutName(session)}
          hierarchy={workoutHierarchyLines(session)}
          canRename={!isPowerSplitBlockWorkout(session)}
          startDate={session.date}
          elapsedSeconds={elapsedSeconds}
          readOnly={readOnly}
          canPause={isInProgress && !readOnly}
          paused={pauseState.paused}
          onTogglePause={togglePause}
          onSaveName={async (name) => {
            if (!id) return;
            try {
              const updated = await patchSession(id, { name });
              setSession(updated);
            } catch (e) {
              setError((e as Error).message);
            }
          }}
          onEditDate={() => {
            setShowInfoModal(false);
            setEditingDate(true);
          }}
          onClose={() => setShowInfoModal(false)}
        />
      )}

      {showFinishReview &&
        createPortal(
        <div className="fixed inset-0 z-50 flex items-center p-4 animate-gt-fade" style={{ background: "rgba(0,0,0,.7)" }} onClick={() => setShowFinishReview(false)}>
          <div
            className="w-full max-w-lg mx-auto rounded-[28px] p-5 flex flex-col gap-4 animate-gt-modal max-h-[85vh] overflow-y-auto"
            style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-md)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-lg font-semibold" style={{ fontFamily: "var(--font-display)" }}>
                Finish workout?
              </span>
              <button
                onClick={() => setShowFinishReview(false)}
                aria-label="Close"
                className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
                style={{ background: "var(--color-neutral-900)" }}
              >
                <X size={16} />
              </button>
            </div>

            {unfinishedCount > 0 && (
              <div className="rounded-2xl p-3 flex items-center gap-2 text-xs font-medium" style={{ background: "var(--color-neutral-900)", color: "var(--color-neutral-400)" }}>
                <Warning size={16} />
                {unfinishedCount} set{unfinishedCount === 1 ? "" : "s"} not marked done
              </div>
            )}

            {psAccessoryDiffs && psAccessoryDiffs.length > 0 && (
              <div className="rounded-2xl p-3 flex flex-col gap-3" style={{ background: "var(--color-neutral-900)" }}>
                <div className="flex flex-col gap-0.5">
                  <span className="text-sm font-medium">Changed from plan</span>
                  <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                    Carry it forward so next week's same day starts from what you actually did.
                  </span>
                  <span className="text-xs font-medium" style={{ color: "var(--color-accent)" }}>
                    Tap any row to check or uncheck it. Only checked changes apply.
                  </span>
                </div>
                <div className="flex flex-col gap-2">
                  {psAccessoryDiffs.map((diff, i) => {
                    const matchedExercise = session?.entries.find((e) => e.exercise.name === diff.exerciseName)?.exercise;
                    return (
                      <button
                        key={diff.exerciseName + diff.setGroupKey}
                        onClick={() =>
                          setPsAccessoryDiffs((prev) => prev!.map((d, j) => (j === i ? { ...d, carryForward: !d.carryForward } : d)))
                        }
                        className="flex items-center gap-2.5 rounded-xl p-2.5 text-left"
                        style={{ background: "var(--color-neutral-850, var(--color-bg))" }}
                      >
                        <div className="w-9 h-9 rounded-full overflow-hidden shrink-0">
                          <EntityImage
                            name={diff.exerciseName}
                            imageUrl={matchedExercise?.imageUrl}
                            thumbPath={matchedExercise?.thumbPath}
                            demoImageUrl={matchedExercise?.demoImageUrl}
                          />
                        </div>
                        <div className="flex flex-col gap-0.5 flex-1 min-w-0">
                          <span className="text-xs font-semibold truncate">{diff.exerciseName}</span>
                          <span className="text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
                            {diff.metric === "reps"
                              ? `${diff.plannedReps} planned → ${diff.loggedReps} logged`
                              : `${halfToKg(diff.plannedWeightHalf)}kg planned → ${diff.loggedWeightKg}kg logged`}
                          </span>
                        </div>
                        <span
                          className="shrink-0 w-6 h-6 rounded-full flex items-center justify-center transition-shadow duration-150"
                          style={{
                            background: diff.carryForward ? "var(--neon)" : "var(--color-neutral-800)",
                            color: "#0a0a0a",
                            boxShadow: diff.carryForward ? "0 0 0 3px color-mix(in srgb, var(--neon) 35%, transparent), 0 0 10px var(--neon)" : "none",
                          }}
                        >
                          {diff.carryForward && <Check size={13} weight="bold" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {psWarmupDiffs && psWarmupDiffs.length > 0 && (
              <div className="rounded-2xl p-3 flex flex-col gap-3" style={{ background: "var(--color-neutral-900)" }}>
                <div className="flex flex-col gap-0.5">
                  <span className="text-sm font-medium">Warm-ups changed</span>
                  <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                    Carry the count and/or weight forward so next week's same day starts the same way.
                  </span>
                </div>
                <div className="flex flex-col gap-2">
                  {psWarmupDiffs.map((diff, i) => {
                    const matchedExercise = session?.entries.find((e) => e.exercise.name === diff.exerciseName)?.exercise;
                    const countChanged = diff.plannedCount !== diff.loggedCount;
                    return (
                      <div
                        key={diff.exerciseName}
                        className="flex items-center gap-2.5 rounded-xl p-2.5"
                        style={{ background: "var(--color-neutral-850, var(--color-bg))" }}
                      >
                        <div className="w-9 h-9 rounded-full overflow-hidden shrink-0">
                          <EntityImage
                            name={diff.exerciseName}
                            imageUrl={matchedExercise?.imageUrl}
                            thumbPath={matchedExercise?.thumbPath}
                            demoImageUrl={matchedExercise?.demoImageUrl}
                          />
                        </div>
                        <div className="flex flex-col gap-0.5 flex-1 min-w-0">
                          <span className="text-xs font-semibold truncate">{diff.exerciseName}</span>
                          {countChanged && (
                            <span className="text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
                              {diff.plannedCount} planned → {diff.loggedCount} logged
                            </span>
                          )}
                          {diff.weightDiffKg && (
                            <span className="text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
                              {diff.weightDiffKg.plannedKg != null ? `${diff.weightDiffKg.plannedKg}kg planned → ` : ""}
                              {diff.weightDiffKg.loggedKg}kg logged
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {countChanged && (
                            <button
                              onClick={() => setPsWarmupDiffs((prev) => prev!.map((d, j) => (j === i ? { ...d, carryForward: !d.carryForward } : d)))}
                              aria-label="Carry forward warm-up count"
                              className="px-2 h-7 rounded-full text-[11px] font-semibold flex items-center gap-1"
                              style={{
                                background: diff.carryForward ? "var(--neon)" : "var(--color-neutral-800)",
                                color: diff.carryForward ? "#0a0a0a" : "var(--color-neutral-400)",
                              }}
                            >
                              {diff.carryForward && <Check size={11} weight="bold" />}
                              Count
                            </button>
                          )}
                          {diff.weightDiffKg && (
                            <button
                              onClick={() =>
                                setPsWarmupDiffs((prev) => prev!.map((d, j) => (j === i ? { ...d, carryForwardWeight: !d.carryForwardWeight } : d)))
                              }
                              aria-label="Carry forward fixed warm-up weight"
                              className="px-2 h-7 rounded-full text-[11px] font-semibold flex items-center gap-1"
                              style={{
                                background: diff.carryForwardWeight ? "var(--neon)" : "var(--color-neutral-800)",
                                color: diff.carryForwardWeight ? "#0a0a0a" : "var(--color-neutral-400)",
                              }}
                            >
                              {diff.carryForwardWeight && <Check size={11} weight="bold" />}
                              Weight
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {psOrderDiff && (
              <div className="rounded-2xl p-3 flex flex-col gap-3" style={{ background: "var(--color-neutral-900)" }}>
                <div className="flex flex-col gap-0.5">
                  <span className="text-sm font-medium">Exercise order changed</span>
                  <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                    Keep this order for this day going forward?
                  </span>
                </div>
                <button
                  onClick={() => setPsOrderDiff((prev) => (prev ? { ...prev, carryForward: !prev.carryForward } : prev))}
                  className="flex items-center gap-2.5 rounded-xl p-2.5 text-left"
                  style={{ background: "var(--color-neutral-850, var(--color-bg))" }}
                >
                  <div className="flex flex-col gap-0.5 flex-1 min-w-0">
                    <span className="text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
                      {psOrderDiff.fromOrder.join(" → ")}
                    </span>
                    <span className="text-xs font-semibold truncate">{psOrderDiff.toOrder.join(" → ")}</span>
                  </div>
                  <span
                    className="shrink-0 w-6 h-6 rounded-full flex items-center justify-center transition-shadow duration-150"
                    style={{
                      background: psOrderDiff.carryForward ? "var(--neon)" : "var(--color-neutral-800)",
                      color: "#0a0a0a",
                      boxShadow: psOrderDiff.carryForward ? "0 0 0 3px color-mix(in srgb, var(--neon) 35%, transparent), 0 0 10px var(--neon)" : "none",
                    }}
                  >
                    {psOrderDiff.carryForward && <Check size={13} weight="bold" />}
                  </span>
                </button>
              </div>
            )}

            {psFinisherSwap && (
              <div className="rounded-2xl p-3 flex flex-col gap-3" style={{ background: "var(--color-neutral-900)" }}>
                <div className="flex flex-col gap-0.5">
                  <span className="text-sm font-medium">Finisher changed</span>
                  <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                    You did {psFinisherSwap.to.name} instead of {psFinisherSwap.from.name}. Keep it as your Power Split finisher going forward?
                  </span>
                </div>
                <button
                  onClick={() => setPsFinisherSwap((prev) => (prev ? { ...prev, keep: !prev.keep } : prev))}
                  className="flex items-center gap-2.5 rounded-xl p-2.5 text-left"
                  style={{ background: "var(--color-neutral-850, var(--color-bg))" }}
                >
                  <div className="w-9 h-9 rounded-full overflow-hidden shrink-0 flex items-center justify-center" style={{ background: "var(--color-neutral-800)" }}>
                    {(() => {
                      const Icon = getActivityIcon(psFinisherSwap.to);
                      return <Icon size={18} color="var(--color-accent)" />;
                    })()}
                  </div>
                  <div className="flex flex-col gap-0.5 flex-1 min-w-0">
                    <span className="text-xs font-semibold truncate">{psFinisherSwap.to.name}</span>
                    <span className="text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
                      {psFinisherSwap.from.name} → {psFinisherSwap.to.name}
                    </span>
                  </div>
                  <span
                    className="shrink-0 w-6 h-6 rounded-full flex items-center justify-center transition-shadow duration-150"
                    style={{
                      background: psFinisherSwap.keep ? "var(--neon)" : "var(--color-neutral-800)",
                      color: "#0a0a0a",
                      boxShadow: psFinisherSwap.keep ? "0 0 0 3px color-mix(in srgb, var(--neon) 35%, transparent), 0 0 10px var(--neon)" : "none",
                    }}
                  >
                    {psFinisherSwap.keep && <Check size={13} weight="bold" />}
                  </span>
                </button>
              </div>
            )}

            {canApplyDayChanges && dayHasChanges && dayChanges && (
              <div className="rounded-2xl p-3 flex flex-col gap-3" style={{ background: "var(--color-neutral-900)" }}>
                <div className="flex flex-col gap-0.5">
                  <span className="text-sm font-medium">What changed from the plan</span>
                  <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                    Apply to make today's numbers this day's new plan.
                  </span>
                </div>
                <div className="flex flex-col gap-2.5 max-h-[280px] overflow-y-auto">
                  {dayChanges.exercises.map((ex) => (
                    <div key={ex.exerciseId} className="flex gap-2.5">
                      <div className="w-9 h-9 rounded-full overflow-hidden shrink-0">
                        <EntityImage name={ex.name} imageUrl={ex.imageUrl} thumbPath={ex.thumbPath} demoImageUrl={ex.demoImageUrl} />
                      </div>
                      <div className="flex flex-col gap-1 min-w-0">
                        <span className="text-xs font-semibold" style={{ color: "var(--color-neutral-300)" }}>
                          {ex.name}
                          {ex.kind === "added" && <span style={{ color: "var(--neon)" }}> · added</span>}
                          {ex.kind === "removed" && <span style={{ color: "var(--color-neutral-500)" }}> · removed</span>}
                        </span>
                        {ex.sets.map((s) => (
                          <span key={s.setNumber} className="text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
                            Set {s.setNumber}: {s.before.weight}×{s.before.reps} → {s.after.weight}×{s.after.reps}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                  {dayChanges.order && (
                    <div className="flex flex-col gap-1">
                      <span className="text-xs font-semibold" style={{ color: "var(--color-neutral-300)" }}>
                        Exercise order changed
                      </span>
                      <span className="text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
                        {dayChanges.order.toOrder.join(" → ")}
                      </span>
                    </div>
                  )}
                  {dayChanges.warmups.map((w) => (
                    <div key={w.exerciseId} className="flex gap-2.5">
                      <div className="w-9 h-9 rounded-full overflow-hidden shrink-0">
                        <EntityImage name={w.name} imageUrl={w.imageUrl} thumbPath={w.thumbPath} demoImageUrl={w.demoImageUrl} />
                      </div>
                      <div className="flex flex-col gap-1 min-w-0">
                        <span className="text-xs font-semibold" style={{ color: "var(--color-neutral-300)" }}>
                          {w.name} · warm-ups changed
                        </span>
                        <span className="text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
                          {w.plannedCount} planned → {w.loggedCount} logged
                        </span>
                      </div>
                    </div>
                  ))}
                  {dayChanges.activities.map((a) => {
                    const ActivityIcon = getActivityIcon({ name: a.name, icon: a.icon });
                    return (
                      <div key={a.activityId} className="flex items-center gap-2.5">
                        <span
                          className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
                          style={{ background: "var(--color-neutral-800)" }}
                        >
                          <ActivityIcon size={16} color="var(--color-accent)" />
                        </span>
                        <span className="text-xs font-semibold" style={{ color: a.kind === "added" ? "var(--neon)" : "var(--color-neutral-500)" }}>
                          {a.name} · {a.kind === "added" ? "added" : "removed"}
                        </span>
                      </div>
                    );
                  })}
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => commitFinish(false)}
                    className="flex-1 h-11 rounded-full text-sm font-semibold"
                    style={{ background: "var(--color-neutral-800)", color: "var(--color-neutral-300)" }}
                  >
                    Keep original plan
                  </button>
                  <button onClick={() => commitFinish(true)} className="flex-1 h-11 rounded-full text-sm font-semibold btn-primary">
                    Apply changes
                  </button>
                </div>
              </div>
            )}

            {!(canApplyDayChanges && dayHasChanges) && (
              <button onClick={() => commitFinish(false)} className="btn-primary w-full h-11 text-sm">
                Finish workout
              </button>
            )}

            <button
              onClick={() => setShowFinishReview(false)}
              className="w-full h-11 text-sm font-semibold rounded-full"
              style={{ background: "var(--color-neutral-900)", color: "var(--color-neutral-400)" }}
            >
              Return to workout
            </button>
          </div>
        </div>,
        document.body
      )}

      {showFinishSummary &&
        session.status === "completed" &&
        createPortal(
        <div className="fixed inset-0 z-50 flex items-center p-4 animate-gt-fade" style={{ background: "rgba(0,0,0,.7)" }}>
          <div
            className="w-full max-w-lg mx-auto rounded-[28px] p-5 flex flex-col gap-[18px] animate-gt-modal"
            style={{
              background: "var(--color-surface)",
              boxShadow: "var(--shadow-md)",
              backgroundImage: "radial-gradient(120% 70% at 0% 0%, var(--color-accent-900), transparent 70%)",
            }}
          >
            <div className="relative flex flex-col items-center gap-2 py-1">
              {finishConfetti.map((c) => (
                <span
                  key={c.id}
                  className="absolute left-1/2 top-9 w-2 h-2 rounded-sm animate-gt-confetti"
                  style={
                    {
                      background: c.color,
                      "--tx": `${c.tx}px`,
                      "--ty": `${c.ty}px`,
                      "--rot": `${c.rot}deg`,
                      animationDelay: `${c.delay}s`,
                    } as React.CSSProperties
                  }
                />
              ))}
              <span className="relative w-16 h-16 rounded-full flex items-center justify-center animate-gt-celebrate-loop" style={{ background: "var(--neon)" }}>
                <Trophy size={30} weight="fill" color="#0a0a0a" />
                <Sparkle size={14} weight="fill" className="absolute -top-1 -right-1" color="var(--color-accent)" />
              </span>
              <span className="text-[11px] tracking-[0.12em] uppercase" style={{ color: "var(--color-accent)" }}>
                Workout complete!
              </span>
              {(() => {
                const hierarchy = workoutHierarchyLines(session);
                if (!hierarchy) {
                  return (
                    <span className="text-lg font-semibold" style={{ color: "var(--color-neutral-300)" }}>
                      {getWorkoutName(session)}
                    </span>
                  );
                }
                return (
                  <div className="flex flex-col items-center">
                    <span className="text-lg font-semibold" style={{ color: "var(--color-neutral-300)" }}>
                      {hierarchy[0]}
                    </span>
                    <span className="flex items-center gap-1 text-[13px] font-medium" style={{ color: "var(--color-neutral-500)" }}>
                      <ArrowElbowDownRight size={11} className="shrink-0" />
                      {hierarchy[1]}
                    </span>
                  </div>
                );
              })()}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-2xl p-3 flex flex-col gap-0.5" style={{ background: "var(--color-neutral-900)" }}>
                <span className="text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
                  Time
                </span>
                <span className="text-2xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
                  {session.finishedAt ? formatDuration(session.date, session.finishedAt) : "-"}
                </span>
              </div>
              <div className="rounded-2xl p-3 flex flex-col gap-0.5" style={{ background: "var(--color-neutral-900)" }}>
                <span className="text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
                  Exercises
                </span>
                <span className="text-2xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
                  {session.entries.length}
                </span>
              </div>
            </div>

            {session.xpGain && <XpGainCard xpGain={session.xpGain} />}

            {(() => {
              const cyclingLog = session.activityLogs.find((l) => l.activity.name === "Cycling" && l.status === "completed");
              if (!cyclingLog) return null;
              const CyclingIcon = getActivityIcon(cyclingLog.activity);
              return (
                <div className="rounded-2xl p-3 flex items-center gap-2.5" style={{ background: "var(--color-neutral-900)" }}>
                  <span className="w-8 h-8 rounded-full flex items-center justify-center shrink-0" style={{ background: "var(--color-accent-900)" }}>
                    <CyclingIcon size={16} color="var(--color-accent)" />
                  </span>
                  <span className="text-sm font-medium">
                    + Cycling · {Math.round((cyclingLog.durationSec ?? 0) / 60)} min added
                  </span>
                </div>
              );
            })()}

            <MediaThumbStrip
              items={mediaItems}
              readOnly={false}
              busy={mediaBusy}
              onView={setViewerIndex}
              onRemove={handleRemoveMediaAt}
              onAddFiles={handleMediaFiles}
              large
            />

            {canApplyDayChanges && dayChangesState === "applying" && (
              <div className="rounded-2xl p-3 text-sm font-medium text-center" style={{ background: "var(--color-neutral-900)", color: "var(--color-neutral-400)" }}>
                Applying...
              </div>
            )}
            {canApplyDayChanges && dayChangesState === "applied" && (
              <div className="rounded-2xl p-3 text-xs font-medium flex items-center gap-2" style={{ background: "var(--color-neutral-900)", color: "var(--neon)" }}>
                <Check size={14} weight="bold" />
                Saved. This day will use today's numbers next time.
              </div>
            )}
            {canApplyDayChanges && dayChangesState === "skipped" && (
              <div className="rounded-2xl p-3 text-xs font-medium flex items-center gap-2" style={{ background: "var(--color-neutral-900)", color: "var(--color-neutral-400)" }}>
                <Check size={14} weight="bold" />
                Kept the original plan.
              </div>
            )}

            <button onClick={() => navigate("/")} disabled={mediaBusy} className="btn-primary w-full h-11 text-sm">
              Done
            </button>
          </div>
        </div>,
        document.body
      )}

      {showLevelUpBurst && session?.xpGain?.tierChanged && (
        <LevelUpBurst xpGain={session.xpGain} onDone={() => setShowLevelUpBurst(false)} />
      )}

      {viewerIndex != null && mediaItems[viewerIndex] && (
        <MediaViewer items={mediaItems} initialIndex={viewerIndex} onClose={() => setViewerIndex(null)} />
      )}

      {/* Floating rest bar — follows the user like the sticky header above,
          so the countdown/+-/skip controls stay reachable without scrolling
          back to the focused exercise's card. Once the timer hits zero it
          switches to showing the next set to perform instead of a stale
          0:00 — restTimers deliberately keeps the expired entry around (see
          the interval effect above) so this survives a navigate-away-and-
          back round trip instead of just disappearing. */}
      {isInProgress &&
        barOwnerId &&
        (barIsActive || barJustEnded) &&
        createPortal(
        <div
          className="fixed left-0 right-0 bottom-0 z-30 px-4 pt-3 animate-gt-rise"
          style={{ background: "var(--color-surface)", borderTop: "1px solid var(--color-neutral-800)", paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}
        >
          <div className="max-w-lg mx-auto flex flex-col gap-2 min-h-[64px] justify-center">
            {barIsActive ? (
              <div className="flex flex-col gap-1.5">
                {/* Label lives on its own full-width row so a long exercise
                    name can wrap to 2 lines without dragging the ±15/Skip
                    controls out of alignment below — those controls sit in a
                    second row that only ever holds single-line content, so
                    items-center there always lines them up with the
                    countdown digits regardless of how long the name is.
                    Tapping it jumps to the exercise currently resting (same
                    focus+scroll as tapping a collapsed row) instead of
                    opening the duration editor — that's still reachable via
                    the countdown digits below, so no functionality is lost. */}
                <button
                  onClick={() => barOwnerId && setFocusedEntryId(barOwnerId)}
                  className="text-[11px] flex items-center justify-center gap-1 text-center"
                  style={{ color: "var(--color-neutral-500)" }}
                >
                  <Timer size={12} weight="bold" className="shrink-0" />
                  <span className="truncate">Resting{barEntry ? ` · ${barEntry.exercise.name}` : ""}</span>
                </button>
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => adjustRest(barOwnerId, -15)}
                    aria-label="Subtract 15 seconds"
                    className="w-10 h-10 rounded-full flex items-center justify-center shrink-0"
                    style={{ border: "1px solid var(--color-neutral-700)", color: "var(--color-neutral-300)" }}
                  >
                    <Minus size={16} weight="bold" />
                  </button>
                  <button onClick={() => setEditingRestDurationFor(barOwnerId)} className="flex-1 min-w-0 flex flex-col items-center gap-1">
                    <span
                      className="text-[32px] font-semibold leading-none"
                      style={{ fontFamily: "var(--font-display)", color: activeRestEntry!.remaining <= 5 ? "var(--danger)" : "var(--color-accent)" }}
                    >
                      {formatElapsed(activeRestEntry!.remaining)}
                    </span>
                    <span className="w-full h-[3px] rounded-full" style={{ background: "var(--color-neutral-800)" }}>
                      <span
                        className="block h-full rounded-full transition-all"
                        style={{
                          width: `${(activeRestEntry!.remaining / (restDurations[barOwnerId] ?? workoutSettings.defaultRestSeconds)) * 100}%`,
                          background: activeRestEntry!.remaining <= 5 ? "var(--danger)" : "var(--color-accent)",
                          transitionTimingFunction: "linear",
                        }}
                      />
                    </span>
                  </button>
                  <button
                    onClick={() => adjustRest(barOwnerId, 15)}
                    aria-label="Add 15 seconds"
                    className="w-10 h-10 rounded-full flex items-center justify-center shrink-0"
                    style={{ border: "1px solid var(--color-neutral-700)", color: "var(--color-neutral-300)" }}
                  >
                    <Plus size={16} weight="bold" />
                  </button>
                  <button
                    onClick={() => skipRest(barOwnerId)}
                    className="text-[13px] font-semibold px-3.5 h-10 flex items-center rounded-full shrink-0"
                    style={{ color: "var(--color-accent)", border: "1px solid var(--color-accent)" }}
                  >
                    Skip
                  </button>
                </div>
              </div>
            ) : (
              <button onClick={() => skipRest(barOwnerId)} className="flex items-center gap-3 text-left">
                <span
                  className="w-10 h-10 rounded-full flex items-center justify-center shrink-0"
                  style={{ background: "var(--color-accent-900)", color: "var(--color-accent)" }}
                >
                  <Check size={18} weight="bold" />
                </span>
                <span className="flex-1 flex flex-col">
                  <span className="text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
                    Rest's over · Up next
                  </span>
                  <span className="text-[15px] font-semibold">
                    {nextSetForBar
                      ? `${nextSetEntryForBar?.exercise.name} · Set ${nextSetForBar.label} · ${toDisplayWeight(nextSetForBar.weight, weightUnit)} ${weightUnit} × ${nextSetForBar.reps}`
                      : "All sets done for this exercise"}
                  </span>
                </span>
              </button>
            )}
          </div>
        </div>,
        document.body
      )}

      {editingRestDurationFor && (
        <RestDurationPicker
          initialSeconds={restDurations[restOwnerId(editingRestDurationFor)] ?? workoutSettings.defaultRestSeconds}
          onDone={(seconds) => {
            setRestDuration(editingRestDurationFor, seconds);
            setEditingRestDurationFor(null);
          }}
          onCancel={() => setEditingRestDurationFor(null)}
        />
      )}

      {editingTimeSetId && (
        <RestDurationPicker
          title="Set time"
          thresholdId="timed-set-seconds"
          initialSeconds={session?.entries.flatMap((e) => e.sets).find((s) => s.id === editingTimeSetId)?.reps ?? 0}
          onDone={(seconds) => handleEditSetTime(editingTimeSetId, seconds)}
          onCancel={() => setEditingTimeSetId(null)}
        />
      )}

      {timedTypeSheetSetId &&
        (() => {
          const entry = session?.entries.find((e) => e.sets.some((s) => s.id === timedTypeSheetSetId));
          if (!entry) return null;
          const order = withSetLabels(entry.sets).map((s) => s.id);
          const index = order.indexOf(timedTypeSheetSetId);
          return (
            <SetTypeSheet
              onSelect={(type) => {
                handleSelectSetType(timedTypeSheetSetId, type);
                setTimedTypeSheetSetId(null);
              }}
              onRemove={() => {
                handleDeleteSet(timedTypeSheetSetId);
                setTimedTypeSheetSetId(null);
              }}
              onMoveUp={
                index > 0
                  ? () => {
                      handleMoveSet(entry.id, order, timedTypeSheetSetId, -1);
                      setTimedTypeSheetSetId(null);
                    }
                  : undefined
              }
              onMoveDown={
                index >= 0 && index < order.length - 1
                  ? () => {
                      handleMoveSet(entry.id, order, timedTypeSheetSetId, 1);
                      setTimedTypeSheetSetId(null);
                    }
                  : undefined
              }
              onClose={() => setTimedTypeSheetSetId(null)}
            />
          );
        })()}

      {cropSrc && <ImageCropper src={cropSrc} aspect={1} onDone={handleCropDone} onCancel={advanceCropQueue} />}

      {dialog}
      {celebration && (
        <PRCelebration badges={celebration.badges} exerciseName={celebration.exerciseName} onDone={() => setCelebration(null)} />
      )}
    </div>
  );
}

// Opened by tapping the workout name in the header — consolidates what used
// to be scattered (inline name-edit, a separate "Started" line with its own
// pencil, a stats-grid duration tile) into one place, plus pause/resume,
// which didn't exist for a workout session at all before this.
function WorkoutInfoModal({
  name,
  hierarchy,
  canRename,
  startDate,
  elapsedSeconds,
  readOnly,
  canPause,
  paused,
  onTogglePause,
  onSaveName,
  onEditDate,
  onClose,
}: {
  name: string;
  // Non-null for Power Split / custom-routine sessions — split on top, the
  // actual workout name underneath, same pairing the sticky header and
  // Previous Workouts card use, instead of the flat `name` string alone.
  hierarchy: [string, string] | null;
  // False for Power Split block days — their name is auto-derived from
  // block/week/day and shouldn't be freely overwritten. True for custom
  // routines and freeform workouts.
  canRename: boolean;
  startDate: string;
  elapsedSeconds: number;
  // Blocks name/date editing — the page's own view-only mode (Home feed's
  // `?readonly=1`), independent of whether the workout is still running.
  readOnly: boolean;
  // Pausing only makes sense for a workout that's actually in progress —
  // a completed one has nothing left to pause, but its name/date should
  // still be editable (same as before this popup existed).
  canPause: boolean;
  paused: boolean;
  onTogglePause: () => void;
  onSaveName: (name: string) => Promise<void>;
  onEditDate: () => void;
  onClose: () => void;
}) {
  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState(name);
  const [saving, setSaving] = useState(false);
  const nameWarning = useCharLimitWarning(nameInput, NAME_MAX_LENGTH);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  async function handleSave() {
    const trimmed = nameInput.trim();
    if (!trimmed || trimmed === name) {
      setEditingName(false);
      return;
    }
    setSaving(true);
    try {
      await onSaveName(trimmed);
      setEditingName(false);
    } finally {
      setSaving(false);
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center p-4 animate-gt-fade" style={{ background: "rgba(0,0,0,.7)" }} onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg mx-auto rounded-[28px] p-5 flex flex-col items-center gap-4 text-center animate-gt-modal"
        style={{
          background: "var(--color-surface)",
          boxShadow: "var(--shadow-md)",
          backgroundImage: "radial-gradient(120% 60% at 50% 0%, var(--color-accent-900), transparent 70%)",
        }}
      >
        <span className="text-[11px] tracking-[0.14em] uppercase" style={{ color: "var(--color-accent)" }}>
          Workout details
        </span>

        {editingName ? (
          <div className="flex items-center gap-2 w-full">
            <div className="relative flex-1 min-w-0">
              <input
                autoFocus
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleSave();
                  if (e.key === "Escape") setEditingName(false);
                  nameWarning.onKeyDown(e);
                }}
                maxLength={NAME_MAX_LENGTH}
                className="w-full h-11 px-3.5 rounded-xl text-base text-center outline-none"
                style={{ border: "1px solid var(--color-accent)", background: "var(--color-neutral-900)", color: "var(--color-text)" }}
              />
              {nameWarning.warning && <InlineFieldWarning message={`${NAME_MAX_LENGTH} character limit`} onDone={nameWarning.dismiss} />}
            </div>
            <button onClick={handleSave} disabled={saving} aria-label="Save name" className="shrink-0 w-11 h-11 rounded-full flex items-center justify-center" style={{ background: "var(--neon)", color: "#0a0a0a" }}>
              <Check size={18} weight="bold" />
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-center gap-2 w-full">
            {hierarchy ? (
              <div className="min-w-0 flex flex-col items-center rounded-[20px] px-3.5 py-2" style={{ background: "var(--color-neutral-900)" }}>
                <span className="truncate text-lg font-semibold leading-tight" style={{ fontFamily: "var(--font-display)" }}>
                  {hierarchy[0]}
                </span>
                <span className="flex items-center gap-1 truncate text-[13px] font-medium" style={{ color: "var(--color-neutral-400)" }}>
                  <ArrowElbowDownRight size={11} className="shrink-0" />
                  {hierarchy[1]}
                </span>
              </div>
            ) : (
              <span
                className="min-w-0 truncate text-xl font-semibold rounded-full px-3.5 py-1.5"
                style={{ fontFamily: "var(--font-display)", background: "var(--color-neutral-900)" }}
              >
                {name}
              </span>
            )}
            {!readOnly && canRename && (
              <button
                onClick={() => {
                  setNameInput(name);
                  setEditingName(true);
                }}
                aria-label="Edit workout name"
                className="shrink-0 w-9 h-9 rounded-full flex items-center justify-center"
                style={{ background: "var(--color-accent-900)" }}
              >
                <PencilSimple size={16} weight="bold" color="var(--color-accent)" />
              </button>
            )}
          </div>
        )}

        {/* Duration is the hero number here — it's the thing you actually
            came to check mid-workout, so it gets the big centered display;
            start time is secondary, a small tappable chip underneath. */}
        <div className="flex flex-col items-center gap-0.5">
          <span className="text-[11px] uppercase tracking-[0.1em]" style={{ color: "var(--color-neutral-500)" }}>
            Duration
          </span>
          <span className="text-[40px] font-semibold font-mono tabular-nums leading-none" style={{ fontFamily: "var(--font-display)", color: "var(--color-accent)" }}>
            {formatElapsed(elapsedSeconds)}
          </span>
        </div>

        <button
          onClick={!readOnly ? onEditDate : undefined}
          disabled={readOnly}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium"
          style={!readOnly ? { background: "var(--color-accent-900)", color: "var(--color-accent)" } : { background: "var(--color-neutral-900)", color: "var(--color-neutral-300)" }}
        >
          Started {formatDateTime(startDate)}
          {!readOnly && <PencilSimple size={13} weight="bold" color="var(--color-accent)" />}
        </button>

        {canPause && (
          <button
            onClick={onTogglePause}
            className={`w-full h-11 rounded-full text-sm font-semibold flex items-center justify-center gap-1.5 ${paused ? "animate-gt-pulse-glow" : ""}`}
            style={
              paused
                ? ({ background: "var(--danger)", color: "#fff", "--neon": "var(--danger)" } as React.CSSProperties)
                : { border: "1px solid var(--color-divider)", color: "var(--color-text)" }
            }
          >
            {paused ? <Play size={15} weight="fill" /> : <Pause size={15} weight="fill" />}
            {paused ? "Resume workout" : "Pause workout"}
          </button>
        )}

        <button onClick={onClose} className="w-full h-11 rounded-full text-sm flex items-center justify-center gap-1.5" style={{ border: "1px solid var(--color-divider)" }}>
          <X size={14} /> Close
        </button>
      </div>
    </div>,
    document.body
  );
}

function formatElapsed(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  const mm = String(m).padStart(h > 0 ? 2 : 1, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatDuration(startIso: string, endIso: string): string {
  const minutes = Math.max(0, Math.round((new Date(endIso).getTime() - new Date(startIso).getTime()) / 60000));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}
