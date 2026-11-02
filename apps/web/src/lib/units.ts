import { useEffect, useState } from "react";
import { getUser } from "../api";

export type WeightUnit = "kg" | "lbs";
export type DistanceUnit = "km" | "miles";
export type LengthUnit = "cm" | "inches";

const KG_PER_LB = 0.45359237;
const KM_PER_MILE = 1.609344;
const CM_PER_INCH = 2.54;

export function kgToLbs(kg: number): number {
  return kg / KG_PER_LB;
}

export function lbsToKg(lbs: number): number {
  return lbs * KG_PER_LB;
}

export function kmToMiles(km: number): number {
  return km / KM_PER_MILE;
}

export function milesToKm(miles: number): number {
  return miles * KM_PER_MILE;
}

// Stored values are always canonical (kg, km). These convert to/from
// whatever unit the user currently has selected in Parameters, for display
// and for interpreting what they type into a form.
export function toDisplayWeight(kg: number, unit: WeightUnit): number {
  const value = unit === "lbs" ? kgToLbs(kg) : kg;
  // 2 decimals, not 1 — a kg value sitting on a 1.25kg plate increment
  // (51.25) used to round to 51.3, reading as "incrementing by ~1.3kg"
  // instead of the actual clean 1.25kg plate step.
  return Math.round(value * 100) / 100;
}

export function toStoredWeight(displayValue: number, unit: WeightUnit): number {
  const kg = unit === "lbs" ? lbsToKg(displayValue) : displayValue;
  return Math.round(kg * 100) / 100;
}

// For totals that can run into the thousands (e.g. a session's total volume)
// — "10,987" eats a lot of horizontal space in a tight stat row, so above
// 1000 it collapses to "11k" (or "10.2k" when the leading digit needs it).
export function formatCompactWeight(value: number): string {
  if (Math.abs(value) < 1000) return value.toLocaleString();
  const thousands = value / 1000;
  const rounded = thousands < 10 ? Math.round(thousands * 10) / 10 : Math.round(thousands);
  return `${rounded}k`;
}

export function cmToInches(cm: number): number {
  return cm / CM_PER_INCH;
}

export function inchesToCm(inches: number): number {
  return inches * CM_PER_INCH;
}

// Body measurements (chest/waist/arms/...) are stored canonically in cm,
// same convention as weight-in-kg — convert for display/input only.
export function toDisplayLength(cm: number, unit: LengthUnit): number {
  const value = unit === "inches" ? cmToInches(cm) : cm;
  return Math.round(value * 10) / 10;
}

export function toStoredLength(displayValue: number, unit: LengthUnit): number {
  const cm = unit === "inches" ? inchesToCm(displayValue) : displayValue;
  return Math.round(cm * 100) / 100;
}

export function toDisplayDistance(km: number, unit: DistanceUnit): number {
  const value = unit === "miles" ? kmToMiles(km) : km;
  return Math.round(value * 100) / 100;
}

export function toStoredDistance(displayValue: number, unit: DistanceUnit): number {
  const km = unit === "miles" ? milesToKm(displayValue) : displayValue;
  return Math.round(km * 1000) / 1000;
}

// Same one-fetch-per-page convention used throughout the app (e.g.
// ParametersSettings) rather than a global store/context.
export function useUserUnits() {
  const [weightUnit, setWeightUnit] = useState<WeightUnit>("kg");
  const [distanceUnit, setDistanceUnit] = useState<DistanceUnit>("km");
  const [lengthUnit, setLengthUnit] = useState<LengthUnit>("cm");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getUser()
      .then((user) => {
        setWeightUnit(user.unit === "lbs" ? "lbs" : "kg");
        setDistanceUnit(user.distanceUnit === "miles" ? "miles" : "km");
        setLengthUnit(user.lengthUnit === "inches" ? "inches" : "cm");
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  return { weightUnit, distanceUnit, lengthUnit, loading };
}
