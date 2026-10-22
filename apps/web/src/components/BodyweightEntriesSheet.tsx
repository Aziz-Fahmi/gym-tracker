import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ArrowsClockwise, Camera, Crop, PencilSimple, Scales, Trash } from "@phosphor-icons/react";
import { DropdownMenu } from "./DropdownMenu";

interface Point {
  id: string;
  date: string;
  weight: number;
  imageUrl: string | null;
}

function formatShortDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

// Full-screen entries list — matches the Compare view's pattern (its own
// window, not an inline expanding panel inside the Bodyweight card) so
// editing history doesn't fight the card for space. Every row's actions
// (edit weight, crop/add/remove photo, delete) live behind one consistent
// three-dot menu instead of a scattered row of tiny icon buttons.
export function BodyweightEntriesSheet({
  points,
  unit,
  onEditWeight,
  onCropPhoto,
  onPickPhoto,
  onRemovePhoto,
  onDelete,
  onClose,
}: {
  points: Point[];
  unit: string;
  onEditWeight: (id: string) => void;
  onCropPhoto: (id: string, url: string) => void;
  onPickPhoto: (id: string, file: File) => void;
  onRemovePhoto: (id: string) => void;
  onDelete: (point: Point) => void;
  onClose: () => void;
}) {
  const fileInputs = useRef<Record<string, HTMLInputElement | null>>({});

  // Same reasoning as ProgressPhotoCompare/ImageCropper's full-screen
  // overlays — without this, the page behind can still scroll along with (or
  // instead of) this sheet on mobile.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const sorted = points.slice().reverse();

  return createPortal(
    // Outer layer is an always-opaque, unanimated backdrop; the inner content
    // is what slides/fades in. Animating opacity on the same element that
    // also carries the opaque background briefly shows the page underneath.
    // Portaled to <body> — opened from inside the Bodyweight card's
    // Collapsible, whose `overflow: hidden` grid-rows wrapper can clip/
    // misplace `position: fixed` descendants on some mobile browsers.
    <div className="fixed inset-0 z-50" style={{ background: "var(--color-bg)" }}>
      <div className="h-full flex flex-col gap-4 p-4 overflow-y-auto animate-gt-page" style={{ color: "var(--color-text)" }}>
      <div className="flex items-center gap-3 shrink-0">
        <button onClick={onClose} aria-label="Close" className="w-11 h-11 rounded-full flex items-center justify-center shrink-0" style={{ background: "var(--color-surface)" }}>
          <ArrowLeft size={18} />
        </button>
        <div className="text-[22px] font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          Bodyweight entries
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        {sorted.map((p) => {
          const items = [
            { label: "Edit weight", icon: <PencilSimple size={16} />, onSelect: () => onEditWeight(p.id) },
            p.imageUrl
              ? { label: "Crop photo", icon: <Crop size={16} />, onSelect: () => onCropPhoto(p.id, p.imageUrl as string) }
              : { label: "Add photo", icon: <Camera size={16} />, onSelect: () => fileInputs.current[p.id]?.click() },
            ...(p.imageUrl
              ? [
                  { label: "Replace photo", icon: <ArrowsClockwise size={16} />, onSelect: () => fileInputs.current[p.id]?.click() },
                  { label: "Remove photo", icon: <Trash size={16} />, onSelect: () => onRemovePhoto(p.id), danger: true },
                ]
              : []),
            { label: "Delete entry", icon: <Trash size={16} />, onSelect: () => onDelete(p), danger: true },
          ];
          return (
            <div key={p.id} className="flex items-center justify-between rounded-2xl px-3 py-2.5" style={{ background: "var(--color-surface)" }}>
              <div className="flex items-center gap-2.5 min-w-0">
                {p.imageUrl ? (
                  <img src={p.imageUrl} alt="" className="w-9 h-9 rounded-lg object-cover shrink-0" />
                ) : (
                  <span className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0" style={{ background: "var(--color-neutral-900)" }}>
                    <Scales size={16} color="var(--color-neutral-500)" />
                  </span>
                )}
                <span className="text-sm" style={{ color: "var(--color-neutral-400)" }}>
                  {formatShortDate(p.date)}
                </span>
                <input
                  ref={(el) => (fileInputs.current[p.id] = el)}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) onPickPhoto(p.id, file);
                    e.target.value = "";
                  }}
                />
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className="text-sm font-semibold tabular-nums">
                  {p.weight} {unit}
                </span>
                <DropdownMenu items={items} />
              </div>
            </div>
          );
        })}
        {sorted.length === 0 && (
          <p className="text-sm py-4 text-center" style={{ color: "var(--color-neutral-500)" }}>
            No entries yet.
          </p>
        )}
      </div>
      </div>
    </div>,
    document.body
  );
}
