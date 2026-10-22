import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ArrowsHorizontal, ArrowsOutCardinal, Minus, Plus, TrendDown, TrendUp } from "@phosphor-icons/react";

const MAX_ZOOM = 3;

interface FramePose {
  zoom: number;
  x: number;
  y: number;
}
const DEFAULT_POSE: FramePose = { zoom: 1, x: 0, y: 0 };

interface PhotoPoint {
  id: string;
  date: string;
  // Dedicated bodyweight-log photos carry a weight; photos pulled in from
  // workout-finish media don't (there's no bodyweight entry tied to that
  // moment), so the weight delta footer and chip labels fall back to
  // date-only when either side is missing one.
  weight: number | null;
  imageUrl: string;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

// Full-screen drag-to-reveal before/after slider over two bodyweight progress
// photos — ported from the design handoff's `cmp` (Gym Tracker App.dc.html
// ~L760-770, ~L1465-1473): pick an "a" (before) and "b" (after) photo from
// chip lists, drag the divider to compare, with the weight delta shown below.
export function ProgressPhotoCompare({ photos, unit, onClose }: { photos: PhotoPoint[]; unit: string; onClose: () => void }) {
  const sorted = [...photos].sort((x, y) => new Date(x.date).getTime() - new Date(y.date).getTime());
  const [aId, setAId] = useState(sorted[0].id);
  const [bId, setBId] = useState(sorted[sorted.length - 1].id);
  const [pos, setPos] = useState(50);
  // Each photo gets its own pan/zoom pose, keyed by photo id — "zoom or free
  // roam each picture separately, then compare" rather than one shared zoom
  // tied to both at once. `framing` picks which side dragging/the zoom slider
  // currently controls; when it's null, dragging moves the compare divider
  // instead (the two gestures share the same frame, so they can't both be
  // active at once).
  const [poses, setPoses] = useState<Record<string, FramePose>>({});
  const [framing, setFraming] = useState<"a" | "b" | null>(null);
  const draggingRef = useRef(false);
  const panRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);

  function poseOf(id: string): FramePose {
    return poses[id] ?? DEFAULT_POSE;
  }
  function setPose(id: string, patch: Partial<FramePose>) {
    setPoses((prev) => ({ ...prev, [id]: { ...poseOf(id), ...patch } }));
  }

  // This is a full-screen fixed overlay, but without locking the page behind
  // it, iOS/Android browsers can still scroll the underlying Profile page
  // together with (or instead of) this modal's own content — showing slivers
  // of Profile above/below the frame as you scroll what you think is just
  // this view.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const a = sorted.find((p) => p.id === aId) ?? sorted[0];
  const b = sorted.find((p) => p.id === bId) ?? sorted[sorted.length - 1];
  const hasWeights = a.weight != null && b.weight != null;
  const diffKg = hasWeights ? b.weight! - a.weight! : 0;
  const days = Math.max(0, Math.round((new Date(b.date).getTime() - new Date(a.date).getTime()) / 86400000));
  const span = days >= 60 ? `${Math.round(days / 30)} months` : `${days} day${days === 1 ? "" : "s"}`;
  const diffLabel = `${diffKg > 0 ? "+" : diffKg < 0 ? "−" : ""}${Math.abs(Math.round(diffKg * 10) / 10)}`;

  function handleDividerDrag(e: React.PointerEvent) {
    if (e.type === "pointermove" && !draggingRef.current) return;
    const rect = frameRef.current?.getBoundingClientRect();
    if (!rect) return;
    const p = Math.max(2, Math.min(98, ((e.clientX - rect.left) / rect.width) * 100));
    setPos(p);
  }

  function handleFrameDown(e: React.PointerEvent) {
    if (framing) {
      const id = framing === "a" ? aId : bId;
      const pose = poseOf(id);
      panRef.current = { startX: e.clientX, startY: e.clientY, origX: pose.x, origY: pose.y };
    } else {
      draggingRef.current = true;
      handleDividerDrag(e);
    }
  }

  function handleFrameMove(e: React.PointerEvent) {
    if (framing) {
      const d = panRef.current;
      if (!d) return;
      setPose(framing === "a" ? aId : bId, { x: d.origX + (e.clientX - d.startX), y: d.origY + (e.clientY - d.startY) });
    } else {
      handleDividerDrag(e);
    }
  }

  function handleFrameUp() {
    draggingRef.current = false;
    panRef.current = null;
  }

