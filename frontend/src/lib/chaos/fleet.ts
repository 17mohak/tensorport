import type { Lanes, Run } from "../data.ts";

/**
 * Chaos mode's own routing engine. It runs in the browser, so ships answer a strike at once with no server.
 *
 * Voyages come from the simulation's file for ordinary traffic. The choices follow Simulator.java: a ship takes whichever
 * is sooner, the detour or the wait, and ships that wait for a canal then go through it one at a time. Left out here: canal
 * queues on ordinary days, and the odd ship that picks a route other than the shortest.
 *
 * Time is in days. A ship's place is a formula of time, so nothing drifts. Places are unit vectors with north along y.
 */

export type V3 = [number, number, number];
export const EARTH_NM = 3440.065;

/** Must match ShipType.java, where the sources are. Fuel is tonnes a day at that speed: main engine, then the rest. */
export const ENGINES = [
  { knots: 15.7, main: 20_300 / 258, other: 2_900 / 365 },
  { knots: 11.4, main: 4_900 / 214, other: 1_000 / 365 },
  { knots: 11.4, main: 2_800 / 192, other: 1_000 / 365 },
  { knots: 15.5, main: 10_400 / 281, other: 1_100 / 365 },
  { knots: 11.2, main: 5_400 / 195, other: 4_300 / 365 },
];
export const CO2 = 3.114;

/** From Simulator.Params.central(): a detour longer than this many times the voyage, or a longer wait in days, is refused. */
const GIVE_UP = 3, PATIENCE = 30;
const RED_SEA = 4;
/** Ships a day through a canal, by gate number, as in Simulator.java. */
const CANALS: Record<number, number> = { 1: 97, 2: 36 };

export function toEarth(lon: number, lat: number): V3 {
  const a = (lon * Math.PI) / 180, b = (lat * Math.PI) / 180;
  return [Math.cos(b) * Math.sin(a), Math.sin(b), Math.cos(b) * Math.cos(a)];
}
export function toDegrees(v: V3): [number, number] {
  return [(Math.atan2(v[0], v[2]) * 180) / Math.PI, (Math.asin(Math.max(-1, Math.min(1, v[1]))) * 180) / Math.PI];
}
function angle(ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
  return 2 * Math.asin(Math.min(1, Math.hypot(ax - bx, ay - by, az - bz) / 2));
}

/** Lanes, as a graph to search. */
class Net {
  readonly at: Float64Array;
  readonly length: Float64Array;
  readonly ends: Uint16Array;
  readonly gate: Uint8Array;
  readonly first: Uint32Array;
  readonly lane: Uint32Array;

  constructor(l: Lanes) {
    const n = l.lon.length, e = l.gate.length;
    this.ends = l.ends;
    this.gate = l.gate;
    this.at = new Float64Array(3 * n);
    for (let i = 0; i < n; i++) this.at.set(toEarth(l.lon[i], l.lat[i]), 3 * i);
    this.length = new Float64Array(e);
    this.first = new Uint32Array(n + 1);
    for (let i = 0; i < e; i++) {
      this.length[i] = EARTH_NM * this.between(l.ends[2 * i], l.ends[2 * i + 1]);
      this.first[l.ends[2 * i] + 1]++;
      this.first[l.ends[2 * i + 1] + 1]++;
    }
    for (let i = 0; i < n; i++) this.first[i + 1] += this.first[i];
    const next = this.first.slice();
    this.lane = new Uint32Array(2 * e);
    for (let i = 0; i < e; i++) {
      this.lane[next[l.ends[2 * i]]++] = i;
      this.lane[next[l.ends[2 * i + 1]]++] = i;
    }
  }

  private between(a: number, b: number) {
    const p = this.at;
    return angle(p[3 * a], p[3 * a + 1], p[3 * a + 2], p[3 * b], p[3 * b + 1], p[3 * b + 2]);
  }

  joining(a: number, b: number): number {
    for (let k = this.first[a]; k < this.first[a + 1]; k++) {
      const e = this.lane[k];
      if ((this.ends[2 * e] === a ? this.ends[2 * e + 1] : this.ends[2 * e]) === b) return e;
    }
    return -1;
  }

