import { useEffect, useState } from "react";
import { Check, Copy, Plus, Trash } from "@phosphor-icons/react";
import { createInvite, deleteInvite, getInvites, InviteDto } from "../api";
import { BackButton } from "../components/BackButton";
import { useConfirm } from "../components/ConfirmDialog";
import { shareInviteLink } from "../lib/inviteShare";
import { useT } from "../i18n/I18nContext";
import { NAME_MAX_LENGTH, useCharLimitWarning } from "../lib/inputLimits";
import { InlineFieldWarning } from "../components/Toast";

const inputStyle = { background: "var(--color-neutral-900)", border: "1px solid var(--color-divider)" };

// Moved out of AccountSettings' inline "Invites" section — its own page now.
export default function AdminInvites() {
  const { t } = useT();
  const { confirm, dialog } = useConfirm();
  const [invites, setInvites] = useState<InviteDto[]>([]);
  const [inviteNote, setInviteNote] = useState("");
  const [creating, setCreating] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const noteWarning = useCharLimitWarning(inviteNote, NAME_MAX_LENGTH);

  useEffect(() => {
    getInvites()
      .then(setInvites)
      .catch((e) => setError((e as Error).message));
  }, []);

  async function handleCreateInvite() {
    setCreating(true);
    try {
      const invite = await createInvite({ note: inviteNote.trim() || undefined });
      setInvites((list) => [invite, ...list]);
      setInviteNote("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setCreating(false);
    }
  }

  async function handleRevokeInvite(id: string) {
    const ok = await confirm(t("account.confirmRevokeInvite"));
    if (!ok) return;
    await deleteInvite(id);
    setInvites((list) => list.filter((i) => i.id !== id));
  }

  async function handleCopyInvite(code: string, id: string) {
    const { copied } = await shareInviteLink(code, t("account.inviteShareTitle"));
    if (copied) {
      setCopiedId(id);
      setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
    }
  }

  return (
    <div className="min-h-screen px-4 pb-10 max-w-lg mx-auto flex flex-col gap-4" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <div className="flex items-center gap-3 pt-3">
        <BackButton variant="plain" />
        <div className="text-2xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          {t("account.invitesTitle")}
        </div>
      </div>

      <div className="text-[12px]" style={{ color: "var(--color-neutral-500)" }}>
        {t("account.invitesDesc")}
      </div>

      {error && (
        <p className="text-sm" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      <div className="flex gap-2">
        <div className="relative flex-1 min-w-0">
          <input
            value={inviteNote}
            onChange={(e) => setInviteNote(e.target.value)}
            onKeyDown={noteWarning.onKeyDown}
            maxLength={NAME_MAX_LENGTH}
            placeholder={t("account.notePlaceholder")}
            className="w-full h-[42px] px-3.5 rounded-[14px] text-sm outline-none"
            style={inputStyle}
          />
          {noteWarning.warning && <InlineFieldWarning message={`${NAME_MAX_LENGTH} character limit`} onDone={noteWarning.dismiss} />}
        </div>
        <button onClick={handleCreateInvite} disabled={creating} className="btn-primary h-[42px] px-4 text-sm shrink-0 flex items-center gap-1.5">
          <Plus size={15} weight="bold" />
          {creating ? t("account.creatingInvite") : t("account.newInvite")}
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
              <div key={invite.id} className="flex items-center gap-2.5 rounded-[14px] px-3.5 py-2.5" style={{ background: "var(--color-surface)" }}>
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
                      style={{ background: "var(--color-neutral-900)" }}
                    >
                      {copiedId === invite.id ? <Check size={15} weight="bold" color="var(--neon)" /> : <Copy size={15} color="var(--color-text)" />}
                    </button>
                    <button
                      onClick={() => handleRevokeInvite(invite.id)}
                      aria-label={t("account.inviteRevoke")}
                      className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
                      style={{ background: "var(--color-neutral-900)" }}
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
      {dialog}
    </div>
  );
}
