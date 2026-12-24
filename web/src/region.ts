/** Fractional bounds in the full, rectified camera frame. */
export type Region = { x: number; y: number; width: number; height: number };

// Round to even bounds for the YUV420 output encoders.
export function cropFilter(roi: Region, width: number, height: number): string {
  if (!validRegion(roi)) throw Error("Invalid crop");
  function bounds(a: number, size: number, n: number) {
    const end = Math.max(2, Math.min(2*Math.floor(n/2), 2*Math.ceil((a+size)*n/2)));
    const start = Math.min(end-2, 2*Math.floor(a*n/2));
    return [start, end-start];
  }
  const [x,w] = bounds(roi.x, roi.width, width);
  const [y,h] = bounds(roi.y, roi.height, height);
  return `crop=${w}:${h}:${x}:${y}`;
}

export function validRegion(value: unknown): value is Region {
  if (!value || typeof value !== "object") return false;
  const { x, y, width, height } = value as Region;
  return [x, y, width, height].every(Number.isFinite) &&
    x >= 0 && y >= 0 && width > 0 && height > 0 &&
    x + width <= 1 && y + height <= 1;
}
