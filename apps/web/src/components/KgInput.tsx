import { CSSProperties, useState } from "react";
import { Toast } from "./Toast";
import { isInvalidNumberKey } from "../lib/inputLimits";

// A plain <input type="number" value={n}> gets stuck on 0: once the state
// hits 0, React renders the DOM value back to "0" (not empty) on every
// keystroke, so backspacing it away just re-appears before you can type a
// replacement digit. Tracking the raw text you're actively typing
// separately from the committed numeric value fixes that — "" is a valid
// in-progress state distinct from 0.
export function KgInput({
  value,
  onChange,
  max,
  min = 0,
  step = 0.5,
  placeholder = "0",
  className,
  style,
}: {
  value: number;
  onChange: (v: number) => void;
  max?: number;
  min?: number;
  step?: number;
  placeholder?: string;
  className?: string;
  style?: CSSProperties;
}) {
  const [raw, setRaw] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const display = raw ?? (value ? String(value) : "");

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    const text = e.target.value;
    if (text === "") {
      setRaw("");
      onChange(0);
      return;
    }
    const n = Number(text);
    if (!Number.isFinite(n)) return;
    if (max != null && n > max) {
      // Bounce it back to blank rather than silently clamping — a
      // fat-fingered extra digit (e.g. 700 instead of 70) is far more
      // likely than a genuine value past `max`, so force a re-type
      // instead of guessing what they meant.
      setWarning(`That's too heavy (max ${max}kg) — try again.`);
      setRaw("");
      onChange(0);
      return;
    }
    setRaw(text);
    onChange(Math.max(min, n));
  }

  return (
    <>
      <input
        type="number"
        inputMode="decimal"
        step={step}
        min={min}
        max={max}
        value={display}
        onChange={handleChange}
        onKeyDown={(e) => {
          if (isInvalidNumberKey(e)) e.preventDefault();
        }}
        onBlur={() => setRaw(null)}
        placeholder={placeholder}
        className={className}
        style={style}
      />
      {warning && <Toast message={warning} tone="warning" onDone={() => setWarning(null)} />}
    </>
  );
}
