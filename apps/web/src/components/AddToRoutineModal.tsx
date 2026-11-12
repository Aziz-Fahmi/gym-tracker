import { useEffect, useState } from "react";
import type { Program } from "@gym-tracker/shared";
import { Barbell, Stack } from "@phosphor-icons/react";
import { getPrograms } from "../api";
import { NAME_MAX_LENGTH, useCharLimitWarning } from "../lib/inputLimits";
import { InlineFieldWarning } from "./Toast";

export function AddToRoutineModal({
  onConfirm,
  onCreateNew,
  onCancel,
  defaultWorkoutName,
}: {
  onConfirm: (programIds: string[]) => void;
  // Lets the caller build a brand-new routine out of whatever's being
  // added instead of dead-ending at "no routines yet, go make one
  // yourself" — the caller owns how to turn its in-hand workout/plan into
  // a routine, this modal just collects the split name and the name of
  // this first day/workout within it.
  onCreateNew?: (name: string, dayLabel: string) => void;
  onCancel: () => void;
  // Prefilled into the "workout name" field so the user only has to type
  // something new if they want to rename it.
  defaultWorkoutName?: string;
}) {
  const [programs, setPrograms] = useState<Program[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [newName, setNewName] = useState("");
  const [newDayLabel, setNewDayLabel] = useState(defaultWorkoutName ?? "");
  const newNameWarning = useCharLimitWarning(newName, NAME_MAX_LENGTH);
  const newDayLabelWarning = useCharLimitWarning(newDayLabel, NAME_MAX_LENGTH);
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
            <div className="flex flex-col gap-2 mb-4">
              <div className="relative flex items-center gap-2.5 h-11 px-3.5 rounded-xl" style={{ background: "var(--color-neutral-900)" }}>
                <Stack size={16} weight="bold" color="var(--color-accent)" />
                <input
                  autoFocus
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  onKeyDown={newNameWarning.onKeyDown}
                  maxLength={NAME_MAX_LENGTH}
                  placeholder="Split name"
                  className="flex-1 h-full bg-transparent outline-none text-sm"
                  style={{ color: "var(--color-text)" }}
                />
                {newNameWarning.warning && <InlineFieldWarning message={`${NAME_MAX_LENGTH} character limit`} onDone={newNameWarning.dismiss} />}
              </div>
              <div className="relative flex items-center gap-2.5 h-11 px-3.5 rounded-xl" style={{ background: "var(--color-neutral-900)" }}>
                <Barbell size={16} weight="bold" color="var(--color-accent)" />
                <input
                  value={newDayLabel}
                  onChange={(e) => setNewDayLabel(e.target.value)}
                  onKeyDown={newDayLabelWarning.onKeyDown}
                  maxLength={NAME_MAX_LENGTH}
                  placeholder="Workout name"
                  className="flex-1 h-full bg-transparent outline-none text-sm"
                  style={{ color: "var(--color-text)" }}
                />
                {newDayLabelWarning.warning && <InlineFieldWarning message={`${NAME_MAX_LENGTH} character limit`} onDone={newDayLabelWarning.dismiss} />}
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={onCancel} className="h-10 px-4 rounded-full text-sm" style={{ border: "1px solid var(--color-divider)" }}>
                Cancel
              </button>
              <button
                onClick={() => onCreateNew(newName.trim() || "My Split", newDayLabel.trim() || "Day 1")}
                className="btn-primary h-10 px-4 text-sm"
              >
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
