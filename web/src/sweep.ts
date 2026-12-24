import { project, refineCamera, transformPoint, type Lens, type Pixel, type RgbaImage, type Vec3 } from "./anchors";
import type { Fit, Triple } from "./wand";

export type Sample = { date: number; points: Triple };
export type Observation = { path: Triple[]; pixels: Pixel[] };
export type Result = Fit & { lagMs: number; validation: number; rejected: number; errors: number[] };

const maxDelay = 240;
const step = 10;

function interpolate(a: Triple, b: Triple, t: number): Triple {
  function point(j: number): Vec3 {
    const left = a[j],
      right = b[j];
    return [left[0] + (right[0] - left[0]) * t, left[1] + (right[1] - left[1]) * t, left[2] + (right[2] - left[2]) * t];
  }
  return [point(0), point(1), point(2)];
}

export function pathAt(samples: Sample[], date: number): Triple[] | null {
  const path: Triple[] = [];
  let end = samples.length - 1;
  for (let ms = 0; ms <= maxDelay; ms += step) {
    const target = date - ms;
    while (end > 1 && samples[end - 1].date > target) end--;
    const a = samples[end - 1],
      b = samples[end];
    if (!a || !b || a.date > target || b.date < target || b.date - a.date > 60 || a.date === b.date) return null;
    path.push(interpolate(a.points, b.points, (target - a.date) / (b.date - a.date)));
  }
  return path;
}

export function pointsAt(path: Triple[], ms: number) {
  const k = Math.min(path.length - 2, Math.floor(ms / step));
  return interpolate(path[k], path[k + 1], ms / step - k);
}

// Score the edge around the circumference in either polarity. Limit every ray's
// contribution so a single bright line or the black wand shaft cannot dominate.
const rays = Array.from({ length: 20 }, (_, i) => [Math.cos((i * Math.PI) / 10), Math.sin((i * Math.PI) / 10)]);
function sphere(image: RgbaImage, p: Pixel, radius: number) {
  const { width, height, rgba } = image;
  if (
    radius < 2.5 ||
    radius > 32 ||
    p.u < radius + 2 ||
    p.v < radius + 2 ||
    p.u >= width - radius - 2 ||
    p.v >= height - radius - 2
  )
    return null;
  const gray = (x: number, y: number) => {
    const i = (Math.round(y) * width + Math.round(x)) * 4;
    return (rgba[i] + 2 * rgba[i + 1] + rgba[i + 2]) * 0.25;
  };
  let best = 0,
    result: Pixel | null = null;
  for (const r of [radius * 0.85, radius, radius * 1.15]) {
    for (let y = -4; y <= 4; y++)
      for (let x = -4; x <= 4; x++) {
        const u = p.u + x,
          v = p.v + y;
        if (u < r + 2 || v < r + 2 || u >= width - r - 2 || v >= height - r - 2) continue;
        let sum = 0,
          hits = 0;
        for (const [dx, dy] of rays) {
          const diff = Math.abs(
            gray(u + dx * (r + 1.2), v + dy * (r + 1.2)) - gray(u + dx * (r - 1.2), v + dy * (r - 1.2)),
          );
          sum += Math.min(diff, 48);
          if (diff > 12) hits++;
        }
        const score = sum / rays.length;
        if (hits >= 12 && score > best) {
          best = score;
          result = { u, v };
        }
      }
  }
  return result ? { pixel: result, score: best } : null;
}

export function detect(image: RgbaImage, lens: Lens, seed: Fit, path: Triple[]): Pixel[] | null {
  let best = 0,
    winner: Pixel[] | null = null;
  for (const points of path) {
    const pixels: Pixel[] = [];
    let quality = 0;
    for (const point of points) {
      const p = project(lens, seed.pose, point);
      if (!p) break;
      const depth = transformPoint(seed.pose, point)[2];
      const hit = sphere(image, p, (lens.fx * 0.008) / depth);
      if (!hit) break;
      if (pixels.some((q) => Math.hypot(q.u - hit.pixel.u, q.v - hit.pixel.v) < 10)) break;
      pixels.push(hit.pixel);
      quality += hit.score;
    }
    if (pixels.length === 3 && quality > best) {
      best = quality;
      winner = pixels;
    }
  }
  return winner;
}

function error(lens: Lens, fit: Fit, row: Observation, lag: number) {
  const points = pointsAt(row.path, lag);
  let total = 0;
  for (let i = 0; i < 3; i++) {
    const p = project(lens, fit.pose, points[i]);
    if (!p) return Infinity;
    total += (p.u - row.pixels[i].u) ** 2 + (p.v - row.pixels[i].v) ** 2;
  }
  return Math.sqrt(total / 3);
}

export function solveSweep(lens: Lens, seed: Fit, rows: Observation[]): Result {
  if (rows.length < 15) throw Error("Collect at least 15 complete frames.");
  const split = Math.floor(rows.length * 0.8);
  const train = rows.slice(0, split);
  function refine(ms: number, kept: Observation[]) {
    const anchors = kept.flatMap((row) =>
      pointsAt(row.path, ms).map((position, i) => ({
        marker: { position, id: String(i) },
        pixel: row.pixels[i],
      })),
    );
    return refineCamera(lens, seed.pose, anchors);
  }
  const trials = Array.from({ length: maxDelay / step + 1 }, (_, i) => {
    const ms = i * step;
    const cost = train.reduce((s, r) => s + Math.min(8, error(lens, seed, r, ms)) ** 2, 0);
    return { ms, cost };
  }).sort((a, b) => a.cost - b.cost);
  const kept = train.filter((row) => error(lens, seed, row, trials[0].ms) < 7);
  if (kept.length < 0.65 * split) throw Error("Too few consistent frames. Check sphere centers.");
  const profile = trials
    .map(({ ms }) => ({ ms, rms: refine(ms, kept)?.rms ?? Infinity }))
    .sort((a, b) => a.rms - b.rms);
  const coarse = profile[0];
  if (
    !Number.isFinite(coarse.rms) ||
    profile.some((p) => Math.abs(p.ms - coarse.ms) >= 20 && p.rms ** 2 - coarse.rms ** 2 < 0.25)
  )
    throw Error("Ambiguous delay. Reverse direction and vary speed.");
  let lag = coarse.ms;
  let best = coarse.rms;
  for (let ms = Math.max(0, coarse.ms - 9); ms <= Math.min(maxDelay, coarse.ms + 9); ms++) {
    const fit = refine(ms, kept);
    if (fit && fit.rms < best) {
      best = fit.rms;
      lag = ms;
    }
  }
  if (lag === 0 || lag === maxDelay) throw Error("Delay reached the search limit. Repeat the sweep.");
  const initial = refine(lag, kept)!;
  const clean = train.filter((row) => error(lens, initial, row, lag) < 4);
  if (clean.length < 0.65 * split) throw Error("Too many mismatches. Review the sweep.");
  const fit = refine(lag, clean);
  if (!fit || !(fit.rms <= 3)) throw Error("Training error exceeds 3 px.");
  const errors = rows.map((r) => error(lens, fit, r, lag));
  const validation = Math.sqrt(errors.slice(split).reduce((s, e) => s + e * e, 0) / (rows.length - split));
  if (!(validation <= 3)) throw Error("Held-out RMS " + validation.toFixed(2) + " px. Review final frames.");
  return { ...fit, lagMs: lag, validation, rejected: split - clean.length, errors };
}
