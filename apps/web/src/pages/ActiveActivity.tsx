import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, Camera, CaretRight, Check, PencilSimple, X } from "@phosphor-icons/react";
import { ActivityDto, ActivityLogDto, ActivityMediaItem, deleteActivityLog, getActivityLog, getUser, updateActivityLog } from "../api";
import { useConfirm } from "../components/ConfirmDialog";
import { MediaViewer } from "../components/MediaViewer";
import { CommentsSheet, SocialBar } from "../components/SocialActions";
import { SingleDatePickerModal } from "../components/SingleDatePickerModal";
import { toDisplayDistance, toStoredDistance, useUserUnits } from "../lib/units";
import { useActiveWorkoutBar } from "../lib/useActiveWorkoutBar";
import { getActivityIcon } from "../lib/activityIcons";
import { getActivityName } from "../lib/workoutActions";
import { SessionActivityCard } from "./ActiveSession";
import {
  clearActivityNotification,
  onWorkoutNotificationAction,
  requestNotificationPermission,
  showActivityNotification,
} from "../lib/workoutNotification";
import { useT } from "../i18n/I18nContext";
import { compressImageFile } from "../lib/imageCompress";
import { XpGainCard, LevelUpBurst } from "../components/XpGain";
import { DISTANCE_MAX_LENGTH, isAtCharLimit, isInvalidNumberKey, NOTES_MAX_LENGTH } from "../lib/inputLimits";
import { InlineFieldWarning } from "../components/Toast";

