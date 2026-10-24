import { NumberWheelPicker } from "./NumberWheelPicker";
import { WeightUnit } from "../lib/units";

const SCALES: Record<WeightUnit, { min: number; max: number; step: number; major: number; mid: number }> = {
  kg: { min: 30, max: 200, step: 0.1, major: 10, mid: 2 },
  lbs: { min: 60, max: 440, step: 1, major: 10, mid: 5 },
};

/**
 * Full-screen scrollable ruler for entering a weight — ported from the
 * design handoff's generic number picker (Gym Tracker App.dc.html
 * ~L792-807, `hasPicker`/`pk.*`), used there for bodyweight/account
 * height+weight. Thin bodyweight-scale wrapper around the generic
 * NumberWheelPicker, which any other numeric field in the app can reuse with
 * its own scale.
 */
export function WeightPicker({
  unit,
  initialValue,
  title = "Log your weight",
  subtitle,
  doneLabel,
  thresholdId,
  onDone,
  onCancel,
}: {
  unit: WeightUnit;
  initialValue: number;
  title?: string;
  subtitle?: string;
  doneLabel?: string;
  thresholdId?: string;
  onDone: (value: number) => void;
  onCancel: () => void;
}) {
  const scale = SCALES[unit];
  return (
    <NumberWheelPicker
      min={scale.min}
      max={scale.max}
      step={scale.step}
      major={scale.major}
      mid={scale.mid}
      initialValue={initialValue}
      unitLabel={unit}
      title={title}
      subtitle={subtitle}
      doneLabel={doneLabel}
      thresholdId={thresholdId}
      onDone={onDone}
      onCancel={onCancel}
    />
  );
}
