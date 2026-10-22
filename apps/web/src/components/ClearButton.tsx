import type { CSSProperties } from "react";
import { X } from "@phosphor-icons/react";

// A small circular "x" that sits inside a text input to instantly clear it —
// shared by every search box in the app instead of each one rolling its own.
// Callers position it (it's `absolute`) since each input's own padding/icon
// layout differs; they only need to pass `onClear` and a `right` offset.
export function ClearButton({ onClear, style }: { onClear: () => void; style?: CSSProperties }) {
  return (
    <button
      type="button"
      onClick={onClear}
      aria-label="Clear"
      className="absolute flex items-center justify-center rounded-full shrink-0"
      style={{
        width: 20,
        height: 20,
        top: "50%",
        transform: "translateY(-50%)",
        background: "var(--color-neutral-800)",
        color: "var(--color-neutral-400)",
        ...style,
      }}
    >
      <X size={11} weight="bold" />
    </button>
  );
}