  /** Shortest distances from everywhere to one node, round whatever is shut. */
  tree(root: number, shut: Uint8Array, keepOut: boolean): Tree {
    const n = this.first.length - 1, dist = new Float64Array(n).fill(Infinity), via = new Int32Array(n).fill(-1);
    const heap = new Int32Array(n + 1), pos = new Int32Array(n), { first, lane, ends, gate, length } = this;
    let size = 1;
    heap[1] = root;
    pos[root] = 1;
    dist[root] = 0;
    while (size > 0) {
      const u = heap[1], last = heap[size--];
      if (size > 0) {
        let i = 1;
        while (2 * i <= size) {
          let c = 2 * i;
          if (c < size && dist[heap[c + 1]] < dist[heap[c]]) c++;
          if (dist[heap[c]] >= dist[last]) break;
          heap[i] = heap[c];
          pos[heap[i]] = i;
          i = c;
        }
        heap[i] = last;
        pos[last] = i;
      }
      pos[u] = -1;
      for (let k = first[u]; k < first[u + 1]; k++) {
        const e = lane[k];
        if (shut[e] || (keepOut && gate[e] === RED_SEA)) continue;
        const v = ends[2 * e] === u ? ends[2 * e + 1] : ends[2 * e], d = dist[u] + length[e];
        if (d >= dist[v]) continue;
        dist[v] = d;
        via[v] = e;
        let i = pos[v] || (pos[v] = ++size);
        while (i > 1 && dist[heap[i >> 1]] > d) {
          heap[i] = heap[i >> 1];
          pos[heap[i]] = i;
          i >>= 1;
        }
        heap[i] = v;
        pos[v] = i;
      }
    }
    return { dist, via, root };
  }
}
type Tree = { dist: Float64Array; via: Int32Array; root: number };

/** A line to sail. `lane[i]` joins point i to the next, or is -1 on the stretch in and out of port. */
export type Track = { at: Float64Array; nm: Float64Array; node: Int32Array; lane: Int32Array };
const lengthOf = (t: Track) => t.nm[t.nm.length - 1];

/** The point at or just before a mile. */
function before(t: Track, nm: number): number {
  let lo = 0, hi = t.nm.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (t.nm[mid] <= nm) lo = mid;
    else hi = mid;
  }
  return lo;
}

export function placeOn(t: Track, nm: number): V3 {
  const i = before(t, nm), span = t.nm[i + 1] - t.nm[i], f = span > 0 ? Math.max(0, Math.min(1, (nm - t.nm[i]) / span)) : 0, p = t.at;
  const x = p[3 * i] + (p[3 * i + 3] - p[3 * i]) * f, y = p[3 * i + 1] + (p[3 * i + 4] - p[3 * i + 1]) * f, z = p[3 * i + 2] + (p[3 * i + 5] - p[3 * i + 2]) * f;
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
}

/** Whether any of the straight run from p to q lies within a circle, whose size is given as the cosine of its radius. */
function crosses(at: V3, cos: number, px: number, py: number, pz: number, qx: number, qy: number, qz: number): boolean {
  const dx = qx - px, dy = qy - py, dz = qz - pz, d2 = dx * dx + dy * dy + dz * dz;
  const f = d2 ? Math.max(0, Math.min(1, ((at[0] - px) * dx + (at[1] - py) * dy + (at[2] - pz) * dz) / d2)) : 0;
  const x = px + dx * f, y = py + dy * f, z = pz + dz * f;
  return (at[0] * x + at[1] * y + at[2] * z) / Math.hypot(x, y, z) > cos;
}

export type Voyage = {
  type: number; keepsOut: boolean; departs: number; knots: number; usual: Track; root: number;
  track: Track;
  /** At mile `from` at time `since`, then on at `knots`, standing still at mile `stop` until `until`. */
  from: number; since: number; stop: number; until: number;
  /** Miles and days of waiting at sea on tracks already left behind. */
  sailed: number; stood: number;
  /** Took another way; is waiting for water to open. */
  turned: boolean; waits: boolean; queued: boolean; gone: boolean;
  /** The closures whose queue it stands in. */
  line: Closure[];
  extra: Extra | null;
};
type Extra = { nm: number; days: number; fuel: number };

