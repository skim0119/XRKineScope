import { it, expect } from "vitest";
import { project, type Rigid } from "./anchors";
import { fitWand, wandPoints, type Triple } from "./wand";
import { detect, pathAt, solveSweep } from "./sweep";

export const lens = { fx: 800, fy: 800, cx: 480, cy: 270, k1: 0, k2: 0, k3: 0, p1: 0, p2: 0 };
export const identity: Rigid = { rotation: { x: 0, y: 0, z: 0, w: 1 }, translation: [0, 0, 0] };

it("recovers delay with held-out validation and rejects static sweeps", () => {
  const seed = { pose: identity, rms: 0 };
  const samples = Array.from({ length: 1000 }, (_, i) => ({ date: i * 10, points: trajectory(i * 0.01) }));
  const rows = Array.from({ length: 30 }, (_, i) => {
    const date = 500 + i * 250;
    const path = pathAt(samples, date)!;
    const pixels = trajectory((date - 87) / 1000).map((p) => project(lens, identity, p)!);
    return { path, pixels };
  });
  expect(solveSweep(lens, seed, rows).lagMs).toBe(87);
  expect(() =>
    solveSweep(
      lens,
      seed,
      rows.map((r) => ({ ...r, path: r.path.map(() => r.path[9]) })),
    ),
  ).toThrow(/Ambiguous/);
  rows[29].pixels[0] = { u: 0, v: 0 };
  expect(() => solveSweep(lens, seed, rows)).toThrow(/Held-out/);
});

it("requires three visible circular edges and tolerates gray spheres", () => {
  const path = Array.from({ length: 25 }, (_, i) => trajectory(0.55 - i * 0.01));
  const seed = { pose: identity, rms: 0 };
  const image = { width: 960, height: 540, rgba: new Uint8ClampedArray(960 * 540 * 4).fill(180) };
  expect(detect(image, lens, seed, path)).toBeNull();
  const expected = path[8].map((point) => {
    const p = project(lens, identity, point)!;
    for (let y = 0; y < 540; y++)
      for (let x = 0; x < 960; x++) {
        if ((x - p.u) ** 2 + (y - p.v) ** 2 < (6.4 / point[2]) ** 2)
          image.rgba.fill(100, (y * 960 + x) * 4, (y * 960 + x) * 4 + 3);
      }
    return p;
  });
  const found = detect(image, lens, seed, path)!;
  expect(found).toHaveLength(3);
  found.forEach((p, i) => expect(Math.hypot(p.u - expected[i].u, p.v - expected[i].v)).toBeLessThan(2));
});

export function trajectory(t: number): Triple {
  const x = 0.12 * Math.sin(t * 4),
    y = 0.12 * Math.cos(t * 3),
    z = 1 + 0.13 * Math.sin(2 * t);
  const a = 0.7 * Math.sin(t * 3);
  const p = (s: number) => [x + s * Math.cos(a), y + s * Math.sin(a), z] as const;
  return [p(-0.175), p(0), p(0.325)];
}

it("orders the asymmetric markers, rejects ambiguity and fits pooled views", () => {
  const views = [0, 0.5, 1, 1.5].map((t) => {
    const xyz = trajectory(t);
    const markers = xyz.map((position, i) => ({ position, id: String(i) })).reverse();
    expect(wandPoints(markers, identity)).toEqual(xyz);
    expect(wandPoints(markers.slice(0, 2), identity)).toBeNull();
    expect(
      wandPoints([...markers, ...trajectory(t + 1).map((position) => ({ id: "x", position }))], identity),
    ).toBeNull();
    return { points: xyz, pixels: xyz.map((p) => project(lens, identity, p)!) };
  });
  expect(fitWand(lens, views.slice(0, 2))).toBeNull();
  expect(fitWand(lens, views)?.rms).toBeLessThan(0.001);
});
