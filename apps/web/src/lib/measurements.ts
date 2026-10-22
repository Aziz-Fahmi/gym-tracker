// Registry of trackable body measurements — keys match what's stored in
// BodyMetricLog.measurements (JSON: { chest: 102, waist: 84, ... }). Adding a
// new trackable part later is just adding a row here; no schema/migration
// needed since the column is a loose JSON blob.
export interface MeasurementField {
  key: string;
  label: string;
}

export const MEASUREMENT_FIELDS: MeasurementField[] = [
  { key: "chest", label: "Chest" },
  { key: "waist", label: "Waist" },
  { key: "hips", label: "Hips" },
  { key: "armL", label: "Left arm" },
  { key: "armR", label: "Right arm" },
  { key: "thighL", label: "Left thigh" },
  { key: "thighR", label: "Right thigh" },
  { key: "calfL", label: "Left calf" },
  { key: "calfR", label: "Right calf" },
];
