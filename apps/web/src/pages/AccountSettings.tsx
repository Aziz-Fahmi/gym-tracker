import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Check, PencilSimple, Plus, X, Globe, Lock, Prohibit, ShieldCheck, Stack, UserCircleCheck, UserCircleMinus, Copy, Trash, Ticket, Barbell, UsersThree, Crown } from "@phosphor-icons/react";
import type { Exercise } from "@gym-tracker/shared";
import {
  acceptFollowRequest,
  addBodyMetric,
  AdminUserDto,
  createInvite,
  deleteInvite,
  FollowRequest,
  FriendEntry,
  getAdminUsers,
  getBlockedUsers,
  getBodyMetrics,
  getExercises,
  getFollowRequests,
  getInvites,
  changePassword,
  getUser,
  InviteDto,
  rejectFollowRequest,
  setUserAdmin,
  unblockUser,
  updateUser,
  UserDto,
} from "../api";
import { BackButton } from "../components/BackButton";
import { ChartInfoButton } from "../components/ChartInfo";
import { ImageCropper } from "../components/ImageCropper";
import { clearCachedResponse } from "../lib/offline";
import { formatDateEU } from "../lib/dateFormat";
import { toDisplayWeight, toStoredWeight, useUserUnits } from "../lib/units";
import { CARD_BACKGROUNDS, CardBackgroundArt, getCardBackground } from "../components/cardBackgrounds";
import { applyAppTheme, CARD_COLORS, cardColorStyle, getCardColor } from "../components/cardColors";
import { ExercisePicker } from "../components/ExercisePicker";
import { resizeTextarea } from "./ActiveSession";
import { calculateAge } from "../lib/age";
import { shareInviteLink } from "../lib/inviteShare";
import { useT } from "../i18n/I18nContext";

const SEX_OPTIONS = ["Male", "Female", "Other", "Prefer not to say"];
const MAX_CARD_EXERCISES = 3;

interface FormState {
  email: string;
  name: string;
  bio: string;
  sex: string;
  birthday: string;
  heightCm: string;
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
    heightCm: user.heightCm != null ? String(user.heightCm) : "",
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
  const { weightUnit } = useUserUnits();
  const [searchParams, setSearchParams] = useSearchParams();
  const [onboarding, setOnboarding] = useState(false);
  const [user, setUser] = useState<UserDto | null>(null);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<FormState | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [latestWeightKg, setLatestWeightKg] = useState<number | null>(null);
  const [weightInput, setWeightInput] = useState("");
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [pickingExercise, setPickingExercise] = useState(false);
  const [requests, setRequests] = useState<FollowRequest[]>([]);
  const [invites, setInvites] = useState<InviteDto[]>([]);
  const [inviteNote, setInviteNote] = useState("");
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [copiedInviteId, setCopiedInviteId] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState(false);
  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [showInvites, setShowInvites] = useState(false);
  const [adminUsers, setAdminUsers] = useState<AdminUserDto[] | null>(null);
  const [showUserDirectory, setShowUserDirectory] = useState(false);
  const [loadingAdminUsers, setLoadingAdminUsers] = useState(false);
  const [togglingAdminId, setTogglingAdminId] = useState<string | null>(null);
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

  function refreshRequests() {
    getFollowRequests()
      .then(setRequests)
      .catch(() => {});
  }

