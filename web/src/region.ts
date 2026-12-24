/** Fractional bounds in the full, rectified camera frame. */
export type Region = { x: number; y: number; width: number; height: number };

export function validRegion(value: unknown): value is Region {
  if (!value || typeof value !== "object") return false;
  const { x, y, width, height } = value as Region;
  return [x, y, width, height].every(Number.isFinite) &&
    x >= 0 && y >= 0 && width > 0 && height > 0 &&
    x + width <= 1 && y + height <= 1;
}
