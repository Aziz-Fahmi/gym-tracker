import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { MEASUREMENT_FIELDS } from "../lib/measurements";
import { LengthUnit, toDisplayLength, toStoredLength } from "../lib/units";
import { isAtCharLimit, isInvalidNumberKey, NUMBER_MAX_LENGTH } from "../lib/inputLimits";
import { InlineFieldWarning } from "./Toast";

// Same bottom-sheet shell as EquipmentFilterSheet — portaled to <body> for
// the same reason (a page root's entrance-animation transform otherwise
// becomes this sheet's `position: fixed` containing block).
export function MeasurementsSheet({
  unit,
  initialValues,
  onSave,
  onClose,
}: {
  unit: LengthUnit;
  // Latest logged value per field key, in canonical cm — prefilled so
  // logging a new entry is "adjust what changed", not "retype everything".
  initialValues: Record<string, number>;
  onSave: (values: Record<string, number>) => Promise<void>;
  onClose: () => void;
}) {
  const [values, setValues] = useState<Record<string, string>>(() => {
    const out: Record<string, string> = {};
    for (const f of MEASUREMENT_FIELDS) {
      const cm = initialValues[f.key];
      if (cm != null) out[f.key] = String(toDisplayLength(cm, unit));
    }
    return out;
  });
  const [saving, setSaving] = useState(false);
  const [warningKey, setWarningKey] = useState<string | null>(null);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  async function handleSave() {
    const parsed: Record<string, number> = {};
    for (const f of MEASUREMENT_FIELDS) {
      const raw = values[f.key];
      if (!raw || !raw.trim()) continue;
      const n = Number(raw);
      if (!Number.isFinite(n) || n <= 0) continue;
      parsed[f.key] = toStoredLength(n, unit);
    }
    if (Object.keys(parsed).length === 0) return;
    setSaving(true);
    try {
      await onSave(parsed);
    } finally {
      setSaving(false);
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end animate-gt-fade" style={{ background: "rgba(0,0,0,.6)" }} onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg mx-auto flex flex-col gap-3 p-4 pb-4 animate-gt-sheet max-h-[85vh] overflow-y-auto"
        style={{ background: "var(--color-surface)", borderRadius: "24px 24px 0 0" }}
      >
        <div className="w-9 h-1 rounded-full mx-auto shrink-0" style={{ background: "var(--color-neutral-700)" }} />
        <div className="text-base font-semibold text-center">Log measurements</div>
        <p className="text-xs text-center -mt-1" style={{ color: "var(--color-neutral-500)" }}>
          Leave a field blank to skip it, logged today, in {unit}.
        </p>

        <div className="flex flex-col gap-2">
          {MEASUREMENT_FIELDS.map((f) => (
            <div key={f.key} className="relative flex items-center gap-3">
              <span className="flex-1 text-sm">{f.label}</span>
              <input
                type="number"
                inputMode="decimal"
                value={values[f.key] ?? ""}
                onChange={(e) => {
                  if (e.target.value.length > NUMBER_MAX_LENGTH) return;
                  setValues((v) => ({ ...v, [f.key]: e.target.value }));
                }}
                onKeyDown={(e) => {
                  if (isInvalidNumberKey(e) || isAtCharLimit((values[f.key] ?? "").length, NUMBER_MAX_LENGTH, e)) setWarningKey(f.key);
                }}
                placeholder="-"
                className="w-24 h-10 px-3 rounded-xl text-sm text-right outline-none"
                style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-neutral-900)", color: "var(--color-text)" }}
              />
              <span className="text-xs w-10" style={{ color: "var(--color-neutral-500)" }}>
                {unit}
              </span>
              {warningKey === f.key && <InlineFieldWarning message="Numbers only" onDone={() => setWarningKey(null)} />}
            </div>
          ))}
        </div>

        <div className="flex gap-2 mt-1">
          <button onClick={onClose} className="flex-1 h-11 rounded-full text-sm" style={{ border: "1px solid var(--color-divider)" }}>
            Cancel
          </button>
          <button onClick={handleSave} disabled={saving} className="btn-primary flex-[1.4] h-11 text-sm">
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
