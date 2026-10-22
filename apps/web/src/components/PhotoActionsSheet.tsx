import { Crop, Eye, Image, Trash } from "@phosphor-icons/react";

// The 3-dot "Photo options" sheet next to a saved workout/progress photo —
// view full-screen, replace, crop, or remove. Mirrors DropdownMenu's sheet
// styling for consistency. Each action is optional so callers can omit ones
// that don't apply (e.g. no crop for a video).
export function PhotoActionsSheet({
  onView,
  onChange,
  onCrop,
  onRemove,
  onClose,
}: {
  onView?: () => void;
  onChange?: () => void;
  onCrop?: () => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  function run(action: () => void) {
    onClose();
    action();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end animate-gt-fade" style={{ background: "rgba(0,0,0,.6)" }} onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg mx-auto flex flex-col gap-0.5 p-2 pb-4 animate-gt-sheet"
        style={{ background: "var(--color-surface)", borderRadius: "24px 24px 0 0" }}
      >
        <div className="w-9 h-1 rounded-full mx-auto mb-1.5" style={{ background: "var(--color-neutral-700)" }} />
        {onView && (
          <button onClick={() => run(onView)} className="flex items-center gap-2.5 text-left px-3.5 py-3 rounded-2xl text-[15px]" style={{ color: "var(--color-text)" }}>
            <Eye size={18} /> View photo
          </button>
        )}
        {onChange && (
          <button onClick={() => run(onChange)} className="flex items-center gap-2.5 text-left px-3.5 py-3 rounded-2xl text-[15px]" style={{ color: "var(--color-text)" }}>
            <Image size={18} /> Change photo
          </button>
        )}
        {onCrop && (
          <button onClick={() => run(onCrop)} className="flex items-center gap-2.5 text-left px-3.5 py-3 rounded-2xl text-[15px]" style={{ color: "var(--color-text)" }}>
            <Crop size={18} /> Crop photo
          </button>
        )}
        <button onClick={() => run(onRemove)} className="flex items-center gap-2.5 text-left px-3.5 py-3 rounded-2xl text-[15px]" style={{ color: "var(--danger)" }}>
          <Trash size={18} /> Remove photo
        </button>
      </div>
    </div>
  );
}
