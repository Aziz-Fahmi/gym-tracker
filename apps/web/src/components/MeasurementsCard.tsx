import { useMemo, useState } from "react";
import { Plus } from "@phosphor-icons/react";
import { addBodyMetric, BodyMetricLogDto } from "../api";
import { MEASUREMENT_FIELDS } from "../lib/measurements";
import { LengthUnit, toDisplayLength } from "../lib/units";
import { ChartInfoButton } from "./ChartInfo";
import { MeasurementsSheet } from "./MeasurementsSheet";

// Premium-only companion to WeightChart — deliberately not a full chart like
// weight gets (that component's geometry/picker machinery is weight-
// specific); this is the smaller, first slice: latest value + delta vs. the
// previous entry for every measurement the user has ever logged, plus the
// log-entry sheet. A per-metric trend chart is a natural follow-up once this
// is validated.
export function MeasurementsCard({ logs, unit, onChanged }: { logs: BodyMetricLogDto[]; unit: LengthUnit; onChanged: () => void }) {
  const [showSheet, setShowSheet] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Logs are already date-ascending (see Profile's fetch) — walk oldest to
  // newest per field so "latest" and "previous" fall out naturally without
  // re-sorting a per-field subsequence.
  const rows = useMemo(() => {
    const latestByKey = new Map<string, number>();
    const previousByKey = new Map<string, number>();
    for (const log of logs) {
      if (!log.measurements) continue;
      for (const [key, value] of Object.entries(log.measurements)) {
        if (latestByKey.has(key)) previousByKey.set(key, latestByKey.get(key)!);
        latestByKey.set(key, value);
      }
    }
    return MEASUREMENT_FIELDS.filter((f) => latestByKey.has(f.key)).map((f) => {
      const latest = latestByKey.get(f.key)!;
      const previous = previousByKey.get(f.key);
      const deltaCm = previous != null ? latest - previous : null;
      return {
        field: f,
        latest: toDisplayLength(latest, unit),
        deltaDisplay: deltaCm != null ? toDisplayLength(Math.abs(deltaCm), unit) * Math.sign(deltaCm) : null,
      };
    });
  }, [logs, unit]);

  const latestValuesCm = useMemo(() => {
    const out: Record<string, number> = {};
    for (const log of logs) {
      if (!log.measurements) continue;
      for (const [key, value] of Object.entries(log.measurements)) out[key] = value;
    }
    return out;
  }, [logs]);

  async function handleSave(values: Record<string, number>) {
    try {
      await addBodyMetric({ measurements: values, date: new Date().toISOString() });
      setShowSheet(false);
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className="rounded-[20px] p-3.5" style={{ background: "var(--color-surface)" }}>
      <div className="flex items-center gap-2 mb-2.5">
        <span className="flex-1" />
        <ChartInfoButton
          title="Body measurements"
          description="A premium feature: track chest, waist, hips, arms, thighs and calves over time alongside your bodyweight. Each row shows your latest logged value and how it's changed since your previous entry."
        />
      </div>

      {error && (
        <p className="text-xs mb-2" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      {rows.length === 0 ? (
        <p className="text-sm py-2" style={{ color: "var(--color-neutral-500)" }}>
          No measurements logged yet.
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          {rows.map((r) => (
            <div key={r.field.key} className="flex items-center gap-3">
              <span className="flex-1 text-sm">{r.field.label}</span>
              <span className="text-sm font-semibold tabular-nums">
                {r.latest} {unit}
              </span>
              {r.deltaDisplay != null && r.deltaDisplay !== 0 && (
                <span
                  className="text-xs font-semibold tabular-nums px-1.5 py-0.5 rounded-full"
                  style={{
                    background: r.deltaDisplay > 0 ? "var(--color-accent-900)" : "color-mix(in oklab, var(--danger) 18%, transparent)",
                    color: r.deltaDisplay > 0 ? "var(--color-accent-200)" : "var(--danger)",
                  }}
                >
                  {r.deltaDisplay > 0 ? "+" : ""}
                  {r.deltaDisplay}
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      <button onClick={() => setShowSheet(true)} className="btn-primary w-full h-11 text-sm flex items-center justify-center gap-1.5 mt-3">
        <Plus size={15} weight="bold" /> Log measurements
      </button>

      {showSheet && <MeasurementsSheet unit={unit} initialValues={latestValuesCm} onSave={handleSave} onClose={() => setShowSheet(false)} />}
    </div>
  );
}
