import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Books, ListPlus, MagicWand, Minus, Plus, PlusCircle, SlidersHorizontal, Pulse } from "@phosphor-icons/react";
import type { Exercise } from "@gym-tracker/shared";
import { getExercises, SessionDto } from "../api";
import { ChartInfoButton } from "./ChartInfo";
import { computeMuscleInfo, GRANULAR, MuscleTag as Tag, ORG, RED, Soreness, sorenessOf, TagInfo, WHT } from "../lib/useMuscleRecovery";
import { MuscleRecoveryFilterSheet } from "./MuscleRecoveryFilterSheet";
import { SwapToggle } from "./SwapToggle";
import { useT } from "../i18n/I18nContext";

// Rebuilt from the user's updated Claude Design export (`design-handoff-new`,
// NOT the earlier handoff) — supersedes the previous red/yellow/blue
// continuous-gradient + drag-to-rotate-3D-flip version entirely, per the
// user's explicit "ignore the old work, this new file is authoritative"
// instruction. The design's own exercise library only tags one coarse parent
// group per exercise, so its `lastM[par]` is shared across every tag under
// that group — our real data already tags exercises with these exact 12
// granular names directly (lib/exerciseOptions.ts), so recovery is tracked
// per granular muscle natively (strictly more accurate, same idea the
// previous version of this file already established).
//
// "Build a new workout" / "append" / exercise-picking destinations are real
// routes (`/workout/muscle/:tag/start`, `/workout/muscle/:tag/append`,
// `/workout/builder`) rather than overlay components rendered in-place —
// per the user's explicit, twice-repeated "told u it needs to be separate
// page" correction: a pixel-perfect full-screen div still leaves Profile
// mounted behind it, which is exactly what they kept seeing.

// ---- Body-shape geometry, ported verbatim (coordinates, not something to
// reinterpret) from the design's `BASE`/`RG`/`CL` + mirror helper. ----
const TR = "matrix(-1 0 0 1 336 0)";
function both(d: string): Array<{ d: string; tf: string }> {
  return [
    { d, tf: "" },
    { d, tf: TR },
  ];
}
const DELT = "M200 76 Q226 72 238 94 Q240 106 232 112 Q214 108 204 96 Z";
const BIC = "M214 114 Q226 120 235 116 L240 166 Q228 174 218 166 Q210 142 214 114 Z";
const FORE = "M219 172 Q230 178 241 171 L250 232 Q241 240 233 235 Q223 205 219 172 Z";
const CALF = "M186 322 Q197 318 206 324 L203 378 L192 382 Q183 350 186 322 Z";
const BASE = ([] as Array<{ d: string; tf: string }>).concat(
  both("M168 64 L182 64 L206 72 Q214 78 212 100 L208 150 L204 196 L198 214 L168 224 Z"),
  both("M206 76 Q240 74 243 104 L247 168 L253 236 Q255 251 244 253 Q235 246 231 236 L214 172 L211 112 Z"),
  both("M168 212 L206 200 Q217 240 211 300 L207 326 L205 392 L185 392 L184 330 L176 292 Q170 250 168 212 Z")
);
type RegionShape = [Tag, string[]];
const RG: Record<"front" | "back", RegionShape[]> = {
  front: [
    ["traps", ["M168 66 L179 65 L202 73 L194 82 Q180 78 168 76 Z"]],
    ["shoulders", [DELT]],
    ["chest", ["M168 85 L194 85 Q210 97 208 113 Q190 127 168 123 Z"]],
    ["biceps", [BIC]],
    ["forearms", [FORE]],
    ["core", ["M169 129 h11 v17 h-11 Z", "M169 148 h11 v17 h-11 Z", "M169 167 h11 v17 h-11 Z", "M169 186 L180 186 L176 206 L169 210 Z", "M188 130 Q200 134 204 154 L200 190 Q193 194 188 184 Z"]],
    ["quads", ["M172 206 Q196 200 206 208 Q214 240 208 292 Q196 300 186 292 Q176 250 172 206 Z"]],
  ],
  back: [
    ["traps", ["M168 64 L180 64 L204 72 L194 94 Q182 112 168 130 Z"]],
    ["shoulders", [DELT]],
    ["back", ["M168 134 Q184 118 196 98 Q213 102 208 128 L203 178 Q190 192 168 188 Z"]],
    ["triceps", [BIC]],
    ["forearms", [FORE]],
    ["glutes", ["M168 194 Q194 188 208 200 Q214 226 196 238 Q176 240 168 230 Z"]],
    ["hamstrings", ["M172 244 Q196 242 208 234 Q214 268 207 304 Q193 312 185 300 Q174 272 172 244 Z"]],
    ["calves", [CALF]],
  ],
};
type CalloutDef = [Tag, "L" | "R", number, number, number];
const CL: Record<"front" | "back", CalloutDef[]> = {
  front: [
    ["traps", "L", 190, 70, 22],
    ["shoulders", "L", 222, 94, 68],
    ["biceps", "L", 226, 140, 122],
    ["quads", "L", 190, 250, 215],
    ["chest", "R", 192, 104, 64],
    ["core", "R", 190, 160, 138],
    ["forearms", "R", 236, 205, 176],
  ],
  back: [
    ["traps", "L", 190, 86, 52],
    ["triceps", "L", 226, 140, 120],
    ["glutes", "L", 192, 216, 186],
    ["calves", "L", 195, 352, 303],
    ["shoulders", "R", 222, 94, 58],
    ["back", "R", 194, 150, 128],
    ["forearms", "R", 236, 205, 176],
    ["hamstrings", "R", 194, 272, 236],
  ],
};
const SC = 0.86;
function fx(x: number): number {
  return 180 + (x - 168) * SC;
}
function fy(y: number): number {
  return y * SC;
}

