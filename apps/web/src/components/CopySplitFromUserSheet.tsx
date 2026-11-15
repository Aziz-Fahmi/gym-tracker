import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Barbell, CaretRight, MagnifyingGlass, UserCircle } from "@phosphor-icons/react";
import { AdminUserDto, duplicateProgram, getAdminUsers, setUserBodybuildingProgram } from "../api";

// Inverse of CopySplitToUserSheet: instead of pushing the currently-viewed
// user's split onto someone else, this pulls an existing split FROM another
// user's account onto the one you're looking at — e.g. "give this client the
// same split Mohamed is already running" without rebuilding it by hand.
export function CopySplitFromUserSheet({
  targetUserId,
  targetUserName,
  onClose,
  onCopied,
}: {
  targetUserId: string;
  targetUserName: string;
  onClose: () => void;
  onCopied: (sourceUser: AdminUserDto) => void;
}) {
  const [users, setUsers] = useState<AdminUserDto[] | null>(null);
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<AdminUserDto | null>(null);
  const [nameDraft, setNameDraft] = useState("");
  const [copying, setCopying] = useState(false);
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

  const sourceCandidates = useMemo(() => {
    const list = (users ?? []).filter((u) => u.id !== targetUserId && u.bodybuildingProgram);
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (u) =>
        u.name?.toLowerCase().includes(q) ||
        u.handle?.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.bodybuildingProgram!.name.toLowerCase().includes(q)
    );
  }, [users, search, targetUserId]);

  function handlePick(u: AdminUserDto) {
    setPicked(u);
    setNameDraft(`${u.bodybuildingProgram!.name} (Copy)`);
  }

  async function handleConfirm() {
    if (!picked?.bodybuildingProgram || copying) return;
    setError(null);
    setCopying(true);
    try {
      const copy = await duplicateProgram(picked.bodybuildingProgram.id, targetUserId, nameDraft.trim() || undefined);
      await setUserBodybuildingProgram(targetUserId, copy.id);
      onCopied(picked);
    } catch {
      setError("Couldn't copy the split — try again.");
      setCopying(false);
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
        <div className="text-base font-semibold text-center">Copy split from another user</div>
        <p className="text-xs text-center -mt-1" style={{ color: "var(--color-neutral-500)" }}>
          {picked
            ? `This replaces ${targetUserName}'s current Bodybuilding split with a copy of theirs.`
            : `Pick a user whose split should become ${targetUserName}'s new split.`}
        </p>

        {error && (
          <p className="text-xs text-center" style={{ color: "var(--color-danger, #ef4444)" }}>
            {error}
          </p>
        )}

        {picked ? (
          <>
            <div className="flex items-center gap-3 rounded-2xl p-3" style={{ background: "var(--color-neutral-900)" }}>
              <span className="w-9 h-9 rounded-full flex items-center justify-center shrink-0" style={{ background: "color-mix(in oklab, var(--neon) 20%, transparent)", color: "var(--neon)" }}>
                <Barbell size={16} weight="duotone" />
              </span>
              <div className="flex-1 flex flex-col gap-0.5 min-w-0">
                <span className="text-sm font-semibold truncate">{picked.bodybuildingProgram!.name}</span>
                <span className="text-xs truncate" style={{ color: "var(--color-neutral-500)" }}>
                  from {picked.name || picked.handle || picked.email}
                </span>
              </div>
            </div>

            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: "var(--color-neutral-500)" }}>
                Name for the copy
              </span>
              <input
                autoFocus
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                className="rounded-2xl px-3 h-11 text-sm outline-none"
                style={{ background: "var(--color-neutral-900)" }}
              />
            </label>

            <div className="flex gap-2 mt-1">
              <button onClick={() => setPicked(null)} disabled={copying} className="flex-1 h-11 rounded-full text-sm" style={{ border: "1px solid var(--color-divider)" }}>
                Back
              </button>
              <button onClick={handleConfirm} disabled={copying} className="btn-primary flex-[1.4] h-11 text-sm">
                {copying ? "Copying…" : "Confirm copy"}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center gap-2 rounded-2xl px-3 h-11" style={{ background: "var(--color-neutral-900)" }}>
              <MagnifyingGlass size={16} style={{ color: "var(--color-neutral-500)" }} />
              <input
                autoFocus
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by name, handle, or split name…"
                className="flex-1 bg-transparent outline-none text-sm"
              />
            </div>

            <div className="flex flex-col gap-1.5 overflow-y-auto">
              {users === null ? (
                <p className="text-xs text-center py-6" style={{ color: "var(--color-neutral-500)" }}>
                  Loading users…
                </p>
              ) : sourceCandidates.length === 0 ? (
                <p className="text-xs text-center py-6" style={{ color: "var(--color-neutral-500)" }}>
                  No user has a Bodybuilding split to copy yet.
                </p>
              ) : (
                sourceCandidates.map((u) => (
                  <button
                    key={u.id}
                    onClick={() => handlePick(u)}
                    className="flex items-center gap-3 rounded-2xl p-2.5 text-left"
                    style={{ background: "var(--color-neutral-900)" }}
                  >
                    <span className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 overflow-hidden" style={{ background: "var(--color-neutral-800)" }}>
                      {u.pictureUrl ? (
                        <img src={u.pictureUrl} alt="" className="w-full h-full object-cover" />
                      ) : (
                        <UserCircle size={20} style={{ color: "var(--color-neutral-500)" }} />
                      )}
                    </span>
                    <div className="flex-1 flex flex-col gap-0.5 min-w-0">
                      <span className="text-sm font-semibold truncate">{u.bodybuildingProgram!.name}</span>
                      <span className="text-xs truncate" style={{ color: "var(--color-neutral-500)" }}>
                        {u.name || u.handle || u.email}
                      </span>
                    </div>
                    <CaretRight size={14} style={{ color: "var(--color-neutral-500)" }} />
                  </button>
                ))
              )}
            </div>
          </>
        )}
      </div>
    </div>,
    document.body
  );
}