  return createPortal(
    // Outer layer is an always-opaque, unanimated backdrop; the inner content
    // is what slides/fades in. Animating opacity on the same element that
    // also carries the opaque background briefly shows the page underneath.
    // Portaled to <body> — opened from inside Collapsible sections whose
    // `overflow: hidden` wrapper can clip/misplace `position: fixed`
    // descendants on some mobile browsers.
    <div className="fixed inset-0 z-50" style={{ background: "var(--color-bg)" }}>
      <div className="h-full flex flex-col gap-4 p-4 overflow-y-auto animate-gt-page" style={{ color: "var(--color-text)" }}>
      <div className="flex items-center gap-3">
        <button onClick={onClose} aria-label="Close" className="w-11 h-11 rounded-full flex items-center justify-center shrink-0" style={{ background: "var(--color-surface)" }}>
          <ArrowLeft size={18} />
        </button>
        <div className="text-[26px] font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          Progress photos
        </div>
      </div>

      <div
        ref={frameRef}
        onPointerDown={handleFrameDown}
        onPointerMove={handleFrameMove}
        onPointerUp={handleFrameUp}
        onPointerLeave={handleFrameUp}
        className="relative rounded-[24px] overflow-hidden touch-none select-none"
        style={{ aspectRatio: "3/4", cursor: framing ? "move" : "ew-resize", boxShadow: framing ? "0 0 0 2px var(--color-accent)" : undefined }}
      >
        {/* Before fills the frame; After is clipped to reveal only right of
            the handle — puts "before" on the left, matching convention. Each
            side keeps its own pan/zoom pose so they can be framed
            independently before comparing. */}
        <img
          src={a.imageUrl}
          alt="Before"
          className="absolute inset-0 w-full h-full object-cover"
          style={{ transform: `translate(${poseOf(aId).x}px, ${poseOf(aId).y}px) scale(${poseOf(aId).zoom})` }}
        />
        <div className="absolute inset-0" style={{ clipPath: `inset(0 0 0 ${pos}%)` }}>
          <img
            src={b.imageUrl}
            alt="After"
            className="absolute inset-0 w-full h-full object-cover"
            style={{ transform: `translate(${poseOf(bId).x}px, ${poseOf(bId).y}px) scale(${poseOf(bId).zoom})` }}
          />
        </div>
        {!framing && (
          <div className="absolute top-0 bottom-0 pointer-events-none" style={{ left: `${pos}%`, width: 2, marginLeft: -1, background: "var(--neon)" }}>
            <span
              className="absolute top-1/2 left-1/2 w-10 h-10 rounded-full flex items-center justify-center"
              style={{ marginTop: -20, marginLeft: -20, background: "var(--neon)", color: "#0a0a0a" }}
            >
              <ArrowsHorizontal size={18} weight="bold" />
            </span>
          </div>
        )}
        <span className="absolute left-2.5 bottom-2.5 px-2.5 py-1.5 rounded-xl text-xs flex flex-col" style={{ background: "color-mix(in oklab, var(--color-bg) 80%, transparent)" }}>
          {a.weight != null && <b className="font-semibold">{a.weight} {unit}</b>}
          <span style={{ color: "var(--color-neutral-400)" }}>{formatDate(a.date)}</span>
        </span>
        <span className="absolute right-2.5 bottom-2.5 px-2.5 py-1.5 rounded-xl text-xs flex flex-col items-end" style={{ background: "color-mix(in oklab, var(--color-bg) 80%, transparent)" }}>
          {b.weight != null && <b className="font-semibold">{b.weight} {unit}</b>}
          <span style={{ color: "var(--color-neutral-400)" }}>{formatDate(b.date)}</span>
        </span>
      </div>

      {/* Framing one side at a time: dragging the frame pans whichever photo
          is selected here instead of moving the compare divider, and the
          slider below zooms just that one — independent of the other side. */}
      <div className="flex items-center gap-2">
        <button
          onClick={() => setFraming(framing === "a" ? null : "a")}
          className="flex-1 h-10 rounded-full text-[13px] font-semibold flex items-center justify-center gap-1.5"
          style={{
            border: `1px solid ${framing === "a" ? "var(--color-accent)" : "var(--color-neutral-700)"}`,
            background: framing === "a" ? "color-mix(in oklab, var(--color-accent) 16%, transparent)" : "transparent",
            color: framing === "a" ? "var(--color-accent)" : "var(--color-text)",
          }}
        >
          <ArrowsOutCardinal size={14} /> {framing === "a" ? "Done" : "Adjust before"}
        </button>
        <button
          onClick={() => setFraming(framing === "b" ? null : "b")}
          className="flex-1 h-10 rounded-full text-[13px] font-semibold flex items-center justify-center gap-1.5"
          style={{
            border: `1px solid ${framing === "b" ? "var(--color-accent)" : "var(--color-neutral-700)"}`,
            background: framing === "b" ? "color-mix(in oklab, var(--color-accent) 16%, transparent)" : "transparent",
            color: framing === "b" ? "var(--color-accent)" : "var(--color-text)",
          }}
        >
          <ArrowsOutCardinal size={14} /> {framing === "b" ? "Done" : "Adjust after"}
        </button>
      </div>

      {framing && (
        <div className="flex items-center gap-3">
          <button
            onClick={() => setPose(framing === "a" ? aId : bId, { zoom: Math.max(1, poseOf(framing === "a" ? aId : bId).zoom - 0.25) })}
            aria-label="Zoom out"
            className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
            style={{ background: "var(--color-surface)" }}
          >
            <Minus size={14} />
          </button>
          <input
            type="range"
            min={1}
            max={MAX_ZOOM}
            step={0.01}
            value={poseOf(framing === "a" ? aId : bId).zoom}
            onChange={(e) => setPose(framing === "a" ? aId : bId, { zoom: Number(e.target.value) })}
            className="flex-1 max-w-[220px]"
            style={{ accentColor: "var(--color-accent)" }}
          />
          <button
            onClick={() => setPose(framing === "a" ? aId : bId, { zoom: Math.min(MAX_ZOOM, poseOf(framing === "a" ? aId : bId).zoom + 0.25) })}
            aria-label="Zoom in"
            className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
            style={{ background: "var(--color-surface)" }}
          >
            <Plus size={14} />
          </button>
        </div>
      )}

      {hasWeights ? (
        <div className="flex items-center justify-center gap-2.5 p-3 rounded-[18px]" style={{ background: "var(--color-surface)" }}>
          {diffKg < 0 ? <TrendDown size={20} weight="fill" color="var(--color-accent)" /> : <TrendUp size={20} weight="fill" color="var(--color-accent)" />}
          <span className="text-2xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
            {diffLabel} {unit}
          </span>
          <span className="text-[13px]" style={{ color: "var(--color-neutral-400)" }}>
            over {span}
          </span>
        </div>
      ) : (
        <div className="flex items-center justify-center p-3 rounded-[18px] text-[13px]" style={{ background: "var(--color-surface)", color: "var(--color-neutral-400)" }}>
          {span} apart — no bodyweight logged for at least one of these photos
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <span className="text-[11px] tracking-[0.08em] uppercase" style={{ color: "var(--color-neutral-500)" }}>
          Before
        </span>
        <div className="flex gap-1.5 overflow-x-auto">
          {sorted.map((p) => {
            const on = p.id === aId;
            return (
              <button
                key={p.id}
                onClick={() => setAId(p.id)}
                className="h-8 px-3.5 rounded-full text-[13px] whitespace-nowrap shrink-0"
                style={{
                  border: `1px solid ${on ? "var(--neon)" : "var(--color-neutral-700)"}`,
                  background: on ? "var(--neon)" : "transparent",
                  color: on ? "#0a0a0a" : "var(--color-text)",
                }}
              >
                {formatDate(p.date)}{p.weight != null ? ` · ${p.weight} ${unit}` : ""}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-[11px] tracking-[0.08em] uppercase" style={{ color: "var(--color-neutral-500)" }}>
          After
        </span>
        <div className="flex gap-1.5 overflow-x-auto">
          {sorted.map((p) => {
            const on = p.id === bId;
            return (
              <button
                key={p.id}
                onClick={() => setBId(p.id)}
                className="h-8 px-3.5 rounded-full text-[13px] whitespace-nowrap shrink-0"
                style={{
                  border: `1px solid ${on ? "var(--neon)" : "var(--color-neutral-700)"}`,
                  background: on ? "var(--neon)" : "transparent",
                  color: on ? "#0a0a0a" : "var(--color-text)",
                }}
              >
                {formatDate(p.date)}{p.weight != null ? ` · ${p.weight} ${unit}` : ""}
              </button>
            );
          })}
        </div>
      </div>
      </div>
    </div>,
    document.body
  );
}
