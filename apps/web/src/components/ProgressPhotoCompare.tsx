import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ArrowsHorizontal, ArrowsOutCardinal, CaretLeft, CaretRight, Columns, Minus, PencilSimple, Plus, TrendDown, TrendUp } from "@phosphor-icons/react";
import { safeSetItem } from "../lib/safeStorage";

const MAX_ZOOM = 3;
// Pan/zoom framing per photo, kept across reopens so re-entering compare
// doesn't reset the careful framing from last time — keyed by photo id,
// shared across every pair that photo shows up in.
const POSES_KEY = "progressCompare.poses";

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
  // moment), so the weight delta footer and badges fall back to date-only
  // when either side is missing one.
  weight: number | null;
  imageUrl: string;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function loadPoses(): Record<string, FramePose> {
  try {
    const raw = localStorage.getItem(POSES_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

// Most recent photo as "after", and whichever logged photo sits closest to
// 30 days before it as "before" — a rolling month-over-month comparison
// stays useful as the photo library grows, unlike always defaulting to the
// very first photo ever taken against the latest one.
function defaultPair(sorted: PhotoPoint[]): { a: PhotoPoint; b: PhotoPoint } {
  const b = sorted[sorted.length - 1];
  if (sorted.length < 2) return { a: sorted[0], b };
  const targetTime = new Date(b.date).getTime() - 30 * 86400000;
  let a = sorted[0];
  let bestDiff = Infinity;
  for (const p of sorted) {
    if (p.id === b.id) continue;
    const diff = Math.abs(new Date(p.date).getTime() - targetTime);
    if (diff < bestDiff) {
      bestDiff = diff;
      a = p;
    }
  }
  return { a, b };
}

// Full-screen before/after comparison over two bodyweight progress photos —
// a drag-to-reveal slider or a side-by-side view, picked per photo by
// tapping its own date badge (opens a thumbnail picker) rather than
// scrolling through a separate chip list underneath.
export function ProgressPhotoCompare({
  photos,
  unit,
  onClose,
  initialPair,
}: {
  photos: PhotoPoint[];
  unit: string;
  onClose: () => void;
  // Opening from a specific pair already picked elsewhere (e.g. two tiles
  // tapped in Gallery's own compare mode) instead of the usual "most recent
  // vs. ~30 days before" default.
  initialPair?: { aId: string; bId: string };
}) {
  const sorted = [...photos].sort((x, y) => new Date(x.date).getTime() - new Date(y.date).getTime());
  const initial = useRef(
    initialPair ?? (() => {
      const d = defaultPair(sorted);
      return { aId: d.a.id, bId: d.b.id };
    })()
  ).current;
  const [aId, setAId] = useState(initial.aId);
  const [bId, setBId] = useState(initial.bId);
  const [pos, setPos] = useState(50);
  const [mode, setMode] = useState<"slider" | "sideBySide">("slider");
  // Each photo gets its own pan/zoom pose, keyed by photo id — "zoom or free
  // roam each picture separately, then compare" rather than one shared zoom
  // tied to both at once. `framing` picks which side dragging/the zoom slider
  // currently controls; when it's null, dragging moves the compare divider
  // instead (the two gestures share the same frame, so they can't both be
  // active at once).
  const [poses, setPoses] = useState<Record<string, FramePose>>(loadPoses);
  const [framing, setFraming] = useState<"a" | "b" | null>(null);
  const [pickerFor, setPickerFor] = useState<"a" | "b" | null>(null);
  const draggingRef = useRef(false);
  const panRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);

  function poseOf(id: string): FramePose {
    return poses[id] ?? DEFAULT_POSE;
  }
  function setPose(id: string, patch: Partial<FramePose>) {
    setPoses((prev) => {
      const next = { ...prev, [id]: { ...poseOf(id), ...patch } };
      safeSetItem(POSES_KEY, JSON.stringify(next));
      return next;
    });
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
  const aIndex = sorted.findIndex((p) => p.id === a.id);
  const bIndex = sorted.findIndex((p) => p.id === b.id);
  const hasWeights = a.weight != null && b.weight != null;
  const diffKg = hasWeights ? b.weight! - a.weight! : 0;
  const days = Math.max(0, Math.round((new Date(b.date).getTime() - new Date(a.date).getTime()) / 86400000));
  const span = days >= 60 ? `${Math.round(days / 30)} months` : `${days} day${days === 1 ? "" : "s"}`;
  const diffLabel = `${diffKg > 0 ? "+" : diffKg < 0 ? "−" : ""}${Math.abs(Math.round(diffKg * 10) / 10)}`;

  // Steps both sides forward/back together by one logged photo, keeping the
  // same gap between them — scrubs through the whole timeline as a moving
  // before/after window instead of only ever comparing one manually chosen
  // pair.
  const canStepEarlier = aIndex > 0;
  const canStepLater = bIndex < sorted.length - 1;
  function stepPair(delta: number) {
    const newA = aIndex + delta;
    const newB = bIndex + delta;
    if (newA < 0 || newB > sorted.length - 1) return;
    setAId(sorted[newA].id);
    setBId(sorted[newB].id);
  }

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
    } else if (mode === "slider") {
      draggingRef.current = true;
      handleDividerDrag(e);
    }
  }

  function handleFrameMove(e: React.PointerEvent) {
    if (framing) {
      const d = panRef.current;
      if (!d) return;
      setPose(framing === "a" ? aId : bId, { x: d.origX + (e.clientX - d.startX), y: d.origY + (e.clientY - d.startY) });
    } else if (mode === "slider") {
      handleDividerDrag(e);
    }
  }

  function handleFrameUp() {
    draggingRef.current = false;
    panRef.current = null;
  }

  function photoImgStyle(id: string): React.CSSProperties {
    const pose = poseOf(id);
    return { transform: `translate(${pose.x}px, ${pose.y}px) scale(${pose.zoom})` };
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
          <div className="flex-1 text-[26px] font-semibold" style={{ fontFamily: "var(--font-display)" }}>
            Progress photos
          </div>
          <button
            onClick={() => setMode((m) => (m === "slider" ? "sideBySide" : "slider"))}
            aria-label={mode === "slider" ? "Switch to side by side" : "Switch to slider"}
            className="w-11 h-11 rounded-full flex items-center justify-center shrink-0"
            style={{ background: mode === "sideBySide" ? "color-mix(in oklab, var(--color-accent) 16%, var(--color-neutral-900))" : "var(--color-surface)", color: mode === "sideBySide" ? "var(--color-accent)" : "var(--color-text)" }}
          >
            {mode === "slider" ? <Columns size={18} weight="bold" /> : <ArrowsHorizontal size={18} weight="bold" />}
          </button>
        </div>

        {sorted.length > 2 && (
          <div className="flex items-center justify-between gap-2">
            <button
              onClick={() => stepPair(-1)}
              disabled={!canStepEarlier}
              className="h-9 px-3.5 rounded-full text-[13px] font-semibold flex items-center gap-1"
              style={{ background: "var(--color-surface)", color: canStepEarlier ? "var(--color-text)" : "var(--color-neutral-600)", opacity: canStepEarlier ? 1 : 0.5 }}
            >
              <CaretLeft size={14} weight="bold" /> Earlier pair
            </button>
            <button
              onClick={() => stepPair(1)}
              disabled={!canStepLater}
              className="h-9 px-3.5 rounded-full text-[13px] font-semibold flex items-center gap-1"
              style={{ background: "var(--color-surface)", color: canStepLater ? "var(--color-text)" : "var(--color-neutral-600)", opacity: canStepLater ? 1 : 0.5 }}
            >
              Later pair <CaretRight size={14} weight="bold" />
            </button>
          </div>
        )}

        {mode === "slider" ? (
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
                the handle — puts "before" on the left, matching convention. */}
            <img src={a.imageUrl} alt="Before" className="absolute inset-0 w-full h-full object-cover" style={photoImgStyle(aId)} />
            <div className="absolute inset-0" style={{ clipPath: `inset(0 0 0 ${pos}%)` }}>
              <img src={b.imageUrl} alt="After" className="absolute inset-0 w-full h-full object-cover" style={photoImgStyle(bId)} />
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
            <PhotoBadge side="a" photo={a} unit={unit} onPick={() => setPickerFor("a")} />
            <PhotoBadge side="b" photo={b} unit={unit} onPick={() => setPickerFor("b")} />
          </div>
        ) : (
          <div ref={frameRef} onPointerDown={handleFrameDown} onPointerMove={handleFrameMove} onPointerUp={handleFrameUp} onPointerLeave={handleFrameUp} className="flex gap-1.5 touch-none select-none">
            <div className="relative flex-1 rounded-[20px] overflow-hidden" style={{ aspectRatio: "3/4", boxShadow: framing === "a" ? "0 0 0 2px var(--color-accent)" : undefined }}>
              <img src={a.imageUrl} alt="Before" className="absolute inset-0 w-full h-full object-cover" style={photoImgStyle(aId)} />
              <PhotoBadge side="a" photo={a} unit={unit} onPick={() => setPickerFor("a")} />
            </div>
            <div className="relative flex-1 rounded-[20px] overflow-hidden" style={{ aspectRatio: "3/4", boxShadow: framing === "b" ? "0 0 0 2px var(--color-accent)" : undefined }}>
              <img src={b.imageUrl} alt="After" className="absolute inset-0 w-full h-full object-cover" style={photoImgStyle(bId)} />
              <PhotoBadge side="b" photo={b} unit={unit} onPick={() => setPickerFor("b")} />
            </div>
          </div>
        )}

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
          <div className="flex flex-col items-center gap-1 p-4 rounded-[20px]" style={{ background: "var(--color-surface)" }}>
            <div className="flex items-center gap-2">
              {diffKg < 0 ? <TrendDown size={22} weight="bold" color="var(--color-accent)" /> : <TrendUp size={22} weight="bold" color="var(--color-accent)" />}
              <span className="text-[30px] font-bold leading-none" style={{ fontFamily: "var(--font-display)", color: "var(--color-accent)" }}>
                {diffLabel} {unit}
              </span>
            </div>
            <span className="text-[13px] font-semibold" style={{ color: "var(--color-accent)" }}>
              over {span}
            </span>
          </div>
        ) : (
          <div className="flex items-center justify-center p-3 rounded-[18px] text-[13px] text-center" style={{ background: "var(--color-surface)", color: "var(--color-neutral-400)" }}>
            {span} apart. No bodyweight logged for one of these photos.
          </div>
        )}
      </div>

      {pickerFor && (
        <PhotoPickerSheet
          title={pickerFor === "a" ? "Pick the before photo" : "Pick the after photo"}
          photos={sorted}
          unit={unit}
          selectedId={pickerFor === "a" ? aId : bId}
          otherId={pickerFor === "a" ? bId : aId}
          onPick={(id) => {
            if (pickerFor === "a") setAId(id);
            else setBId(id);
            setPickerFor(null);
          }}
          onClose={() => setPickerFor(null)}
        />
      )}
    </div>,
    document.body
  );
}

