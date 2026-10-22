import { useEffect, useState } from "react";
import type { Program } from "@gym-tracker/shared";
import { getPrograms } from "../api";

export function AddToRoutineModal({
  onConfirm,
  onCreateNew,
  onCancel,
}: {
  onConfirm: (programIds: string[]) => void;
  // Lets the caller build a brand-new routine out of whatever's being
  // added instead of dead-ending at "no routines yet, go make one
  // yourself" — the caller owns how to turn its in-hand workout/plan into
  // a routine, this modal just collects the name.
  onCreateNew?: (name: string) => void;
  onCancel: () => void;
}) {
  const [programs, setPrograms] = useState<Program[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [newName, setNewName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    getPrograms()
      .then((all) => setPrograms(all.filter((p) => p.type === "custom")))
      .catch((e) => setError(e.message))
      .finally(() => setLoaded(true));
  }, []);

  function toggle(id: string) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  const noRoutinesYet = loaded && programs.length === 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 animate-gt-fade" style={{ background: "rgba(0,0,0,.6)" }}>
      <div className="rounded-[24px] p-4 max-w-sm w-full animate-gt-modal" style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-md)" }}>
        <p className="text-sm mb-3">{noRoutinesYet ? "You don't have a split yet:" : "Add this workout as a day to:"}</p>
        {error && (
          <p className="text-xs mb-2" style={{ color: "var(--danger)" }}>
            {error}
          </p>
        )}
        {noRoutinesYet && onCreateNew ? (
          <>
            <input
              autoFocus
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Split name"
              className="w-full h-11 px-3.5 rounded-xl text-sm outline-none mb-4"
              style={{ background: "var(--color-neutral-900)", color: "var(--color-text)" }}
            />
            <div className="flex justify-end gap-2">
              <button onClick={onCancel} className="h-10 px-4 rounded-full text-sm" style={{ border: "1px solid var(--color-divider)" }}>
                Cancel
              </button>
              <button onClick={() => onCreateNew(newName.trim() || "My Split")} className="btn-primary h-10 px-4 text-sm">
                Create split
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-col gap-1 max-h-56 overflow-y-auto mb-4">
              {programs.map((p) => (
                <label key={p.id} className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-sm cursor-pointer">
                  <input type="checkbox" checked={selected.includes(p.id)} onChange={() => toggle(p.id)} style={{ accentColor: "var(--color-accent)" }} />
                  <span>{p.name}</span>
                </label>
              ))}
              {!loaded && (
                <p className="text-sm px-2.5 py-2" style={{ color: "var(--color-neutral-500)" }}>
                  Loading…
                </p>
              )}
              {noRoutinesYet && (
                <p className="text-sm px-2.5 py-2" style={{ color: "var(--color-neutral-500)" }}>
                  No custom splits yet. Create one first.
                </p>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={onCancel} className="h-10 px-4 rounded-full text-sm" style={{ border: "1px solid var(--color-divider)" }}>
                Cancel
              </button>
              <button onClick={() => onConfirm(selected)} disabled={selected.length === 0} className="btn-primary h-10 px-4 text-sm">
                Add{selected.length > 0 ? ` (${selected.length})` : ""}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
