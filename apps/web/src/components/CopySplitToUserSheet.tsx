import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { CaretRight, MagnifyingGlass, UserCircle } from "@phosphor-icons/react";
import { AdminUserDto, duplicateProgram, getAdminUsers, setUserBodybuildingProgram, setUserPremium } from "../api";

// Admin-only "hand this split to a test account" tool: duplicates the source
// program (including blockWeeks) onto the chosen user and immediately
// activates it as their bodybuilding plan, mirroring the two-step
// duplicate-then-assign flow CreateRoutine.tsx already uses for coach mode —
// so a coach can sanity-check a split's behavior as the recipient would see
// it without touching the original. Also grants Bodybuilding premium access
// if the target doesn't already have it — the assigned split is otherwise
// invisible/unusable on their own account, since Bodybuilding is gated
// behind isPremium everywhere outside this admin panel.
export function CopySplitToUserSheet({
  sourceProgramId,
  sourceProgramName,
  excludeUserId,
  onClose,
  onCopied,
}: {
  sourceProgramId: string;
  sourceProgramName: string;
  excludeUserId?: string;
  onClose: () => void;
  onCopied: (targetUser: AdminUserDto) => void;
}) {
  const [users, setUsers] = useState<AdminUserDto[] | null>(null);
  const [search, setSearch] = useState("");
  const [nameDraft, setNameDraft] = useState(`${sourceProgramName} (Copy)`);
  const [copyingId, setCopyingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  useEffect(() => {
    getAdminUsers().then(setUsers).catch(() => setUsers([]));
  }, []);

  const filtered = useMemo(() => {
    const list = (users ?? []).filter((u) => u.id !== excludeUserId);
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (u) => u.name?.toLowerCase().includes(q) || u.handle?.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)
    );
  }, [users, search, excludeUserId]);

  async function handlePick(target: AdminUserDto) {
    if (copyingId) return;
    setError(null);
    setCopyingId(target.id);
    try {
      const copy = await duplicateProgram(sourceProgramId, target.id, nameDraft.trim() || undefined);
      await setUserBodybuildingProgram(target.id, copy.id);
      if (!target.isPremium) {
        await setUserPremium(target.id, true, "bodybuilding");
      } else if (target.premiumTrack === "powerlifting") {
        await setUserPremium(target.id, true, "both");
      }
      onCopied(target);
    } catch {
      setError("Couldn't copy the split — try again.");
      setCopyingId(null);
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end animate-gt-fade" style={{ background: "rgba(0,0,0,.6)" }} onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg mx-auto flex flex-col gap-3 p-4 pb-4 animate-gt-sheet max-h-[85vh]"
        style={{ background: "var(--color-surface)", borderRadius: "24px 24px 0 0" }}
      >
        <div className="w-9 h-1 rounded-full mx-auto" style={{ background: "var(--color-neutral-700)" }} />
        <div className="text-base font-semibold text-center">Copy split to user</div>
        <p className="text-xs text-center -mt-1" style={{ color: "var(--color-neutral-500)" }}>
          Duplicates this split (and its block length) onto the chosen account and activates it right away.
        </p>

        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: "var(--color-neutral-500)" }}>
            Name for the copy
          </span>
          <input
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            className="rounded-2xl px-3 h-11 text-sm outline-none"
            style={{ background: "var(--color-neutral-900)" }}
          />
        </label>

        <div className="flex items-center gap-2 rounded-2xl px-3 h-11" style={{ background: "var(--color-neutral-900)" }}>
          <MagnifyingGlass size={16} style={{ color: "var(--color-neutral-500)" }} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, handle, or email…"
            className="flex-1 bg-transparent outline-none text-sm"
          />
        </div>

        {error && (
          <p className="text-xs text-center" style={{ color: "var(--color-danger, #ef4444)" }}>
            {error}
          </p>
        )}

        <div className="flex flex-col gap-1.5 overflow-y-auto">
          {users === null ? (
            <p className="text-xs text-center py-6" style={{ color: "var(--color-neutral-500)" }}>
              Loading users…
            </p>
          ) : filtered.length === 0 ? (
            <p className="text-xs text-center py-6" style={{ color: "var(--color-neutral-500)" }}>
              No matching users.
            </p>
          ) : (
            filtered.map((u) => (
              <button
                key={u.id}
                onClick={() => handlePick(u)}
                disabled={copyingId !== null}
                className="flex items-center gap-3 rounded-2xl p-2.5 text-left"
                style={{ background: "var(--color-neutral-900)", opacity: copyingId && copyingId !== u.id ? 0.4 : 1 }}
              >
                <span className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 overflow-hidden" style={{ background: "var(--color-neutral-800)" }}>
                  {u.pictureUrl ? (
                    <img src={u.pictureUrl} alt="" className="w-full h-full object-cover" />
                  ) : (
                    <UserCircle size={20} style={{ color: "var(--color-neutral-500)" }} />
                  )}
                </span>
                <div className="flex-1 flex flex-col gap-0.5 min-w-0">
                  <span className="text-sm font-semibold truncate">{u.name || u.handle || u.email}</span>
                  {u.handle && (
                    <span className="text-xs truncate" style={{ color: "var(--color-neutral-500)" }}>
                      @{u.handle}
                    </span>
                  )}
                </div>
                {copyingId === u.id ? (
                  <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                    Copying…
                  </span>
                ) : (
                  <CaretRight size={14} style={{ color: "var(--color-neutral-500)" }} />
                )}
              </button>
            ))
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