/** Water nobody can sail through for a while. */
export type Closure = { id: number; at: V3 | null; radius: number; from: number; until: number; lanes: Set<number>;
  /** Ships a day it lets through once open, and how many are waiting for that. */
  perDay: number; line: number;
  /**
   * Shut by something that moves or fades, such as oil or a storm: whole lanes, nobody knows for how long, and ships already
   * there sail on out. `until` is the next look.
   */
  loose: boolean;
  /** What to call it, when its place does not say. */
  name?: string;
};

/** A ship that went down. */
export type Wreck = { at: V3; type: number };

export type Bill = { nm: number; days: number; fuel: number; containerDays: number; turned: number; waited: number; cancelled: number; sunk: number };

export class Fleet {
  now = 0;
  readonly at: Voyage[] = [];
  readonly closures: Closure[] = [];
  /** How many lines of ships are using each lane now: on their usual way, and turned aside. */
  readonly usual: Float32Array;
  readonly aside: Float32Array;
  readonly bill: Bill = { nm: 0, days: 0, fuel: 0, containerDays: 0, turned: 0, waited: 0, cancelled: 0, sunk: 0 };
  /** What the last strike sank. */
  wrecks: Wreck[] = [];
  /** Every port ships call at: its place, and the node of the network it hangs on. */
  readonly ports: { at: V3; node: number }[] = [];
  /** Real ships that each simulated one stands for. */
  readonly each: number;
  readonly net: Net;
  private readonly run: Run;
  private readonly orders: { ship: number; track: number; departs: number; knots: number }[] = [];
  private readonly period: number;
  private readonly tracks: (Track | undefined)[] = [];
  private readonly shut: Uint8Array;
  private trees = new Map<number, Tree>();
  private queue: Voyage[] = [];
  private next = 0;
  private lap = 0;
  private nextId = 1;

  constructor(lanes: Lanes, run: Run) {
    this.net = new Net(lanes);
    this.run = run;
    this.each = run.oneMarkIs;
    this.period = run.days;
    this.shut = new Uint8Array(lanes.gate.length);
    this.usual = new Float32Array(lanes.gate.length);
    this.aside = new Float32Array(lanes.gate.length);
    const seen = new Set<number>();
    for (let i = 0; i < run.legShip.length; i++) {
      const ship = run.legShip[i], days = run.legT1[i] - run.legT0[i], nm = run.legB[i] - run.legA[i];
      if (nm < 1 || days <= 0 || seen.has(ship)) continue; // a stretch spent waiting for a canal
      seen.add(ship);
      const knots = nm / days / 24;
      this.orders.push({ ship, track: run.legTrack[i], departs: run.legT0[i] - run.legA[i] / knots / 24, knots });
    }
    this.orders.sort((a, b) => a.departs - b.departs);
    const known = new Set<number>();
    for (const o of this.orders) {
      if (known.has(run.shipTo[o.ship])) continue;
      known.add(run.shipTo[o.ship]);
      const t = this.usualTrack(o.track), n = t.node.length;
      this.ports.push({ at: [t.at[3 * n - 3], t.at[3 * n - 2], t.at[3 * n - 1]], node: t.node[n - 2] });
    }
    this.restart();
  }

  /** Back to the first morning, with nothing shut. */
  restart() {
    this.now = 0;
    this.lap = 0;
    this.heal();
  }

  /** Opens all water and puts every ship back where it would have been, keeping the date. */
  heal() {
    this.at.length = this.closures.length = this.queue.length = 0;
    this.shut.fill(0);
    this.trees.clear();
    Object.assign(this.bill, { nm: 0, days: 0, fuel: 0, containerDays: 0, turned: 0, waited: 0, cancelled: 0, sunk: 0 });
    for (let lap = Math.max(0, this.lap - 2); lap <= this.lap; lap++)
      this.orders.forEach((o, i) => {
        if (o.departs + lap * this.period > this.now || (lap > 0 && o.departs <= 0)) return;
        this.launch(o, lap);
        if (lap === this.lap) this.next = i + 1;
      });
    this.count();
  }

