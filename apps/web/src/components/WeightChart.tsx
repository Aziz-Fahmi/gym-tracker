import { memo, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { addBodyMetric, BodyMetricLogDto, deleteBodyMetric, updateBodyMetric } from "../api";
import { toDisplayWeight, toStoredWeight, WeightUnit } from "../lib/units";
import { formatDateEU } from "../lib/dateFormat";
import { useConfirm } from "./ConfirmDialog";
import { WeightPicker } from "./WeightPicker";
import { ProgressPhotoCompare } from "./ProgressPhotoCompare";
import { ImageCropper } from "./ImageCropper";
import { BodyweightEntriesSheet } from "./BodyweightEntriesSheet";
import { ArrowLeft, Camera, Images, Plus, Scales } from "@phosphor-icons/react";
import { ChartInfoButton } from "./ChartInfo";
import { EmptyState } from "./FeedSection";

interface Point {
  id: string;
  date: string;
  weight: number;
  imageUrl: string | null;
}

const SERIES_COLOR = "var(--color-accent)"; // flips to the light-theme's darker olive automatically
const WIDTH = 360;
const HEIGHT = 210;
// Extra top padding vs. other charts in this app — every shown point gets a
// two-line (weight + date) label stacked above it, which needs headroom the
// y-axis-ticks-only charts (WorkoutFrequencyChart, etc.) don't need.
const PAD = { top: 34, right: 14, bottom: 26, left: 36 };

function formatShortDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

// Thins out which points get an on-chart label so they don't overlap on a
// long history — same "every Nth, always show the last" approach as
// WorkoutFrequencyChart's shouldShowLabel.
function shouldShowPointLabel(index: number, total: number): boolean {
  if (total <= 6) return true;
  const step = Math.max(1, Math.ceil(total / 6));
  return index % step === 0 || index === total - 1;
}

const WEEKLY_AVG_KEY = "gym-tracker-weight-weekly-avg";

const RANGE_OPTIONS: Array<{ label: string; days: number }> = [
  { label: "1M", days: 30 },
  { label: "3M", days: 90 },
  { label: "6M", days: 180 },
  { label: "1Y", days: 365 },
  { label: "All", days: Infinity },
];

export const WeightChart = memo(function WeightChart({
  logs,
  unit,
  onChanged,
  extraComparePhotos = [],
}: {
  logs: BodyMetricLogDto[];
  unit: WeightUnit;
  onChanged: () => void;
  // Workout-finish photos (no bodyweight tied to that moment) — the user
  // asked for Compare to also draw from these, not just dedicated
  // bodyweight-log photos, since that's realistically where most people's
  // progress photos end up.
  extraComparePhotos?: Array<{ id: string; date: string; imageUrl: string }>;
}) {
  const { confirm, dialog } = useConfirm();
  const [rangeDays, setRangeDays] = useState(90);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  // Default on, remembered per device — toggled from inside the chart's info
  // popup rather than a separate button on the chart itself, since it's a
  // "how is this drawn" setting, not a primary action. Flipping the switch
  // only moves `pendingWeeklyAvg`; the chart itself (and localStorage) only
  // picks it up once Save is tapped, which only appears once the two values
  // actually differ.
  const [showWeeklyAvg, setShowWeeklyAvg] = useState(() => {
    try {
      return localStorage.getItem(WEEKLY_AVG_KEY) !== "0";
    } catch {
      return true;
    }
  });
  const [pendingWeeklyAvg, setPendingWeeklyAvg] = useState(showWeeklyAvg);
  function saveWeeklyAvgPref() {
    setShowWeeklyAvg(pendingWeeklyAvg);
    try {
      localStorage.setItem(WEEKLY_AVG_KEY, pendingWeeklyAvg ? "1" : "0");
    } catch {
      // ignore — worst case the preference just doesn't persist
    }
  }
  // Adding a new entry is a two-step flow: pick the weight (addStep
  // "weight"), then decide whether to attach a progress photo before the
  // entry is actually saved (addStep "photo") — not a prompt shown after the
  // fact, so there's one clear "did I save this right" moment instead of two.
  const [addStep, setAddStep] = useState<"closed" | "weight" | "photo">("closed");
  const [pendingWeight, setPendingWeight] = useState<number | null>(null);
  const [stagedPhoto, setStagedPhoto] = useState<string | null>(null);
  // The parent's `logs` prop only reflects the new entry once its own
  // onChanged()-triggered refetch resolves — previously that left a visible
  // gap where the just-saved weight didn't appear until something else
  // re-rendered the page. Stashing it here too means it shows immediately;
  // once the real `logs` catches up (same id) the dedupe below drops the
  // optimistic copy with no visible change.
  const [optimisticLogs, setOptimisticLogs] = useState<BodyMetricLogDto[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [showCompare, setShowCompare] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cropJob, setCropJob] = useState<{ src: string; isObjectUrl: boolean; onDone: (dataUrl: string) => void } | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  // Every photo a user picks for a bodyweight entry goes through the crop
  // tool first (an object URL is enough for the cropper's <img> — no need to
  // read the whole file into a data URL just to display it).
  function startCrop(file: File, onDone: (dataUrl: string) => void) {
    setCropJob({ src: URL.createObjectURL(file), isObjectUrl: true, onDone });
  }

  // Re-opens the crop tool on a photo that's already saved — the stored
  // value is a data URL already, so it can go straight into the cropper's
  // <img> with no object URL (and nothing to revoke after).
  function recrop(id: string, existingUrl: string) {
    setCropJob({
      src: existingUrl,
      isObjectUrl: false,
      onDone: (dataUrl) => updateBodyMetric(id, { imageUrl: dataUrl }).then(onChanged).catch((e) => setError((e as Error).message)),
    });
  }

  function closeCrop() {
    if (cropJob?.isObjectUrl) URL.revokeObjectURL(cropJob.src);
    setCropJob(null);
  }

  function attachPhoto(id: string, file: File) {
    startCrop(file, (dataUrl) => {
      updateBodyMetric(id, { imageUrl: dataUrl }).then(onChanged).catch((e) => setError((e as Error).message));
    });
  }

  async function removePhoto(id: string) {
    const ok = await confirm("Remove this progress photo? The weight entry itself is kept.");
    if (!ok) return;
    try {
      await updateBodyMetric(id, { imageUrl: null });
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // `logs` are always stored in canonical kg — convert once here so every
  // downstream calculation (chart geometry, ticks, tooltip, list rows) just
  // works in the user's current display unit without further conversion.
  const effectiveLogs = useMemo(() => {
    const ids = new Set(logs.map((l) => l.id));
    return [...logs, ...optimisticLogs.filter((l) => !ids.has(l.id))];
  }, [logs, optimisticLogs]);

  const allPoints: Point[] = useMemo(
    () =>
      effectiveLogs
        .filter((l) => l.weight != null)
        .map((l) => ({ id: l.id, date: l.date, weight: toDisplayWeight(l.weight as number, unit), imageUrl: l.imageUrl }))
        .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()),
    [effectiveLogs, unit]
  );

  const photosWithImages = useMemo(
    () => allPoints.filter((p): p is Point & { imageUrl: string } => !!p.imageUrl),
    [allPoints]
  );

  const comparePhotos = useMemo(
    () => [
      ...photosWithImages.map((p) => ({ id: p.id, date: p.date, imageUrl: p.imageUrl, weight: p.weight as number | null })),
      ...extraComparePhotos.map((p) => ({ id: p.id, date: p.date, imageUrl: p.imageUrl, weight: null as number | null })),
    ],
    [photosWithImages, extraComparePhotos]
  );

  const points = useMemo(() => {
    if (rangeDays === Infinity) return allPoints;
    const since = Date.now() - rangeDays * 86400000;
    return allPoints.filter((p) => new Date(p.date).getTime() >= since);
  }, [allPoints, rangeDays]);

  const { path, coords, minY, maxY } = useMemo(() => buildPath(points), [points]);
  const yTicks = buildYTicks(minY, maxY);
  // One group per calendar week (Monday-start) that actually has an entry —
  // a week with nothing logged just doesn't produce a group, so no
  // separator/label appears for it, per the user's explicit "if there is no
  // entries in that week nothing will show."
  const weekGroups = useMemo(() => {
    const order: string[] = [];
    const byKey = new Map<string, number[]>();
    points.forEach((p, i) => {
      const key = mondayWeekKey(p.date);
      if (!byKey.has(key)) {
        byKey.set(key, []);
        order.push(key);
      }
      byKey.get(key)!.push(i);
    });
    return order.map((key) => {
      const idxs = byKey.get(key)!;
      return { firstIdx: idxs[0], lastIdx: idxs[idxs.length - 1], avg: idxs.reduce((s, i) => s + points[i].weight, 0) / idxs.length };
    });
  }, [points]);
  const weekMarkers = useMemo(() => {
    if (!showWeeklyAvg || coords.length === 0) return { separators: [] as number[], labels: [] as { x: number; avg: number }[] };
    const separators: number[] = [];
    const labels = weekGroups.map((g, gi) => {
      if (gi > 0) separators.push((coords[weekGroups[gi - 1].lastIdx].x + coords[g.firstIdx].x) / 2);
      return { x: (coords[g.firstIdx].x + coords[g.lastIdx].x) / 2, avg: g.avg };
    });
    return { separators, labels };
  }, [weekGroups, coords, showWeeklyAvg]);
  const latest = points[points.length - 1];
  const hovered = hoverIndex !== null && coords[hoverIndex] ? { point: points[hoverIndex], coord: coords[hoverIndex] } : null;

  function handlePointerMove(e: React.PointerEvent<SVGSVGElement>) {
    if (!svgRef.current || coords.length === 0) return;
    const rect = svgRef.current.getBoundingClientRect();
    const xInSvg = ((e.clientX - rect.left) / rect.width) * WIDTH;
    let nearest = 0;
    let nearestDist = Infinity;
    coords.forEach((c, i) => {
      const d = Math.abs(c.x - xInSvg);
      if (d < nearestDist) {
        nearestDist = d;
        nearest = i;
      }
    });
    setHoverIndex(nearest);
  }

  async function handleFinishAdd(value: number, imageUrl: string | null) {
    setBusy(true);
    setError(null);
    try {
      const created = await addBodyMetric({ weight: toStoredWeight(value, unit), date: new Date().toISOString(), imageUrl });
      setOptimisticLogs((o) => [...o, created]);
      setAddStep("closed");
      setPendingWeight(null);
      setStagedPhoto(null);
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  // Matches the design's `editBw` — editing an existing entry reopens the
  // same ruler picker rather than a separate inline form, just pre-filled
  // and only touching weight (the date/photo stay as logged).
  async function handleEditSave(id: string, value: number) {
    setBusy(true);
    setError(null);
    try {
      await updateBodyMetric(id, { weight: toStoredWeight(value, unit) });
      setEditingId(null);
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(p: Point) {
    const ok = await confirm(`Delete the bodyweight entry from ${formatDateEU(p.date)}?`);
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      await deleteBodyMetric(p.id);
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-[20px] p-3.5" style={{ background: "var(--color-surface)" }}>
      {error && (
        <p className="text-xs mb-2" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      {/* Range pills on their own row. */}
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-[3px] flex-wrap">
          {RANGE_OPTIONS.map((opt) => (
            <button
              key={opt.label}
              onClick={() => setRangeDays(opt.days)}
              className="h-7 px-2.5 rounded-full text-xs font-semibold"
              style={{ background: rangeDays === opt.days ? "var(--neon)" : "var(--color-neutral-900)", color: rangeDays === opt.days ? "#0a0a0a" : "var(--color-neutral-300)" }}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <ChartInfoButton
          title="Bodyweight"
          description="Your logged bodyweight over time, filtered to the selected range. Tap or drag across the line to see the exact weight and date at any point; the shaded area just fills the space under the line for readability, it has no separate meaning. The thin vertical lines mark week boundaries, with that week's average weight shown above it (only for weeks you actually logged something in)."
          extra={
            <div className="flex flex-col gap-2 mt-1">
              <button
                onClick={() => setPendingWeeklyAvg((v) => !v)}
                className="flex items-center justify-between gap-3"
              >
                <span className="text-[13px]" style={{ color: "var(--color-neutral-300)" }}>
                  Show weekly average
                </span>
                {/* Padded flex box with the knob as a normal flex child (not
                    absolute+transform) — the knob can never render outside
                    the pill since the box model itself constrains it. */}
                <span
                  className="shrink-0 w-9 h-5 rounded-full p-0.5 flex transition-colors"
                  style={{ background: pendingWeeklyAvg ? "var(--neon)" : "var(--color-neutral-700)" }}
                >
                  <span
                    className="w-4 h-4 rounded-full bg-white transition-[margin]"
                    style={{ marginLeft: pendingWeeklyAvg ? "auto" : 0 }}
                  />
                </span>
              </button>
              {pendingWeeklyAvg !== showWeeklyAvg && (
                <button onClick={saveWeeklyAvgPref} className="btn-primary h-8 text-sm">
                  Save
                </button>
              )}
            </div>
          }
        />
      </div>

      {points.length === 0 ? (
        allPoints.length === 0 ? (
          <EmptyState
            icon={Scales}
            title="No bodyweight logged"
            message="Log your weight to start tracking it over time."
            action={{ label: "Log weight", onClick: () => setAddStep("weight") }}
          />
        ) : (
          <EmptyState icon={Scales} title="No entries in this range" message="Try a wider time range to see your logged weight." />
        )
      ) : (
        <svg
          ref={svgRef}
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          // `touch-pan-y` (not `touch-none`) — the old `touch-none` blocked
          // ALL touch gestures on the chart, including the page's own
          // vertical scroll, so a finger that landed on the line while
          // scrolling the page got stuck there instead of continuing to pan.
          // Vertical scrolling now passes through natively; the hover
          // tooltip only needs horizontal pointer tracking anyway.
          className="w-full touch-pan-y"
          onPointerMove={handlePointerMove}
          onPointerLeave={() => setHoverIndex(null)}
          role="img"
          aria-label={`Bodyweight over time, latest ${latest?.weight}${unit}`}
        >
          {yTicks.map((t) => {
            const y = yToPx(t, minY, maxY);
            return (
              <g key={t}>
                <line x1={PAD.left} x2={WIDTH - PAD.right} y1={y} y2={y} stroke="var(--color-neutral-800)" strokeWidth={1} />
                <text x={PAD.left - 6} y={y + 3} textAnchor="end" fontSize={10} fill="var(--color-neutral-500)">
                  {t}
                </text>
              </g>
            );
          })}

          <line
            x1={PAD.left}
            x2={WIDTH - PAD.right}
            y1={HEIGHT - PAD.bottom}
            y2={HEIGHT - PAD.bottom}
            stroke="var(--color-neutral-700)"
            strokeWidth={1}
          />

          {coords.length > 0 && (
            <polygon
              points={`${coords[0].x},${HEIGHT - PAD.bottom} ${coords.map((c) => `${c.x},${c.y}`).join(" ")} ${coords[coords.length - 1].x},${HEIGHT - PAD.bottom}`}
              fill="var(--color-accent-900)"
              className="animate-gt-fade"
            />
          )}

          {weekMarkers.separators.map((x, i) => (
            <line key={i} x1={x} x2={x} y1={PAD.top} y2={HEIGHT - PAD.bottom} stroke="var(--color-neutral-800)" strokeWidth={1} strokeDasharray="2,2" />
          ))}

          <path
            d={path}
            fill="none"
            stroke={SERIES_COLOR}
            strokeWidth={1.5}
            strokeLinecap="round"
            strokeLinejoin="round"
            pathLength={1}
            strokeDasharray={1}
            className="animate-gt-draw"
          />

          {coords.map((c, i) => {
            const isLast = i === coords.length - 1;
            return (
              <g key={points[i].id}>
                <circle
                  cx={c.x}
                  cy={c.y}
                  r={isLast ? 4 : 2.5}
                  fill={SERIES_COLOR}
                  stroke="var(--color-surface)"
                  strokeWidth={isLast ? 2 : 1.5}
                  className={isLast ? "animate-gt-pop" : undefined}
                />
                {shouldShowPointLabel(i, coords.length) && (
                  // `paintOrder="stroke"` + a surface-colored stroke behind
                  // the white fill keeps the label legible regardless of
                  // what's under it (grid lines, the area fill, the line
                  // itself) in both themes, rather than a CSS text-shadow
                  // (which <text> doesn't support).
                  <text
                    x={c.x}
                    y={c.y - 10}
                    textAnchor="middle"
                    fontSize={10}
                    fontWeight={700}
                    fill="#ffffff"
                    stroke="var(--color-surface)"
                    strokeWidth={3}
                    paintOrder="stroke"
                  >
                    {points[i].weight}
                  </text>
                )}
              </g>
            );
          })}

          {/* Dates live on their own x-axis row (like WorkoutFrequencyChart's
              week labels), not stacked under each weight value — keeps each
              point's label to one line and reads as an actual axis. */}
          {coords.map((c, i) =>
            shouldShowPointLabel(i, coords.length) ? (
              <text
                key={`date-${points[i].id}`}
                x={c.x}
                y={HEIGHT - PAD.bottom + 14}
                textAnchor="middle"
                fontSize={9}
                fill="var(--color-neutral-500)"
              >
                {formatShortDate(points[i].date)}
              </text>
            ) : null
          )}

          {weekMarkers.labels.map((l, i) => (
            <text
              key={i}
              x={l.x}
              y={14}
              textAnchor="middle"
              fontSize={9}
              fontWeight={600}
              fill="var(--color-neutral-400)"
              stroke="var(--color-surface)"
              strokeWidth={3}
              paintOrder="stroke"
            >
              {Math.round(l.avg * 10) / 10}
            </text>
          ))}

          {hovered && (
            <>
              <line
                x1={hovered.coord.x}
                x2={hovered.coord.x}
                y1={PAD.top}
                y2={HEIGHT - PAD.bottom}
                stroke="var(--color-neutral-500)"
                strokeWidth={1}
                strokeDasharray="2,2"
              />
              <circle cx={hovered.coord.x} cy={hovered.coord.y} r={4} fill={SERIES_COLOR} stroke="var(--color-surface)" strokeWidth={2} />
            </>
          )}

          <rect
            x={PAD.left}
            y={PAD.top}
            width={WIDTH - PAD.left - PAD.right}
            height={HEIGHT - PAD.top - PAD.bottom}
            fill="transparent"
          />
        </svg>
      )}

      {hovered && (
        <div className="mt-2 text-xs rounded-lg px-2 py-1.5 inline-flex items-center gap-2" style={{ background: "var(--color-neutral-900)" }}>
          <span className="inline-block w-3 h-0.5" style={{ backgroundColor: SERIES_COLOR }} />
          <span style={{ color: "var(--color-neutral-400)" }}>{formatShortDate(hovered.point.date)}</span>
          <span className="font-semibold tabular-nums">
            {hovered.point.weight} {unit}
          </span>
        </div>
      )}

      {/* Add is the prominent primary action, directly above the Compare/Edit
          entries pair below it — Compare and Edit entries are a matched
          secondary pair (or Edit entries alone, centered, when there aren't
          2+ photos to compare). */}
      <button onClick={() => setAddStep("weight")} className="btn-primary w-full h-11 text-sm flex items-center justify-center gap-1.5 mt-3">
        <Plus size={15} weight="bold" /> Add weight
      </button>

      {addStep === "weight" && (
        <WeightPicker
          unit={unit}
          initialValue={latest ? latest.weight : unit === "kg" ? 75 : 165}
          subtitle="Logged weights default to today. Use Edit entries below to backdate one."
          doneLabel="Next"
          thresholdId={`bodyweight-${unit}`}
          onDone={(value) => {
            setPendingWeight(value);
            setAddStep("photo");
          }}
          onCancel={() => setAddStep("closed")}
        />
      )}

      {addStep === "photo" &&
        pendingWeight != null &&
        createPortal(
          <div className="fixed inset-0 z-50" style={{ background: "var(--color-bg)" }}>
            <div className="h-full flex flex-col p-5 animate-gt-page" style={{ color: "var(--color-text)" }}>
              <button
                onClick={() => {
                  setAddStep("closed");
                  setPendingWeight(null);
                  setStagedPhoto(null);
                }}
                aria-label="Back"
                className="w-11 h-11 rounded-full flex items-center justify-center"
                style={{ background: "var(--color-surface)", color: "var(--color-text)" }}
              >
                <ArrowLeft size={18} />
              </button>

              <div className="flex flex-col items-center gap-2 text-center mt-4">
                <div className="text-[28px] font-semibold leading-tight" style={{ fontFamily: "var(--font-display)" }}>
                  Add a progress photo?
                </div>
                <div className="text-sm leading-snug max-w-[290px] text-balance" style={{ color: "var(--color-neutral-400)" }}>
                  Logged {pendingWeight} {unit} for today. Attach a photo now, or skip — you can always add one later from Edit entries.
                </div>
              </div>

              <div className="flex-1 flex flex-col items-center justify-center gap-4">
                {stagedPhoto ? (
                  <img src={stagedPhoto} alt="" className="w-40 h-52 object-cover rounded-2xl" />
                ) : (
                  <label
                    className="w-40 h-52 rounded-2xl flex flex-col items-center justify-center gap-2 cursor-pointer"
                    style={{ border: "1px dashed var(--color-neutral-700)", color: "var(--color-neutral-400)" }}
                  >
                    <Camera size={28} />
                    <span className="text-sm">Choose a photo</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) startCrop(file, (dataUrl) => setStagedPhoto(dataUrl));
                      }}
                    />
                  </label>
                )}
              </div>

              {stagedPhoto ? (
                <button disabled={busy} onClick={() => handleFinishAdd(pendingWeight, stagedPhoto)} className="btn-primary h-[60px] text-base">
                  Save
                </button>
              ) : (
                <button
                  disabled={busy}
                  onClick={() => handleFinishAdd(pendingWeight, null)}
                  className="h-[60px] text-base rounded-2xl"
                  style={{ background: "var(--color-surface)", color: "var(--color-neutral-300)" }}
                >
                  Skip
                </button>
              )}
            </div>
          </div>,
          document.body
        )}

      {editingId && (() => {
        const p = allPoints.find((pt) => pt.id === editingId);
        if (!p) return null;
        return (
          <WeightPicker
            unit={unit}
            initialValue={p.weight}
            title="Edit entry"
            subtitle={`Logged ${formatShortDate(p.date)}. Scroll the ruler to adjust.`}
            thresholdId={`bodyweight-${unit}`}
            onDone={(value) => handleEditSave(editingId, value)}
            onCancel={() => setEditingId(null)}
          />
        );
      })()}

      <div className="mt-3 flex items-center gap-2">
        {comparePhotos.length >= 2 && (
          <button
            onClick={() => setShowCompare(true)}
            className="flex-1 h-11 rounded-full text-sm font-semibold flex items-center justify-center gap-2"
            style={{ border: "1px solid var(--color-neutral-700)", color: "var(--color-text)" }}
          >
            <Images size={16} color="var(--color-accent)" /> Compare
          </button>
        )}
        <button
          onClick={() => setShowHistory((v) => !v)}
          className={comparePhotos.length >= 2 ? "flex-1 h-11 rounded-full text-sm font-semibold flex items-center justify-center gap-2" : "w-full h-11 rounded-full text-sm font-semibold flex items-center justify-center gap-2"}
          style={{ border: "1px solid var(--color-neutral-700)", color: "var(--color-text)" }}
        >
          {showHistory ? "Hide entries" : "Edit entries"}
        </button>
      </div>

      {showHistory && (
        <BodyweightEntriesSheet
          points={allPoints}
          unit={unit}
          onClose={() => setShowHistory(false)}
          onEditWeight={(id) => setEditingId(id)}
          onCropPhoto={(id, url) => recrop(id, url)}
          onPickPhoto={(id, file) => attachPhoto(id, file)}
          onRemovePhoto={(id) => removePhoto(id)}
          onDelete={(p) => handleDelete(p)}
        />
      )}

      {showCompare && <ProgressPhotoCompare photos={comparePhotos} unit={unit} onClose={() => setShowCompare(false)} />}
      {cropJob && (
        <ImageCropper
          src={cropJob.src}
          aspect={3 / 4}
          onCancel={closeCrop}
          onDone={(dataUrl) => {
            const onDone = cropJob.onDone;
            closeCrop();
            onDone(dataUrl);
          }}
        />
      )}
      {dialog}
    </div>
  );
});

function buildPath(points: Point[]) {
  if (points.length === 0) {
    return { path: "", coords: [] as { x: number; y: number }[], minY: 0, maxY: 0 };
  }
  const weights = points.map((p) => p.weight);
  const rawMin = Math.min(...weights);
  const rawMax = Math.max(...weights);
  const pad = Math.max(1, (rawMax - rawMin) * 0.15);
  const minY = Math.floor(rawMin - pad);
  const maxY = Math.ceil(rawMax + pad);

  const minX = 0;
  const maxX = points.length - 1;

  const coords = points.map((p, i) => ({
    x: xToPx(i, minX, maxX),
    y: yToPx(p.weight, minY, maxY),
  }));

  const path = coords.map((c, i) => `${i === 0 ? "M" : "L"} ${c.x} ${c.y}`).join(" ");

  return { path, coords, minY, maxY };
}

// Monday-start week bucket key for a date, e.g. "2026-10-19" — the Monday of
// that date's week. Not shown to the user, just a grouping id so every entry
// logged within the same calendar week lands in the same bucket regardless
// of which day of the week it was logged on.
function mondayWeekKey(iso: string): string {
  const d = new Date(iso);
  const dayIndex = (d.getDay() + 6) % 7; // 0 = Monday
  const monday = new Date(d);
  monday.setHours(0, 0, 0, 0);
  monday.setDate(d.getDate() - dayIndex);
  return monday.toISOString().slice(0, 10);
}

function xToPx(i: number, minX: number, maxX: number) {
  const innerWidth = WIDTH - PAD.left - PAD.right;
  if (maxX === minX) return PAD.left + innerWidth / 2;
  return PAD.left + ((i - minX) / (maxX - minX)) * innerWidth;
}

function yToPx(value: number, minY: number, maxY: number) {
  const innerHeight = HEIGHT - PAD.top - PAD.bottom;
  if (maxY === minY) return PAD.top + innerHeight / 2;
  return PAD.top + innerHeight - ((value - minY) / (maxY - minY)) * innerHeight;
}

function buildYTicks(minY: number, maxY: number): number[] {
  const range = maxY - minY;
  const step = Math.max(1, Math.round(range / 4));
  const ticks: number[] = [];
  for (let v = Math.ceil(minY / step) * step; v <= maxY; v += step) ticks.push(v);
  return ticks;
}
