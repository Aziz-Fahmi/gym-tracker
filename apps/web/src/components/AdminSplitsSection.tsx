import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowCounterClockwise,
  Barbell,
  CaretDown,
  CaretUp,
  Check,
  Copy,
  HeartStraight,
  LinkBreak,
  PencilSimple,
  Plus,
  Trash,
  X,
} from "@phosphor-icons/react";
import {
  AdminSplitDto,
  AdminTrashedSplitDto,
  AdminUserDetailDto,
  AdminUserDto,
  deleteProgram,
  duplicateProgram,
  getAdminUser,
  getAdminUserPrograms,
  getAdminUserProgramsTrash,
  restoreAdminUserProgram,
  setUserBodybuildingProgram,
  updateProgramMeta,
} from "../api";
import { formatDateEU } from "../lib/dateFormat";
import { CopySplitFromUserSheet } from "./CopySplitFromUserSheet";
import { CopySplitToUserSheet } from "./CopySplitToUserSheet";
import { DropdownMenu } from "./DropdownMenu";
import { Toast } from "./Toast";

// Everything bodybuilding-coaching related for one user, in one place —
// replaces the old pile of individually-conditional buttons (Create split /
// Create replacement / Copy to / Copy from / Unassign / Delete, each only
// acting on "the" active split) with a real list: every split this user has,
// one tap to see per-item actions, a single "+" to add one. A user can only
// have one *active* plan (User.bodybuildingProgramId), but nothing stops
// them from having several splits sitting around — this is the first UI
// that actually shows that.
export function AdminSplitsSection({ user, setUser }: { user: AdminUserDetailDto; setUser: (u: AdminUserDetailDto) => void }) {
  const navigate = useNavigate();
  const forUserName = user.name || user.handle || user.email;
  const navState = { state: { forUserName } };

  const [splits, setSplits] = useState<AdminSplitDto[] | null>(null);
  const [trash, setTrash] = useState<AdminTrashedSplitDto[] | null>(null);
  const [showTrash, setShowTrash] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [copyToSource, setCopyToSource] = useState<AdminSplitDto | null>(null);
  const [showCopyFrom, setShowCopyFrom] = useState(false);
  const [toast, setToast] = useState<{ message: string; undo?: () => void } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function loadSplits() {
    try {
      setSplits(await getAdminUserPrograms(user.id));
    } catch {
      setSplits([]);
    }
  }

  async function loadTrash() {
    try {
      setTrash(await getAdminUserProgramsTrash(user.id));
    } catch {
      setTrash([]);
    }
  }

  useEffect(() => {
    loadSplits();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.id]);

  async function refreshUser() {
    try {
      setUser(await getAdminUser(user.id));
    } catch {
      // keep whatever we have — a failed refresh shouldn't block the UI
    }
  }

  async function withBusy(id: string, fn: () => Promise<void>) {
    setBusyId(id);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  function handleSetActive(split: AdminSplitDto) {
    const wasActiveId = user.bodybuildingProgram?.id ?? null;
    void withBusy(split.id, async () => {
      await setUserBodybuildingProgram(user.id, split.id);
      await refreshUser();
      setToast({
        message: `"${split.name}" is now ${forUserName}'s active split`,
        undo: async () => {
          await setUserBodybuildingProgram(user.id, wasActiveId);
          await refreshUser();
        },
      });
    });
  }

  function handleClearActive() {
    const wasActive = user.bodybuildingProgram;
    if (!wasActive) return;
    void withBusy("__active__", async () => {
      await setUserBodybuildingProgram(user.id, null);
      await refreshUser();
      setToast({
        message: `Cleared ${forUserName}'s active split`,
        undo: async () => {
          await setUserBodybuildingProgram(user.id, wasActive.id);
          await refreshUser();
        },
      });
    });
  }

  function handleStartRename(split: AdminSplitDto) {
    setRenamingId(split.id);
    setRenameDraft(split.name);
  }

  function handleSaveRename(split: AdminSplitDto) {
    const name = renameDraft.trim();
    const oldName = split.name;
    if (!name || name === oldName) {
      setRenamingId(null);
      return;
    }
    void withBusy(split.id, async () => {
      await updateProgramMeta(split.id, { name });
      setSplits((prev) => prev?.map((s) => (s.id === split.id ? { ...s, name } : s)) ?? null);
      if (user.bodybuildingProgram?.id === split.id) {
        setUser({ ...user, bodybuildingProgram: { ...user.bodybuildingProgram, name } });
      }
      setRenamingId(null);
      setToast({
        message: `Renamed to "${name}"`,
        undo: async () => {
          await updateProgramMeta(split.id, { name: oldName });
          setSplits((prev) => prev?.map((s) => (s.id === split.id ? { ...s, name: oldName } : s)) ?? null);
          if (user.bodybuildingProgram?.id === split.id) {
            setUser({ ...user, bodybuildingProgram: { ...user.bodybuildingProgram, name: oldName } });
          }
        },
      });
    });
  }

  function handleDuplicateForUser(split: AdminSplitDto) {
    void withBusy(split.id, async () => {
      await duplicateProgram(split.id, user.id);
      await loadSplits();
      setToast({ message: `Duplicated "${split.name}"` });
    });
  }

  function handleDelete(split: AdminSplitDto) {
    if (!window.confirm(`Delete "${split.name}"?`)) return;
    const wasActive = user.bodybuildingProgram?.id === split.id;
    void withBusy(split.id, async () => {
      await deleteProgram(split.id);
      await loadSplits();
      if (wasActive) await refreshUser();
      if (showTrash) await loadTrash();
      setToast({
        message: `Deleted "${split.name}"`,
        undo: async () => {
          await restoreAdminUserProgram(user.id, split.id);
          await loadSplits();
          if (wasActive) await refreshUser();
          if (showTrash) await loadTrash();
        },
      });
    });
  }

  function handleRestore(split: AdminTrashedSplitDto) {
    void withBusy(split.id, async () => {
      await restoreAdminUserProgram(user.id, split.id);
      await loadSplits();
      await loadTrash();
      setToast({ message: `Restored "${split.name}"` });
    });
  }

  function handleToggleTrash() {
    const next = !showTrash;
    setShowTrash(next);
    if (next && trash === null) void loadTrash();
  }

  const activeId = user.bodybuildingProgram?.id;

  return (
    <div className="rounded-[20px] p-4 flex flex-col gap-3" style={{ background: "var(--color-surface)" }}>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-sm font-semibold">
          <Barbell size={16} weight="bold" color="var(--neon)" /> Bodybuilding
        </div>
        <DropdownMenu
          trigger={<Plus size={16} weight="bold" color="#0a0a0a" />}
          triggerClassName="w-8 h-8 rounded-full flex items-center justify-center"
          triggerStyle={{ background: "var(--neon)" }}
          items={[
            {
              label: "New split",
              icon: <Barbell size={16} />,
              onSelect: () => navigate(`/routines/new?forUserId=${user.id}`, navState),
            },
            {
              label: "Copy from another user…",
              icon: <Copy size={16} />,
              onSelect: () => setShowCopyFrom(true),
            },
          ]}
        />
      </div>

      {error && (
        <p className="text-xs" style={{ color: "var(--color-danger, #ef4444)" }}>
          {error}
        </p>
      )}

      {splits === null ? (
        <p className="text-xs py-2" style={{ color: "var(--color-neutral-500)" }}>
          Loading splits…
        </p>
      ) : splits.length === 0 ? (
        <p className="text-xs py-2" style={{ color: "var(--color-neutral-500)" }}>
          No splits yet — tap + to create one or copy one from another user.
        </p>
      ) : (
        <div className="flex flex-col gap-1.5">
          {splits.map((split) => {
            const isActive = split.id === activeId;
            const busy = busyId === split.id;
            if (renamingId === split.id) {
              return (
                <div key={split.id} className="flex items-center gap-2 rounded-2xl p-2 pl-3" style={{ background: "var(--color-neutral-900)" }}>
                  <input
                    autoFocus
                    value={renameDraft}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && handleSaveRename(split)}
                    className="flex-1 bg-transparent outline-none text-sm font-semibold min-w-0"
                  />
                  <button onClick={() => handleSaveRename(split)} disabled={busy} className="shrink-0 w-8 h-8 rounded-full flex items-center justify-center" style={{ background: "var(--neon)" }}>
                    <Check size={14} weight="bold" color="#0a0a0a" />
                  </button>
                  <button onClick={() => setRenamingId(null)} disabled={busy} className="shrink-0 w-8 h-8 rounded-full flex items-center justify-center" style={{ background: "var(--color-neutral-800)" }}>
                    <X size={14} weight="bold" />
                  </button>
                </div>
              );
            }
            return (
              <div
                key={split.id}
                className="flex items-center gap-3 rounded-2xl p-3"
                style={{ background: "var(--color-neutral-900)", opacity: busy ? 0.5 : 1 }}
              >
                <span
                  className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
                  style={{
                    background: isActive ? "color-mix(in oklab, var(--neon) 20%, transparent)" : "var(--color-neutral-800)",
                    color: isActive ? "var(--neon)" : "var(--color-neutral-500)",
                  }}
                >
                  <Barbell size={16} weight="duotone" />
                </span>
                <button
                  onClick={() => navigate(`/routines/${split.id}/edit?forUserId=${user.id}`, navState)}
                  className="flex-1 flex flex-col gap-0.5 min-w-0 text-left"
                >
                  <span className="flex items-center gap-1.5 min-w-0">
                    <span className="text-sm font-semibold truncate">{split.name}</span>
                    {isActive && (
                      <span className="shrink-0 text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-full" style={{ background: "var(--neon)", color: "#0a0a0a" }}>
                        Active
                      </span>
                    )}
                  </span>
                  <span className="text-xs truncate" style={{ color: "var(--color-neutral-500)" }}>
                    {isActive ? "Active plan · " : ""}created {formatDateEU(split.createdAt)}
                    {split.blockWeeks != null ? ` · ${split.blockWeeks}-week block` : ""}
                  </span>
                </button>
                <DropdownMenu
                  items={[
                    isActive
                      ? { label: "Clear active", icon: <LinkBreak size={16} />, onSelect: handleClearActive }
                      : { label: "Set as active", icon: <Check size={16} />, onSelect: () => handleSetActive(split) },
                    ...(isActive
                      ? [{ label: "View progress", icon: <HeartStraight size={16} />, onSelect: () => navigate(`/workout/bodybuilding?forUserId=${user.id}`, navState) }]
                      : []),
                    { label: "Edit", icon: <PencilSimple size={16} />, onSelect: () => navigate(`/routines/${split.id}/edit?forUserId=${user.id}`, navState) },
                    { label: "Rename", icon: <PencilSimple size={16} />, onSelect: () => handleStartRename(split) },
                    { label: "Duplicate for this user", icon: <Copy size={16} />, onSelect: () => handleDuplicateForUser(split) },
                    { label: "Copy to another user…", icon: <Copy size={16} />, onSelect: () => setCopyToSource(split) },
                    { label: "Delete", icon: <Trash size={16} />, onSelect: () => handleDelete(split), danger: true },
                  ]}
                />
              </div>
            );
          })}
        </div>
      )}

      <button onClick={handleToggleTrash} className="flex items-center justify-center gap-1.5 h-9 rounded-xl text-xs font-semibold" style={{ color: "var(--color-neutral-500)" }}>
        {showTrash ? <CaretUp size={13} weight="bold" /> : <CaretDown size={13} weight="bold" />}
        Deleted{trash ? ` (${trash.length})` : ""}
      </button>

      {showTrash && (
        <div className="flex flex-col gap-1.5">
          {trash === null ? (
            <p className="text-xs py-2 text-center" style={{ color: "var(--color-neutral-500)" }}>
              Loading…
            </p>
          ) : trash.length === 0 ? (
            <p className="text-xs py-2 text-center" style={{ color: "var(--color-neutral-500)" }}>
              Nothing deleted.
            </p>
          ) : (
            trash.map((split) => (
              <div key={split.id} className="flex items-center gap-3 rounded-2xl p-3" style={{ background: "var(--color-neutral-950, #0a0a0a)", opacity: busyId === split.id ? 0.5 : 1 }}>
                <div className="flex-1 flex flex-col gap-0.5 min-w-0">
                  <span className="text-sm font-semibold truncate" style={{ color: "var(--color-neutral-400)" }}>
                    {split.name}
                  </span>
                  <span className="text-xs truncate" style={{ color: "var(--color-neutral-500)" }}>
                    Deleted {formatDateEU(split.deletedAt)}
                  </span>
                </div>
                <button
                  onClick={() => handleRestore(split)}
                  disabled={busyId === split.id}
                  className="shrink-0 flex items-center gap-1.5 h-9 px-3 rounded-xl text-xs font-semibold"
                  style={{ border: "1px solid var(--color-divider)" }}
                >
                  <ArrowCounterClockwise size={14} weight="bold" /> Restore
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {copyToSource && (
        <CopySplitToUserSheet
          sourceProgramId={copyToSource.id}
          sourceProgramName={copyToSource.name}
          excludeUserId={user.id}
          onClose={() => setCopyToSource(null)}
          onCopied={(target) => {
            setCopyToSource(null);
            setToast({ message: `Copied "${copyToSource.name}" to ${target.name || target.handle || target.email}` });
          }}
        />
      )}

      {showCopyFrom && (
        <CopySplitFromUserSheet
          targetUserId={user.id}
          targetUserName={forUserName}
          onClose={() => setShowCopyFrom(false)}
          onCopied={async (source: AdminUserDto) => {
            setShowCopyFrom(false);
            await Promise.all([loadSplits(), refreshUser()]);
            setToast({ message: `Copied ${source.bodybuildingProgram!.name} from ${source.name || source.handle || source.email}` });
          }}
        />
      )}

      {toast && (
        <Toast
          message={toast.message}
          onDone={() => setToast(null)}
          action={toast.undo ? { label: "Undo", onClick: () => void toast.undo!() } : undefined}
        />
      )}
    </div>
  );
}