  private usualTrack(i: number): Track {
    const r = this.run;
    return this.tracks[i] ??= (() => {
      const a = r.trackStart[i], n = r.trackStart[i + 1] - a, node = new Int32Array(n), at = new Float64Array(3 * n);
      for (let k = 0; k < n; k++) {
        node[k] = r.trackNode[a + k] === 0xffff ? -1 : r.trackNode[a + k];
        at.set(toEarth(r.points[4 * (a + k)], r.points[4 * (a + k) + 1]), 3 * k);
      }
      return this.measure(at, node);
    })();
  }

  private measure(at: Float64Array, node: Int32Array): Track {
    const n = node.length, nm = new Float64Array(n), lane = new Int32Array(n - 1).fill(-1);
    for (let k = 1; k < n; k++) {
      if (node[k - 1] >= 0 && node[k] >= 0) lane[k - 1] = this.net.joining(node[k - 1], node[k]);
      nm[k] = nm[k - 1] + (lane[k - 1] >= 0 ? this.net.length[lane[k - 1]]
        : EARTH_NM * angle(at[3 * k - 3], at[3 * k - 2], at[3 * k - 1], at[3 * k], at[3 * k + 1], at[3 * k + 2]));
    }
    return { at, nm, node, lane };
  }

  private launch(o: Fleet["orders"][number], lap: number) {
    const usual = this.usualTrack(o.track), departs = o.departs + lap * this.period, len = lengthOf(usual);
    if (departs + len / o.knots / 24 <= this.now) return;
    const v: Voyage = {
      type: this.run.shipType[o.ship], keepsOut: this.run.shipStaysOut[o.ship] === 1, departs, knots: o.knots, usual, root: usual.node[usual.node.length - 2],
      track: usual, from: 0, since: departs, stop: Infinity, until: 0, sailed: 0, stood: 0, turned: false, waits: false, queued: false, gone: false, line: [], extra: null,
    };
    this.at.push(v);
    if (this.closures.length && this.blocked(v, 0)) {
      v.since = Infinity; // stays in port until it has worked out what to do
      this.ask(v);
    }
  }

  /** The mile a ship has reached, without running past a stop. */
  mile(v: Voyage, t = this.now): number {
    const m = v.from + Math.max(0, t - v.since) * v.knots * 24;
    if (m <= v.stop) return m;
    return Math.max(v.stop, v.stop + (t - Math.max(v.until, v.since + (v.stop - v.from) / v.knots / 24)) * v.knots * 24);
  }

  private wait(v: Voyage): number {
    return v.stop === Infinity ? 0 : Math.max(0, v.until - (v.since + (v.stop - v.from) / v.knots / 24));
  }

  arrives(v: Voyage): number {
    return v.since + (lengthOf(v.track) - v.from) / v.knots / 24 + this.wait(v);
  }

  /** Whether stretch i of a track is shut for a ship at this mile. One already past the trouble on a long lane is clear of it. */
  private barred(t: Track, i: number, mile: number): boolean {
    if (t.lane[i] >= 0 && !this.shut[t.lane[i]]) return false;
    return this.closures.some((c) => this.holds(c, t, i, mile));
  }

  private holds(c: Closure, t: Track, i: number, mile: number): boolean {
    const e = t.lane[i], p = t.at, a = 3 * i;
    if (e >= 0 && !c.lanes.has(e)) return false;
    if (c.loose) return e >= 0 && mile <= t.nm[i];
    if (!c.at) return e >= 0; // a named strait, shut as a whole
    if (e >= 0 && mile <= t.nm[i]) return true;
    const from = mile <= t.nm[i] ? [p[a], p[a + 1], p[a + 2]] as const : placeOn(t, mile);
    return crosses(c.at, Math.cos(c.radius), ...from, p[a + 3], p[a + 4], p[a + 5]);
  }

  /** Whether open water lies straight between a place and point k of a track, `lane` being the one it is on. */
  private clear(here: V3, t: Track, k: number, lane: number): boolean {
    return !this.closures.some((c) => c.loose ? false : !c.at ? c.lanes.has(lane) : crosses(c.at, Math.cos(c.radius), ...here, t.at[3 * k], t.at[3 * k + 1], t.at[3 * k + 2]));
  }