  function refreshInvites() {
    getInvites()
      .then(setInvites)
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

  async function handleCreateInvite() {
    setCreatingInvite(true);
    try {
      const invite = await createInvite({ note: inviteNote.trim() || undefined });
      setInvites((list) => [invite, ...list]);
      setInviteNote("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setCreatingInvite(false);
    }
  }

  async function handleRevokeInvite(id: string) {
    if (!window.confirm(t("account.confirmRevokeInvite"))) return;
    await deleteInvite(id);
    setInvites((list) => list.filter((i) => i.id !== id));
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

  function handleToggleUserDirectory() {
    const next = !showUserDirectory;
    setShowUserDirectory(next);
    if (next && adminUsers == null) {
      setLoadingAdminUsers(true);
      getAdminUsers()
        .then(setAdminUsers)
        .catch((e) => setError((e as Error).message))
        .finally(() => setLoadingAdminUsers(false));
    }
  }

  async function handleToggleAdmin(target: AdminUserDto) {
    const next = !target.isAdmin;
    const verb = next ? t("account.confirmGrantAdmin") : t("account.confirmRevokeAdmin");
    if (!window.confirm(verb.replace("{name}", target.name || target.handle || target.email))) return;
    setTogglingAdminId(target.id);
    try {
      await setUserAdmin(target.id, next);
      setAdminUsers((list) => list && list.map((u) => (u.id === target.id ? { ...u, isAdmin: next } : u)));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setTogglingAdminId(null);
    }
  }

  async function handleCopyInvite(code: string, id: string) {
    const { copied } = await shareInviteLink(code, t("account.inviteShareTitle"));
    if (copied) {
      setCopiedInviteId(id);
      setTimeout(() => setCopiedInviteId((cur) => (cur === id ? null : cur)), 1500);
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

  useEffect(() => {
    if (user?.isAdmin) refreshInvites();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.isAdmin]);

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

  function startEdit() {
    if (!user) return;
    setForm(toForm(user));
    setWeightInput(latestWeightKg != null ? String(toDisplayWeight(latestWeightKg, weightUnit)) : "");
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
        heightCm: form.heightCm ? Number(form.heightCm) : null,
        pictureUrl: form.pictureUrl,
        cardBackground: form.cardBackground,
        cardColor: form.cardColor,
        cardExerciseIds: form.cardExerciseIds.length ? form.cardExerciseIds : null,
        handle: form.handle.trim().toLowerCase(),
        visibility: form.visibility,
      });
      setUser(updated);
      applyAppTheme(updated.cardColor);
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

  return (
    <div className="min-h-screen px-4 pb-10 max-w-lg mx-auto flex flex-col gap-4" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <div className="flex items-center gap-3 pt-3">
        <BackButton variant="plain" />
        <div className="flex-1 text-2xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          {t("account.title")}
        </div>
      </div>

      {error && (
        <p className="text-sm" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}
      {!user && (
        <p className="text-sm" style={{ color: "var(--color-neutral-500)" }}>
          {t("common.loading")}
        </p>
      )}

      {/* Account is itself presented as a card — same gradient/glow treatment
          as Profile's UserCard — so editing here previews exactly what that
          card will look like. */}
      {user && !editing && (
        <div
          className="relative rounded-[28px] overflow-hidden"
          style={{
            background: cardColorStyle(user.cardColor).background,
            border: cardColorStyle(user.cardColor).border,
            boxShadow: "0 16px 40px -16px rgba(0,0,0,.55)",
          }}
        >
          <div
            aria-hidden
            className="absolute rounded-full pointer-events-none"
            style={{ width: 180, height: 180, top: -70, right: -60, background: cardColorStyle(user.cardColor).glow, filter: "blur(46px)", opacity: 0.5 }}
          />
          <button
            onClick={startEdit}
            aria-label={t("common.edit")}
            className="absolute top-3 right-3 z-10 w-9 h-9 rounded-full flex items-center justify-center"
            style={{ background: "rgba(10,10,10,.45)", color: "#f4f4f0", backdropFilter: "blur(6px)" }}
          >
            <PencilSimple size={16} />
          </button>
          <div className="relative flex flex-col items-center gap-2 py-7 px-5 text-center">
            <CardBackgroundArt id={user.cardBackground} cardColor={user.cardColor} size={96}>
              <Avatar pictureUrl={user.pictureUrl} name={user.name} size={96} />
            </CardBackgroundArt>
            <span className="text-2xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
              {user.name || t("account.noNameSet")}
            </span>
            <span className="text-[13px]" style={{ color: "var(--color-neutral-500)" }}>
              {user.email}
            </span>
            {user.handle && (
              <span className="text-[12px] flex items-center gap-1" style={{ color: "var(--color-neutral-500)" }}>
                @{user.handle} · {user.visibility === "public" ? <Globe size={12} weight="bold" /> : <Lock size={12} weight="bold" />} {user.visibility}
              </span>
            )}
            {user.cardBackground && (
              <span className="text-[11px] font-semibold" style={{ color: "var(--neon)" }}>
                {getCardBackground(user.cardBackground)?.name}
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
            {user.bio && (
              <span className="text-sm max-w-[300px] text-balance" style={{ color: "var(--color-neutral-300)" }}>
                {user.bio}
              </span>
            )}
            {user.cardExerciseIds && user.cardExerciseIds.length > 0 && (
              <div className="flex flex-wrap items-center justify-center gap-1.5 mt-1">
                {user.cardExerciseIds.map((id) => (
                  <span key={id} className="text-[11px] px-2.5 py-1 rounded-full" style={{ background: "color-mix(in oklab, var(--color-bg) 55%, transparent)", color: "var(--color-neutral-300)" }}>
                    {exerciseName(id)}
                  </span>
                ))}
              </div>
            )}
            {!user.name && !user.bio && (
              <button onClick={startEdit} className="text-sm" style={{ color: "var(--color-accent)" }}>
                {t("account.fillProfile")}
              </button>
            )}
          </div>
        </div>
      )}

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
        <div className="rounded-[20px] p-4 flex flex-col gap-3" style={{ background: "var(--color-surface)" }}>
          <div className="flex items-center gap-2">
            <ShieldCheck size={16} weight="bold" color="var(--color-accent)" />
            <div className="flex-1 flex items-center gap-1.5 text-[13px] font-semibold" style={{ color: "var(--color-neutral-400)" }}>
              {t("account.security")}
              <ChartInfoButton title={t("account.security")} description={t("account.securityDesc")} />
            </div>
          </div>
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
        </div>
      )}

      {user && !editing && (
        <div className="rounded-[20px] p-4 flex flex-col gap-3" style={{ background: "var(--color-surface)" }}>
          <button onClick={handleToggleBlocked} className="flex items-center gap-2">
            <Prohibit size={16} weight="bold" color="var(--color-accent)" />
            <span className="flex-1 text-left text-[13px] font-semibold" style={{ color: "var(--color-neutral-400)" }}>
              {t("friends.blockedAccounts")}
            </span>
            <X size={14} style={{ transform: showBlocked ? "rotate(0deg)" : "rotate(45deg)", transition: "transform .2s", color: "var(--color-neutral-500)" }} />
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
        </div>
      )}

      {user && !editing && user.isAdmin && (
        <div className="rounded-[20px] p-4 flex flex-col gap-3" style={{ background: "var(--color-surface)" }}>
          <div className="flex items-center gap-2">
            <Ticket size={16} weight="bold" color="var(--color-accent)" />
            <div className="flex-1 flex items-center gap-1.5 text-[13px] font-semibold" style={{ color: "var(--color-neutral-400)" }}>
              {t("account.invitesTitle")}
              <ChartInfoButton title={t("account.invitesTitle")} description={t("account.invitesDesc")} />
            </div>
          </div>
          {!showInvites ? (
            <button onClick={() => setShowInvites(true)} className="h-[42px] rounded-[14px] text-sm font-semibold" style={{ border: "1px solid var(--color-divider)" }}>
              {t("account.inviteAFriend")}
            </button>
          ) : (
            <>
              <div className="text-[12px]" style={{ color: "var(--color-neutral-500)" }}>
                {t("account.invitesDesc")}
              </div>

              <div className="flex gap-2">
                <input
                  value={inviteNote}
                  onChange={(e) => setInviteNote(e.target.value)}
                  placeholder={t("account.notePlaceholder")}
                  className="flex-1 min-w-0 h-[42px] px-3.5 rounded-[14px] text-sm outline-none"
                  style={inputStyle}
                />
                <button
                  onClick={handleCreateInvite}
                  disabled={creatingInvite}
                  className="btn-primary h-[42px] px-4 text-sm shrink-0 flex items-center gap-1.5"
                >
                  <Plus size={15} weight="bold" />
                  {creatingInvite ? t("account.creatingInvite") : t("account.newInvite")}
                </button>
              </div>

              {invites.length === 0 ? (
                <div className="text-[13px]" style={{ color: "var(--color-neutral-500)" }}>
                  {t("account.noInvitesYet")}
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {invites.map((invite) => {
                const expired = !invite.usedAt && invite.expiresAt && new Date(invite.expiresAt) < new Date();
                return (
                  <div key={invite.id} className="flex items-center gap-2.5 rounded-[14px] px-3.5 py-2.5" style={{ background: "var(--color-neutral-900)" }}>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-mono font-semibold truncate">{invite.code}</span>
                        {invite.note && (
                          <span className="text-[12px] truncate" style={{ color: "var(--color-neutral-500)" }}>
                            {invite.note}
                          </span>
                        )}
                      </div>
                      <div className="text-[12px]" style={{ color: invite.usedAt ? "var(--color-neutral-500)" : expired ? "var(--danger)" : "var(--neon)" }}>
                        {invite.usedAt
                          ? t("account.inviteUsedBy").replace("{name}", invite.usedBy?.handle ? `@${invite.usedBy.handle}` : invite.usedBy?.email ?? "?")
                          : expired
                            ? t("account.inviteExpired")
                            : t("account.inviteUnused")}
                      </div>
                    </div>
                    {!invite.usedAt && (
                      <>
                        <button
                          onClick={() => handleCopyInvite(invite.code, invite.id)}
                          aria-label={t("account.inviteCopy")}
                          className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
                          style={{ background: "var(--color-neutral-800)" }}
                        >
                          {copiedInviteId === invite.id ? (
                            <Check size={15} weight="bold" color="var(--neon)" />
                          ) : (
                            <Copy size={15} color="var(--color-text)" />
                          )}
                        </button>
                        <button
                          onClick={() => handleRevokeInvite(invite.id)}
                          aria-label={t("account.inviteRevoke")}
                          className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
                          style={{ background: "var(--color-neutral-800)" }}
                        >
                          <Trash size={15} color="var(--danger)" />
                        </button>
                      </>
                    )}
                  </div>
                );
              })}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {user && !editing && user.isAdmin && (
        <div className="rounded-[20px] p-4 flex flex-col gap-3" style={{ background: "var(--color-surface)" }}>
          <div className="flex items-center gap-2">
            <UsersThree size={16} weight="bold" color="var(--color-accent)" />
            <div className="flex-1 flex items-center gap-1.5 text-[13px] font-semibold" style={{ color: "var(--color-neutral-400)" }}>
              {t("account.usersTitle")}
              <ChartInfoButton title={t("account.usersTitle")} description={t("account.usersDesc")} />
            </div>
          </div>
          {!showUserDirectory ? (
            <button onClick={handleToggleUserDirectory} className="h-[42px] rounded-[14px] text-sm font-semibold" style={{ border: "1px solid var(--color-divider)" }}>
              {t("account.viewAllUsers")}
            </button>
          ) : loadingAdminUsers ? (
            <div className="text-[13px]" style={{ color: "var(--color-neutral-500)" }}>
              {t("common.loading")}
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {(adminUsers ?? []).map((u) => {
                const initial = (u.name || u.handle || u.email)[0]?.toUpperCase() ?? "?";
                return (
                  <div
                    key={u.id}
                    onClick={() => navigate(`/settings/admin/users/${u.id}`)}
                    className="flex items-center gap-2.5 rounded-[14px] px-3.5 py-2.5 cursor-pointer"
                    style={{ background: "var(--color-neutral-900)" }}
                  >
                    {u.pictureUrl ? (
                      <img src={u.pictureUrl} alt="" className="w-9 h-9 rounded-full object-cover shrink-0" />
                    ) : (
                      <span
                        className="w-9 h-9 rounded-full flex items-center justify-center font-bold text-sm shrink-0"
                        style={{ background: "var(--neon)", color: "#0a0a0a" }}
                      >
                        {initial}
                      </span>
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-semibold truncate">{u.name || u.handle || u.email}</span>
                        {u.isAdmin && <Crown size={13} weight="fill" color="var(--neon)" />}
                        {u.visibility === "public" ? (
                          <Globe size={12} color="var(--color-neutral-500)" />
                        ) : (
                          <Lock size={12} color="var(--color-neutral-500)" />
                        )}
                      </div>
                      <div className="text-[12px] truncate" style={{ color: "var(--color-neutral-500)" }}>
                        {u.email}
                        {u.handle && ` · @${u.handle}`}
                      </div>
                      <div className="flex items-center gap-2.5 mt-0.5 text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
                        <span className="flex items-center gap-0.5">
                          <Barbell size={11} weight="fill" /> {u.workoutCount}
                        </span>
                        <span>
                          {u.followerCount} {t("account.followersShort")}
                        </span>
                        <span>{t("account.joinedOn").replace("{date}", formatDateEU(u.createdAt))}</span>
                      </div>
                    </div>
                    {u.id !== user.id && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleAdmin(u);
                        }}
                        disabled={togglingAdminId === u.id}
                        aria-label={u.isAdmin ? t("account.revokeAdmin") : t("account.makeAdmin")}
                        className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
                        style={{ background: "var(--color-neutral-800)" }}
                      >
                        <Crown size={15} weight={u.isAdmin ? "fill" : "regular"} color={u.isAdmin ? "var(--neon)" : "var(--color-neutral-400)"} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {user && !editing && user.isAdmin && (
        <div className="rounded-[20px] p-4 flex flex-col gap-3" style={{ background: "var(--color-surface)" }}>
          <div className="flex items-center gap-2">
            <Stack size={16} weight="bold" color="var(--color-accent)" />
            <span className="flex-1 text-[13px] font-semibold" style={{ color: "var(--color-neutral-400)" }}>
              Exercise library
            </span>
          </div>
          <button
            onClick={() => navigate("/settings/admin/exercise-duplicates")}
            className="h-[42px] rounded-[14px] text-sm font-semibold"
            style={{ border: "1px solid var(--color-divider)" }}
          >
            Review possible duplicates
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

          <div className="relative flex flex-col gap-2.5 p-5">
            {onboarding && (
              <div className="text-sm font-medium -mt-1 mb-1" style={{ color: "var(--color-accent)" }}>
                {t("account.welcomeHint")}
              </div>
            )}
            <div className="flex items-center gap-3.5">
              <CardBackgroundArt id={form.cardBackground} cardColor={form.cardColor} size={64}>
                <Avatar pictureUrl={form.pictureUrl} name={form.name} size={64} />
              </CardBackgroundArt>
              <label className="text-sm cursor-pointer flex items-center gap-1.5" style={{ color: "var(--color-accent)" }}>
                <PencilSimple size={14} /> {t("account.changePicture")}
                <input type="file" accept="image/*" className="hidden" onChange={(e) => handlePictureChange(e.target.files?.[0])} />
              </label>
            </div>

            <label className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
              {t("account.name")}
            </label>
            <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full h-[46px] px-4 rounded-[14px] text-[15px] outline-none" style={inputStyle} />

            <label className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
              {t("account.email")}
            </label>
            <input
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className="w-full h-[46px] px-4 rounded-[14px] text-[15px] outline-none"
              style={inputStyle}
            />

            <label className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
              {t("account.handle")}
            </label>
            <div className="flex items-center h-[46px] rounded-[14px] px-4" style={inputStyle}>
              <span style={{ color: "var(--color-neutral-500)" }}>@</span>
              <input
                value={form.handle}
                onChange={(e) => setForm({ ...form, handle: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "") })}
                placeholder="username"
                className="flex-1 bg-transparent outline-none text-[15px] ml-0.5"
              />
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
              <div className="flex flex-col gap-1.5">
                <label className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                  {t("account.height")}
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  value={form.heightCm}
                  onChange={(e) => setForm({ ...form, heightCm: e.target.value })}
                  className="min-w-0 h-[46px] px-3 rounded-[14px] text-[15px] outline-none"
                  style={inputStyle}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                  {t("account.weight")} ({weightUnit})
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  value={weightInput}
                  onChange={(e) => setWeightInput(e.target.value)}
                  className="min-w-0 h-[46px] px-3 rounded-[14px] text-[15px] outline-none"
                  style={inputStyle}
                />
              </div>
            </div>

            <label className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
              {t("account.bio")}
            </label>
            <textarea
              value={form.bio}
              onChange={(e) => setForm({ ...form, bio: e.target.value })}
              onInput={(e) => resizeTextarea(e.currentTarget)}
              ref={resizeTextarea}
              rows={3}
              className="w-full min-h-[70px] px-4 py-3 rounded-[14px] text-sm outline-none resize-none overflow-hidden"
              style={inputStyle}
            />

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

            <div className="flex gap-2 justify-end mt-1">
              <button
                onClick={() => {
                  applyAppTheme(user?.cardColor); // undo the live preview, back to the saved theme
                  setEditing(false);
                  setOnboarding(false);
                }}
                className="h-[42px] px-4 rounded-full text-sm"
                style={{ border: "1px solid var(--color-divider)" }}
              >
                {t("common.cancel")}
              </button>
              <button onClick={handleSave} disabled={saving} className="btn-primary h-[42px] px-4 text-sm">
                {saving ? t("common.saving") : t("common.save")}
              </button>
            </div>
          </div>
        </div>
      )}

      {cropSrc && <ImageCropper src={cropSrc} aspect={1} onDone={handleCropDone} onCancel={handleCropCancel} />}
    </div>
  );
}

function Avatar({ pictureUrl, name, size }: { pictureUrl: string | null; name: string | null; size: number }) {
  if (pictureUrl) {
    return <img src={pictureUrl} alt="" style={{ width: size, height: size }} className="rounded-full object-cover" />;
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
