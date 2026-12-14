import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Check, PencilSimple, Plus, X, Globe, Lock, Prohibit, ShieldCheck, UserCircleCheck, UserCircleMinus } from "@phosphor-icons/react";
import type { Exercise } from "@gym-tracker/shared";
import {
  acceptFollowRequest,
  addBodyMetric,
  FollowRequest,
  FriendEntry,
  getBlockedUsers,
  getBodyMetrics,
  getExercises,
  getFollowRequests,
  changePassword,
  getUser,
  rejectFollowRequest,
  unblockUser,
  updateUser,
  UserDto,
} from "../api";
import { BackButton } from "../components/BackButton";
import { ChartInfoButton } from "../components/ChartInfo";
import { ImageCropper } from "../components/ImageCropper";
import { MediaViewer } from "../components/MediaViewer";
import { clearCachedResponse } from "../lib/offline";
import { formatDateEU } from "../lib/dateFormat";
import { toDisplayLength, toDisplayWeight, toStoredLength, toStoredWeight, useUserUnits } from "../lib/units";
import { CARD_BACKGROUNDS, CardBackgroundArt, getCardBackground } from "../components/cardBackgrounds";
import { applyAppTheme, CARD_COLORS, cardColorStyle, getCardColor } from "../components/cardColors";
import { ExercisePicker } from "../components/ExercisePicker";
import { resizeTextarea } from "./ActiveSession";
import { BIO_MAX_LENGTH, EMAIL_MAX_LENGTH, HANDLE_MAX_LENGTH, NAME_MAX_LENGTH, NUMBER_MAX_LENGTH, useCharLimitWarning, useNumericLimitWarning } from "../lib/inputLimits";
import { InlineFieldWarning } from "../components/Toast";
import { calculateAge } from "../lib/age";
import { useT } from "../i18n/I18nContext";

const SEX_OPTIONS = ["Male", "Female", "Other", "Prefer not to say"];
const MAX_CARD_EXERCISES = 3;
// Sanity bounds for self-reported body stats — wide enough to cover every
// real human (tallest/heaviest documented people fall inside these), just
// there to stop an obviously bogus typo (10m, 500kg) from being saved.
const MIN_HEIGHT_CM = 50;
const MAX_HEIGHT_CM = 250;
const MIN_WEIGHT_KG = 20;
const MAX_WEIGHT_KG = 350;

interface FormState {
  email: string;
  name: string;
  bio: string;
  sex: string;
  birthday: string;
  pictureUrl: string | null;
  cardBackground: string | null;
  cardColor: string | null;
  cardExerciseIds: string[];
  handle: string;
  visibility: "public" | "private";
}

function toForm(user: UserDto): FormState {
  return {
    email: user.email,
    name: user.name ?? "",
    bio: user.bio ?? "",
    sex: user.sex ?? "",
    birthday: user.birthday ? user.birthday.slice(0, 10) : "",
    pictureUrl: user.pictureUrl,
    cardBackground: user.cardBackground,
    cardColor: user.cardColor,
    cardExerciseIds: user.cardExerciseIds ?? [],
    handle: user.handle ?? "",
    visibility: user.visibility,
  };
}

const inputStyle = { border: "1px solid var(--color-neutral-800)", background: "var(--color-neutral-900)", color: "var(--color-text)" };

