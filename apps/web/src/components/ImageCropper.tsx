import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Check, Minus, Plus } from "@phosphor-icons/react";

const MAX_ZOOM = 3;

// Full-screen pan/zoom crop tool — no external cropper library, just a
// transformed <img> inside a fixed-aspect viewport and canvas math to extract
// the visible region. Used wherever a user-picked photo should be trimmed to
// a sane frame before being stored (bodyweight progress photos, workout
// finish photos) instead of saving whatever rectangle the phone's camera/
// gallery happened to produce.
export function ImageCropper({
  src,
  aspect = 1,
  onDone,
  onCancel,
}: {
  src: string;
  aspect?: number;
  onDone: (dataUrl: string) => void;
  onCancel: () => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [containerSize, setContainerSize] = useState({ w: 0, h: 0 });
  const [imgSize, setImgSize] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setContainerSize({ w: rect.width, h: rect.height });
  }, []);

  // Without this, the page behind this full-screen overlay can still scroll
  // underneath it on mobile — same fix as the other full-screen pickers.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const baseScale = imgSize && containerSize.w ? Math.max(containerSize.w / imgSize.w, containerSize.h / imgSize.h) : 1;
  const totalScale = baseScale * zoom;
  const dispW = imgSize ? imgSize.w * totalScale : 0;
  const dispH = imgSize ? imgSize.h * totalScale : 0;

  function clamp(x: number, y: number) {
    const minX = Math.min(0, containerSize.w - dispW);
    const minY = Math.min(0, containerSize.h - dispH);
    return { x: Math.min(0, Math.max(minX, x)), y: Math.min(0, Math.max(minY, y)) };
  }

  function handleImgLoad() {
    const img = imgRef.current;
    if (!img) return;
    setImgSize({ w: img.naturalWidth, h: img.naturalHeight });
  }

  // Center the image the first time its natural size (and the container's
  // measured size) are both known — re-running this after every zoom tick
  // would fight the user's own panning, so it only depends on those two.
  useEffect(() => {
    if (!imgSize || !containerSize.w) return;
    const scale = Math.max(containerSize.w / imgSize.w, containerSize.h / imgSize.h);
    setOffset(clamp((containerSize.w - imgSize.w * scale) / 2, (containerSize.h - imgSize.h * scale) / 2));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imgSize, containerSize.w, containerSize.h]);

  function handlePointerDown(e: React.PointerEvent) {
    dragRef.current = { startX: e.clientX, startY: e.clientY, origX: offset.x, origY: offset.y };
  }

  function handlePointerMove(e: React.PointerEvent) {
    const d = dragRef.current;
    if (!d) return;
    setOffset(clamp(d.origX + (e.clientX - d.startX), d.origY + (e.clientY - d.startY)));
  }

  function handlePointerUp() {
    dragRef.current = null;
  }

  function changeZoom(next: number) {
    const clamped = Math.max(1, Math.min(MAX_ZOOM, next));
    setZoom(clamped);
    const newDispW = imgSize ? imgSize.w * baseScale * clamped : 0;
    const newDispH = imgSize ? imgSize.h * baseScale * clamped : 0;
    setOffset((prev) => ({
      x: Math.min(0, Math.max(Math.min(0, containerSize.w - newDispW), prev.x)),
      y: Math.min(0, Math.max(Math.min(0, containerSize.h - newDispH), prev.y)),
    }));
  }

  function handleDone() {
    if (!imgRef.current || !imgSize) return;
    const targetW = 900;
    const targetH = Math.round(targetW / aspect);
    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const sourceX = -offset.x / totalScale;
    const sourceY = -offset.y / totalScale;
    const sourceW = containerSize.w / totalScale;
    const sourceH = containerSize.h / totalScale;
    ctx.drawImage(imgRef.current, sourceX, sourceY, sourceW, sourceH, 0, 0, targetW, targetH);
    onDone(canvas.toDataURL("image/jpeg", 0.9));
  }

  return createPortal(
    // Outer layer is an always-opaque, unanimated backdrop; the inner content
    // is what slides/fades in. Animating opacity on the same element that
    // also carries the opaque background briefly shows the page underneath.
    // Portaled to <body> — opened from inside Collapsible sections whose
    // `overflow: hidden` wrapper can clip/misplace `position: fixed`
    // descendants on some mobile browsers.
    <div className="fixed inset-0 z-50" style={{ background: "var(--color-bg)" }}>
      <div className="h-full flex flex-col gap-4 p-4 animate-gt-page" style={{ color: "var(--color-text)" }}>
      <div className="flex items-center gap-3">
        <button onClick={onCancel} aria-label="Cancel" className="w-11 h-11 rounded-full flex items-center justify-center shrink-0" style={{ background: "var(--color-surface)" }}>
          <ArrowLeft size={18} />
        </button>
        <div className="text-[22px] font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          Crop photo
        </div>
      </div>

      <div className="flex-1 flex items-center justify-center min-h-0">
        <div
          ref={containerRef}
          className="relative overflow-hidden rounded-[18px] touch-none select-none w-full"
          style={{ maxWidth: 420, aspectRatio: String(aspect), background: "var(--color-neutral-900)", cursor: "grab" }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
        >
          {/* eslint-disable-next-line jsx-a11y/alt-text */}
          <img
            ref={imgRef}
            src={src}
            onLoad={handleImgLoad}
            draggable={false}
            className="absolute pointer-events-none"
            style={{ left: offset.x, top: offset.y, width: dispW || undefined, height: dispH || undefined, maxWidth: "none" }}
          />
        </div>
      </div>

      <div className="flex items-center justify-center gap-3">
        <button
          onClick={() => changeZoom(zoom - 0.25)}
          aria-label="Zoom out"
          className="w-10 h-10 rounded-full flex items-center justify-center"
          style={{ background: "var(--color-surface)" }}
        >
          <Minus size={14} />
        </button>
        <input
          type="range"
          min={1}
          max={MAX_ZOOM}
          step={0.01}
          value={zoom}
          onChange={(e) => changeZoom(Number(e.target.value))}
          className="flex-1 max-w-[220px]"
          style={{ accentColor: "var(--color-accent)" }}
        />
        <button
          onClick={() => changeZoom(zoom + 0.25)}
          aria-label="Zoom in"
          className="w-10 h-10 rounded-full flex items-center justify-center"
          style={{ background: "var(--color-surface)" }}
        >
          <Plus size={14} />
        </button>
      </div>

      <button onClick={handleDone} className="btn-primary h-[52px] text-[15px] flex items-center justify-center gap-2">
        <Check size={18} weight="bold" /> Use photo
      </button>
      </div>
    </div>,
    document.body
  );
}
