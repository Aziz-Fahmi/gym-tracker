import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowSquareOut, CaretLeft, CaretRight, X } from "@phosphor-icons/react";
import type { SessionMediaItem } from "../api";

const MAX_SCALE = 4;
const DOUBLE_TAP_MS = 280;

// Full-bleed, Instagram-style viewer: edge-to-edge (no padded letterboxing —
// the old single-photo MediaLightbox's `p-6` left visible empty margins the
// user read as "blurry sides"), swipeable between multiple photos/videos, and
// pinch/double-tap zoomable per image. Portaled to <body> like every other
// full-screen overlay in this app.
export function MediaViewer({
  items,
  initialIndex = 0,
  onClose,
  onOpenSource,
  sourceLabel = "View workout",
  onIndexChange,
}: {
  items: SessionMediaItem[];
  initialIndex?: number;
  onClose: () => void;
  onOpenSource?: () => void;
  sourceLabel?: string;
  // Fires whenever a swipe/arrow/dot-tap lands on a different item — callers
  // that back `items` with per-item metadata (e.g. Gallery's "view source
  // workout" link, which differs per photo) use this to keep that metadata
  // in sync with whatever's actually on screen.
  onIndexChange?: (index: number) => void;
}) {
  const [index, setIndex] = useState(Math.min(Math.max(initialIndex, 0), items.length - 1));
  const [scale, setScale] = useState(1);
  const [tx, setTx] = useState(0);
  const [ty, setTy] = useState(0);
  const [dragging, setDragging] = useState(false);

  // Per-gesture scratch state — refs, not state, since they're read/written
  // many times per frame during a touchmove and don't need to trigger renders.
  const pinchStartDist = useRef(0);
  const pinchStartScale = useRef(1);
  // Anchor for the pinch — the midpoint between the two fingers, captured
  // once at gesture start (as an offset from the viewer's center, where the
  // untransformed image's own transform-origin is). Previously only `scale`
  // was touched during a pinch, so the image always zoomed around its own
  // center no matter where the fingers actually were; carrying `tx`/`ty`
  // along at the same rate the anchor math below computes keeps whatever
  // point was under the fingers visually fixed instead.
  const pinchAnchor = useRef<{ x: number; y: number } | null>(null);
  const pinchStartTx = useRef(0);
  const pinchStartTy = useRef(0);
  const panStart = useRef<{ x: number; y: number; tx: number; ty: number } | null>(null);
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  const lastTapRef = useRef(0);
  const viewerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // Decode the two neighbors ahead of time so a swipe lands on an
  // already-decoded image instead of triggering the decode mid-gesture —
  // without this, swiping to a photo that's never been shown yet pauses the
  // whole gesture on a multi-megabyte base64 decode.
  useEffect(() => {
    for (const i of [index - 1, index + 1]) {
      const n = items[i];
      if (n?.type === "image") {
        const img = new Image();
        img.src = n.url;
        img.decode?.().catch(() => {});
      }
    }
  }, [index, items]);

  // Any index change (swiping to a new photo) resets zoom/pan — a zoomed-in
  // view of photo 1 shouldn't carry over to photo 2.
  function resetZoom() {
    setScale(1);
    setTx(0);
    setTy(0);
  }

  function goTo(next: number) {
    if (next < 0 || next >= items.length) return;
    setIndex(next);
    resetZoom();
    onIndexChange?.(next);
  }

  function dist(touches: React.TouchList) {
    const [a, b] = [touches[0], touches[1]];
    return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  }

  function handleTouchStart(e: React.TouchEvent) {
    if (e.touches.length === 2) {
      setDragging(true);
      pinchStartDist.current = dist(e.touches);
      pinchStartScale.current = scale;
      pinchStartTx.current = tx;
      pinchStartTy.current = ty;
      const rect = viewerRef.current?.getBoundingClientRect();
      const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
      const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      pinchAnchor.current = rect ? { x: midX - (rect.left + rect.width / 2), y: midY - (rect.top + rect.height / 2) } : { x: 0, y: 0 };
      panStart.current = null;
      swipeStart.current = null;
      return;
    }
    if (scale > 1.01) {
      setDragging(true);
      panStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, tx, ty };
    } else {
      swipeStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    }
  }

  function handleTouchMove(e: React.TouchEvent) {
    if (e.touches.length === 2 && pinchStartDist.current > 0 && pinchAnchor.current) {
      e.preventDefault();
      const nextScale = Math.min(MAX_SCALE, Math.max(1, pinchStartScale.current * (dist(e.touches) / pinchStartDist.current)));
      // Keeps the point under the fingers (the anchor, in viewer-center-
      // relative coordinates) visually fixed as scale changes — standard
      // pinch-anchored-zoom math: the anchor is a fixed point on screen, so
      // solving `anchor = tx' + (scaleRatio) * (anchor - tx0)` for `tx'`.
      const ratio = nextScale / pinchStartScale.current;
      setTx(pinchAnchor.current.x * (1 - ratio) + pinchStartTx.current * ratio);
      setTy(pinchAnchor.current.y * (1 - ratio) + pinchStartTy.current * ratio);
      setScale(nextScale);
      return;
    }
    if (panStart.current) {
      e.preventDefault();
      const dx = e.touches[0].clientX - panStart.current.x;
      const dy = e.touches[0].clientY - panStart.current.y;
      setTx(panStart.current.tx + dx);
      setTy(panStart.current.ty + dy);
    }
  }

  function handleTouchEnd(e: React.TouchEvent) {
    pinchStartDist.current = 0;
    pinchAnchor.current = null;
    setDragging(false);
    if (scale < 1.05) resetZoom();
    if (swipeStart.current && e.changedTouches.length === 1) {
      const dx = e.changedTouches[0].clientX - swipeStart.current.x;
      const dy = e.changedTouches[0].clientY - swipeStart.current.y;
      if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.3) {
        goTo(dx < 0 ? index + 1 : index - 1);
      } else {
        // Not a swipe — check for a double-tap-to-zoom instead.
        const now = Date.now();
        if (now - lastTapRef.current < DOUBLE_TAP_MS) {
          setScale((s) => (s > 1.01 ? 1 : 2.5));
          setTx(0);
          setTy(0);
          lastTapRef.current = 0;
        } else {
          lastTapRef.current = now;
        }
      }
    }
    swipeStart.current = null;
    panStart.current = null;
  }

  const item = items[index];
  if (!item) return null;

  return createPortal(
    <div className="fixed inset-0 flex flex-col z-50 animate-gt-fade" style={{ background: "#000" }}>
      <button
        onClick={onClose}
        aria-label="Close"
        className="absolute top-3.5 right-3.5 z-10 w-10 h-10 rounded-full flex items-center justify-center"
        style={{ background: "rgba(30,30,29,.85)", color: "#f4f4f0" }}
      >
        <X size={18} />
      </button>

      <div
        ref={viewerRef}
        className="relative flex-1 flex items-center justify-center overflow-hidden select-none"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onDoubleClick={() => {
          setScale((s) => (s > 1.01 ? 1 : 2.5));
          setTx(0);
          setTy(0);
        }}
      >
        {item.type === "video" ? (
          <video src={item.url} controls autoPlay className="w-full h-full object-contain" />
        ) : (
          <img
            src={item.url}
            alt=""
            draggable={false}
            decoding="async"
            className="w-full h-full object-contain"
            style={{
              transform: `translate(${tx}px, ${ty}px) scale(${scale})`,
              transition: dragging ? "none" : "transform 0.15s ease-out",
              cursor: scale > 1.01 ? "grab" : "default",
            }}
          />
        )}
        {items.length > 1 && (
          <div className="absolute bottom-4 left-0 right-0 z-10 flex items-center justify-center gap-1.5">
            {items.map((_, i) => (
              <span
                key={i}
                className="h-1.5 rounded-full"
                style={{ width: i === index ? 18 : 6, background: i === index ? "#fff" : "rgba(255,255,255,.4)", transition: "width .2s" }}
              />
            ))}
          </div>
        )}
      </div>

      {items.length > 1 && (
        <>
          <button
            onClick={() => goTo(index - 1)}
            disabled={index === 0}
            aria-label="Previous"
            className="hidden sm:flex absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full items-center justify-center disabled:opacity-0"
            style={{ background: "rgba(30,30,29,.75)", color: "#fff" }}
          >
            <CaretLeft size={18} weight="bold" />
          </button>
          <button
            onClick={() => goTo(index + 1)}
            disabled={index === items.length - 1}
            aria-label="Next"
            className="hidden sm:flex absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full items-center justify-center disabled:opacity-0"
            style={{ background: "rgba(30,30,29,.75)", color: "#fff" }}
          >
            <CaretRight size={18} weight="bold" />
          </button>
        </>
      )}

      {onOpenSource && (
        <div className="pb-6 pt-2 flex justify-center">
          <button onClick={onOpenSource} className="btn-primary h-11 px-5 text-sm flex items-center gap-2">
            <ArrowSquareOut size={16} weight="bold" /> {sourceLabel}
          </button>
        </div>
      )}
    </div>,
    document.body
  );
}
