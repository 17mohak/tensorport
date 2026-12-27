import { distanceNm, RAD, wrap } from "./project.ts";

/**
 * Makes tracks fit to look at. The engine joins a port to the nearest point of the lane network, which may lie behind
 * the ship, so a voyage can leave the wrong way and double back. That is right for distances and wrong to the eye.
 * Here the last stretch to each port is drawn as a shortcut where no land is in the way, and corners are rounded.
 * Only positions change: each point keeps its mile, so times, distances and every figure stay the engine's own.
 */

/** Shortcuts are only looked for this near a port. */
const REACH = 150;
/** A corner is cut at most this far from its point, so ships stay on the lanes as drawn. */
const ROUND = 14;
/** Below this turn, in radians, a corner is left alone. */
const GENTLE = 12 * RAD;

type Points = { points: Float32Array; start: Uint32Array };

/** Finds coastline crossings through a grid of one-degree cells. */
export class Coast {
  private cells = new Map<number, number[]>();
  constructor(lines: number[][]) {
    for (const l of lines)
      for (let i = 0; i + 3 < l.length; i += 2) {
        const [ax, ay, bx, by] = [l[i], l[i + 1], l[i + 2], l[i + 3]];
        if (Math.abs(bx - ax) > 180) continue;
        for (let x = Math.floor(Math.min(ax, bx)); x <= Math.floor(Math.max(ax, bx)); x++)
          for (let y = Math.floor(Math.min(ay, by)); y <= Math.floor(Math.max(ay, by)); y++) {
            const key = (y + 90) * 360 + ((x + 540) % 360);
            const cell = this.cells.get(key);
            if (cell) cell.push(ax, ay, bx, by);
            else this.cells.set(key, [ax, ay, bx, by]);
          }
      }
  }

  /** How many times a short straight line crosses the coast. */
  crossings(ax: number, ay: number, bx: number, by: number): number {
    if (Math.abs(bx - ax) > 180) return 0; // at the date line there is only open sea
    const seen = new Set<string>();
    for (let x = Math.floor(Math.min(ax, bx)); x <= Math.floor(Math.max(ax, bx)); x++)
      for (let y = Math.floor(Math.min(ay, by)); y <= Math.floor(Math.max(ay, by)); y++) {
        const c = this.cells.get((y + 90) * 360 + ((x + 540) % 360));
        if (!c) continue;
        for (let i = 0; i < c.length; i += 4) {
          const s = side(ax, ay, bx, by, c[i], c[i + 1]), t = side(ax, ay, bx, by, c[i + 2], c[i + 3]);
          if (s > 0 === t > 0) continue;
          if (side(c[i], c[i + 1], c[i + 2], c[i + 3], ax, ay) > 0 === side(c[i], c[i + 1], c[i + 2], c[i + 3], bx, by) > 0) continue;
          seen.add(`${c[i]},${c[i + 1]},${c[i + 2]},${c[i + 3]}`);
        }
      }
    return seen.size;
  }
}

const side = (ax: number, ay: number, bx: number, by: number, x: number, y: number) => (bx - ax) * (y - ay) - (by - ay) * (x - ax);

/** The turn at the middle one of three places, in radians: 0 is straight on. */
export function turnAt(a: ArrayLike<number>, b: ArrayLike<number>, c: ArrayLike<number>): number {
  const flat = Math.cos(b[1] * RAD);
  const h = Math.atan2(b[1] - a[1], (wrap((b[0] - a[0]) * RAD) / RAD) * flat), k = Math.atan2(c[1] - b[1], (wrap((c[0] - b[0]) * RAD) / RAD) * flat);
  return Math.abs(wrap(k - h));
}

