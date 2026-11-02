import { useRef, useState } from "react";
import { Trash } from "@phosphor-icons/react";

const REVEAL_WIDTH = 76;
// Live-workout set rows (SetRow) want the revealed delete control to read as
// a single square button sized to match the row's own "mark done" button
// (44px, rounded-2xl) instead of a tall rectangle spanning the full row
// height — a smaller reveal + a centered square button instead of one that
// stretches to fill it.
const COMPACT_REVEAL_WIDTH = 64;
// Below this much horizontal movement, a touch/click is treated as a tap
// (fires onClick) rather than a swipe — lets tap-to-edit and swipe-to-delete
// share the same row without fighting each other.
const DRAG_THRESHOLD = 6;

// Wraps one row with iOS-style swipe-left-to-reveal-delete. Deliberately
// pointer-events based (not a gesture library) to stay dependency-free, same
// convention as the rest of this app's interactive components.
export function SwipeToDelete({
  onDelete,
  onClick,
  rounded = true,
  compact = false,
  children,
}: {
  onDelete: () => void;
  onClick?: () => void;
  // Each row gets its own rounded corners by default (the right look for a
  // set of visually separate, gapped pills). Pass false for rows inside a
  // single continuous bordered list (e.g. PRTable) — there, rounding each
  // row made every divider between rows look like a seam between two
  // separate rounded cards, instead of the one rounded card it's meant to
  // read as; only the list's own outer corners should be visibly rounded.
  rounded?: boolean;
  // SetRow's live-workout rows only — see COMPACT_REVEAL_WIDTH above.
  compact?: boolean;
  children: React.ReactNode;
}) {
  const revealWidth = compact ? COMPACT_REVEAL_WIDTH : REVEAL_WIDTH;
  const [offset, setOffset] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const startXRef = useRef(0);
  const startOffsetRef = useRef(0);
  const movedRef = useRef(false);

  function handlePointerDown(e: React.PointerEvent) {
    startXRef.current = e.clientX;
    startOffsetRef.current = offset;
    movedRef.current = false;
    setIsDragging(true);
  }

  function handlePointerMove(e: React.PointerEvent) {
    if (!isDragging) return;
    const delta = e.clientX - startXRef.current;
    if (Math.abs(delta) > DRAG_THRESHOLD) movedRef.current = true;
    setOffset(Math.min(0, Math.max(-revealWidth, startOffsetRef.current + delta)));
  }

  function handlePointerUp() {
    if (!isDragging) return;
    setIsDragging(false);
    if (movedRef.current) {
      setOffset((o) => (o < -revealWidth / 2 ? -revealWidth : 0));
      return;
    }
    // A plain tap: if the delete button was already revealed, close it
    // instead of treating the tap as "edit this row".
    if (offset < 0) {
      setOffset(0);
    } else {
      onClick?.();
    }
  }

  return (
    <div className={`relative overflow-hidden ${rounded ? "rounded-2xl" : ""}`}>
      <div className={`absolute inset-y-0 right-0 flex items-center ${compact ? "justify-center" : ""}`} style={{ width: revealWidth }}>
        {compact ? (
          <button
            onClick={() => {
              onDelete();
              setOffset(0);
            }}
            aria-label="Delete set"
            className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0"
            style={{ background: "var(--danger)" }}
          >
            <Trash size={18} weight="bold" color="#fff" />
          </button>
        ) : (
          <button
            onClick={() => {
              onDelete();
              setOffset(0);
            }}
            className="flex-1 h-full text-xs font-medium text-white"
            style={{ background: "var(--danger)" }}
          >
            Delete
          </button>
        )}
      </div>
      <div
        data-swipe-exempt
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        style={{
          transform: `translateX(${offset}px)`,
          transition: isDragging ? "none" : "transform 0.2s ease",
          touchAction: "pan-y",
          background: "var(--color-surface)",
        }}
        className="relative cursor-pointer"
      >
        {children}
      </div>
    </div>
  );
}
