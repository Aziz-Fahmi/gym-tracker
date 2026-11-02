import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowCounterClockwise, ArrowLeft, Check } from "@phosphor-icons/react";

const MIN_BOX = 60;
// A modern phone camera photo decodes at 12-48MP — handing that straight to
// an <img> (then rotating/compositing it as the user drags) is what actually
// caused the couple-second freeze right as this screen opened, on every
// photo, not just big ones (an earlier attempt at this fix targeted the
// box-shadow mask instead, which turned out not to be the real cost).
// createImageBitmap's resize options let the browser decode scaled-down
// directly from the source container (dimensions are cheap to read from a
// JPEG/PNG header) instead of fully decoding at native resolution first —
// the standard fix for "picking a photo is laggy" on mobile. Lowered from
// 1600 to 1000 (2026-10-30, still laggy on very high-res photos at 1600) —
// still comfortably above the 900px final export for a full-frame crop;
// only a crop tightened down to a small sub-region of the photo loses a
// little sharpness, an acceptable trade for a cropper that opens instantly.
const WORKING_MAX_DIM = 1000;

type Corner = "nw" | "ne" | "sw" | "se";
type Drag = { kind: "move"; startX: number; startY: number; startLeft: number; startTop: number } | { kind: "resize"; corner: Corner; anchorX: number; anchorY: number };