export function tidy({ points, start }: Points, coast: Coast): Points {
  const out: number[] = [], at = new Uint32Array(start.length), known = new Map<string, number>();
  for (let t = 0; t + 1 < start.length; t++) {
    at[t] = out.length / 4;
    let line: number[][] = [];
    for (let i = start[t]; i < start[t + 1]; i++) {
      const p = [points[4 * i], points[4 * i + 1], points[4 * i + 2]];
      if (line.length && i < start[t + 1] - 1 && p[2] - line[line.length - 1][2] < 0.05) continue; // the same place twice
      line.push(p);
    }
    line = leave(line, coast, known);
    line = leave(line.reverse(), coast, known).reverse();
    round(line, out);
  }
  at[start.length - 1] = out.length / 4;
  return { points: new Float32Array(out), start: at };
}

/** Straightens the first miles out of a port. */
function leave(line: number[][], coast: Coast, known: Map<string, number>): number[][] {
  const total = Math.abs(line[line.length - 1][2] - line[0][2]);
  let last = 0;
  while (last + 2 < line.length && Math.abs(line[last + 1][2] - line[0][2]) < Math.min(REACH, total / 3)) last++;
  if (last < 2) return line;
  let name = "";
  for (let i = 0; i <= last + 1; i++) name += `${line[i][0].toFixed(2)},${line[i][1].toFixed(2)};`;
  let to = known.get(name);
  if (to === undefined) known.set(name, (to = shortcut(line, last, coast)));
  return to > 1 ? [line[0], ...line.slice(to)] : line;
}

/** The point to sail to straight from the port, leaving the least turning; 1 when the lane is best as it is. */
function shortcut(line: number[][], last: number, coast: Coast): number {
  const bends = (l: number[][]) => {
    let sum = 0;
    for (let i = 1; i + 1 < l.length; i++) sum += Math.max(0, turnAt(l[i - 1], l[i], l[i + 1]) - 20 * RAD);
    return sum;
  };
  const head = line.slice(0, last + 2);
  let best = 1, least = bends(head) - 0.35, crossed = 0;
  if (least <= 0) return 1;
  for (let j = 1; j <= last; j++) {
    crossed += coast.crossings(head[j - 1][0], head[j - 1][1], head[j][0], head[j][1]);
    if (j < 2) continue;
    const left = bends([head[0], ...head.slice(j)]);
    if (left < least - 0.05 && coast.crossings(head[0][0], head[0][1], head[j][0], head[j][1]) <= crossed) {
      least = left;
      best = j;
    }
  }
  return best;
}

/** Writes a line with each corner swapped for a short curve. */
function round(line: number[][], out: number[]) {
  const n = line.length;
  out.push(line[0][0], line[0][1], line[0][2], 0);
  for (let i = 1; i + 1 < n; i++) {
    const [a, b, c] = [line[i - 1], line[i], line[i + 1]], turn = turnAt(a, b, c);
    if (turn < GENTLE) {
      out.push(b[0], b[1], b[2], 0);
      continue;
    }
    const before = distanceNm(a[0], a[1], b[0], b[1]), after = distanceNm(b[0], b[1], c[0], c[1]);
    const cut = Math.min(ROUND, before / 2, after / 2), steps = turn > 60 * RAD ? 4 : 2;
    const p = cut / Math.max(before, 1e-6), q = cut / Math.max(after, 1e-6);
    const from = blend(b, a, p), to = blend(b, c, q);
    for (let s = 0; s <= steps; s++) {
      const f = s / steps, u = blend(blend(from, b, f), blend(b, to, f), f);
      if (Math.abs(u[2] - out[out.length - 2]) > 0.2) out.push(u[0], u[1], u[2], 0); // two curves can meet at one point
    }
  }
  const z = line[n - 1];
  out.push(z[0], z[1], z[2], 0);
}

/** Part of the way from one point to another, mile included. For a few miles only, where the sea is as good as flat. */
function blend(a: number[], b: number[], f: number): number[] {
  const lon = a[0] + (wrap((b[0] - a[0]) * RAD) / RAD) * f;
  return [lon > 180 ? lon - 360 : lon < -180 ? lon + 360 : lon, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

