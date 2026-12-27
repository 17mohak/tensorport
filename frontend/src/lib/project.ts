/**
 * One formula for globe and map. The world is a sheet with curvature k: at k = 1 it closes into a sphere, at k = 0
 * it lies flat as an equirectangular map, and in between it is partly unrolled. The shaders use the same formula.
 */
export type View = {
  k: number; lon: number; lat: number; scale: number; width: number; height: number;
  /** Where the globe's centre stands from the middle of the canvas, in pixels. */
  shiftX: number; shiftY: number;
  /** How far the ring's index has swung from the foot of the globe towards its left side, in radians. */
  turn: number;
  /** The ring never drops lower than this many pixels below the globe's centre while the map is flat. */
  floor: number;
};

/** Small enough to look flat, large enough that dividing by it stays exact in 32-bit floats. */
export const FLAT = 0.002;
export const RAD = Math.PI / 180;

export function wrap(angle: number): number {
  return angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI));
}

/** Longitude and latitude in degrees to pixels. `facing` is above 0 on the near side. */
export function project(v: View, lonDeg: number, latDeg: number) {
  const k = Math.max(v.k, FLAT);
  const l = k * wrap(lonDeg * RAD - v.lon);
  const p = k * latDeg * RAD;
  const a = k * v.lat;
  const x = (Math.cos(p) * Math.sin(l)) / k;
  const y = (Math.sin(p) * Math.cos(a) - Math.cos(p) * Math.cos(l) * Math.sin(a)) / k;
  const facing = Math.sin(p) * Math.sin(a) + Math.cos(p) * Math.cos(l) * Math.cos(a);
  return { x: v.width / 2 + v.shiftX + x * v.scale, y: v.height / 2 + v.shiftY - y * v.scale, facing };
}

/** The ring round the globe: its inner and outer edge, in globe radii. */
export const RING = { inner: 1.035, outer: 1.165, label: 1.1 };

/** Zooming in on the flat map spreads the ruler's ticks but must not make it any deeper. */
export const rulerDepth = (scale: number) => Math.min(1, 170 / scale);

/**
 * A point on the ring at a longitude. Rolled up, the ring is a circle whose index reads the longitude the globe faces.
 * It unrolls with the same curvature as the globe, so on the flat map it is a straight ruler of true longitudes.
 * `tilt` is the angle to turn a label there, in radians. The bezel shader uses the same formula.
 */
export function ringPoint(v: View, lonDeg: number, rho: number) {
  const k = Math.max(v.k, FLAT), d = wrap(lonDeg * RAD - v.lon), r = 1 + (rho - 1) * v.k;
  const flat = Math.min(Math.PI / 2 + v.lat + 0.03, v.floor / v.scale) + (rho - RING.inner) * rulerDepth(v.scale);
  const x = (r * Math.sin(k * d)) / k;
  // below the smallest curvature the bend is taken as k d²/2, which reaches exactly zero: a ruler must be straight
  const bend = v.k > FLAT ? (r * (1 - Math.cos(k * d))) / k : (v.k * d * d) / 2;
  const y = flat + (rho - flat) * v.k - bend;
  const c = Math.cos(v.turn), s = Math.sin(v.turn);
  return {
    x: v.width / 2 + v.shiftX + (x * c - y * s) * v.scale,
    y: v.height / 2 + v.shiftY + (x * s + y * c) * v.scale,
    tilt: -k * d,
  };
}

export type Vec = [number, number, number];

export function toVec(lonDeg: number, latDeg: number): Vec {
  const c = Math.cos(latDeg * RAD);
  return [c * Math.cos(lonDeg * RAD), c * Math.sin(lonDeg * RAD), Math.sin(latDeg * RAD)];
}

/** A point on the great circle between two places, as [lon, lat] in degrees. */
export function between(a: [number, number], b: [number, number], f: number): [number, number] {
  const p = toVec(...a), q = toVec(...b);
  const x = p[0] + (q[0] - p[0]) * f, y = p[1] + (q[1] - p[1]) * f, z = p[2] + (q[2] - p[2]) * f;
  return [Math.atan2(y, x) / RAD, Math.atan2(z, Math.hypot(x, y)) / RAD];
}

const EARTH_NM = 3440.065;

export function distanceNm(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const s = Math.sin(((lat2 - lat1) * RAD) / 2), t = Math.sin(((lon2 - lon1) * RAD) / 2);
  return 2 * EARTH_NM * Math.asin(Math.min(1, Math.sqrt(s * s + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * t * t)));
}
