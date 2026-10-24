import { useMemo, useState } from "react";
import { ChartBar } from "@phosphor-icons/react";
import { ChartInfoButton } from "./ChartInfo";
import { useT } from "../i18n/I18nContext";

const SERIES_COLOR = "var(--color-accent)"; // flips to the light-theme's darker olive automatically
const WIDTH = 400;
const HEIGHT = 240;
const PAD = { top: 14, right: 10, bottom: 34, left: 30 };

const RANGE_OPTIONS: Array<{ label: string; days: number }> = [
  { label: "1M", days: 30 },
  { label: "3M", days: 90 },
  { label: "6M", days: 180 },
  { label: "1Y", days: 365 },
];

export function WorkoutFrequencyChart({
  dates,
  externalRange,
}: {
  dates: string[];
  // When set (a page-level date filter is active, e.g. Progress's), the
  // chart's own 1M/3M/6M/1Y pills hide and it renders exactly that range
  // instead — "adapt to the date filter" rather than keeping its own,
  // disconnected idea of what window is showing.
  externalRange?: { start: Date; end: Date } | null;
}) {
  const { t } = useT();
  const [rangeDays, setRangeDays] = useState(90); // default 3 months
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const buckets = useMemo(
    () => (externalRange ? buildWeeklyBucketsInRange(dates, externalRange.start, externalRange.end) : buildWeeklyBuckets(dates, rangeDays)),
    [dates, rangeDays, externalRange]
  );
  const maxCount = Math.max(1, ...buckets.map((b) => b.count));

  const barWidth = Math.min(24, (WIDTH - PAD.left - PAD.right) / buckets.length - 4);
  const innerHeight = HEIGHT - PAD.top - PAD.bottom;

  return (
    <div className="rounded-[20px] p-3.5" style={{ background: "var(--color-surface)" }}>
      <div className="flex items-center justify-between mb-2 gap-1.5">
        <div>
          <div className="flex items-center gap-1.5">
            <ChartBar size={16} weight="fill" color="var(--color-accent)" />
            <span className="text-[15px] font-semibold" style={{ color: "var(--color-text)" }}>
              {t("charts.workouts")}
            </span>
            <ChartInfoButton
              title={t("charts.workouts")}
              description={t("charts.workoutsDesc")}
            />
          </div>
          <div className="text-lg font-semibold tabular-nums">
            {buckets.reduce((s, b) => s + b.count, 0)}{" "}
            <span className="text-sm font-normal" style={{ color: "var(--color-neutral-400)" }}>
              {t("charts.inRange")}
            </span>
          </div>
        </div>
        <div className="flex gap-0.5">
          {!externalRange &&
            RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.days}
                onClick={() => setRangeDays(opt.days)}
                className="h-7 px-2.5 rounded-full text-xs font-semibold"
                style={{ background: rangeDays === opt.days ? "var(--neon)" : "transparent", color: rangeDays === opt.days ? "#0a0a0a" : "var(--color-neutral-400)" }}
              >
                {opt.label}
              </button>
            ))}
        </div>
      </div>

      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="w-full" role="img" aria-label="Workouts per week">
        {buildYAxisTicks(maxCount).map((t) => {
          const y = HEIGHT - PAD.bottom - (t / maxCount) * innerHeight;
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

        {buckets.map((b, i) => {
          const slotWidth = (WIDTH - PAD.left - PAD.right) / buckets.length;
          const x = PAD.left + i * slotWidth + (slotWidth - barWidth) / 2;
          const barHeight = (b.count / maxCount) * innerHeight;
          const y = HEIGHT - PAD.bottom - barHeight;
          const isHovered = hoverIndex === i;
          const showLabel = shouldShowLabel(i, buckets.length);
          return (
            <g key={b.weekStart}>
              <rect
                x={x}
                y={b.count > 0 ? y : HEIGHT - PAD.bottom - 1}
                width={barWidth}
                height={b.count > 0 ? barHeight : 1}
                rx={3}
                fill={SERIES_COLOR}
                opacity={b.count === 0 ? 0.2 : isHovered ? 1 : 0.85}
              />
              {showLabel && (
                <text
                  x={x + barWidth / 2}
                  y={HEIGHT - PAD.bottom + 12}
                  textAnchor="middle"
                  fontSize={9}
                  fill="var(--color-neutral-500)"
                >
                  {formatWeek(b.weekStart)}
                </text>
              )}
              <rect
                x={x - 2}
                y={PAD.top}
                width={barWidth + 4}
                height={innerHeight}
                fill="transparent"
                style={{ cursor: "pointer" }}
                onClick={() => setHoverIndex((prev) => (prev === i ? null : i))}
              />
            </g>
          );
        })}
      </svg>

      {hoverIndex !== null && (
        <div className="mt-1 text-xs rounded-lg px-2 py-1.5 inline-flex items-center gap-2" style={{ background: "var(--color-neutral-900)" }}>
          <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: SERIES_COLOR }} />
          <span style={{ color: "var(--color-neutral-400)" }}>{t("charts.weekOf")} {formatWeek(buckets[hoverIndex].weekStart)}</span>
          <span className="font-semibold tabular-nums">
            {buckets[hoverIndex].count} {buckets[hoverIndex].count !== 1 ? t("charts.workoutsPlural") : t("charts.workout")}
          </span>
        </div>
      )}
    </div>
  );
}

