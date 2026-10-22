import { useMemo, useState } from "react";
import { VolumeRow } from "../api";
import { formatCompactWeight } from "../lib/units";
import { ChartInfoButton } from "./ChartInfo";
import { useT } from "../i18n/I18nContext";

const SERIES_COLOR = "var(--color-accent)";
const WIDTH = 400;
const HEIGHT = 190;
const PAD = { top: 12, right: 8, bottom: 30, left: 30 };

// Total weekly training volume (Σ weight×reps across every muscle group,
// working sets only — same convention as the feed's per-workout volume) —
// the trend WorkoutFrequencyChart doesn't cover (that one counts sessions,
// not how much was actually lifted in them). Reuses the already-fetched
// per-muscle `/api/progress/volume` rows, just summed across muscles per week.
export function VolumeTrendChart({ rows }: { rows: VolumeRow[] }) {
  const { t } = useT();
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const buckets = useMemo(() => {
    const totals = new Map<string, number>();
    for (const r of rows) totals.set(r.weekStart, (totals.get(r.weekStart) ?? 0) + r.volume);
    return Array.from(totals.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([weekStart, volume]) => ({ weekStart, volume }));
  }, [rows]);

  const maxVolume = Math.max(1, ...buckets.map((b) => b.volume));
  const barWidth = buckets.length ? Math.min(24, (WIDTH - PAD.left - PAD.right) / buckets.length - 4) : 0;
  const innerHeight = HEIGHT - PAD.top - PAD.bottom;
  const totalVolume = buckets.reduce((s, b) => s + b.volume, 0);

  return (
    <div className="rounded-[20px] p-3.5" style={{ background: "var(--color-surface)" }}>
      <div className="flex items-center justify-between mb-2 gap-1.5">
        <div>
          <div className="flex items-center gap-1.5">
            <span className="text-[15px] font-semibold">{t("progressPage.volumeTrend")}</span>
            <ChartInfoButton title={t("progressPage.volumeTrend")} description={t("progressPage.volumeTrendDesc")} />
          </div>
          <div className="text-lg font-semibold tabular-nums">
            {formatCompactWeight(totalVolume)}
            <span className="text-sm font-normal" style={{ color: "var(--color-neutral-400)" }}>
              {" "}
              {t("charts.inRange")}
            </span>
          </div>
        </div>
      </div>

      {buckets.length === 0 ? (
        <p className="text-sm py-6 text-center" style={{ color: "var(--color-neutral-500)" }}>
          {t("progressPage.notEnoughData")}
        </p>
      ) : (
        <>
          <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="w-full" role="img" aria-label="Training volume per week">
            {buildYAxisTicks(maxVolume).map((tick) => {
              const y = HEIGHT - PAD.bottom - (tick / maxVolume) * innerHeight;
              return (
                <g key={tick}>
                  <line x1={PAD.left} x2={WIDTH - PAD.right} y1={y} y2={y} stroke="var(--color-neutral-800)" strokeWidth={1} />
                  <text x={PAD.left - 6} y={y + 3} textAnchor="end" fontSize={9} fill="var(--color-neutral-500)">
                    {formatCompactWeight(tick)}
                  </text>
                </g>
              );
            })}
            <line x1={PAD.left} x2={WIDTH - PAD.right} y1={HEIGHT - PAD.bottom} y2={HEIGHT - PAD.bottom} stroke="var(--color-neutral-700)" strokeWidth={1} />
            {buckets.map((b, i) => {
              const slotWidth = (WIDTH - PAD.left - PAD.right) / buckets.length;
              const x = PAD.left + i * slotWidth + (slotWidth - barWidth) / 2;
              const barHeight = (b.volume / maxVolume) * innerHeight;
              const y = HEIGHT - PAD.bottom - barHeight;
              const isHovered = hoverIndex === i;
              const showLabel = shouldShowLabel(i, buckets.length);
              return (
                <g key={b.weekStart}>
                  <rect x={x} y={b.volume > 0 ? y : HEIGHT - PAD.bottom - 1} width={barWidth} height={b.volume > 0 ? barHeight : 1} rx={3} fill={SERIES_COLOR} opacity={b.volume === 0 ? 0.2 : isHovered ? 1 : 0.85} />
                  {showLabel && (
                    <text x={x + barWidth / 2} y={HEIGHT - PAD.bottom + 12} textAnchor="middle" fontSize={8} fill="var(--color-neutral-500)">
                      {formatWeek(b.weekStart)}
                    </text>
                  )}
                  <rect x={x - 2} y={PAD.top} width={barWidth + 4} height={innerHeight} fill="transparent" style={{ cursor: "pointer" }} onClick={() => setHoverIndex((prev) => (prev === i ? null : i))} />
                </g>
              );
            })}
          </svg>
          {hoverIndex !== null && (
            <div className="mt-1 text-xs rounded-lg px-2 py-1.5 inline-flex items-center gap-2" style={{ background: "var(--color-neutral-900)" }}>
              <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: SERIES_COLOR }} />
              <span style={{ color: "var(--color-neutral-400)" }}>
                {t("charts.weekOf")} {formatWeek(buckets[hoverIndex].weekStart)}
              </span>
              <span className="font-semibold tabular-nums">{formatCompactWeight(buckets[hoverIndex].volume)}kg</span>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function formatWeek(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function buildYAxisTicks(max: number): number[] {
  const step = Math.ceil(max / 4);
  const ticks: number[] = [];
  for (let v = 0; v <= max; v += step) ticks.push(v);
  return ticks;
}

function shouldShowLabel(index: number, total: number): boolean {
  const step = Math.max(1, Math.ceil(total / 6));
  return index % step === 0 || index === total - 1;
}
