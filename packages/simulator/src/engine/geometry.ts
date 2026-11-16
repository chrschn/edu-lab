/** Plane geometry of the scene: points, outlines and their intersections, in cm. */
import type { ChassisGeometry } from '@edulab/platforms';
import type { SimRobotPose } from './sim_scene.js';

export interface Point {
  x: number;
  y: number;
}

/** Convex outline of a robot in cm around its pivot (x forward, y to the right). */
export type SimRobotFootprint = readonly Point[];

/** Footprint of a chassis: its measured outline at scene scale. */
export function chassisFootprint(geometry: ChassisGeometry): SimRobotFootprint {
  return geometry.outline.map(([forward, right]) => ({
    x: forward,
    y: right,
  }));
}

/** Scene points of a footprint at `pose`. */
export function placeFootprint(footprint: SimRobotFootprint, pose: SimRobotPose): Point[] {
  const cosT = Math.cos(pose.thetaRad);
  const sinT = Math.sin(pose.thetaRad);
  return footprint.map(({ x, y }) => ({
    x: pose.x + x * cosT - y * sinT,
    y: pose.y + x * sinT + y * cosT,
  }));
}

/** Whether the projections of two convex polygons onto the axis (`ax`, `ay`) are disjoint. */
function separatedAlong(a: readonly Point[], b: readonly Point[], ax: number, ay: number): boolean {
  const project = (points: readonly Point[]) => points.map((p) => p.x * ax + p.y * ay);
  const pa = project(a);
  const pb = project(b);
  return Math.max(...pa) <= Math.min(...pb) || Math.max(...pb) <= Math.min(...pa);
}

/** Whether two convex polygons are disjoint (separating axis theorem). */
export function convexPolygonsDisjoint(a: readonly Point[], b: readonly Point[]): boolean {
  return [a, b].some((polygon) =>
    polygon.some((p, i) => {
      const q = polygon[(i + 1) % polygon.length];
      return separatedAlong(a, b, q.y - p.y, p.x - q.x);
    }),
  );
}

/** Corners of an axis-aligned rectangle. */
export function rectCorners(rect: {
  x: number;
  y: number;
  width: number;
  height: number;
}): Point[] {
  return [
    { x: rect.x, y: rect.y },
    { x: rect.x + rect.width, y: rect.y },
    { x: rect.x + rect.width, y: rect.y + rect.height },
    { x: rect.x, y: rect.y + rect.height },
  ];
}

/** Whether `point` lies inside the convex polygon. */
export function insideConvexPolygon(point: Point, polygon: readonly Point[]): boolean {
  let sign = 0;
  for (let i = 0; i < polygon.length; i++) {
    const p = polygon[i];
    const q = polygon[(i + 1) % polygon.length];
    const cross = Math.sign((q.x - p.x) * (point.y - p.y) - (q.y - p.y) * (point.x - p.x));
    if (cross !== 0 && sign !== 0 && cross !== sign) return false;
    if (cross !== 0) sign = cross;
  }
  return true;
}

/** Ray distances at which a ray enters and leaves the slab `min..max` along one axis. */
export function slabInterval(
  start: number,
  dir: number,
  min: number,
  max: number,
): [number, number] {
  if (dir === 0)
    return start >= min && start <= max ? [-Infinity, Infinity] : [Infinity, -Infinity];
  const a = (min - start) / dir;
  const b = (max - start) / dir;
  return a < b ? [a, b] : [b, a];
}