export default function AccountSettings() {
  const { t } = useT();
  const navigate = useNavigate();
  const { weightUnit, lengthUnit } = useUserUnits();
  const [searchParams, setSearchParams] = useSearchParams();
  const [onboarding, setOnboarding] = useState(false);
  const [user, setUser] = useState<UserDto | null>(null);
  const [editing, setEditing] = useState(false);
  const [editTab, setEditTab] = useState<"profile" | "privacy" | "security">("profile");
  const [form, setForm] = useState<FormState | null>(null);
  // Hooks can't be called conditionally (form is null until loaded, and even
  // once loaded these fields only render inside an `editing && form &&` —
  // the `?? ""` lets the hook itself always be called unconditionally here,
  // at the top, regardless of what's currently rendered below.
  const nameWarning = useCharLimitWarning(form?.name ?? "", NAME_MAX_LENGTH);
  const emailWarning = useCharLimitWarning(form?.email ?? "", EMAIL_MAX_LENGTH);
  const bioWarning = useCharLimitWarning(form?.bio ?? "", BIO_MAX_LENGTH);
  const handleWarning = useCharLimitWarning(form?.handle ?? "", HANDLE_MAX_LENGTH);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [viewingPhoto, setViewingPhoto] = useState(false);
  const [latestWeightKg, setLatestWeightKg] = useState<number | null>(null);
  const [weightInput, setWeightInput] = useState("");
  const [heightInput, setHeightInput] = useState("");
  const heightWarning = useNumericLimitWarning(heightInput, NUMBER_MAX_LENGTH);
  const weightWarning = useNumericLimitWarning(weightInput, NUMBER_MAX_LENGTH);
  const [heightRangeWarning, setHeightRangeWarning] = useState<string | null>(null);
  const [weightRangeWarning, setWeightRangeWarning] = useState<string | null>(null);
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [pickingExercise, setPickingExercise] = useState(false);
  const [requests, setRequests] = useState<FollowRequest[]>([]);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState(false);
  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [blockedUsers, setBlockedUsers] = useState<FriendEntry[] | null>(null);
  const [showBlocked, setShowBlocked] = useState(false);
  const [unblockingId, setUnblockingId] = useState<string | null>(null);

  useEffect(() => {
    refresh();
    refreshWeight();
    refreshRequests();
    getExercises()
      .then(setExercises)
      .catch(() => {});
  }, []);

  // Standing convention for every full-screen overlay in this app — without
  // it, the page underneath keeps scrolling behind the popup.
  useEffect(() => {
    if (!error) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [error]);

  function refreshRequests() {
    getFollowRequests(0, 50)
      .then((r) => setRequests(r.items))
      .catch(() => {});
  }

  async function handleChangePassword() {
    setPasswordError(null);
    setPasswordSuccess(false);
    if (newPassword.length < 8) {
      setPasswordError(t("account.passwordTooShort"));
      return;
    }
    setChangingPassword(true);
    try {
      await changePassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setPasswordSuccess(true);
      setTimeout(() => {
        setPasswordSuccess(false);
        setShowPasswordForm(false);
      }, 1800);
    } catch (e) {
      setPasswordError((e as Error).message);
    } finally {
      setChangingPassword(false);
    }
  }

  function handleToggleBlocked() {
    const next = !showBlocked;
    setShowBlocked(next);
    if (next && blockedUsers == null) {
      getBlockedUsers()
        .then(setBlockedUsers)
        .catch((e) => setError((e as Error).message));
    }
  }

  async function handleUnblock(target: FriendEntry) {
    if (!target.handle) return;
    setUnblockingId(target.id);
    try {
      await unblockUser(target.handle);
      setBlockedUsers((list) => list && list.filter((u) => u.id !== target.id));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setUnblockingId(null);
    }
  }

  async function handleAcceptRequest(id: string) {
    await acceptFollowRequest(id);
    setRequests((r) => r.filter((x) => x.id !== id));
  }

  async function handleRejectRequest(id: string) {
    await rejectFollowRequest(id);
    setRequests((r) => r.filter((x) => x.id !== id));
  }

  // Clicking the edit pencil on the Profile card (`/settings/account?edit=1`)
  // should land straight in the edit form instead of the read-only view.
  useEffect(() => {
    if (user && searchParams.get("edit") === "1") {
      startEdit();
      if (searchParams.get("onboarding") === "1") setOnboarding(true);
      setSearchParams({}, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);


  function refresh() {
    getUser()
      .then(setUser)
      .catch((e) => setError(e.message));
  }

  function refreshWeight() {
    getBodyMetrics()
      .then((logs) => {
        const withWeight = logs.filter((l) => l.weight != null).sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        setLatestWeightKg(withWeight[0]?.weight ?? null);
      })
      .catch(() => {});
  }

  function startEdit(tab: "profile" | "privacy" | "security" = "profile") {
    if (!user) return;
    setForm(toForm(user));
    setWeightInput(latestWeightKg != null ? String(toDisplayWeight(latestWeightKg, weightUnit)) : "");
    setHeightInput(user.heightCm != null ? String(toDisplayLength(user.heightCm, lengthUnit)) : "");
    setEditTab(tab);
    setEditing(true);
  }

  function handlePictureChange(file: File | undefined) {
    if (!file) return;
    // Crop first (same tool bodyweight/progress photos already use) so a
    // phone photo's arbitrary rectangle gets trimmed to the square the
    // circular avatar actually displays, instead of a center-crop the user
    // never chose. ImageCropper's own canvas export (900x900) is already a
    // sane avatar size — no separate compress pass needed on top of it.
    setCropSrc(URL.createObjectURL(file));
  }

  function handleCropDone(dataUrl: string) {
    if (cropSrc) URL.revokeObjectURL(cropSrc);
    setCropSrc(null);
    setForm((f) => (f ? { ...f, pictureUrl: dataUrl } : f));
  }

  function handleCropCancel() {
    if (cropSrc) URL.revokeObjectURL(cropSrc);
    setCropSrc(null);
  }

  async function handleSave() {
    if (!form) return;
    setError(null);
    const lengthUnitLabel = lengthUnit === "inches" ? "in" : "cm";
    const weightUnitLabel = weightUnit === "lbs" ? "lbs" : "kg";
    if (heightInput.trim()) {
      const h = toStoredLength(Number(heightInput), lengthUnit);
      if (!Number.isFinite(h) || h < MIN_HEIGHT_CM || h > MAX_HEIGHT_CM) {
        setError(
          t("account.heightOutOfRange")
            .replace("{min}", String(Math.round(toDisplayLength(MIN_HEIGHT_CM, lengthUnit))))
            .replace("{max}", String(Math.round(toDisplayLength(MAX_HEIGHT_CM, lengthUnit))))
            .replace("{unit}", lengthUnitLabel)
        );
        return;
      }
    }
    if (weightInput.trim()) {
      const w = toStoredWeight(Number(weightInput), weightUnit);
      if (!Number.isFinite(w) || w < MIN_WEIGHT_KG || w > MAX_WEIGHT_KG) {
        setError(
          t("account.weightOutOfRange")
            .replace("{min}", String(Math.round(toDisplayWeight(MIN_WEIGHT_KG, weightUnit))))
            .replace("{max}", String(Math.round(toDisplayWeight(MAX_WEIGHT_KG, weightUnit))))
            .replace("{unit}", weightUnitLabel)
        );
        return;
      }
    }
    setSaving(true);
    try {
      const updated = await updateUser({
        email: form.email.trim().toLowerCase(),
        name: form.name.trim() || null,
        // Always derived from birthday, never typed in directly — see
        // lib/age.ts. Still written to the stored `age` column so other
        // surfaces that haven't been updated to compute it live stay correct
        // as of this save.
        age: form.birthday ? calculateAge(form.birthday) : null,
        bio: form.bio.trim() || null,
        sex: form.sex || null,
        birthday: form.birthday || null,
        heightCm: heightInput.trim() ? toStoredLength(Number(heightInput), lengthUnit) : null,
        pictureUrl: form.pictureUrl,
        cardBackground: form.cardBackground,
        cardColor: form.cardColor,
        cardExerciseIds: form.cardExerciseIds.length ? form.cardExerciseIds : null,
        handle: form.handle.trim().toLowerCase(),
        visibility: form.visibility,
      });
      setUser(updated);
      applyAppTheme(updated.cardColor, true);
      // The feed's cached GET response embeds each post's author (name,
      // pictureUrl) inline — if a later feed load fails and falls back to
      // that cache (see api.ts's offline fallback), it would otherwise keep
      // serving the picture/name you just changed. Drop it so that fallback
      // has nothing stale to serve instead.
      clearCachedResponse("/feed");
      // A changed weight is logged as a new bodyweight entry (same as the
      // Bodyweight chart's own "add" flow) rather than rewriting history —
      // this field is a quick way to log today's weight from Account, not an
      // editor for past entries.
      const enteredWeight = weightInput.trim() ? Number(weightInput) : null;
      const currentDisplay = latestWeightKg != null ? toDisplayWeight(latestWeightKg, weightUnit) : null;
      if (enteredWeight != null && enteredWeight !== currentDisplay) {
        await addBodyMetric({ weight: toStoredWeight(enteredWeight, weightUnit), date: new Date().toISOString(), imageUrl: null });
        refreshWeight();
      }
      setEditing(false);
      if (onboarding) {
        setOnboarding(false);
        navigate("/profile");
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const exerciseName = (id: string) => exercises.find((e) => e.id === id)?.name ?? "Exercise";
  const heightDisplayMin = Math.round(toDisplayLength(MIN_HEIGHT_CM, lengthUnit));
  const heightDisplayMax = Math.round(toDisplayLength(MAX_HEIGHT_CM, lengthUnit));
  const weightDisplayMin = Math.round(toDisplayWeight(MIN_WEIGHT_KG, weightUnit));
  const weightDisplayMax = Math.round(toDisplayWeight(MAX_WEIGHT_KG, weightUnit));

  return (
    // pb-32 (not pb-10) — this page has no bottom nav of its own, so
    // FloatingWorkoutBar (when an active workout/activity exists) sits at
    // bottom-3.5 right over whatever's last in the document flow. The old
    // pb-10 left the Save/Cancel row (and, when editing, the bio field right
    // above it) too close to the bottom — the floating bar visually ran into
    // them. pb-32 clears the bar's tallest (3-line resting) state plus margin.
    <div className="min-h-screen px-4 pb-32 max-w-lg mx-auto flex flex-col gap-4" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <div className="sticky top-0 z-20 -mx-4 px-4 flex items-center gap-3 pt-3 pb-1" style={{ background: "var(--color-bg)" }}>
        <BackButton variant="plain" />
        <div className="flex-1 text-2xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          {t("account.title")}
        </div>
      </div>

      {/* A scroll-position-dependent inline message was easy to miss — e.g.
          the height/weight range error used to render above the (long) edit
          form, off-screen by the time the user had scrolled down to those
          fields. A centered popup is visible no matter where they're
          scrolled to. */}
      {error &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-center p-5 animate-gt-fade" style={{ background: "rgba(0,0,0,.6)" }} onClick={() => setError(null)}>
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-h-[80vh] overflow-y-auto rounded-[24px] p-5 flex flex-col gap-[18px] animate-gt-modal"
              style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-md)" }}
            >
              <p className="text-[15px] leading-relaxed text-balance m-0" style={{ color: "var(--danger)" }}>
                {error}
              </p>
              <button onClick={() => setError(null)} className="btn-primary h-11 text-sm">
                {t("common.done")}
              </button>
            </div>
          </div>,
          document.body
        )}
      {!user && (
        <p className="text-sm" style={{ color: "var(--color-neutral-500)" }}>
          {t("common.loading")}
        </p>
      )}

      {/* Account is itself presented as a card — same gradient/glow treatment
          as Profile's UserCard — so editing here previews exactly what that
          card will look like. Stays mounted (and reads from the live draft)
          while editing, so picking a frame/color shows up here immediately
          instead of only after Save. */}
      {user && (() => {
        const cardView = editing && form ? { ...user, ...form } : user;
        return (
        <div
          className="relative rounded-[28px] overflow-hidden"
          style={{
            background: cardColorStyle(cardView.cardColor).background,
            border: cardColorStyle(cardView.cardColor).border,
            boxShadow: "0 16px 40px -16px rgba(0,0,0,.55)",
          }}
        >
          <div
            aria-hidden
            className="absolute rounded-full pointer-events-none"
            style={{ width: 180, height: 180, top: -70, right: -60, background: cardColorStyle(cardView.cardColor).glow, filter: "blur(46px)", opacity: 0.5 }}
          />
          {!editing && (
            <button
              onClick={() => startEdit()}
              aria-label={t("common.edit")}
              className="absolute top-3 right-3 z-10 w-9 h-9 rounded-full flex items-center justify-center"
              style={{ background: "rgba(10,10,10,.45)", color: "#f4f4f0", backdropFilter: "blur(6px)" }}
            >
              <PencilSimple size={16} />
            </button>
          )}
          <div className="relative flex flex-col items-center gap-2 py-7 px-5 text-center">
            <CardBackgroundArt id={cardView.cardBackground} cardColor={cardView.cardColor} size={96}>
              <Avatar
                pictureUrl={cardView.pictureUrl}
                name={cardView.name}
                size={96}
                onView={cardView.pictureUrl ? () => setViewingPhoto(true) : undefined}
              />
            </CardBackgroundArt>
            <span className="text-2xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
              {cardView.name || t("account.noNameSet")}
            </span>
            <span className="text-[13px] max-w-full truncate px-4" style={{ color: "var(--color-neutral-500)" }}>
              {cardView.email}
            </span>
            {cardView.handle && (
              <span className="text-[12px] flex items-center gap-1" style={{ color: "var(--color-neutral-500)" }}>
                @{cardView.handle} · {cardView.visibility === "public" ? <Globe size={12} weight="bold" /> : <Lock size={12} weight="bold" />} {cardView.visibility}
              </span>
            )}
            {cardView.cardBackground && (
              <span className="text-[11px] font-semibold" style={{ color: "var(--neon)" }}>
                {getCardBackground(cardView.cardBackground)?.name}
              </span>
            )}
            {(user.age != null || user.sex || user.birthday || user.heightCm != null || latestWeightKg != null) && (
              <span className="text-[13px]" style={{ color: "var(--color-neutral-300)" }}>
                {[
                  user.age != null ? `${user.age} yrs` : null,
                  user.heightCm != null ? `${user.heightCm} cm` : null,
                  latestWeightKg != null ? `${toDisplayWeight(latestWeightKg, weightUnit)}${weightUnit}` : null,
                  user.sex,
                  user.birthday ? formatDateEU(user.birthday) : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            )}
            {cardView.bio && (
              <span className="text-sm max-w-[300px] text-balance" style={{ color: "var(--color-neutral-300)" }}>
                {cardView.bio}
              </span>
            )}
            {cardView.cardExerciseIds && cardView.cardExerciseIds.length > 0 && (
              <div className="flex flex-wrap items-center justify-center gap-1.5 mt-1">
                {cardView.cardExerciseIds.map((id) => (
                  <span key={id} className="text-[11px] px-2.5 py-1 rounded-full" style={{ background: "color-mix(in oklab, var(--color-bg) 55%, transparent)", color: "var(--color-neutral-300)" }}>
                    {exerciseName(id)}
                  </span>
                ))}
              </div>
            )}
            {!editing && !user.name && !user.bio && (
              <button onClick={() => startEdit()} className="text-sm" style={{ color: "var(--color-accent)" }}>
                {t("account.fillProfile")}
              </button>
            )}
          </div>
        </div>
        );
      })()}

      {user && !editing && requests.length > 0 && (
        <div className="rounded-[20px] p-4 flex flex-col gap-3" style={{ background: "var(--color-surface)" }}>
          <div className="flex items-center gap-1.5 text-[13px] font-semibold" style={{ color: "var(--color-neutral-400)" }}>
            {t("account.followRequests")}
            <ChartInfoButton title={t("account.followRequests")} description={t("account.followRequestsDesc")} />
          </div>
          {requests.map((r) => (
            <div key={r.id} className="flex items-center gap-3">
              <Avatar pictureUrl={r.follower.pictureUrl} name={r.follower.name} size={36} />
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium truncate">{r.follower.name || `@${r.follower.handle}`}</div>
                {r.follower.handle && (
                  <div className="text-xs truncate" style={{ color: "var(--color-neutral-500)" }}>
                    @{r.follower.handle}
                  </div>
                )}
              </div>
              <button onClick={() => handleAcceptRequest(r.id)} aria-label="Accept" className="w-9 h-9 rounded-full flex items-center justify-center" style={{ background: "color-mix(in oklab, var(--neon) 16%, transparent)" }}>
                <UserCircleCheck size={18} weight="bold" color="var(--color-accent)" />
              </button>
              <button onClick={() => handleRejectRequest(r.id)} aria-label="Reject" className="w-9 h-9 rounded-full flex items-center justify-center" style={{ background: "var(--color-neutral-900)" }}>
                <UserCircleMinus size={18} weight="bold" color="var(--color-neutral-500)" />
              </button>
            </div>
          ))}
        </div>
      )}

      {user && !editing && (
        <div className="rounded-[20px] overflow-hidden flex" style={{ background: "var(--color-surface)" }}>
          <button onClick={() => startEdit("privacy")} className="flex-1 flex items-center gap-2.5 px-4 py-3.5" style={{ borderRight: "1px solid var(--color-neutral-800)" }}>
            {user.visibility === "public" ? <Globe size={16} weight="bold" color="var(--color-accent)" /> : <Lock size={16} weight="bold" color="var(--color-accent)" />}
            <span className="text-[13px] font-semibold">{t("account.visibility")}</span>
          </button>
          <button onClick={() => startEdit("security")} className="flex-1 flex items-center gap-2.5 px-4 py-3.5">
            <ShieldCheck size={16} weight="bold" color="var(--color-accent)" />
            <span className="text-[13px] font-semibold">{t("account.security")}</span>
          </button>
        </div>
      )}

      {editing && form && (
        <div
          className="relative rounded-[28px] overflow-hidden"
          style={{
            background: cardColorStyle(form.cardColor).background,
            border: cardColorStyle(form.cardColor).border,
            boxShadow: "0 16px 40px -16px rgba(0,0,0,.55)",
          }}
        >
          <div
            aria-hidden
            className="absolute rounded-full pointer-events-none"
            style={{ width: 180, height: 180, top: -70, right: -60, background: cardColorStyle(form.cardColor).glow, filter: "blur(46px)", opacity: 0.5 }}
          />

          <div className="relative flex flex-col gap-2 p-5">
            {onboarding && (
              <div className="text-sm font-medium -mt-1 mb-1" style={{ color: "var(--color-accent)" }}>
                {t("account.welcomeHint")}
              </div>
            )}

            {/* Tabs replace what used to be one flat ~280-line scroll — each
                group of fields now only renders while its tab is active. */}
            <div className="flex gap-1.5 p-1 rounded-full mb-1" style={{ background: "rgba(0,0,0,.18)" }}>
              {(
                [
                  ["profile", t("account.tabProfile")],
                  ["privacy", t("account.tabPrivacy")],
                  ["security", t("account.tabSecurity")],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => setEditTab(key)}
                  className="flex-1 min-w-0 h-9 px-1.5 rounded-full text-[13px] font-semibold truncate"
                  style={{
                    background: editTab === key ? "var(--color-bg)" : "transparent",
                    color: editTab === key ? "var(--color-text)" : "var(--color-neutral-400)",
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            {editTab === "profile" && (
              <>
                <div className="flex items-center gap-3.5">
                  <CardBackgroundArt id={form.cardBackground} cardColor={form.cardColor} size={64}>
                    <Avatar pictureUrl={form.pictureUrl} name={form.name} size={64} />
                  </CardBackgroundArt>
                  <label className="text-sm cursor-pointer flex items-center gap-1.5" style={{ color: "var(--color-accent)" }}>
                    <PencilSimple size={14} /> {t("account.changePicture")}
                    <input type="file" accept="image/*" className="hidden" onChange={(e) => handlePictureChange(e.target.files?.[0])} />
                  </label>
                </div>

                <label className="flex items-center gap-1.5 text-xs mt-1" style={{ color: "var(--color-neutral-500)" }}>
                  {t("account.avatarFrame")}
                  <ChartInfoButton title={t("account.avatarFrame")} description={t("account.avatarFrameDesc")} />
                </label>
                <div className="flex gap-2.5 overflow-x-auto pb-0.5 gt-no-scrollbar">
                  <button
                    onClick={() => setForm({ ...form, cardBackground: null })}
                    className="relative shrink-0 w-14 h-14 rounded-full flex items-center justify-center"
                    style={{
                      background: "var(--color-neutral-900)",
                      border: `2px solid ${form.cardBackground == null ? "var(--neon)" : "var(--color-neutral-800)"}`,
                    }}
                    aria-label={t("account.noFrame")}
                  >
                    {form.cardBackground == null && <Check size={16} weight="bold" color="var(--neon)" />}
                  </button>
                  {CARD_BACKGROUNDS.map((bg) => (
                    <button key={bg.id} onClick={() => setForm({ ...form, cardBackground: bg.id })} className="relative shrink-0 flex items-center justify-center" aria-label={bg.name}>
                      <CardBackgroundArt id={bg.id} cardColor={form.cardColor} size={38}>
                        <div className="w-full h-full rounded-full" style={{ background: "var(--color-neutral-900)" }} />
                      </CardBackgroundArt>
                      {form.cardBackground === bg.id && (
                        <span className="absolute inset-0 flex items-center justify-center rounded-full" style={{ background: "rgba(0,0,0,.4)" }}>
                          <Check size={16} weight="bold" color="var(--neon)" />
                        </span>
                      )}
                    </button>
                  ))}
                </div>
                {form.cardBackground && (
                  <span className="text-[12px] -mt-1" style={{ color: "var(--color-neutral-400)" }}>
                    {getCardBackground(form.cardBackground)?.name}
                  </span>
                )}

                <label className="flex items-center gap-1.5 text-xs mt-1" style={{ color: "var(--color-neutral-500)" }}>
                  {t("account.cardColor")}
                  <ChartInfoButton title={t("account.cardColor")} description={t("account.cardColorDesc")} />
                </label>
                <div className="flex gap-3 overflow-x-auto px-1.5 py-2 -mx-1.5 -my-2 gt-no-scrollbar">
                  {CARD_COLORS.map((c) => (
                    <button
                      key={c.id}
                      onClick={() => {
                        setForm({ ...form, cardColor: c.id });
                        applyAppTheme(c.id); // live preview, whole app — reverted on Cancel, confirmed on Save
                      }}
                      className="relative shrink-0 w-9 h-9 rounded-full flex items-center justify-center"
                      style={{
                        background: c.accent,
                        boxShadow: (form.cardColor ?? "neon") === c.id ? `0 0 0 2px var(--color-bg), 0 0 0 4px ${c.accent}` : undefined,
                      }}
                      aria-label={c.name}
                    >
                      {(form.cardColor ?? "neon") === c.id && <Check size={14} weight="bold" color="#0a0a0a" />}
                    </button>
                  ))}
                </div>
                <span className="text-[12px] -mt-1" style={{ color: "var(--color-neutral-400)" }}>
                  {getCardColor(form.cardColor).name}
                </span>

                <div className="relative">
                  <input
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    onKeyDown={nameWarning.onKeyDown}
                    maxLength={NAME_MAX_LENGTH}
                    placeholder={t("account.name")}
                    className="w-full h-[44px] px-4 rounded-[14px] text-[15px] outline-none"
                    style={inputStyle}
                  />
                  {nameWarning.warning && <InlineFieldWarning message={`${NAME_MAX_LENGTH} character limit`} onDone={nameWarning.dismiss} />}
                </div>
                <div className="relative">
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    onKeyDown={emailWarning.onKeyDown}
                    maxLength={EMAIL_MAX_LENGTH}
                    placeholder={t("account.email")}
                    className="w-full h-[44px] px-4 rounded-[14px] text-[15px] outline-none"
                    style={inputStyle}
                  />
                  {emailWarning.warning && <InlineFieldWarning message={`${EMAIL_MAX_LENGTH} character limit`} onDone={emailWarning.dismiss} />}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                      {t("account.age")}
                    </label>
                    <div className="min-w-0 h-[46px] px-3 rounded-[14px] text-[15px] flex items-center" style={{ ...inputStyle, color: "var(--color-neutral-400)" }}>
                      {form.birthday ? calculateAge(form.birthday) : "-"}
                    </div>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                      {t("account.birthday")}
                    </label>
                    <input
                      type="date"
                      value={form.birthday}
                      onChange={(e) => setForm({ ...form, birthday: e.target.value })}
                      className="min-w-0 h-[46px] px-2.5 rounded-[14px] text-[13px] outline-none"
                      style={{ ...inputStyle, colorScheme: "dark" }}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                      {t("account.sex")}
                    </label>
                    <select value={form.sex} onChange={(e) => setForm({ ...form, sex: e.target.value })} className="min-w-0 h-[46px] px-2 rounded-[14px] text-sm" style={inputStyle}>
                      <option value="">-</option>
                      {SEX_OPTIONS.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="relative flex flex-col gap-1.5">
                    <label className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                      {t("account.height")} ({lengthUnit === "inches" ? "in" : "cm"})
                    </label>
                    <input
                      type="number"
                      inputMode="decimal"
                      min={heightDisplayMin}
                      max={heightDisplayMax}
                      value={heightInput}
                      onChange={(e) => {
                        if (e.target.value.length > NUMBER_MAX_LENGTH) return;
                        setHeightInput(e.target.value);
                      }}
                      onKeyDown={heightWarning.onKeyDown}
                      onBlur={() => {
                        if (!heightInput.trim()) return;
                        const n = Number(heightInput);
                        if (Number.isFinite(n) && (n < heightDisplayMin || n > heightDisplayMax)) {
                          const clamped = Math.min(heightDisplayMax, Math.max(heightDisplayMin, n));
                          setHeightInput(String(clamped));
                          setHeightRangeWarning(`${heightDisplayMin}-${heightDisplayMax} only`);
                        }
                      }}
                      className="min-w-0 h-[46px] px-3 rounded-[14px] text-[15px] outline-none"
                      style={inputStyle}
                    />
                    {heightWarning.warning && <InlineFieldWarning message="Numbers only" onDone={heightWarning.dismiss} />}
                    {!heightWarning.warning && heightRangeWarning && (
                      <InlineFieldWarning message={heightRangeWarning} onDone={() => setHeightRangeWarning(null)} />
                    )}
                  </div>
                  <div className="relative flex flex-col gap-1.5">
                    <label className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                      {t("account.weight")} ({weightUnit})
                    </label>
                    <input
                      type="number"
                      inputMode="decimal"
                      min={weightDisplayMin}
                      max={weightDisplayMax}
                      value={weightInput}
                      onChange={(e) => {
                        if (e.target.value.length > NUMBER_MAX_LENGTH) return;
                        setWeightInput(e.target.value);
                      }}
                      onKeyDown={weightWarning.onKeyDown}
                      onBlur={() => {
                        if (!weightInput.trim()) return;
                        const n = Number(weightInput);
                        if (Number.isFinite(n) && (n < weightDisplayMin || n > weightDisplayMax)) {
                          const clamped = Math.min(weightDisplayMax, Math.max(weightDisplayMin, n));
                          setWeightInput(String(clamped));
                          setWeightRangeWarning(`${weightDisplayMin}-${weightDisplayMax} only`);
                        }
                      }}
                      className="min-w-0 h-[46px] px-3 rounded-[14px] text-[15px] outline-none"
                      style={inputStyle}
                    />
                    {weightWarning.warning && <InlineFieldWarning message="Numbers only" onDone={weightWarning.dismiss} />}
                    {!weightWarning.warning && weightRangeWarning && (
                      <InlineFieldWarning message={weightRangeWarning} onDone={() => setWeightRangeWarning(null)} />
                    )}
                  </div>
                </div>

                <div className="relative">
                  <textarea
                    value={form.bio}
                    onChange={(e) => setForm({ ...form, bio: e.target.value })}
                    onKeyDown={bioWarning.onKeyDown}
                    onInput={(e) => resizeTextarea(e.currentTarget)}
                    ref={resizeTextarea}
                    rows={2}
                    maxLength={BIO_MAX_LENGTH}
                    placeholder={t("account.bio")}
                    className="w-full min-h-[46px] px-4 py-3 rounded-[14px] text-sm outline-none resize-none overflow-hidden"
                    style={inputStyle}
                  />
                  {bioWarning.warning && <InlineFieldWarning message={`${BIO_MAX_LENGTH} character limit`} onDone={bioWarning.dismiss} />}
                </div>
              </>
            )}

            {editTab === "privacy" && (
              <>
                <label className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                  {t("account.handle")}
                </label>
                <div className="relative flex items-center h-[46px] rounded-[14px] px-4" style={inputStyle}>
                  <span style={{ color: "var(--color-neutral-500)" }}>@</span>
                  <input
                    value={form.handle}
                    onChange={(e) => setForm({ ...form, handle: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "") })}
                    onKeyDown={handleWarning.onKeyDown}
                    maxLength={HANDLE_MAX_LENGTH}
                    placeholder="username"
                    className="flex-1 bg-transparent outline-none text-[15px] ml-0.5"
                  />
                  {handleWarning.warning && <InlineFieldWarning message={`${HANDLE_MAX_LENGTH} character limit`} onDone={handleWarning.dismiss} />}
                </div>

                <label className="flex items-center gap-1.5 text-xs" style={{ color: "var(--color-neutral-500)" }}>
                  {t("account.visibility")}
                  <ChartInfoButton title={t("account.visibility")} description={t("account.visibilityDesc")} />
                </label>
                <div className="flex gap-2">
                  <button
                    onClick={() => setForm({ ...form, visibility: "public" })}
                    className="flex-1 h-[42px] rounded-[14px] text-sm flex items-center justify-center gap-1.5"
                    style={{ border: `1px solid ${form.visibility === "public" ? "var(--neon)" : "var(--color-neutral-800)"}`, color: form.visibility === "public" ? "var(--neon)" : "var(--color-text)" }}
                  >
                    <Globe size={15} weight="bold" /> {t("account.public")}
                  </button>
                  <button
                    onClick={() => setForm({ ...form, visibility: "private" })}
                    className="flex-1 h-[42px] rounded-[14px] text-sm flex items-center justify-center gap-1.5"
                    style={{ border: `1px solid ${form.visibility === "private" ? "var(--neon)" : "var(--color-neutral-800)"}`, color: form.visibility === "private" ? "var(--neon)" : "var(--color-text)" }}
                  >
                    <Lock size={15} weight="bold" /> {t("account.private")}
                  </button>
                </div>
                <span className="text-[12px] -mt-1" style={{ color: "var(--color-neutral-500)" }}>
                  {form.visibility === "public" ? t("account.visibilityPublicDesc") : t("account.visibilityPrivateDesc")}
                </span>

                <label className="flex items-center gap-1.5 text-xs mt-1" style={{ color: "var(--color-neutral-500)" }}>
                  {t("account.exercisesOnCard")} ({form.cardExerciseIds.length}/{MAX_CARD_EXERCISES})
                  <ChartInfoButton title={t("account.exercisesOnCard")} description={t("account.exercisesOnCardDesc")} />
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {form.cardExerciseIds.map((id) => (
                    <span key={id} className="flex items-center gap-1.5 h-8 pl-3 pr-2 rounded-full text-[13px]" style={{ background: "var(--color-neutral-900)" }}>
                      {exerciseName(id)}
                      <button onClick={() => setForm({ ...form, cardExerciseIds: form.cardExerciseIds.filter((x) => x !== id) })} aria-label="Remove">
                        <X size={12} weight="bold" color="var(--color-neutral-500)" />
                      </button>
                    </span>
                  ))}
                  {form.cardExerciseIds.length < MAX_CARD_EXERCISES && (
                    <button
                      onClick={() => setPickingExercise(true)}
                      className="flex items-center gap-1 h-8 px-3 rounded-full text-[13px]"
                      style={{ border: "1px dashed var(--color-neutral-700)", color: "var(--color-neutral-400)" }}
                    >
                      <Plus size={13} /> {t("account.add")}
                    </button>
                  )}
                </div>
                {pickingExercise && (
                  <div className="mt-1">
                    <ExercisePicker
                      onAdd={(picked) => {
                        const ids = [...new Set([...form.cardExerciseIds, ...picked.map((e) => e.id)])].slice(0, MAX_CARD_EXERCISES);
                        setForm({ ...form, cardExerciseIds: ids });
                        setExercises((prev) => [...prev, ...picked.filter((p) => !prev.some((e) => e.id === p.id))]);
                        setPickingExercise(false);
                      }}
                      onCancel={() => setPickingExercise(false)}
                    />
                  </div>
                )}
              </>
            )}

            {editTab === "security" && (
              <>
                <label className="flex items-center gap-1.5 text-xs" style={{ color: "var(--color-neutral-500)" }}>
                  {t("account.security")}
                  <ChartInfoButton title={t("account.security")} description={t("account.securityDesc")} />
                </label>
                {!showPasswordForm ? (
                  <button onClick={() => setShowPasswordForm(true)} className="h-[42px] rounded-[14px] text-sm font-semibold" style={{ border: "1px solid var(--color-divider)" }}>
                    {t("account.resetPassword")}
                  </button>
                ) : (
                  <>
                    <input
                      type="password"
                      placeholder={t("account.currentPassword")}
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      className="w-full h-[46px] px-4 rounded-[14px] text-sm outline-none"
                      style={inputStyle}
                    />
                    <input
                      type="password"
                      placeholder={t("account.newPassword")}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full h-[46px] px-4 rounded-[14px] text-sm outline-none"
                      style={inputStyle}
                    />
                    {passwordError && (
                      <div className="text-[13px]" style={{ color: "var(--danger)" }}>
                        {passwordError}
                      </div>
                    )}
                    {passwordSuccess && (
                      <div className="text-[13px] flex items-center gap-1.5" style={{ color: "var(--color-accent)" }}>
                        <Check size={14} weight="bold" /> {t("account.passwordUpdated")}
                      </div>
                    )}
                    <div className="flex gap-2">
                      <button
                        onClick={() => {
                          setShowPasswordForm(false);
                          setCurrentPassword("");
                          setNewPassword("");
                          setPasswordError(null);
                        }}
                        className="flex-1 h-[42px] rounded-[14px] text-sm"
                        style={{ border: "1px solid var(--color-divider)" }}
                      >
                        {t("common.cancel")}
                      </button>
                      <button
                        onClick={handleChangePassword}
                        disabled={changingPassword || !currentPassword || !newPassword}
                        className="btn-primary flex-1 h-[42px] text-sm"
                      >
                        {changingPassword ? t("account.updatingPassword") : t("account.updatePassword")}
                      </button>
                    </div>
                  </>
                )}

                <label className="flex items-center gap-1.5 text-xs mt-2" style={{ color: "var(--color-neutral-500)" }}>
                  {t("friends.blockedAccounts")}
                </label>
                <button onClick={handleToggleBlocked} className="h-[42px] rounded-[14px] text-sm font-semibold flex items-center justify-center gap-1.5" style={{ border: "1px solid var(--color-divider)" }}>
                  <Prohibit size={15} weight="bold" />
                  {showBlocked ? t("common.hide") : t("friends.blockedAccounts")}
                </button>
                {showBlocked &&
                  (blockedUsers == null ? (
                    <span className="text-sm" style={{ color: "var(--color-neutral-500)" }}>
                      {t("common.loading")}
                    </span>
                  ) : blockedUsers.length === 0 ? (
                    <span className="text-sm" style={{ color: "var(--color-neutral-500)" }}>
                      {t("friends.noBlocked")}
                    </span>
                  ) : (
                    <div className="flex flex-col gap-1.5">
                      {blockedUsers.map((u) => (
                        <div key={u.id} className="flex items-center gap-3 px-3 py-2 rounded-2xl" style={{ background: "var(--color-neutral-900)" }}>
                          {u.pictureUrl ? (
                            <img src={u.pictureUrl} alt="" className="w-9 h-9 rounded-full object-cover shrink-0" />
                          ) : (
                            <span className="w-9 h-9 rounded-full flex items-center justify-center font-bold text-sm shrink-0" style={{ background: "var(--color-neutral-800)" }}>
                              {(u.name || u.handle || "?")[0]?.toUpperCase()}
                            </span>
                          )}
                          <span className="flex-1 min-w-0 text-sm truncate">{u.name || `@${u.handle}`}</span>
                          <button
                            disabled={unblockingId === u.id}
                            onClick={() => handleUnblock(u)}
                            className="shrink-0 h-8 px-3 rounded-full text-xs font-semibold"
                            style={{ border: "1px solid var(--color-neutral-700)", color: "var(--color-neutral-300)" }}
                          >
                            {t("friends.unblock")}
                          </button>
                        </div>
                      ))}
                    </div>
                  ))}
              </>
            )}

            <div className="flex gap-2 mt-1">
              <button
                onClick={() => {
                  applyAppTheme(user?.cardColor); // undo the live preview, back to the saved theme
                  setEditing(false);
                  setOnboarding(false);
                }}
                className="flex-1 h-[46px] rounded-full text-sm font-semibold"
                style={{ border: "1px solid var(--color-divider)" }}
              >
                {t("common.return")}
              </button>
              <button onClick={handleSave} disabled={saving} className="btn-primary flex-1 h-[46px] text-sm">
                {saving ? t("common.saving") : t("common.save")}
              </button>
            </div>
          </div>
        </div>
      )}

      {cropSrc && <ImageCropper src={cropSrc} aspect={1} onDone={handleCropDone} onCancel={handleCropCancel} />}
      {viewingPhoto && (editing && form ? form.pictureUrl : user?.pictureUrl) && (
        <MediaViewer
          items={[{ url: (editing && form ? form.pictureUrl : user?.pictureUrl) as string, type: "image" }]}
          initialIndex={0}
          onClose={() => setViewingPhoto(false)}
        />
      )}
    </div>
  );
}

function Avatar({
  pictureUrl,
  name,
  size,
  onView,
}: {
  pictureUrl: string | null;
  name: string | null;
  size: number;
  // Tapping the photo opens it full-size — only wired up on the read-only
  // account card above the edit tabs; the "Change picture" row's own photo
  // keeps that tap reserved for opening the file picker instead.
  onView?: () => void;
}) {
  if (pictureUrl) {
    const img = <img src={pictureUrl} alt="" style={{ width: size, height: size }} className="rounded-full object-cover" />;
    if (!onView) return img;
    return (
      <button onClick={onView} aria-label="View photo" style={{ width: size, height: size }} className="rounded-full">
        {img}
      </button>
    );
  }
  const initial = name?.trim()?.[0]?.toUpperCase() ?? "?";
  return (
    <div
      style={{ width: size, height: size, background: "var(--neon)", color: "#0a0a0a", fontFamily: "var(--font-display)" }}
      className="rounded-full flex items-center justify-center font-bold"
    >
      <span style={{ fontSize: size * 0.4 }}>{initial}</span>
    </div>
  );
}