  private blocked(v: Voyage, mile: number): boolean {
    const t = v.track;
    for (let i = before(t, mile); i < t.lane.length; i++) if (this.barred(t, i, mile)) return true;
    return false;
  }

  /** Where the way ahead is first shut, and when all of it is open again. */
  private barrier(v: Voyage, mile: number): { stop: number; until: number; by: Closure[]; sure: boolean } {
    const t = v.track;
    const by: Closure[] = [];
    let stop = -1;
    for (let i = before(t, mile); i < t.lane.length; i++) {
      if (!this.barred(t, i, mile)) continue;
      for (const c of this.closures) if (!by.includes(c) && this.holds(c, t, i, mile)) by.push(c);
      if (stop >= 0) continue;
      stop = Math.max(mile, t.nm[i]);
      const end = t.nm[i + 1], step = Math.max(5, (end - stop) / 24);
      while (stop + step < end && !this.inside(placeOn(t, stop + step), t.lane[i])) stop += step; // up to the edge of the circle
    }
    return { stop, by, sure: by.every((c) => !c.loose), until: Math.max(this.now, ...by.map((c) => c.until + c.line / c.perDay)) };
  }

  private inside(p: V3, lane: number): boolean {
    return this.closures.some((c) => !c.at ? c.lanes.has(lane) : p[0] * c.at[0] + p[1] * c.at[1] + p[2] * c.at[2] > Math.cos(c.radius));
  }

  /** Before sailing: take the detour, wait in port, or do not sail at all. */
  private leavePort(v: Voyage): boolean {
    v.since = v.departs;
    if (!this.blocked(v, 0)) {
      v.since = Math.max(this.now, v.departs);
      this.book(v);
      return true;
    }
    const t = Math.max(this.now, v.departs), here = this.barrier(v, 0), len = lengthOf(v.usual);
    const wait = Math.max(0, here.until - (t + here.stop / v.knots / 24)), way = this.way(v, 0);
    const byDetour = way.nm > GIVE_UP * len ? Infinity : way.nm, byWaiting = wait > PATIENCE || !here.sure ? Infinity : len + wait * v.knots * 24;
    if (byDetour === Infinity && byWaiting === Infinity) {
      this.bill.cancelled++;
      return false;
    }
    if (byWaiting <= byDetour) {
      v.since = t + wait;
      if (wait > 0) this.join(v, here.by);
    } else this.turn(v, 0, way);
    this.book(v);
    return true;
  }

  private tree(root: number, keepOut: boolean): Tree {
    const key = 2 * root + (keepOut ? 1 : 0);
    let t = this.trees.get(key);
    if (!t) this.trees.set(key, t = this.net.tree(root, this.shut, keepOut));
    return t;
  }

  /** The shorter of carrying on to the next node or going back to the last, then the open way from there. */
  private way(v: Voyage, mile: number): { nm: number; node: number; tree: Tree } {
    const tree = this.tree(v.root, v.keepsOut), t = v.track, i = before(t, mile), a = t.node[i], b = t.node[i + 1], here = placeOn(t, mile);
    const u = v.usual, last = u.lane.length - 1, port = lengthOf(u) - u.nm[last];
    let nm = Infinity, node = -1;
    if (this.barred(u, last, 0)) return { nm, node, tree }; // the port itself was hit
    if (b >= 0 && this.clear(here, t, i + 1, t.lane[i])) [nm, node] = [t.nm[i + 1] - mile + tree.dist[b], b];
    if (a >= 0 && mile - t.nm[i] + tree.dist[a] < nm && this.clear(here, t, i, t.lane[i])) [nm, node] = [mile - t.nm[i] + tree.dist[a], a];
    return { nm: nm + port, node, tree };
  }