// Social-media-style crop tool: the photo sits still at its full size
// ("contain"-fit in the frame), and a square selection box with draggable
// corner handles sits on top — drag a corner to resize the box, drag inside
// it to move it. Replaces the earlier pinch/zoom-the-photo interaction (the
// photo panned inside a fixed frame) per explicit feedback that it didn't
// read as familiar — this is the Google Photos / Instagram-crop mental
// model instead: the selection moves, not the photo.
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
  const [rotation, setRotation] = useState(0); // 0 | 90 | 180 | 270
  const [box, setBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const [workingSrc, setWorkingSrc] = useState<string | null>(null);
  const dragRef = useRef<Drag | null>(null);

  useEffect(() => {
    let cancelled = false;
    let createdUrl: string | null = null;
    setWorkingSrc(null);
    (async () => {
      try {
        const blob = await (await fetch(src)).blob();
        const bitmap = await createImageBitmap(blob, { resizeWidth: WORKING_MAX_DIM, resizeQuality: "medium" });
        if (cancelled) return;
        const canvas = document.createElement("canvas");
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext("2d");
        bitmap.close();
        if (!ctx) {
          setWorkingSrc(src);
          return;
        }
        ctx.drawImage(bitmap, 0, 0);
        // `toBlob` + an object URL instead of `toDataURL` — base64-encoding a
        // megapixel canvas (then having the browser re-decode that base64
        // string back into an image for the <img> tag) is itself a slow,
        // synchronous, main-thread-blocking step on mobile, on top of the
        // decode/resize above. A blob URL skips both the encode-to-text and
        // the redundant redecode.
        canvas.toBlob(
          (b) => {
            if (cancelled || !b) {
              if (!cancelled) setWorkingSrc(src);
              return;
            }
            createdUrl = URL.createObjectURL(b);
            setWorkingSrc(createdUrl);
          },
          "image/jpeg",
          0.92
        );
      } catch {
        // createImageBitmap/fetch unsupported or failed — fall back to the
        // original source rather than leaving the cropper stuck loading.
        if (!cancelled) setWorkingSrc(src);
      }
    })();
    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [src]);

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setContainerSize({ w: rect.width, h: rect.height });
  }, []);

  useLayoutEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // At 90/270 the image's visual bounding box is its natural dimensions
  // swapped — every layout/clamp calc below needs to reason about what's
  // actually on screen, not the image's own unrotated width/height.
  const swapped = rotation === 90 || rotation === 270;
  const effW = imgSize ? (swapped ? imgSize.h : imgSize.w) : 0;
  const effH = imgSize ? (swapped ? imgSize.w : imgSize.h) : 0;
  // "contain" (not "cover") — the whole photo stays visible; the crop box is
  // what gets sized/moved, never the photo itself.
  const scaleContain = imgSize && containerSize.w ? Math.min(containerSize.w / effW, containerSize.h / effH) : 1;
  // Effective (post-rotation) bounding box — what centering and the crop
  // box's clamp bounds are measured against.
  const dispW = effW * scaleContain;
  const dispH = effH * scaleContain;
  const imgLeft = (containerSize.w - dispW) / 2;
  const imgTop = (containerSize.h - dispH) / 2;
  // The <img> tag itself isn't swapped — it's rotated via CSS transform on
  // top of its own unrotated box, which is what these two are for.
  const uDispW = imgSize ? imgSize.w * scaleContain : 0;
  const uDispH = imgSize ? imgSize.h * scaleContain : 0;

  function handleImgLoad() {
    const img = imgRef.current;
    if (!img) return;
    setImgSize({ w: img.naturalWidth, h: img.naturalHeight });
  }

  // (Re)centers the crop box as large as it can be within the displayed
  // photo whenever the photo/container/rotation first become known or
  // change shape — scoped to just those so it doesn't fight an in-progress
  // drag by resetting mid-gesture.
  useLayoutEffect(() => {
    if (!imgSize || !containerSize.w || !dispW || !dispH) return;
    const w = Math.min(dispW, dispH * aspect);
    const h = w / aspect;
    setBox({ left: imgLeft + (dispW - w) / 2, top: imgTop + (dispH - h) / 2, width: w, height: h });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imgSize, containerSize.w, containerSize.h, rotation, aspect]);

  function clampMove(left: number, top: number, width: number, height: number) {
    return {
      left: Math.min(Math.max(left, imgLeft), imgLeft + dispW - width),
      top: Math.min(Math.max(top, imgTop), imgTop + dispH - height),
    };
  }

  function handleBoxPointerDown(e: React.PointerEvent) {
    if (!box) return;
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    dragRef.current = { kind: "move", startX: e.clientX, startY: e.clientY, startLeft: box.left, startTop: box.top };
  }

  function handleHandlePointerDown(corner: Corner, e: React.PointerEvent) {
    if (!box) return;
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    const anchorX = corner === "nw" || corner === "sw" ? box.left + box.width : box.left;
    const anchorY = corner === "nw" || corner === "ne" ? box.top + box.height : box.top;
    dragRef.current = { kind: "resize", corner, anchorX, anchorY };
  }

  function handlePointerMove(e: React.PointerEvent) {
    const d = dragRef.current;
    if (!d || !box) return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;

    if (d.kind === "move") {
      const dx = e.clientX - d.startX;
      const dy = e.clientY - d.startY;
      setBox((prev) => (prev ? { ...prev, ...clampMove(d.startLeft + dx, d.startTop + dy, prev.width, prev.height) } : prev));
      return;
    }

    const { corner, anchorX, anchorY } = d;
    const availW = corner === "nw" || corner === "sw" ? anchorX - imgLeft : imgLeft + dispW - anchorX;
    const availH = corner === "nw" || corner === "ne" ? anchorY - imgTop : imgTop + dispH - anchorY;
    const maxWidth = Math.min(availW, availH * aspect);
    const widthFromX = Math.abs(px - anchorX);
    const widthFromY = Math.abs(py - anchorY) * aspect;
    const width = Math.min(Math.max(Math.min(widthFromX, widthFromY), MIN_BOX), Math.max(maxWidth, MIN_BOX));
    const height = width / aspect;
    const left = corner === "nw" || corner === "sw" ? anchorX - width : anchorX;
    const top = corner === "nw" || corner === "ne" ? anchorY - height : anchorY;
    setBox({ left, top, width, height });
  }

  function handlePointerUp() {
    dragRef.current = null;
  }

  function handleRotate() {
    setRotation((r) => (r + 90) % 360);
  }

  function handleDone() {
    if (!imgRef.current || !imgSize || !box || !containerSize.w) return;
    const outputW = 900;
    const outputH = Math.round(outputW / aspect);
    // Two-pass export: first redraw the full (rotated) photo at a resolution
    // high enough that the selection box maps to exactly outputW px, then
    // crop that sub-rectangle out — simpler and more robust than inverse-
    // transforming the crop rect analytically through the rotation.
    const scaleFactor = outputW / box.width;
    const bigW = dispW * scaleFactor;
    const bigH = dispH * scaleFactor;
    const bigCanvas = document.createElement("canvas");
    bigCanvas.width = bigW;
    bigCanvas.height = bigH;
    const bigCtx = bigCanvas.getContext("2d");
    if (!bigCtx) return;
    bigCtx.translate(bigW / 2, bigH / 2);
    bigCtx.rotate((rotation * Math.PI) / 180);
    bigCtx.scale(scaleContain * scaleFactor, scaleContain * scaleFactor);
    bigCtx.drawImage(imgRef.current, -imgSize.w / 2, -imgSize.h / 2);

    const finalCanvas = document.createElement("canvas");
    finalCanvas.width = outputW;
    finalCanvas.height = outputH;
    const finalCtx = finalCanvas.getContext("2d");
    if (!finalCtx) return;
    const cropX = (box.left - imgLeft) * scaleFactor;
    const cropY = (box.top - imgTop) * scaleFactor;
    finalCtx.drawImage(bigCanvas, cropX, cropY, outputW, outputH, 0, 0, outputW, outputH);
    onDone(finalCanvas.toDataURL("image/jpeg", 0.9));
  }

  const handles: Corner[] = ["nw", "ne", "sw", "se"];

  return createPortal(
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
            className="relative overflow-hidden rounded-[18px] touch-none select-none w-full h-full"
            style={{ background: "var(--color-neutral-900)" }}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
          >
            {!workingSrc && (
              <div className="absolute inset-0 flex items-center justify-center">
                <span className="w-8 h-8 rounded-full animate-spin" style={{ border: "3px solid var(--color-neutral-700)", borderTopColor: "var(--color-accent)" }} />
              </div>
            )}
            {/* eslint-disable-next-line jsx-a11y/alt-text */}
            <img
              ref={imgRef}
              src={workingSrc ?? undefined}
              onLoad={handleImgLoad}
              draggable={false}
              className="absolute pointer-events-none"
              style={{
                left: imgLeft + (dispW - uDispW) / 2,
                top: imgTop + (dispH - uDispH) / 2,
                width: uDispW || undefined,
                height: uDispH || undefined,
                maxWidth: "none",
                transform: `rotate(${rotation}deg)`,
              }}
            />

            {box && (
              <>
                {/* Four plain rectangles dim everything outside the box —
                    the usual `box-shadow: 0 0 0 9999px` one-liner for this
                    mask effect is cheap on desktop but noticeably expensive
                    to rasterize on mobile GPUs (a shadow spread many times
                    the viewport), which is what caused the couple-second
                    freeze right as this screen opened, independent of photo
                    size. Plain solid-color divs cost nothing to paint. */}
                <div className="absolute pointer-events-none" style={{ left: 0, top: 0, right: 0, height: box.top, background: "rgba(0,0,0,.6)" }} />
                <div className="absolute pointer-events-none" style={{ left: 0, bottom: 0, right: 0, top: box.top + box.height, background: "rgba(0,0,0,.6)" }} />
                <div className="absolute pointer-events-none" style={{ left: 0, top: box.top, width: box.left, height: box.height, background: "rgba(0,0,0,.6)" }} />
                <div className="absolute pointer-events-none" style={{ left: box.left + box.width, top: box.top, right: 0, height: box.height, background: "rgba(0,0,0,.6)" }} />

                <div
                  onPointerDown={handleBoxPointerDown}
                  className="absolute cursor-move"
                  style={{
                    left: box.left,
                    top: box.top,
                    width: box.width,
                    height: box.height,
                    border: "1.5px solid #fff",
                  }}
                >
                {/* Rule-of-thirds guide lines — a familiar cue from every
                    social-media crop tool that this region is adjustable. */}
                <div className="absolute inset-0 grid grid-cols-3 grid-rows-3 pointer-events-none" style={{ opacity: 0.5 }}>
                  {Array.from({ length: 9 }).map((_, i) => (
                    <div key={i} style={{ border: "0.5px solid rgba(255,255,255,.6)" }} />
                  ))}
                </div>

                {handles.map((corner) => (
                  <div
                    key={corner}
                    onPointerDown={(e) => handleHandlePointerDown(corner, e)}
                    className="absolute flex items-center justify-center"
                    style={{
                      width: 32,
                      height: 32,
                      left: corner.includes("w") ? -16 : undefined,
                      right: corner.includes("e") ? -16 : undefined,
                      top: corner.includes("n") ? -16 : undefined,
                      bottom: corner.includes("s") ? -16 : undefined,
                      cursor: corner === "nw" || corner === "se" ? "nwse-resize" : "nesw-resize",
                    }}
                  >
                    <div className="rounded-full" style={{ width: 14, height: 14, background: "#fff", boxShadow: "0 0 0 2px rgba(0,0,0,.4)" }} />
                  </div>
                ))}
                </div>
              </>
            )}
          </div>
        </div>

        <button onClick={handleDone} className="btn-primary h-[52px] text-[15px] flex items-center justify-center gap-2">
          <Check size={18} weight="bold" /> Use photo
        </button>
      </div>
    </div>,
    document.body
  );
}