function buildWeeklyBuckets(dates: string[], rangeDays: number) {
  const now = new Date();
  const since = new Date();
  since.setDate(since.getDate() - rangeDays);

  const counts = new Map<string, number>();
  for (const iso of dates) {
    const d = new Date(iso);
    if (d < since || d > now) continue;
    const weekStart = getIsoWeekStart(d);
    counts.set(weekStart, (counts.get(weekStart) ?? 0) + 1);
  }

  const buckets: Array<{ weekStart: string; count: number }> = [];
  const cursor = new Date(getIsoWeekStart(since));
  const end = new Date(getIsoWeekStart(now));
  while (cursor <= end) {
    const key = cursor.toISOString().slice(0, 10);
    buckets.push({ weekStart: key, count: counts.get(key) ?? 0 });
    cursor.setDate(cursor.getDate() + 7);
  }
  return buckets;
}

// Same bucketing as buildWeeklyBuckets, but windowed to an explicit
// start/end (the page's own date filter) instead of "now minus N days".
function buildWeeklyBucketsInRange(dates: string[], start: Date, end: Date) {
  const counts = new Map<string, number>();
  for (const iso of dates) {
    const d = new Date(iso);
    if (d < start || d > end) continue;
    const weekStart = getIsoWeekStart(d);
    counts.set(weekStart, (counts.get(weekStart) ?? 0) + 1);
  }

  const buckets: Array<{ weekStart: string; count: number }> = [];
  const cursor = new Date(getIsoWeekStart(start));
  const last = new Date(getIsoWeekStart(end));
  while (cursor <= last) {
    const key = cursor.toISOString().slice(0, 10);
    buckets.push({ weekStart: key, count: counts.get(key) ?? 0 });
    cursor.setDate(cursor.getDate() + 7);
  }
  return buckets;
}

function getIsoWeekStart(date: Date): string {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() - day + 1);
  return d.toISOString().slice(0, 10);
}

function formatWeek(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

// Y-axis ticks: 0, and evenly spaced integer steps up to the max count.
function buildYAxisTicks(maxCount: number): number[] {
  if (maxCount <= 4) return Array.from({ length: maxCount + 1 }, (_, i) => i);
  const step = Math.ceil(maxCount / 4);
  const ticks: number[] = [];
  for (let v = 0; v <= maxCount; v += step) ticks.push(v);
  return ticks;
}

// Show at most ~6 x-axis date labels regardless of how many bars there are.
function shouldShowLabel(index: number, total: number): boolean {
  const step = Math.max(1, Math.ceil(total / 6));
  return index % step === 0 || index === total - 1;
}