  /** Leaves the present track where the ship is. Miles already sailed stay on the books. */
  private turn(v: Voyage, mile: number, way: { node: number; tree: Tree }) {
    const nodes: number[] = [way.node], { net } = this;
    for (let u = way.node; u !== way.tree.root; nodes.push(u)) {
      const e = way.tree.via[u];
      u = net.ends[2 * e] === u ? net.ends[2 * e + 1] : net.ends[2 * e];
    }
    const n = nodes.length + 2, at = new Float64Array(3 * n), node = new Int32Array(n).fill(-1);
    at.set(placeOn(v.track, mile), 0);
    nodes.forEach((u, i) => {
      node[i + 1] = u;
      at.set(net.at.subarray(3 * u, 3 * u + 3), 3 * i + 3);
    });
    at.set(v.usual.at.subarray(v.usual.at.length - 3), 3 * n - 3);
    if (mile > 0) {
      v.sailed += mile;
      v.stood += Math.max(0, Math.max(this.now, v.since) - v.since - (mile - v.from) / v.knots / 24);
    }
    v.track = this.measure(at, node);
    v.from = 0;
    v.since = Math.max(this.now, v.since);
    v.stop = Infinity;
    this.quit(v);
    if (!v.turned) this.bill.turned++;
    v.turned = true;
  }

  /** Puts down what this ship's plan now costs beyond its usual voyage, in place of what was put down before. */
  private book(v: Voyage) {
    const len = lengthOf(v.usual), e = ENGINES[v.type], nm = v.sailed + lengthOf(v.track) - len;
    const r = v.knots / e.knots, stood = v.stood + this.wait(v);
    this.unbook(v);
    v.extra = {
      nm, days: this.arrives(v) - v.departs - len / v.knots / 24,
      fuel: (nm / v.knots / 24) * (e.main * r ** 3 + e.other) + stood * e.other,
    };
    this.add(v, 1);
  }

  private unbook(v: Voyage) {
    if (v.extra) this.add(v, -1);
    v.extra = null;
  }

  private add(v: Voyage, sign: number) {
    const b = this.bill, x = v.extra!;
    b.nm += sign * x.nm;
    b.days += sign * x.days;
    b.fuel += sign * x.fuel;
    if (v.type === 0) b.containerDays += sign * x.days;
  }

  /** Shuts every lane that passes within a circle, sinks what is inside, and tells the ships that were heading there. */
  strike(at: V3, radius: number, days: number): Closure {
    const lanes = this.lanesNear(at, radius);
    this.sink(at, radius);
    return this.close(lanes, days, at, radius);
  }

  isShut(lane: number): boolean {
    return this.shut[lane] > 0;
  }

  /** Every lane that passes within a circle. */
  lanesNear(at: V3, radius: number): number[] {
    const cos = Math.cos(radius), { net } = this, p = net.at, lanes: number[] = [];
    for (let e = 0; e < net.length.length; e++) {
      const a = 3 * net.ends[2 * e], b = 3 * net.ends[2 * e + 1];
      if (crosses(at, cos, p[a], p[a + 1], p[a + 2], p[b], p[b + 1], p[b + 2])) lanes.push(e);
    }
    return lanes;
  }

  /** Sinks ships at sea within a circle: all of them, or each with some chance, and no more than so many. */
  sink(at: V3, radius: number, most = Infinity, chance = 1, random: () => number = Math.random): Wreck[] {
    const cos = Math.cos(radius);
    this.wrecks = [];
    for (let i = this.at.length - 1; i >= 0 && this.wrecks.length < most; i--) {
      const v = this.at[i];
      if (this.inPort(v)) continue;
      const p = placeOn(v.track, this.mile(v));
      if (p[0] * at[0] + p[1] * at[1] + p[2] * at[2] <= cos || (chance < 1 && random() >= chance)) continue;
      this.unbook(v);
      v.gone = true;
      if (v.turned) this.bill.turned--;
      this.quit(v);
      this.bill.sunk++;
      this.wrecks.push({ at: p, type: v.type });
      this.at.splice(i, 1);
    }
    return this.wrecks;
  }

  /** The ship at sea nearest to a place, if there is one within a circle. */
  nearest(at: V3, radius: number): V3 | null {
    let best: V3 | null = null, most = Math.cos(radius);
    for (const v of this.at) {
      if (this.inPort(v)) continue;
      const p = placeOn(v.track, this.mile(v)), d = p[0] * at[0] + p[1] * at[1] + p[2] * at[2];
      if (d > most) [best, most] = [p, d];
    }
    return best;
  }