// Bottom-left/right tap target over the photo — shows its date and weight,
// and opens the thumbnail picker for that side. A small pencil mark is the
// only hint it's tappable, since a whole extra label here would crowd the
// photo itself.
function PhotoBadge({ side, photo, unit, onPick }: { side: "a" | "b"; photo: PhotoPoint; unit: string; onPick: () => void }) {
  return (
    <button
      onPointerDown={(e) => e.stopPropagation()}
      onClick={onPick}
      className={`absolute bottom-2.5 ${side === "a" ? "left-2.5 items-start" : "right-2.5 items-end"} px-2.5 py-1.5 rounded-xl text-xs flex flex-col gap-0.5`}
      style={{ background: "color-mix(in oklab, var(--color-bg) 80%, transparent)" }}
    >
      {photo.weight != null && <b className="font-semibold">{photo.weight} {unit}</b>}
      <span className="flex items-center gap-1" style={{ color: "var(--color-neutral-400)" }}>
        {formatDate(photo.date)}
        <PencilSimple size={10} weight="bold" />
      </span>
    </button>
  );
}

// Thumbnail grid for picking a photo for one side — replaces the old plain
// text chip list, so the lifter can recognize the photo they want instead of
// just reading a date. The other side's current pick is dimmed and
// unselectable, since comparing a photo against itself isn't meaningful.
function PhotoPickerSheet({
  title,
  photos,
  unit,
  selectedId,
  otherId,
  onPick,
  onClose,
}: {
  title: string;
  photos: PhotoPoint[];
  unit: string;
  selectedId: string;
  otherId: string;
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-end animate-gt-fade" style={{ background: "rgba(0,0,0,.6)" }} onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg mx-auto flex flex-col gap-3 p-4 pb-4 animate-gt-sheet max-h-[75vh] overflow-y-auto"
        style={{ background: "var(--color-surface)", borderRadius: "24px 24px 0 0" }}
      >
        <div className="w-9 h-1 rounded-full mx-auto shrink-0" style={{ background: "var(--color-neutral-700)" }} />
        <div className="text-base font-semibold text-center">{title}</div>
        <div className="grid grid-cols-3 gap-2">
          {photos
            .slice()
            .reverse()
            .map((p) => {
              const selected = p.id === selectedId;
              const disabled = p.id === otherId;
              return (
                <button
                  key={p.id}
                  disabled={disabled}
                  onClick={() => onPick(p.id)}
                  className="relative rounded-2xl overflow-hidden"
                  style={{ aspectRatio: "3/4", opacity: disabled ? 0.35 : 1, boxShadow: selected ? "0 0 0 2px var(--neon)" : undefined }}
                >
                  <img src={p.imageUrl} alt="" className="absolute inset-0 w-full h-full object-cover" />
                  <span
                    className="absolute inset-x-0 bottom-0 px-1.5 py-1 text-[10px] font-semibold flex flex-col items-start"
                    style={{ background: "linear-gradient(to top, rgba(0,0,0,.75), transparent)", color: "#fff" }}
                  >
                    {formatDate(p.date)}
                    {p.weight != null && <span style={{ color: "rgba(255,255,255,.75)" }}>{p.weight} {unit}</span>}
                  </span>
                </button>
              );
            })}
        </div>
      </div>
    </div>,
    document.body
  );
}
