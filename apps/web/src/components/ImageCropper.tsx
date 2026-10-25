import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowCounterClockwise, ArrowLeft, Check, Minus, Plus } from "@phosphor-icons/react";

const MAX_ZOOM = 3;

// Full-screen pan/zoom/rotate crop tool — no external cropper library, just a
// transformed <img> inside a fixed-aspect viewport and canvas math to extract
// the visible region. Used wherever a user-picked photo should be trimmed to
// a sane frame before being stored (bodyweight progress photos, workout
// finish/live photos) instead of saving whatever rectangle the phone's
// camera/gallery happened to produce.
//
// Positioning is center-relative (not top-left-relative) specifically so
// rotation is just a visual spin layered on top of pan/zoom instead of
// needing its own coordinate math: `offset` is the image's pan delta from
// the viewport's center, and the exported canvas replays the exact same
// translate -> rotate -> scale chain the CSS transform uses on screen.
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
  const [rotation, setRotation] = useState(0); // 0 | 90 | 180 | 270
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const pinchRef = useRef<{ startDist: number; startZoom: number } | null>(null);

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

  // At 90/270 the image's visual bounding box is its natural dimensions
  // swapped — "cover" and clamping both need to reason about what's actually
  // on screen, not the image's own unrotated width/height.
  const swapped = rotation === 90 || rotation === 270;
  const effW = imgSize ? (swapped ? imgSize.h : imgSize.w) : 0;
  const effH = imgSize ? (swapped ? imgSize.w : imgSize.h) : 0;

  const baseScale = imgSize && containerSize.w ? Math.max(containerSize.w / effW, containerSize.h / effH) : 1;
  const totalScale = baseScale * zoom;
  const dispW = imgSize ? imgSize.w * totalScale : 0;
  const dispH = imgSize ? imgSize.h * totalScale : 0;
  const effDispW = swapped ? dispH : dispW;
  const effDispH = swapped ? dispW : dispH;

  // `offset` is the image's center pan delta from the viewport's center —
  // clamped so the rotated bounding box can never pan past covering the
  // viewport (a gap at the edge).
  function clamp(x: number, y: number) {
    const maxX = Math.max(0, (effDispW - containerSize.w) / 2);
    const maxY = Math.max(0, (effDispH - containerSize.h) / 2);
    return { x: Math.min(maxX, Math.max(-maxX, x)), y: Math.min(maxY, Math.max(-maxY, y)) };
  }

  function handleImgLoad() {
    const img = imgRef.current;
    if (!img) return;
    setImgSize({ w: img.naturalWidth, h: img.naturalHeight });
  }

  // Recenters whenever the image/container/rotation first become known or
  // change shape — re-running this on every zoom/pan tick would fight the
  // user's own panning, so it's scoped to just those three.
  useEffect(() => {
    if (!imgSize || !containerSize.w) return;
    setOffset({ x: 0, y: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imgSize, containerSize.w, containerSize.h, rotation]);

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

  function touchDist(touches: React.TouchList) {
    const [a, b] = [touches[0], touches[1]];
    return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  }

  function handleTouchStart(e: React.TouchEvent) {
    if (e.touches.length === 2) {
      pinchRef.current = { startDist: touchDist(e.touches), startZoom: zoom };
    }
  }

  function handleTouchMove(e: React.TouchEvent) {
    if (e.touches.length === 2 && pinchRef.current) {
      e.preventDefault();
      const ratio = touchDist(e.touches) / pinchRef.current.startDist;
      changeZoom(pinchRef.current.startZoom * ratio);
    }
  }

  function handleTouchEnd(e: React.TouchEvent) {
    if (e.touches.length < 2) pinchRef.current = null;
  }

  function changeZoom(next: number) {
    const clamped = Math.max(1, Math.min(MAX_ZOOM, next));
    setZoom(clamped);
    const newScale = baseScale * clamped;
    const newDispW = imgSize ? imgSize.w * newScale : 0;
    const newDispH = imgSize ? imgSize.h * newScale : 0;
    const newEffDispW = swapped ? newDispH : newDispW;
    const newEffDispH = swapped ? newDispW : newDispH;
    const maxX = Math.max(0, (newEffDispW - containerSize.w) / 2);
    const maxY = Math.max(0, (newEffDispH - containerSize.h) / 2);
    setOffset((prev) => ({ x: Math.min(maxX, Math.max(-maxX, prev.x)), y: Math.min(maxY, Math.max(-maxY, prev.y)) }));
  }

  function handleRotate() {
    setRotation((r) => (r + 90) % 360);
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
    // Replays the exact same translate -> rotate -> scale chain the on-screen
    // CSS transform uses, just scaled from container px up to export px.
    const k = targetW / containerSize.w;
    ctx.translate(targetW / 2, targetH / 2);
    ctx.translate(offset.x * k, offset.y * k);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.scale(totalScale * k, totalScale * k);
    ctx.drawImage(imgRef.current, -imgSize.w / 2, -imgSize.h / 2);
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
        <button
          onClick={handleRotate}
          aria-label="Rotate 90 degrees"
          className="ml-auto w-11 h-11 rounded-full flex items-center justify-center shrink-0"
          style={{ background: "var(--color-surface)" }}
        >
          <ArrowCounterClockwise size={18} />
        </button>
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
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
        >
          {/* eslint-disable-next-line jsx-a11y/alt-text */}
          <img
            ref={imgRef}
            src={src}
            onLoad={handleImgLoad}
            draggable={false}
            className="absolute pointer-events-none"
            style={{
              left: "50%",
              top: "50%",
              width: dispW || undefined,
              height: dispH || undefined,
              maxWidth: "none",
              transform: `translate(-50%, -50%) translate(${offset.x}px, ${offset.y}px) rotate(${rotation}deg)`,
            }}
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