  /** Not sailed yet, so not to be drawn. */
  inPort(v: Voyage): boolean {
    return this.now < v.since && v.from === 0 && !v.sailed;
  }

  close(lanes: number[], days: number, at: V3 | null = null, radius = 0): Closure {
    const c: Closure = { id: this.nextId++, at, radius, from: this.now, until: this.now + days, lanes: new Set(lanes), perDay: Math.min(...lanes.map((e) => CANALS[this.net.gate[e]] ?? Infinity)), line: 0, loose: false };
    if (!lanes.length) return c;
    this.closures.push(c);
    for (const e of lanes) this.shut[e]++;
    this.changed();
    for (const v of this.at) {
      const mile = this.mile(v);
      if (!this.blocked(v, mile)) continue;
      this.stand(v, mile); // it will wait at the edge, unless it finds something better
      this.ask(v);
    }
    // whoever is nearest the trouble decides first
    const far = (v: Voyage) => Math.min(1e6, v.stop - this.mile(v));
    this.queue.sort((a, b) => far(b) - far(a));
    return c;
  }

  /** Which lanes oil, storms and the rest shut now. Asked every few days, with how long until it is asked again. */
  setLoose(lanes: Set<number>, days: number) {
    let c = this.closures.find((x) => x.loose);
    if (!c && !lanes.size) return;
    if (!c) this.closures.push(c = { id: this.nextId++, at: null, radius: 0, from: this.now, until: 0, lanes: new Set(), perDay: Infinity, line: 0, loose: true });
    const more = [...lanes].filter((e) => !c.lanes.has(e)), fewer = [...c.lanes].filter((e) => !lanes.has(e));
    for (const e of more) this.shut[e]++;
    for (const e of fewer) this.shut[e]--;
    c.lanes = lanes;
    c.until = this.now + days;
    if (!lanes.size) this.closures.splice(this.closures.indexOf(c), 1);
    if (more.length + fewer.length) this.changed();
    for (const v of this.at) {
      if (this.inPort(v)) {
        if (more.length + fewer.length) this.ask(v);
        continue;
      }
      const mile = this.mile(v), hit = this.blocked(v, mile), held = v.stop < Infinity && (v.waits || mile < v.stop);
      if (hit || held) this.stand(v, mile); // stops short of it, or is let go
      if ((hit && (more.length || !held)) || (v.turned && fewer.length)) this.ask(v);
    }
  }

  /** The quickest way for a ship from any port to a place at sea, through anything that is shut. */
  rescue(to: V3): Track {
    const { net } = this, far = (p: ArrayLike<number>, i: number) => angle(p[i], p[i + 1], p[i + 2], ...to);
    let near = 0, least = Infinity;
    for (let i = 0; i < net.at.length; i += 3) {
      const d = far(net.at, i);
      if (d < least) [near, least] = [i / 3, d];
    }
    const tree = net.tree(near, new Uint8Array(this.shut.length), false);
    const port = this.ports.reduce((a, b) => (tree.dist[b.node] < tree.dist[a.node] ? b : a)), nodes = [port.node];
    for (let u = port.node; u !== near; nodes.push(u)) u = net.ends[2 * tree.via[u]] === u ? net.ends[2 * tree.via[u] + 1] : net.ends[2 * tree.via[u]];
    const at = new Float64Array(3 * nodes.length + 6);
    at.set(port.at, 0);
    nodes.forEach((u, i) => at.set(net.at.subarray(3 * u, 3 * u + 3), 3 * i + 3));
    at.set(to, at.length - 3);
    return this.measure(at, Int32Array.from([-1, ...nodes, -1]));
  }

  /** Opens water again, when its time comes or early. */
  open(id: number) {
    const i = this.closures.findIndex((c) => c.id === id);
    if (i < 0) return;
    const c = this.closures[i], early = c.until > this.now;
    for (const e of c.lanes) this.shut[e]--;
    this.closures.splice(i, 1);
    this.changed();
    for (const v of this.at) {
      if (early && v.stop < Infinity) this.stand(v, this.mile(v));
      if (v.turned || (early && this.inPort(v))) this.ask(v);
    }
  }