export default function ActiveActivity() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useT();
  const [searchParams] = useSearchParams();
  const readOnly = searchParams.get("readonly") === "1";
  const { confirm, dialog } = useConfirm();
  const { distanceUnit } = useUserUnits();
  // A different workout/activity active elsewhere still floats its bar on
  // top of this page — reserve space so it doesn't cover "Add photo" etc.
  const hasFloatingBar = useActiveWorkoutBar();
  const [log, setLog] = useState<ActivityLogDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  // "type=number" silently swallows a typed letter with no feedback — this
  // nudge makes the rejection visible instead of reading as a broken field.
  const [distanceWarning, setDistanceWarning] = useState(false);
  function handleDistanceKeyDown(e: { key: string; ctrlKey: boolean; metaKey: boolean }) {
    if (isInvalidNumberKey(e) || isAtCharLimit(distance.length, DISTANCE_MAX_LENGTH, e)) setDistanceWarning(true);
  }
  const [notesWarning, setNotesWarning] = useState(false);
  function handleNotesKeyDown(e: { key: string; ctrlKey: boolean; metaKey: boolean }) {
    if (isAtCharLimit(notes.length, NOTES_MAX_LENGTH, e)) setNotesWarning(true);
  }
  const [distance, setDistance] = useState("");
  const [notes, setNotes] = useState("");
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [mediaBusy, setMediaBusy] = useState(false);
  // Staged photo edits — adding/removing a photo no longer writes to the
  // server right away; it only sits here until Save is pressed, same as the
  // notes/distance fields below. null = no pending edit.
  const [pendingMedia, setPendingMedia] = useState<ActivityMediaItem[] | null>(null);
  // Same staging as pendingMedia above — picking a new date no longer saves
  // right away, it just sits here until the floating Save button is pressed.
  // null = no pending edit.
  const [pendingDate, setPendingDate] = useState<Date | null>(null);
  // Same staging — picking a different activity from the library in the
  // info modal doesn't swap it right away, it just sits here until Save.
  const [pendingActivity, setPendingActivity] = useState<ActivityDto | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [discarding, setDiscarding] = useState(false);
  // No completion screen existed here before — a workout gets a "complete!"
  // modal, so a standalone activity finish should feel just as acknowledged,
  // just lighter (one card, no hierarchy/media gallery to show).
  const [finishedLog, setFinishedLog] = useState<ActivityLogDto | null>(null);
  const [showLevelUpBurst, setShowLevelUpBurst] = useState(false);
  const [savingDetails, setSavingDetails] = useState(false);
  const [savingMedia, setSavingMedia] = useState(false);
  const [editingDate, setEditingDate] = useState(false);
  const [showInfoModal, setShowInfoModal] = useState(false);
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
  useEffect(() => {
    if (!finishedLog) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [finishedLog]);
  useEffect(() => {
    if (!log) return;
    setLikeCount(log.likeCount ?? 0);
    setCommentCount(log.commentCount ?? 0);
    setLikedByMe(log.likedByMe ?? false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [log?.id]);

  function stageEditDate(newDate: Date) {
    setPendingDate(newDate);
    setEditingDate(false);
  }
  async function handleSaveDetailsClick() {
    setSavingDetails(true);
    try {
      await handleSaveDetails();
    } finally {
      setSavingDetails(false);
    }
  }
  async function handleSaveMediaClick() {
    setSavingMedia(true);
    try {
      await handleSaveMedia();
    } finally {
      setSavingMedia(false);
    }
  }

  useEffect(() => {
    if (!id) return;
    getActivityLog(id)
      .then((l) => {
        setLog(l);
        setNotes(l.notes ?? "");
      })
      .catch((e) => setError(e.message));
  }, [id]);

  // Landed back here from the activity picker (opened via the pencil next to
  // the name in ActivityInfoModal) — stage the swap (same as every other
  // field here) and clear the nav state right away so a refresh/back-forward
  // doesn't replay it. The actual PATCH happens from the floating Save
  // button, same as notes/distance/date/photos.
  useEffect(() => {
    const picked = (location.state as { pickedActivity?: ActivityDto } | null)?.pickedActivity;
    if (!picked || !id) return;
    navigate(location.pathname, { replace: true });
    setPendingActivity(picked);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state, id]);

  useEffect(() => {
    if (log?.distance != null) setDistance(String(toDisplayDistance(log.distance, distanceUnit)));
  }, [log, distanceUnit]);

  useEffect(() => {
    if (!log || log.status !== "in_progress") return;
    const startedAt = new Date(log.date).getTime();
    const tick = () => {
      if (isPaused) return;
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    };
    tick();
    const interval = window.setInterval(tick, 1000);
    return () => window.clearInterval(interval);
  }, [log?.date, log?.status, isPaused]);

  async function handleFinish() {
    if (!id) return;
    try {
      const updated = await updateActivityLog(id, {
        status: "completed",
        durationSec: elapsedSeconds,
        distance: distance ? Number(distance) : null,
        notes: notes.trim() || null,
        ...(pendingMedia !== null ? { media: pendingMedia } : {}),
      });
      setLog(updated);
      setPendingMedia(null);
      clearActivityNotification();
      // Previously just sat on this same page re-rendered as "completed" —
      // nothing to do here once it's finished, so it should land you back
      // on Profile the same way finishing a workout lands you on its
      // summary, instead of leaving you stranded on a now-static screen.
      // The XP card (and, on a tier change, the bigger burst) gets shown
      // first via the modal below; navigation happens once it's dismissed.
      if (updated.xpGain) {
        setFinishedLog(updated);
        if (updated.xpGain.tierChanged) setShowLevelUpBurst(true);
      } else {
        navigate("/profile");
      }
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function handleDiscard() {
    if (!id || discarding) return;
    const ok = await confirm(t("activities.confirmDiscardActivity"));
    if (!ok) return;
    setDiscarding(true);
    try {
      try {
        await deleteActivityLog(id);
      } catch (e) {
        // Already gone server-side (e.g. a double tap on this same button
        // before the first delete's navigation away landed) — the end result
        // the user wants (activity gone) already holds either way.
        if (!/not found/i.test((e as Error).message)) throw e;
      }
      clearActivityNotification();
      navigate("/");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setDiscarding(false);
    }
  }

  useEffect(() => {
    if (log?.status === "in_progress") requestNotificationPermission();
  }, [log?.status]);

  useEffect(() => {
    if (!log || log.status !== "in_progress") return;
    if (elapsedSeconds % 15 !== 0) return;
    showActivityNotification({ activityName: log.activity.name, elapsedSeconds, activityLogId: log.id });
  }, [log, elapsedSeconds]);

  useEffect(() => {
    return onWorkoutNotificationAction((message) => {
      if (message.data.kind === "activity" && message.action === "complete") handleFinish();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, elapsedSeconds, distance, notes]);

  async function handleSaveDetails() {
    if (!id) return;
    try {
      const updated = await updateActivityLog(id, {
        distance: distance ? Number(distance) : null,
        notes: notes.trim() || null,
        ...(pendingMedia !== null ? { media: pendingMedia } : {}),
        ...(pendingDate !== null ? { date: pendingDate.toISOString() } : {}),
        ...(pendingActivity !== null ? { activityId: pendingActivity.id } : {}),
      });
      setLog(updated);
      setPendingMedia(null);
      setPendingDate(null);
      setPendingActivity(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // The completed-state card (SessionActivityCard) has its own notes/distance
  // Save, so this page's Save bar only has photos, the date, and the
  // activity swap left to commit there.
  async function handleSaveMedia() {
    if (!id || (pendingMedia === null && pendingDate === null && pendingActivity === null)) return;
    try {
      const updated = await updateActivityLog(id, {
        ...(pendingMedia !== null ? { media: pendingMedia } : {}),
        ...(pendingDate !== null ? { date: pendingDate.toISOString() } : {}),
        ...(pendingActivity !== null ? { activityId: pendingActivity.id } : {}),
      });
      setLog(updated);
      setPendingMedia(null);
      setPendingDate(null);
      setPendingActivity(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // Adapter for SessionActivityCard's onSaveDetails(log, distance, notes) —
  // same endpoint, just called with the args the shared card already has in
  // hand rather than this page's own distance/notes state.
  async function handleSaveDetailsFor(l: ActivityLogDto, dist: string, n: string) {
    try {
      const updated = await updateActivityLog(l.id, {
        distance: dist ? toStoredDistance(Number(dist), distanceUnit) : null,
        notes: n.trim() || null,
      });
      setLog(updated);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // Same toggle-back as ActiveSession's handleUncompleteSessionActivity —
  // keeps notes/distance/duration, just reverts status so the card goes
  // back to the "in progress" timer view.
  async function handleUncompleteFor(l: ActivityLogDto) {
    try {
      const updated = await updateActivityLog(l.id, { status: "in_progress" });
      setLog(updated);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function handleUpdateDuration(l: ActivityLogDto, sec: number | null) {
    try {
      const updated = await updateActivityLog(l.id, { durationSec: sec ?? 0 });
      setLog(updated);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function handleDiscardFor(l: ActivityLogDto) {
    if (discarding) return;
    const ok = await confirm(t("activities.confirmDiscardActivity"));
    if (!ok) return;
    setDiscarding(true);
    try {
      try {
        await deleteActivityLog(l.id);
      } catch (e) {
        if (!/not found/i.test((e as Error).message)) throw e;
      }
      clearActivityNotification();
      navigate("/");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setDiscarding(false);
    }
  }

  async function handleAddMediaFiles(files: FileList) {
    if (!log) return;
    setMediaBusy(true);
    try {
      const added: ActivityMediaItem[] = await Promise.all(
        Array.from(files).map(async (file) => ({
          url: await compressImageFile(file),
          type: "image" as const,
        }))
      );
      setPendingMedia([...(pendingMedia ?? log.media ?? []), ...added]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setMediaBusy(false);
    }
  }

  function handleRemoveMedia(index: number) {
    if (!log) return;
    setPendingMedia((pendingMedia ?? log.media ?? []).filter((_, i) => i !== index));
  }

  if (!log) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
        {error ? <p style={{ color: "var(--danger)" }}>{error}</p> : <p style={{ color: "var(--color-neutral-500)" }}>{t("common.loading")}</p>}
      </div>
    );
  }

  const isInProgress = log.status === "in_progress";
  const displayName = pendingActivity?.name ?? getActivityName(log);
  const Icon = getActivityIcon(pendingActivity ?? log.activity);
  const showDistance = (pendingActivity ?? log.activity).hasDistance;
  const initialDistance = log.distance != null ? String(toDisplayDistance(log.distance, distanceUnit)) : "";
  const mediaItems = pendingMedia ?? log.media ?? [];
  const mediaDirty = pendingMedia !== null;
  const dateDirty = pendingDate !== null;
  const activityDirty = pendingActivity !== null;
  // Only meaningful while still in-progress — the completed-state card
  // (SessionActivityCard below) tracks its own notes/distance edits and has
  // its own floating Save button, so this page's own bar should only ever
  // react to photo/date/activity changes once the activity is done
  // (otherwise this stays permanently false and never confuses which Save
  // button is "the" one).
  const detailsDirty = isInProgress && !readOnly && (notes !== (log.notes ?? "") || (showDistance && distance !== initialDistance) || dateDirty || activityDirty);
  const pageSaveDirty = isInProgress ? detailsDirty : mediaDirty || dateDirty || activityDirty;

  return (
    <div className={`min-h-screen px-4 ${hasFloatingBar ? "pb-[100px]" : "pb-7"} max-w-lg mx-auto flex flex-col gap-3.5`} style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <div className="flex items-center gap-2.5 pt-3">
        <button
          onClick={() => navigate(-1)}
          aria-label={t("activities.back")}
          className="w-11 h-11 rounded-full flex items-center justify-center shrink-0"
          style={{ background: "var(--color-surface)", color: "var(--color-text)" }}
        >
          <ArrowLeft size={18} />
        </button>
        <button onClick={() => setShowInfoModal(true)} className="flex-1 min-w-0 flex items-center gap-2 text-2xl font-semibold text-left" style={{ fontFamily: "var(--font-display)" }}>
          <Icon color="var(--color-accent)" />
          <span className="min-w-0 truncate">{displayName}</span>
          {!readOnly && <PencilSimple size={12} weight="bold" color="var(--color-accent)" className="shrink-0" />}
          <CaretRight size={13} color="var(--color-accent)" className="shrink-0" />
        </button>
        {isInProgress && !readOnly ? (
          <button onClick={handleFinish} className="btn-primary h-10 px-[18px] shrink-0">
            {t("activities.finish")}
          </button>
        ) : (
          <span className="shrink-0 text-xs font-semibold px-[11px] py-[5px] rounded-full" style={{ background: "var(--color-accent-900)", color: "var(--color-accent-200)" }}>
            {t("activities.completed")}
          </span>
        )}
      </div>

      {showInfoModal && (
        <ActivityInfoModal
          name={displayName}
          startDate={pendingDate ? pendingDate.toISOString() : log.date}
          readOnly={readOnly}
          onChangeActivity={() => {
            setShowInfoModal(false);
            navigate("/activities/pick", { state: { returnTo: `/activity/${id}`, excludeIds: [(pendingActivity ?? log.activity).id] } });
          }}
          onEditDate={() => {
            setShowInfoModal(false);
            setEditingDate(true);
          }}
          onClose={() => setShowInfoModal(false)}
        />
      )}

      {editingDate && (
        <SingleDatePickerModal initialDate={pendingDate ?? new Date(log.date)} onCancel={() => setEditingDate(false)} onConfirm={stageEditDate} />
      )}

      {error && (
        <p className="text-sm" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      {isInProgress ? (
        <div className="rounded-[22px] py-7 px-4 flex flex-col items-center gap-3.5" style={{ background: "var(--color-surface)" }}>
          <span
            className="text-[64px] font-semibold leading-none"
            style={{
              fontFamily: "var(--font-display)",
              color: isPaused ? "var(--color-neutral-500)" : "var(--color-accent)",
            }}
          >
            {formatElapsed(elapsedSeconds)}
          </span>
          {!readOnly && (
            <button
              onClick={() => setIsPaused((v) => !v)}
              className="h-[42px] px-[22px] rounded-full text-sm"
              style={{ border: "1px solid var(--color-divider)", color: "var(--color-text)" }}
            >
              {isPaused ? t("activities.resume") : t("activities.stop")}
            </button>
          )}
        </div>
      ) : null}

      {isInProgress ? (
        <div className="rounded-[18px] p-3.5 flex flex-col gap-3.5" style={{ background: "var(--color-surface)" }}>
          {showDistance && (
            <div className="flex flex-col gap-1.5">
              <label className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                {t("activities.distance")} ({log.distanceUnit ?? "km"})
              </label>
              <div className="relative">
                <input
                  type="number"
                  inputMode="decimal"
                  value={distance}
                  onChange={(e) => {
                    if (e.target.value.length > DISTANCE_MAX_LENGTH) return;
                    setDistance(e.target.value);
                  }}
                  onKeyDown={handleDistanceKeyDown}
                  readOnly={readOnly}
                  className="w-full h-[46px] px-4 rounded-[14px] text-[15px] outline-none"
                  style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-neutral-900)", color: "var(--color-text)" }}
                />
                {distanceWarning && <InlineFieldWarning message="Numbers only" onDone={() => setDistanceWarning(false)} />}
              </div>
            </div>
          )}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
              {t("activities.notes")}
            </label>
            <div className="relative">
              <div className="rounded-[14px] overflow-hidden" style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-neutral-900)" }}>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  onKeyDown={handleNotesKeyDown}
                  readOnly={readOnly}
                  placeholder={t("activities.notesPlaceholder")}
                  maxLength={NOTES_MAX_LENGTH}
                  className="w-full px-4 py-3 text-sm outline-none resize-none block"
                  style={{ background: "transparent", color: "var(--color-text)", maxHeight: 60, overflowY: "auto", boxSizing: "border-box" }}
                />
              </div>
              {notesWarning && <InlineFieldWarning message={`${NOTES_MAX_LENGTH} character limit`} onDone={() => setNotesWarning(false)} />}
            </div>
          </div>
        </div>
      ) : (
        // Completed: the exact same "done" card used for an activity logged
        // inside a live workout (ActiveSession's SessionActivityCard) —
        // highlighted row, glowing check, notes under the name, duration
        // editable via the roulette picker — instead of this page's own
        // bespoke (and previously inconsistent) timer/inputs layout.
        // Cancels SessionActivityCard's own mx-4 — this page already has its
        // own px-4 page padding, so without this the card would end up
        // double-inset relative to everything else on the page.
        <div className="-mx-4">
          <SessionActivityCard
            log={log}
            distanceUnit={distanceUnit}
            readOnly={readOnly}
            isOwner={log.userId === selfId}
            onFinish={() => {}}
            onUncomplete={handleUncompleteFor}
            onSaveDetails={handleSaveDetailsFor}
            onUpdateDuration={handleUpdateDuration}
            onDiscard={handleDiscardFor}
          />
        </div>
      )}

      <div className="rounded-[18px] p-3.5 flex flex-col gap-2.5" style={{ background: "var(--color-surface)" }}>
        <span className="text-sm font-semibold">{t("activities.photos")}</span>
        {mediaItems.length > 0 && (
          <div className="flex flex-wrap gap-2.5">
            {mediaItems.map((item, i) => (
              <div key={i} className="relative w-16 h-16">
                <button onClick={() => setLightboxIndex(i)} className="w-16 h-16 rounded-xl overflow-hidden">
                  {item.type === "video" ? (
                    <video src={item.url} className="w-full h-full object-cover" muted />
                  ) : (
                    <img src={item.url} alt="" className="w-full h-full object-cover" />
                  )}
                </button>
                {!readOnly && (
                  <button
                    onClick={() => handleRemoveMedia(i)}
                    disabled={mediaBusy}
                    aria-label={t("activities.remove")}
                    className="absolute -top-1.5 -right-1.5 w-[22px] h-[22px] rounded-full flex items-center justify-center text-[11px]"
                    style={{ background: "var(--color-text)", color: "var(--color-bg)" }}
                  >
                    <X size={11} weight="bold" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
        {/* Same full-width, centered, dashed-border pill as live workout's
            own "Add photo" (MediaThumbStrip's `large` variant) instead of a
            small square "+" tile. */}
        {!readOnly && (
          <label
            className="w-full h-11 rounded-full flex items-center justify-center gap-1.5 text-sm cursor-pointer"
            style={{ border: "1px dashed var(--color-neutral-700)", color: "var(--color-neutral-300)" }}
          >
            <Camera size={16} />
            {mediaBusy ? "Uploading…" : t("activities.addPhoto")}
            <input
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              disabled={mediaBusy}
              onChange={(e) => {
                if (e.target.files?.length) handleAddMediaFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </label>
        )}
      </div>

      {pageSaveDirty &&
        createPortal(
          <div className="fixed bottom-[86px] inset-x-9 z-30 max-w-lg mx-auto animate-gt-rise">
            <button
              onClick={isInProgress ? handleSaveDetailsClick : handleSaveMediaClick}
              disabled={savingDetails || savingMedia}
              className="btn-primary w-full h-[52px] text-sm"
            >
              {savingDetails || savingMedia ? "Saving…" : t("common.save")}
            </button>
          </div>,
          document.body
        )}

      {isInProgress && !readOnly && (
        <button
          onClick={handleDiscard}
          disabled={discarding}
          className="w-full h-11 rounded-full text-sm font-medium flex items-center justify-center gap-1.5 disabled:opacity-60"
          style={{ border: "1px dashed var(--color-neutral-700)", color: "var(--danger)" }}
        >
          <X size={16} weight="bold" />
          {t("activities.discardActivity")}
        </button>
      )}

      {/* Only shown when viewing this activity as a social post (opened from
          the feed/profile, readOnly=1) — editing your own log is a different
          context than viewing it as a post. */}
      {readOnly && log.status === "completed" && (
        <div className="flex flex-col gap-3">
          <SocialBar
            target="activity"
            id={log.id}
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
          target="activity"
          id={log.id}
          selfId={selfId}
          isOwner={log.userId === selfId}
          onClose={() => setShowComments(false)}
          onCommentCountChange={setCommentCount}
        />
      )}

      {lightboxIndex != null && mediaItems[lightboxIndex] && (
        <MediaViewer items={mediaItems} initialIndex={lightboxIndex} onClose={() => setLightboxIndex(null)} />
      )}
      {finishedLog?.xpGain &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-center p-4 animate-gt-fade" style={{ background: "rgba(0,0,0,.7)" }}>
            <div
              className="w-full max-w-sm mx-auto rounded-[28px] p-5 flex flex-col gap-4 animate-gt-modal"
              style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-md)" }}
            >
              <div className="flex flex-col items-center gap-2 py-1">
                <span className="w-14 h-14 rounded-full flex items-center justify-center" style={{ background: "var(--color-accent-900)" }}>
                  <Check size={26} weight="bold" color="var(--color-accent)" />
                </span>
                <span className="text-[11px] tracking-[0.12em] uppercase" style={{ color: "var(--color-accent)" }}>
                  Activity complete!
                </span>
                <span className="text-lg font-semibold" style={{ color: "var(--color-neutral-300)" }}>
                  {getActivityName(finishedLog)}
                </span>
              </div>
              <XpGainCard xpGain={finishedLog.xpGain} />
              <button onClick={() => navigate("/profile")} className="btn-primary w-full h-11 text-sm">
                Done
              </button>
            </div>
          </div>,
          document.body
        )}
      {showLevelUpBurst && finishedLog?.xpGain?.tierChanged && (
        <LevelUpBurst xpGain={finishedLog.xpGain} onDone={() => setShowLevelUpBurst(false)} />
      )}
      {dialog}
    </div>
  );
}

// Opened by tapping the activity name in the header — mirrors ActiveSession's
// WorkoutInfoModal so renaming/re-dating a freeform activity feels the same
// as a workout instead of the old scattered non-editable title + date pencil.
function ActivityInfoModal({
  name,
  startDate,
  readOnly,
  onChangeActivity,
  onEditDate,
  onClose,
}: {
  name: string;
  startDate: string;
  readOnly: boolean;
  onChangeActivity: () => void;
  onEditDate: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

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
          Activity details
        </span>

        <div className="flex items-center justify-center gap-2 w-full">
          <span className="min-w-0 truncate text-xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
            {name}
          </span>
          {!readOnly && (
            <button
              onClick={onChangeActivity}
              aria-label="Change activity"
              className="shrink-0 w-9 h-9 rounded-full flex items-center justify-center"
              style={{ background: "var(--color-accent-900)" }}
            >
              <PencilSimple size={16} weight="bold" color="var(--color-accent)" />
            </button>
          )}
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
  return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}
