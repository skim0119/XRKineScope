import { composeRigid, invertRigid, solveCameraPose, transformPoint, type Lens, type Marker, type Pixel, type Rigid, type Vec3 } from "./anchors";

export type Triple = [Vec3, Vec3, Vec3];
export type View = { points: Triple; pixels: Pixel[] };
export type Fit = { pose: Rigid; rms: number };

function distance(a: Vec3, b: Vec3) {
  return Math.hypot(a[0]-b[0], a[1]-b[1], a[2]-b[2]);
}

// Configuration A, in meters. Resolve from geometry, never from frame-local marker IDs.
export function wandPoints(markers: readonly Marker[], body: Rigid): Triple | null {
  if (markers.length > 512) return null;
  const points: Vec3[] = [];
  for (const m of markers) {
    if (!points.some(p => distance(m.position,p) < 0.001)) points.push(m.position);
  }
  let result: Triple | null = null;
  const inverse = invertRigid(body);
  for (const a of points) for (const c of points) {
    if (Math.abs(distance(a,c)-.5) > .005) continue;
    const expected: Vec3 = [a[0]*.65+c[0]*.35, a[1]*.65+c[1]*.35, a[2]*.65+c[2]*.35];
    for (const b of points) {
      if (distance(b,expected) > .005) continue;
      if (result) return null;
      result = [transformPoint(inverse,a),transformPoint(inverse,b),transformPoint(inverse,c)];
    }
  }
  return result;
}

export function fitWand(lens: Lens, views: View[]): Fit | null {
  if (views.length < 3 || views.some(v => v.pixels.length !== 3)) return null;
  const centers = views.map(v => v.points[1]);
  if (!centers.some(c => distance(c, centers[0]) > .08)) return null;
  // Pool in the camera rigid-body frame. One collinear triple alone cannot fix roll.
  return solveCameraPose(lens, views.flatMap(({points,pixels}, i) =>
    points.map((position,j) => ({marker:{id:`wand-${i}-${j}`,position},pixel:pixels[j]}))));
}

export function worldPose(fit: Fit, body: Rigid): Rigid {
  return composeRigid(fit.pose, invertRigid(body));
}