interface RegionPiece {
  key: string;
  d: string;
  tf: string;
  fill: string;
  op: number;
  tag: Tag;
}
interface Callout {
  tag: Tag;
  name: string;
  status: string;
  tColor: string;
  fill: string;
  x: number;
  y: number;
  dx: number;
  dy: number;
  line: string;
  aria: string;
}

function buildDiagram(
  view: "front" | "back",
  info: Record<Tag, TagInfo>,
  okF: (tag: Tag) => boolean,
  labelFor: (tag: Tag) => string,
  aria: { toRecover: string; ready: string; openExercises: string }
) {
  const regions: RegionPiece[] = [];
  RG[view].forEach(([tag, ds]) => {
    ds.forEach((d, i) => {
      both(d).forEach((p, j) => {
        regions.push({ key: `${tag}-${i}-${j}`, d: p.d, tf: p.tf, fill: info[tag].fill, op: okF(tag) ? 1 : 0.14, tag });
      });
    });
  });
  const calls: Callout[] = CL[view]
    .filter((r) => okF(r[0]))
    .map(([tag, side, x, y, cy]) => {
      const isL = side === "L";
      const px = isL ? 2 : 266;
      const dx = fx(isL ? 336 - x : x);
      const dy = fy(y);
      const ex = isL ? px + 92 : px;
      const inf = info[tag];
      return {
        tag,
        name: labelFor(tag),
        status: inf.status,
        tColor: inf.tColor,
        fill: inf.fill,
        x: px,
        y: cy - 19,
        dx,
        dy,
        line: `${ex},${cy} ${dx.toFixed(1)},${cy} ${dx.toFixed(1)},${dy.toFixed(1)}`,
        aria: `${labelFor(tag)}, ${inf.hl > 0 ? inf.status + " " + aria.toRecover : aria.ready}. ${aria.openExercises}`,
      };
    });
  return { regions, calls };
}

