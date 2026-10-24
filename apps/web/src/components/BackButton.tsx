import { useNavigate } from "react-router-dom";
import { ArrowLeft } from "@phosphor-icons/react";

export function BackButton({
  onBeforeBack,
  variant = "default",
  to,
}: {
  // Lets a page intercept the back tap — e.g. to prompt "save before you go?"
  // for a half-finished edit — before the navigation actually happens.
  // Returning `false` cancels the navigation; omitting the prop (the common
  // case everywhere else) behaves exactly as before.
  onBeforeBack?: () => boolean | Promise<boolean>;
  // "plain" drops the filled circle + bottom margin for the one case
  // (ActiveSession's title row) where this sits inline next to other
  // buttons on a shared baseline — the default's `mb-3` (meant for a
  // standalone back button pushing page content down) throws off
  // cross-axis centering against siblings in a flex row, and the filled
  // circle reads as a heavier, bordered shape than it needs to there.
  variant?: "default" | "plain";
  // Overrides history-back with a fixed destination. Needed anywhere two
  // pages navigate() into each other (Power Split's Day/Sheet switcher) —
  // plain `navigate(-1)` would just bounce between them instead of leaving
  // the pair, since each switch pushes a new history entry.
  to?: string;
} = {}) {
  const navigate = useNavigate();
  const isPlain = variant === "plain";

  async function handleClick() {
    if (onBeforeBack && !(await onBeforeBack())) return;
    if (to) navigate(to);
    else navigate(-1);
  }

  return (
    <button
      onClick={handleClick}
      aria-label="Go back"
      className={`inline-flex items-center justify-center rounded-full ${isPlain ? "w-9 h-9 -ml-1.5" : "w-11 h-11 mb-3"}`}
      style={{ background: isPlain ? "transparent" : "var(--color-surface)", color: "var(--color-text)" }}
    >
      <ArrowLeft size={isPlain ? 18 : 20} />
    </button>
  );
}
