import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Barbell, Check, Crown, Eye, Globe, HeartStraight, Key, Lock, PencilSimple, Ruler, Sparkle, Ticket, UsersThree, X } from "@phosphor-icons/react";
import {
  AdminAuditLogDto,
  AdminEditableFields,
  AdminUserDetailDto,
  getAdminAuditLog,
  getAdminUser,
  impersonateUser,
  resetUserPassword,
  setUserAdmin,
  setUserPremium,
  updateAdminUser,
} from "../api";
import { BackButton } from "../components/BackButton";
import { calculateAge } from "../lib/age";
import { formatDateEU } from "../lib/dateFormat";
import { useT } from "../i18n/I18nContext";
import { BIO_MAX_LENGTH, HANDLE_MAX_LENGTH, NAME_MAX_LENGTH, useCharLimitWarning, useNumericLimitWarning } from "../lib/inputLimits";
import { InlineFieldWarning } from "../components/Toast";

const SEX_OPTIONS = ["Male", "Female", "Other", "Prefer not to say"];

const FIELD_LABELS: Record<string, string> = {
  name: "Name",
  handle: "Handle",
  bio: "Bio",
  visibility: "Visibility",
  age: "Age",
  sex: "Sex",
  birthday: "Birthday",
};

// Admin-only read-only drill-down behind tapping a row in AccountSettings'
// user directory — everything a moderator would want to check about an
// account (who they are, when they joined, who invited them, how active
// they've been) without needing a DB client.
export default function AdminUserDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { t } = useT();
  const [user, setUser] = useState<AdminUserDetailDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toggling, setToggling] = useState(false);
  const [togglingPremium, setTogglingPremium] = useState(false);
  const [showTrackPicker, setShowTrackPicker] = useState(false);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<AdminEditableFields | null>(null);
  const [saving, setSaving] = useState(false);
  const [audit, setAudit] = useState<AdminAuditLogDto[] | null>(null);
  const [showAudit, setShowAudit] = useState(false);
  const [resettingPassword, setResettingPassword] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [resetSaving, setResetSaving] = useState(false);
  const [resetMessage, setResetMessage] = useState<string | null>(null);
  const [impersonating, setImpersonating] = useState(false);

  useEffect(() => {
    if (!id) return;
    getAdminUser(id)
      .then(setUser)
      .catch((e) => setError((e as Error).message));
  }, [id]);

  // This edits someone else's private account data directly — a confirm
  // step before opening the form (not just before saving) means an admin
  // can't fat-finger their way into a live edit of fields like visibility
  // or handle without a deliberate first tap.
  function startEditing() {
    if (!user) return;
    setForm({
      name: user.name,
      handle: user.handle ?? "",
      bio: user.bio,
      visibility: user.visibility,
      age: user.age,
      sex: user.sex,
      birthday: user.birthday ? user.birthday.slice(0, 10) : null,
    });
    setEditing(true);
  }

  async function handleSave() {
    if (!user || !form) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await updateAdminUser(user.id, form);
      setUser({ ...user, ...updated });
      setEditing(false);
      setForm(null);
      // The audit list (if already open) is now stale — drop the cache so
      // reopening it re-fetches instead of showing edits that happened
      // before this save.
      setAudit(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  function handleToggleAudit() {
    const next = !showAudit;
    setShowAudit(next);
    if (next && audit == null && id) {
      getAdminAuditLog(id)
        .then(setAudit)
        .catch((e) => setError((e as Error).message));
    }
  }

  // The admin side of "if it exists tell him if he needs to log or reset his
  // pwd" — there's no email-sending service for a self-service flow, so a
  // locked-out user contacts an admin and this is the actual reset action.
  async function handleResetPassword() {
    if (!user || newPassword.length < 8) return;
    setResetSaving(true);
    setError(null);
    try {
      await resetUserPassword(user.id, newPassword);
      setResetMessage("Password updated.");
      setNewPassword("");
      setResettingPassword(false);
      setAudit(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setResetSaving(false);
    }
  }

  // Swaps the admin's own session for the target's so the app can be
  // checked exactly as that user sees it (e.g. a split just assigned to
  // them). A persistent banner (see App.tsx) lets them return to admin
  // without re-logging in.
  async function handleImpersonate() {
    if (!user || user.isAdmin) return;
    setImpersonating(true);
    setError(null);
    try {
      await impersonateUser(user.id);
      window.location.hash = "#/";
      window.location.reload();
    } catch (e) {
      setError((e as Error).message);
      setImpersonating(false);
    }
  }

  async function handleToggleAdmin() {
    if (!user) return;
    const next = !user.isAdmin;
    const verb = next ? t("account.confirmGrantAdmin") : t("account.confirmRevokeAdmin");
    if (!window.confirm(verb.replace("{name}", user.name || user.handle || user.email))) return;
    setToggling(true);
    try {
      await setUserAdmin(user.id, next);
      setUser({ ...user, isAdmin: next });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setToggling(false);
    }
  }

  // Granting premium needs a track (bodybuilding vs powerlifting) the first
  // time — the server 400s without one. Revoking, or re-granting to someone
  // who already has a track from before, skips the picker and goes straight
  // through.
  function handleTogglePremium() {
    if (!user) return;
    if (user.isPremium) {
      void grantOrRevokePremium(false);
    } else if (user.premiumTrack) {
      void grantOrRevokePremium(true, user.premiumTrack);
    } else {
      setShowTrackPicker(true);
    }
  }

  async function grantOrRevokePremium(next: boolean, track?: "bodybuilding" | "powerlifting" | "both") {
    if (!user) return;
    setTogglingPremium(true);
    setShowTrackPicker(false);
    try {
      const res = await setUserPremium(user.id, next, track);
      setUser({ ...user, isPremium: res.isPremium, premiumTrack: res.premiumTrack });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setTogglingPremium(false);
    }
  }

  return (
    <div className="min-h-screen px-4 pb-10 max-w-lg mx-auto flex flex-col gap-4" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <div className="flex items-center gap-3 pt-3">
        <BackButton variant="plain" />
        <div className="text-2xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          {t("account.userDetail")}
        </div>
      </div>

      {error && (
        <p className="text-sm" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      {!user ? (
        <div className="rounded-[20px] h-32 animate-pulse" style={{ background: "var(--color-surface)" }} />
      ) : (
        <>
          <div className="rounded-[20px] p-4 flex flex-col items-center gap-2 text-center" style={{ background: "var(--color-surface)" }}>
            {user.pictureUrl ? (
              <img src={user.pictureUrl} alt="" className="w-20 h-20 rounded-full object-cover" />
            ) : (
              <span
                className="w-20 h-20 rounded-full flex items-center justify-center font-bold text-2xl"
                style={{ background: "var(--neon)", color: "#0a0a0a" }}
              >
                {(user.name || user.handle || user.email)[0]?.toUpperCase() ?? "?"}
              </span>
            )}
            <div className="flex items-center gap-1.5 text-lg font-semibold">
              {user.name || user.handle || t("account.noNameSet")}
              {user.isAdmin && <Crown size={16} weight="fill" color="var(--neon)" />}
            </div>
            <div className="text-[13px]" style={{ color: "var(--color-neutral-500)" }}>
              {user.email}
            </div>
            {user.handle && (
              <div className="text-[12px] flex items-center gap-1" style={{ color: "var(--color-neutral-500)" }}>
                @{user.handle} · {user.visibility === "public" ? <Globe size={12} weight="bold" /> : <Lock size={12} weight="bold" />} {user.visibility}
              </div>
            )}
            {user.bio && (
              <p className="text-[13px] leading-snug text-balance" style={{ color: "var(--color-neutral-300)" }}>
                {user.bio}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-center gap-2 mt-1">
              <button
                onClick={handleToggleAdmin}
                disabled={toggling}
                className="shrink-0 h-9 px-4 rounded-full text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap"
                style={{
                  background: user.isAdmin ? "color-mix(in oklab, var(--neon) 16%, var(--color-neutral-900))" : "var(--color-neutral-900)",
                  color: user.isAdmin ? "var(--color-accent)" : "var(--color-text)",
                }}
              >
                <Crown size={14} weight={user.isAdmin ? "fill" : "regular"} />
                {user.isAdmin ? t("account.revokeAdmin") : t("account.makeAdmin")}
              </button>
              <button
                onClick={handleTogglePremium}
                disabled={togglingPremium}
                className="shrink-0 h-9 px-4 rounded-full text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap"
                style={{
                  background: user.isPremium ? "color-mix(in oklab, var(--neon) 16%, var(--color-neutral-900))" : "var(--color-neutral-900)",
                  color: user.isPremium ? "var(--color-accent)" : "var(--color-text)",
                }}
              >
                <Sparkle size={14} weight={user.isPremium ? "fill" : "regular"} />
                {user.isPremium ? "Revoke premium" : "Grant premium"}
              </button>
              {user.isPremium && user.premiumTrack && (
                <button
                  onClick={() => setShowTrackPicker(true)}
                  className="text-[11px] font-medium underline underline-offset-2"
                  style={{ color: "var(--color-neutral-500)" }}
                >
                  {user.premiumTrack === "both" ? "Both tracks" : user.premiumTrack === "bodybuilding" ? "Bodybuilding track" : "Powerlifting track"} · change
                </button>
              )}
              <button onClick={startEditing} className="shrink-0 h-9 px-4 rounded-full text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap" style={{ background: "var(--color-neutral-900)" }}>
                <PencilSimple size={14} /> Edit account
              </button>
              <button
                onClick={() => {
                  setResettingPassword((v) => !v);
                  setResetMessage(null);
                }}
                className="shrink-0 h-9 px-4 rounded-full text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap"
                style={{ background: "var(--color-neutral-900)" }}
              >
                <Key size={14} /> Set new password
              </button>
              {!user.isAdmin && (
                <button
                  onClick={handleImpersonate}
                  disabled={impersonating}
                  className="shrink-0 h-9 px-4 rounded-full text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap"
                  style={{ background: "var(--color-neutral-900)" }}
                >
                  <Eye size={14} /> View as this user
                </button>
              )}
            </div>
            {resetMessage && (
              <span className="text-[12px]" style={{ color: "var(--color-accent)" }}>
                {resetMessage}
              </span>
            )}
          </div>

          {showTrackPicker && (
            <div className="rounded-[20px] p-4 flex flex-col gap-3" style={{ background: "var(--color-surface)" }}>
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold">Choose a track</span>
                <button
                  onClick={() => setShowTrackPicker(false)}
                  aria-label="Cancel"
                  className="w-7 h-7 rounded-full flex items-center justify-center"
                  style={{ color: "var(--color-neutral-400)" }}
                >
                  <X size={14} weight="bold" />
                </button>
              </div>
              <p className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                Which Plan Builder does this account get? Changeable anytime from here.
              </p>
              <div className="flex gap-2">
                <button
                  onClick={() => grantOrRevokePremium(true, "bodybuilding")}
                  disabled={togglingPremium}
                  className="flex-1 h-11 rounded-xl text-sm font-semibold"
                  style={{ background: "var(--color-neutral-900)" }}
                >
                  Bodybuilding
                </button>
                <button
                  onClick={() => grantOrRevokePremium(true, "powerlifting")}
                  disabled={togglingPremium}
                  className="flex-1 h-11 rounded-xl text-sm font-semibold"
                  style={{ background: "var(--color-neutral-900)" }}
                >
                  Powerlifting
                </button>
                <button
                  onClick={() => grantOrRevokePremium(true, "both")}
                  disabled={togglingPremium}
                  className="flex-1 h-11 rounded-xl text-sm font-semibold"
                  style={{ background: "var(--color-neutral-900)" }}
                >
                  Both
                </button>
              </div>
            </div>
          )}

          {resettingPassword && (
            <div className="rounded-[20px] p-4 flex flex-col gap-3" style={{ background: "var(--color-surface)" }}>
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold">Set new password</span>
                <button
                  onClick={() => { setResettingPassword(false); setNewPassword(""); }}
                  aria-label="Cancel"
                  className="w-7 h-7 rounded-full flex items-center justify-center"
                  style={{ color: "var(--color-neutral-400)" }}
                >
                  <X size={14} weight="bold" />
                </button>
              </div>
              <p className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                Use this when a user is locked out and asks you to reset it for them. There's no self-service
                reset email. Tell them the new password out of band once it's set.
              </p>
              <LabeledInput label="New password" type="password" value={newPassword} onChange={setNewPassword} />
              <button
                onClick={handleResetPassword}
                disabled={resetSaving || newPassword.length < 8}
                className="btn-primary h-11 text-sm flex items-center justify-center gap-1.5 mt-1"
              >
                <Key size={16} weight="bold" /> {resetSaving ? "Saving…" : "Set password"}
              </button>
            </div>
          )}

          {user.isPremium && (
            <div className="rounded-[20px] p-4 flex flex-col gap-3" style={{ background: "var(--color-surface)" }}>
              <div className="flex items-center gap-1.5 text-sm font-semibold">
                <Barbell size={16} weight="bold" color="var(--neon)" /> Bodybuilding
              </div>
              {user.bodybuildingProgram ? (
                <button
                  onClick={() =>
                    navigate(`/routines/${user.bodybuildingProgram!.id}/edit?forUserId=${user.id}`, {
                      state: { forUserName: user.name || user.handle || user.email },
                    })
                  }
                  className="flex items-center gap-3 rounded-2xl p-3 text-left"
                  style={{ background: "var(--color-neutral-900)" }}
                >
                  <span className="w-9 h-9 rounded-full flex items-center justify-center shrink-0" style={{ background: "color-mix(in oklab, var(--neon) 20%, transparent)", color: "var(--neon)" }}>
                    <Barbell size={16} weight="duotone" />
                  </span>
                  <div className="flex-1 flex flex-col gap-0.5 min-w-0">
                    <span className="text-sm font-semibold truncate">{user.bodybuildingProgram.name}</span>
                    <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                      Active plan · assigned {formatDateEU(user.bodybuildingProgram.createdAt)} · tap to view/edit
                    </span>
                  </div>
                  <PencilSimple size={14} style={{ color: "var(--color-neutral-500)" }} />
                </button>
              ) : (
                <p className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                  No bodybuilding split assigned yet.
                </p>
              )}
              <div className="flex gap-2">
                <button
                  onClick={() =>
                    navigate(`/routines/new?forUserId=${user.id}`, { state: { forUserName: user.name || user.handle || user.email } })
                  }
                  className="btn-primary flex-1 h-11 text-sm flex items-center justify-center gap-1.5"
                >
                  <Barbell size={16} weight="bold" /> {user.bodybuildingProgram ? "Create replacement split" : "Create split"}
                </button>
                {user.bodybuildingProgram && (
                  <button
                    onClick={() =>
                      navigate(`/workout/bodybuilding?forUserId=${user.id}`, { state: { forUserName: user.name || user.handle || user.email } })
                    }
                    className="flex-1 h-11 rounded-xl text-sm font-semibold flex items-center justify-center gap-1.5"
                    style={{ background: "var(--color-neutral-900)" }}
                  >
                    <HeartStraight size={16} weight="bold" /> View progress
                  </button>
                )}
              </div>
            </div>
          )}

          {editing && form && (
            <div className="rounded-[20px] p-4 flex flex-col gap-3" style={{ background: "var(--color-surface)" }}>
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold">Edit account: admin control</span>
                <button onClick={() => { setEditing(false); setForm(null); }} aria-label="Cancel" className="w-7 h-7 rounded-full flex items-center justify-center" style={{ color: "var(--color-neutral-400)" }}>
                  <X size={14} weight="bold" />
                </button>
              </div>
              <p className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                Every change here is logged against your admin account. Use this to fix a locked-out or broken
                account, not for routine profile edits a user should make themselves.
              </p>
              <LabeledInput label="Name" value={form.name ?? ""} onChange={(v) => setForm({ ...form, name: v || null })} maxLength={NAME_MAX_LENGTH} />
              <LabeledInput label="Handle" value={form.handle ?? ""} onChange={(v) => setForm({ ...form, handle: v })} maxLength={HANDLE_MAX_LENGTH} />
              <LabeledInput label="Bio" value={form.bio ?? ""} onChange={(v) => setForm({ ...form, bio: v || null })} maxLength={BIO_MAX_LENGTH} />
              <div className="flex flex-col gap-1">
                <span className="text-xs font-medium" style={{ color: "var(--color-neutral-500)" }}>Visibility</span>
                <div className="grid grid-cols-2 gap-2">
                  {(["public", "private"] as const).map((v) => (
                    <button
                      key={v}
                      onClick={() => setForm({ ...form, visibility: v })}
                      className="h-10 rounded-xl text-sm font-semibold"
                      style={{
                        background: form.visibility === v ? "var(--neon)" : "var(--color-neutral-900)",
                        color: form.visibility === v ? "#0a0a0a" : "var(--color-text)",
                      }}
                    >
                      {v === "public" ? "Public" : "Private"}
                    </button>
                  ))}
                </div>
              </div>
              <LabeledInput
                label="Age"
                type="number"
                value={form.age != null ? String(form.age) : ""}
                onChange={(v) => setForm({ ...form, age: v ? Number(v) : null })}
                maxLength={3}
              />
              <div className="flex flex-col gap-1">
                <span className="text-xs font-medium" style={{ color: "var(--color-neutral-500)" }}>Sex</span>
                <select
                  value={form.sex ?? ""}
                  onChange={(e) => setForm({ ...form, sex: e.target.value || null })}
                  className="h-10 px-3 rounded-xl text-sm outline-none"
                  style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-neutral-900)", color: "var(--color-text)" }}
                >
                  <option value="">-</option>
                  {SEX_OPTIONS.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
              <LabeledInput label="Birthday" type="date" value={form.birthday ?? ""} onChange={(v) => setForm({ ...form, birthday: v || null })} />

              <button onClick={handleSave} disabled={saving} className="btn-primary h-11 text-sm flex items-center justify-center gap-1.5 mt-1">
                <Check size={16} weight="bold" /> {saving ? "Saving…" : "Save changes"}
              </button>
            </div>
          )}

          <div className="grid grid-cols-3 gap-2">
            <StatTile icon={<Barbell size={16} weight="fill" />} value={String(user.workoutCount)} label={t("account.workoutsShort")} />
            <StatTile icon={<UsersThree size={16} weight="fill" />} value={String(user.followerCount)} label={t("account.followersShort")} />
            <StatTile icon={<Ticket size={16} weight="fill" />} value={String(user.invitesCreatedCount)} label={t("account.invitesTitle")} />
          </div>

          <div className="rounded-[20px] p-4 flex flex-col gap-2.5" style={{ background: "var(--color-surface)" }}>
            <DetailRow label={t("account.joinedOnLabel")} value={formatDateEU(user.createdAt)} />
            {(user.birthday || user.age != null) && (
              <DetailRow label={t("card.age")} value={user.birthday ? String(calculateAge(user.birthday)) : String(user.age)} />
            )}
            {user.heightCm != null && <DetailRow label={t("card.height")} value={`${user.heightCm} cm`} icon={<Ruler size={13} />} />}
            {user.sex && <DetailRow label={t("account.sex")} value={user.sex} />}
            <DetailRow label={t("account.unitsLabel")} value={user.unit} />
            <DetailRow label={t("account.languageLabel")} value={user.language} />
            {user.timezone && <DetailRow label={t("account.timezoneLabel")} value={user.timezone} />}
            <DetailRow label={t("account.hasPasswordLabel")} value={user.hasPassword ? t("common.yes") : t("common.no")} />
            <DetailRow
              label={t("account.invitedByLabel")}
              value={user.invitedBy ? user.invitedBy.name || user.invitedBy.handle || user.invitedBy.email : t("account.noInviter")}
            />
          </div>

          <div className="rounded-[20px] p-4 flex flex-col gap-3" style={{ background: "var(--color-surface)" }}>
            <button onClick={handleToggleAudit} className="flex items-center gap-2">
              <span className="flex-1 text-left text-sm font-semibold">Admin edit history</span>
              <X size={14} style={{ transform: showAudit ? "rotate(0deg)" : "rotate(45deg)", transition: "transform .2s", color: "var(--color-neutral-500)" }} />
            </button>
            {showAudit &&
              (audit == null ? (
                <span className="text-sm" style={{ color: "var(--color-neutral-500)" }}>{t("common.loading")}</span>
              ) : audit.length === 0 ? (
                <span className="text-sm" style={{ color: "var(--color-neutral-500)" }}>No admin edits on record.</span>
              ) : (
                <div className="flex flex-col gap-2">
                  {audit.map((a) => (
                    <div key={a.id} className="rounded-2xl p-3 flex flex-col gap-0.5" style={{ background: "var(--color-neutral-900)" }}>
                      <span className="text-[13px] font-medium">
                        {FIELD_LABELS[a.field] ?? a.field}: <span style={{ color: "var(--color-neutral-500)" }}>{a.oldValue ?? "-"}</span>{" "}
                        → <span style={{ color: "var(--color-accent)" }}>{a.newValue ?? "-"}</span>
                      </span>
                      <span className="text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
                        {a.admin.name || a.admin.handle || a.admin.email} · {formatDateEU(a.createdAt)}
                      </span>
                    </div>
                  ))}
                </div>
              ))}
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-sm font-semibold px-1">{t("account.recentWorkouts")}</span>
            {user.recentSessions.length === 0 ? (
              <div className="text-[13px] px-1" style={{ color: "var(--color-neutral-500)" }}>
                {t("account.noWorkoutsYet")}
              </div>
            ) : (
              user.recentSessions.map((s) => (
                <div
                  key={s.id}
                  onClick={() => navigate(`/session/${s.id}?readonly=1`)}
                  className="rounded-2xl p-3 flex items-center justify-between cursor-pointer"
                  style={{ background: "var(--color-neutral-900)" }}
                >
                  <div className="flex flex-col gap-0.5 min-w-0">
                    <span className="text-sm font-semibold truncate">{s.name || t("account.untitledWorkout")}</span>
                    <span className="text-[12px]" style={{ color: "var(--color-neutral-500)" }}>
                      {formatDateEU(s.date)} · {s.entryCount} {t("recovery.exercisesWord")}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </>
      )}
    </div>
  );
}

function StatTile({ icon, value, label }: { icon: React.ReactNode; value: string; label: string }) {
  return (
    <div className="rounded-2xl p-3 flex flex-col items-center gap-1 text-center" style={{ background: "var(--color-surface)" }}>
      <span className="w-9 h-9 rounded-full flex items-center justify-center" style={{ background: "color-mix(in oklab, var(--neon) 14%, var(--color-neutral-900))", color: "var(--color-accent)" }}>
        {icon}
      </span>
      <span className="text-lg font-semibold leading-tight" style={{ fontFamily: "var(--font-display)" }}>
        {value}
      </span>
      <span className="text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
        {label}
      </span>
    </div>
  );
}

function LabeledInput({
  label,
  value,
  onChange,
  type = "text",
  maxLength,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  maxLength?: number;
}) {
  const isNumeric = type === "number";
  const textWarning = useCharLimitWarning(value, maxLength ?? Infinity);
  const numWarning = useNumericLimitWarning(value, maxLength ?? Infinity);
  const limitWarning = isNumeric ? numWarning : textWarning;
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-medium" style={{ color: "var(--color-neutral-500)" }}>{label}</span>
      <div className="relative">
        <input
          type={type}
          value={value}
          onChange={(e) => {
            // `maxLength` the HTML attribute is ignored on type="number"
            // inputs per spec — enforce the cap in JS instead.
            if (maxLength != null && e.target.value.length > maxLength) return;
            onChange(e.target.value);
          }}
          onKeyDown={maxLength != null ? limitWarning.onKeyDown : undefined}
          maxLength={isNumeric ? undefined : maxLength}
          className="w-full h-10 px-3 rounded-xl text-sm outline-none"
          style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-neutral-900)", color: "var(--color-text)" }}
        />
        {maxLength != null && limitWarning.warning && (
          <InlineFieldWarning message={isNumeric ? "Numbers only" : `${maxLength} character limit`} onDone={limitWarning.dismiss} />
        )}
      </div>
    </label>
  );
}

function DetailRow({ label, value, icon }: { label: string; value: string; icon?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between text-sm">
      <span className="flex items-center gap-1.5" style={{ color: "var(--color-neutral-500)" }}>
        {icon}
        {label}
      </span>
      <span className="font-medium">{value}</span>
    </div>
  );
}