  private changed() {
    this.trees.clear();
  }

  private join(v: Voyage, by: Closure[]) {
    v.waits = true;
    v.line = by;
    for (const c of by) c.line += this.each;
    this.bill.waited++;
  }

  private quit(v: Voyage) {
    if (!v.waits) return;
    v.waits = false;
    for (const c of v.line) c.line -= this.each;
    v.line = [];
    this.bill.waited--;
  }

  private ask(v: Voyage) {
    if (!v.queued) this.queue.push(v);
    v.queued = true;
  }

  /** Plans to wait where the water is shut. */
  private stand(v: Voyage, mile: number) {
    if (this.inPort(v)) return;
    v.stood += Math.max(0, this.now - v.since - (mile - v.from) / v.knots / 24);
    v.from = mile;
    v.since = this.now;
    if (this.blocked(v, mile)) {
      this.quit(v);
      const b = this.barrier(v, mile);
      v.stop = b.stop;
      v.until = b.until;
      if (this.wait(v) > 0) this.join(v, b.by); // or it will be open by the time this one gets there
    } else v.stop = Infinity;
    this.book(v);
  }

  private decide(v: Voyage) {
    v.queued = false;
    if (v.gone) return;
    if (this.inPort(v)) { // think again from the start
      this.quit(v);
      this.unbook(v);
      if (this.leavePort(v)) return;
      v.gone = true;
      this.at.splice(this.at.indexOf(v), 1);
      return;
    }
    const mile = this.mile(v);
    if (mile >= lengthOf(v.track)) return;
    const left = lengthOf(v.track) - mile;
    if (this.blocked(v, mile)) {
      const way = this.way(v, mile), wait = this.wait(v);
      const byWaiting = wait > PATIENCE || !this.barrier(v, mile).sure ? Infinity : left + wait * v.knots * 24;
      if (way.nm < Infinity && mile + way.nm <= GIVE_UP * lengthOf(v.track) && way.nm < byWaiting) {
        this.turn(v, mile, way);
        this.book(v);
      }
    } else if (v.turned) { // the old way may be open again
      const way = this.way(v, mile);
      if (way.nm < 0.95 * left) {
        this.turn(v, mile, way);
        this.book(v);
      }
    }
  }

  /** Ships still working out what to do. */
  get undecided() {
    return this.queue.length;
  }

  /** Moves time on, and gives ships up to `budget` milliseconds to find their new ways. */
  step(days: number, budget: number) {
    const end = this.now + days;
    for (;;) {
      if (this.next === this.orders.length) { // the same departures come round again
        this.lap++;
        this.next = this.orders.findIndex((o) => o.departs > 0);
      }
      const o = this.orders[this.next], sails = o.departs + this.lap * this.period;
      const opens = this.closures.reduce<Closure | null>((a, c) => (!c.loose && (!a || c.until < a.until) ? c : a), null);
      if (opens && opens.until <= Math.min(sails, end)) {
        this.now = Math.max(this.now, opens.until);
        this.open(opens.id);
      } else if (sails <= end) {
        this.now = Math.max(this.now, sails);
        this.launch(o, this.lap);
        this.next++;
      } else break;
    }
    this.now = end;
    const start = performance.now();
    while (this.queue.length && performance.now() - start < budget) this.decide(this.queue.pop()!);
    for (let i = this.at.length - 1; i >= 0; i--) if (this.arrives(this.at[i]) <= end) {
      this.at[i].gone = true;
      this.at[i] = this.at[this.at.length - 1];
      this.at.pop();
    }
  }

  /** Works out how busy each lane is now. */
  count() {
    this.usual.fill(0);
    this.aside.fill(0);
    for (const v of this.at) {
      const into = v.turned ? this.aside : this.usual, t = v.track;
      for (let i = v.turned ? before(t, this.mile(v)) : 0; i < t.lane.length; i++) if (t.lane[i] >= 0) into[t.lane[i]]++;
    }
  }
}