export const MuscleRecovery = memo(function MuscleRecovery({ sessions }: { sessions: SessionDto[] }) {
  const navigate = useNavigate();
  const { t, tRaw } = useT();
  const labelFor = (tag: Tag) => tRaw(`muscles.${tag}`);
  const [view, setView] = useState<"front" | "back">("front");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [soreFilter, setSoreFilter] = useState<Soreness>("all");
  const [muscleFilter, setMuscleFilter] = useState<Tag[]>([]);
  const [menuTag, setMenuTag] = useState<Tag | null>(null);
  // Separate from menuTag's lifecycle: the glow highlight should stay lit
  // while the bottom sheet is open and fade back out only once it closes,
  // not flicker if menuTag churns for any other reason.
  const [selectedTag, setSelectedTag] = useState<Tag | null>(null);
  const [exercises, setExercises] = useState<Exercise[]>([]);

  // In-place pinch/+- zoom over the diagram (not a separate full-screen
  // view) — matches the reference app's "Explore" body picker: a -/1.0x/+
  // control under the diagram, pinch-to-zoom, drag-to-pan once zoomed in,
  // single-finger swipe still flips front/back while at 1.0x.
  const MAX_SCALE = 3;
  const ZOOM_STEP = 0.2;
  const [scale, setScale] = useState(1);
  const [tx, setTx] = useState(0);
  const [ty, setTy] = useState(0);
  const diagramWrapRef = useRef<HTMLDivElement>(null);
  const pinchStartDist = useRef(0);
  const pinchStartScale = useRef(1);
  const pinchStartTx = useRef(0);
  const pinchStartTy = useRef(0);
  const pinchAnchor = useRef<{ x: number; y: number } | null>(null);
  const panStart = useRef<{ x: number; y: number; tx: number; ty: number } | null>(null);
  const swipeStart = useRef<{ x: number; y: number } | null>(null);

  function clampPan(nextScale: number, x: number, y: number) {
    const bound = (nextScale - 1) * 160;
    return { x: Math.max(-bound, Math.min(bound, x)), y: Math.max(-bound, Math.min(bound, y)) };
  }

  function dist(touches: React.TouchList) {
    const [a, b] = [touches[0], touches[1]];
    return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  }

  function handleDiagramTouchStart(e: React.TouchEvent) {
    if (e.touches.length === 2) {
      pinchStartDist.current = dist(e.touches);
      pinchStartScale.current = scale;
      pinchStartTx.current = tx;
      pinchStartTy.current = ty;
      const rect = diagramWrapRef.current?.getBoundingClientRect();
      const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
      const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      pinchAnchor.current = rect ? { x: midX - (rect.left + rect.width / 2), y: midY - (rect.top + rect.height / 2) } : { x: 0, y: 0 };
      panStart.current = null;
      swipeStart.current = null;
      return;
    }
    if (scale > 1.01) {
      panStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, tx, ty };
    } else {
      swipeStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    }
  }

  function handleDiagramTouchMove(e: React.TouchEvent) {
    if (e.touches.length === 2 && pinchStartDist.current > 0 && pinchAnchor.current) {
      e.preventDefault();
      const nextScale = Math.min(MAX_SCALE, Math.max(1, pinchStartScale.current * (dist(e.touches) / pinchStartDist.current)));
      const ratio = nextScale / pinchStartScale.current;
      const next = clampPan(nextScale, pinchAnchor.current.x * (1 - ratio) + pinchStartTx.current * ratio, pinchAnchor.current.y * (1 - ratio) + pinchStartTy.current * ratio);
      setTx(next.x);
      setTy(next.y);
      setScale(nextScale);
      return;
    }
    if (panStart.current) {
      e.preventDefault();
      const dx = e.touches[0].clientX - panStart.current.x;
      const dy = e.touches[0].clientY - panStart.current.y;
      const next = clampPan(scale, panStart.current.tx + dx, panStart.current.ty + dy);
      setTx(next.x);
      setTy(next.y);
    }
  }

  function handleDiagramTouchEnd(e: React.TouchEvent) {
    pinchStartDist.current = 0;
    pinchAnchor.current = null;
    panStart.current = null;
    if (scale <= 1.01) {
      setTx(0);
      setTy(0);
    }
    if (swipeStart.current && e.changedTouches.length === 1 && scale <= 1.01) {
      const dx = e.changedTouches[0].clientX - swipeStart.current.x;
      const dy = e.changedTouches[0].clientY - swipeStart.current.y;
      swipeStart.current = null;
      if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.3) {
        setView((v) => (v === "front" ? "back" : "front"));
      }
    }
  }

  function stepScale(delta: number) {
    const next = Math.min(MAX_SCALE, Math.max(1, Math.round((scale + delta) * 10) / 10));
    const ratio = next / scale;
    setScale(next);
    if (next <= 1.01) {
      setTx(0);
      setTy(0);
    } else {
      const panned = clampPan(next, tx * ratio, ty * ratio);
      setTx(panned.x);
      setTy(panned.y);
    }
  }

  useEffect(() => {
    getExercises().then(setExercises).catch(() => {});
  }, []);

  const info = useMemo(() => computeMuscleInfo(sessions), [sessions]);

  const okF = (tag: Tag) => (soreFilter === "all" || sorenessOf(info[tag].hl) === soreFilter) && (muscleFilter.length === 0 || muscleFilter.includes(tag));
  const ariaStrings = { toRecover: t("recovery.readyToRecover"), ready: t("recovery.readyNow"), openExercises: t("recovery.openExercises") };
  const { regions, calls } = useMemo(() => buildDiagram(view, info, okF, labelFor, ariaStrings), [view, info, soreFilter, muscleFilter]);

  const ready = GRANULAR.filter((t) => info[t].hl <= 0);
  const headline = ready.length
    ? `${t("recovery.readyToTrain")} ${ready.slice(0, 4).map((tag) => labelFor(tag)).join(", ")}`
    : t("recovery.everythingRecovering");
  const activeFilterCount = (soreFilter !== "all" ? 1 : 0) + muscleFilter.length;
  const shownCount = GRANULAR.filter(okF).length;

  function toggleMuscleFilter(tag: Tag) {
    setMuscleFilter((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  }

  function renderDiagramSvg() {
    return (
      <svg
        viewBox="0 0 360 346"
        className="w-full mx-auto block"
        style={{ overflow: "visible", userSelect: "none" }}
      >
        <g transform="translate(180 0) scale(.86) translate(-168 0)">
          <ellipse cx="168" cy="30" rx="17" ry="21" style={{ fill: "var(--color-neutral-800)" }} />
          <rect x="161" y="50" width="14" height="16" rx="3" style={{ fill: "var(--color-neutral-800)" }} />
          {BASE.map((b, i) => (
            <path key={i} d={b.d} transform={b.tf} style={{ fill: "var(--color-neutral-800)" }} />
          ))}
          {regions.map((r) => {
            const isSelected = selectedTag === r.tag;
            const dimmed = selectedTag != null && !isSelected;
            return (
              <path
                key={r.key}
                d={r.d}
                transform={r.tf}
                onClick={() => selectMuscle(r.tag)}
                style={{
                  fill: dimmed ? "var(--color-neutral-800)" : r.fill,
                  opacity: r.op,
                  stroke: "var(--color-surface)",
                  strokeWidth: 1,
                  strokeLinejoin: "round",
                  cursor: "pointer",
                  filter: isSelected ? `drop-shadow(0 0 7px ${r.fill}) drop-shadow(0 0 14px ${r.fill})` : "none",
                  transition: "fill .6s ease, filter .6s ease, opacity .3s",
                }}
              />
            );
          })}
        </g>
        {calls.map((c) => {
          const isSelected = selectedTag === c.tag;
          const dimmed = selectedTag != null && !isSelected;
          return (
          <g key={c.tag} onClick={() => selectMuscle(c.tag)} role="button" aria-label={c.aria} style={{ cursor: "pointer" }}>
            <polyline points={c.line} style={{ fill: "none", stroke: "var(--color-neutral-600)", strokeWidth: 1 }} />
            <circle
              cx={c.dx}
              cy={c.dy}
              r="4.5"
              style={{
                fill: dimmed ? "var(--color-neutral-800)" : c.fill,
                stroke: "var(--color-surface)",
                strokeWidth: 2,
                filter: isSelected ? `drop-shadow(0 0 6px ${c.fill})` : "none",
                transition: "fill .6s ease, filter .6s ease",
              }}
            />
            <rect x={c.x} y={c.y} width="92" height="38" rx="12" style={{ fill: "var(--color-neutral-900)", stroke: "var(--color-neutral-800)", strokeWidth: 1 }} />
            <foreignObject x={c.x} y={c.y} width="92" height="38" style={{ pointerEvents: "none" }}>
              <div style={{ height: 38, boxSizing: "border-box", padding: "0 10px", display: "flex", alignItems: "center", gap: 4, fontFamily: "inherit" }}>
                <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 1, lineHeight: 1.15 }}>
                  <span style={{ fontSize: 12, fontWeight: 600, color: "var(--color-text)" }}>{c.name}</span>
                  <span style={{ fontSize: 11, fontWeight: 600, color: c.tColor }}>{c.status}</span>
                </div>
                <span style={{ fontSize: 14, color: "var(--color-neutral-500)" }}>›</span>
              </div>
            </foreignObject>
          </g>
          );
        })}
      </svg>
    );
  }

  function selectMuscle(tag: Tag) {
    setSelectedTag(tag);
    setMenuTag(tag);
  }

  return (
    <div className="relative mx-4 rounded-[24px] p-3.5 flex flex-col gap-2 animate-gt-rise" style={{ background: "var(--color-surface)" }}>
      <div className="flex items-center gap-2">
        <span className="flex-1 flex items-center gap-1.5 text-[15px] font-semibold">
          <Pulse size={16} weight="fill" color="var(--color-accent)" />
          {t("recovery.muscleRecovery")}
          <ChartInfoButton
            title={t("recovery.muscleRecovery")}
            description={t("recovery.muscleRecoveryDesc")}
          />
        </span>
        <button
          onClick={() => setFiltersOpen((v) => !v)}
          aria-label={t("recovery.filters")}
          className="relative w-8 h-8 rounded-full flex items-center justify-center shrink-0"
          style={{ background: activeFilterCount || filtersOpen ? "var(--neon)" : "var(--color-neutral-900)", color: activeFilterCount || filtersOpen ? "#0a0a0a" : "var(--color-neutral-300)" }}
        >
          <SlidersHorizontal size={15} weight="bold" />
          {activeFilterCount > 0 && (
            <span
              className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full flex items-center justify-center text-[10px] font-bold"
              style={{ background: "var(--color-text)", color: "var(--color-bg)" }}
            >
              {activeFilterCount}
            </span>
          )}
        </button>
      </div>

      {filtersOpen && (
        <MuscleRecoveryFilterSheet
          soreFilter={soreFilter}
          onSetSoreFilter={setSoreFilter}
          muscleFilter={muscleFilter}
          onToggleMuscle={toggleMuscleFilter}
          onClear={() => {
            setSoreFilter("all");
            setMuscleFilter([]);
          }}
          onClose={() => setFiltersOpen(false)}
          labelFor={labelFor}
          resultCount={shownCount}
          totalCount={GRANULAR.length}
          exercises={exercises}
        />
      )}

      {activeFilterCount > 0 && (
        <span className="text-xs" style={{ color: "var(--color-accent)" }}>
          {t("recovery.showing")} {shownCount} {t("recovery.of")} {GRANULAR.length} {t("recovery.musclesWord")} · {t("recovery.switchToSeeRest")}
        </span>
      )}

      <span className="text-[13px] leading-snug text-balance" style={{ color: "var(--color-neutral-300)" }}>
        {headline}
      </span>

      {/* In-place pinch/+- zoom, same mechanic as the reference app's body
          picker: the diagram itself scales/pans within a clipped viewport
          instead of opening a separate full-screen view. */}
      <div
        ref={diagramWrapRef}
        className="relative mx-auto overflow-hidden"
        style={{ width: "100%", maxWidth: 420, aspectRatio: "360 / 346", touchAction: scale > 1.01 ? "none" : "pan-y" }}
        onTouchStart={handleDiagramTouchStart}
        onTouchMove={handleDiagramTouchMove}
        onTouchEnd={handleDiagramTouchEnd}
      >
        <div
          style={{
            width: "100%",
            height: "100%",
            transform: `translate(${tx}px, ${ty}px) scale(${scale})`,
            transformOrigin: "center center",
          }}
        >
          {renderDiagramSvg()}
        </div>
      </div>

      <div className="flex justify-center">
        <div className="flex items-center gap-3 h-9 px-3 rounded-full" style={{ background: "var(--color-neutral-900)" }}>
          <button onClick={() => stepScale(-ZOOM_STEP)} disabled={scale <= 1.01} aria-label="Zoom out" className="w-6 h-6 flex items-center justify-center disabled:opacity-30" style={{ color: "var(--color-neutral-300)" }}>
            <Minus size={14} weight="bold" />
          </button>
          <span className="text-xs font-semibold tabular-nums" style={{ color: "var(--color-neutral-300)", minWidth: 28, textAlign: "center" }}>
            {scale.toFixed(1)}x
          </span>
          <button onClick={() => stepScale(ZOOM_STEP)} disabled={scale >= MAX_SCALE - 0.01} aria-label="Zoom in" className="w-6 h-6 flex items-center justify-center disabled:opacity-30" style={{ color: "var(--color-neutral-300)" }}>
            <Plus size={14} weight="bold" />
          </button>
        </div>
      </div>

      {/* Front/back toggle lives directly under the body diagram it controls,
          not up in the header row — same idea as a tab strip sitting right
          under the content it switches. */}
      <SwapToggle value={view} options={["front", "back"] as const} labels={{ front: tRaw("recovery.front"), back: tRaw("recovery.back") }} onChange={setView} />

      <div className="flex flex-wrap gap-x-3.5 gap-y-1 justify-center text-[11px]" style={{ color: "var(--color-neutral-400)" }}>
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full" style={{ background: RED, boxShadow: "inset 0 0 0 1px var(--color-neutral-700)" }} />
          {t("recovery.soreRest")}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full" style={{ background: ORG, boxShadow: "inset 0 0 0 1px var(--color-neutral-700)" }} />
          {t("recovery.under24hLeft")}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full" style={{ background: WHT, boxShadow: "inset 0 0 0 1px var(--color-neutral-700)" }} />
          {t("recovery.ready")}
        </span>
      </div>
      <button onClick={() => navigate("/workout/builder")} className="btn-primary w-full h-[46px] text-sm flex items-center justify-center gap-2 mt-0.5">
        <MagicWand size={16} weight="bold" /> {t("recovery.buildWorkoutCta")}
      </button>

      {menuTag && (
        <MuscleMenu
          tag={menuTag}
          onClose={() => {
            setMenuTag(null);
            setSelectedTag(null);
          }}
          onNewWorkout={() => {
            navigate(`/workout/muscle/${menuTag}/start`);
            setMenuTag(null);
            setSelectedTag(null);
          }}
          onAppend={() => {
            navigate(`/workout/muscle/${menuTag}/append`);
            setMenuTag(null);
            setSelectedTag(null);
          }}
          onBrowse={() => {
            navigate(`/workout/library?muscle=${menuTag}`);
            setMenuTag(null);
            setSelectedTag(null);
          }}
        />
      )}
    </div>
  );
});

