/**
 * Pure unit normalizers. No I/O, no DB — the messy-data policy lives here and is
 * verified in isolation (catalog I1/F1).
 */

/** mmol/L → mg/dL conversion factor for glucose. */
export const MMOL_TO_MGDL = 18.0182;

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * SpO2 arrives either as a fraction (0.97) or an already-percent value (97).
 * Fractions (≤ 1) are scaled to percent; percents pass through unchanged so we
 * never double-convert.
 */
export function spo2FractionToPercent(value: number): number {
  const percent = value <= 1 ? value * 100 : value;
  return round(percent, 2);
}

/** Blood glucose mmol/L → mg/dL. */
export function mmolToMgDl(value: number): number {
  return round(value * MMOL_TO_MGDL, 2);
}

const SYSTOLIC_ALIASES = ['systolic', 'systolic_mmhg', 'sys', 'sbp'];
const DIASTOLIC_ALIASES = ['diastolic', 'diastolic_mmhg', 'dia', 'dbp'];

function firstAlias(
  input: Record<string, unknown>,
  aliases: string[],
): number | null {
  for (const key of aliases) {
    const raw = input[key];
    if (raw === undefined || raw === null || raw === '') continue;
    const num = Number(raw);
    if (!Number.isNaN(num)) return num;
  }
  return null;
}

export interface BloodPressure {
  systolic: number | null;
  diastolic: number | null;
}

/**
 * Resolves systolic/diastolic across the field-name variants different sources
 * emit (`systolic` vs `systolic_mmhg`, etc.). First matching alias wins.
 */
export function resolveBloodPressure(
  input: Record<string, unknown>,
): BloodPressure {
  return {
    systolic: firstAlias(input, SYSTOLIC_ALIASES),
    diastolic: firstAlias(input, DIASTOLIC_ALIASES),
  };
}
