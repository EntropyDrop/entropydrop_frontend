export const DEFAULT_PRINT_BLEED_MM = 0.2;
export const MAX_PRINT_BLEED_MM = 2;
export const PRINT_PIXELS_PER_MM = 20;

export function normalizePrintBleedMm(value = DEFAULT_PRINT_BLEED_MM) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > MAX_PRINT_BLEED_MM
      || Math.abs(value * PRINT_PIXELS_PER_MM - Math.round(value * PRINT_PIXELS_PER_MM)) > 1e-6) {
    throw new Error('打印出血须为 0–2 mm，步长 0.05 mm');
  }
  return Math.round(value * PRINT_PIXELS_PER_MM) / PRINT_PIXELS_PER_MM;
}