// Tapping a muscle opens the design's 3-option bottom sheet (ported from the
// handoff's `go = tag => () => this.menu(...)`). This stays a lightweight
// bottom sheet (not a route) — it's a tiny menu, not a "workout building"
// screen, same category as every other `DropdownMenu` in the app. Its three
// destinations are real routes, though (see `onNewWorkout`/`onAppend`/
// `onBrowse` above).
function MuscleMenu({
  tag,
  onClose,
  onNewWorkout,
  onAppend,
  onBrowse,
}: {
  tag: Tag;
  onClose: () => void;
  onNewWorkout: () => void;
  onAppend: () => void;
  onBrowse: () => void;
}) {
  const { t, tRaw } = useT();
  const muscleName = tRaw(`muscles.${tag}`);
  const items = [
    { icon: PlusCircle, label: t("recovery.addToNewWorkout"), onSelect: onNewWorkout },
    { icon: ListPlus, label: t("recovery.appendToExisting"), onSelect: onAppend },
    { icon: Books, label: `${t("recovery.justBrowse")} ${muscleName} ${t("recovery.exercisesWord")}`, onSelect: onBrowse },
  ];
  return (
    <div className="fixed inset-0 z-50 flex items-end animate-gt-fade" style={{ background: "rgba(0,0,0,.6)" }} onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="w-full max-w-lg mx-auto flex flex-col gap-1.5 p-4 pb-5 animate-gt-sheet" style={{ background: "var(--color-surface)", borderRadius: "24px 24px 0 0" }}>
        <div className="w-9 h-1 rounded-full mx-auto mb-1.5" style={{ background: "var(--color-neutral-700)" }} />
        <div className="text-lg font-semibold px-1 mb-1">{muscleName}</div>
        {items.map(({ icon: Icon, label, onSelect }) => (
          <button key={label} onClick={onSelect} className="flex items-center gap-3 p-3 rounded-2xl text-left" style={{ background: "var(--color-neutral-900)" }}>
            <span className="w-10 h-10 rounded-full flex items-center justify-center shrink-0" style={{ background: "var(--color-surface)" }}>
              <Icon size={19} color="var(--color-accent)" />
            </span>
            <span className="text-sm font-medium">{label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
