import { EARTH_NM, type Fleet, placeOn, toDegrees, toEarth, type Track, type V3, type Wreck } from "./fleet.ts";
import type { Oil } from "./oil.ts";
import { type Blast, RULES } from "./weapons.ts";

/**
 * Weapons that stay in the world and move: storms, ash, mines, submarines, warships and waves. Each may shut the lanes round
 * it, and ships treat all of them alike: nobody knows how long they will last, so take another way or stop short.
 */

export type Force = {
  id: number; kind: "hurricane" | "volcano" | "mines" | "submarine" | "warships";
  at: V3;
  /** Where it was a moment ago, to tell which way it is going. */
  was: V3;
  born: number; ends: number;
  /** How far it reaches now, in nautical miles, and how strong it is, from 0 to 1. */
  nm: number; power: number;
  /** Whether ships know about it, and so keep away. */
  known: boolean;
  /** Warships on their way, and the miles they have left. */
  track: Track | null; left: number;
  /** Where the middle of the ash is. The volcano itself stays put. */
  ash: V3;
  /** The day a submarine can fire again, or mines will be swept. */
  next: number;
};
/** A wave running over the sea: how far every half-degree square is from where it began, going round land. */
export type Wave = { nm: Float32Array; at: V3; born: number; flooded: boolean };
export type News =
  | { what: "mine" | "torpedo" | "storm"; at: V3; wrecks: Wreck[]; tankers: number }
  | { what: "blockade" | "caught" | "swept"; at: V3 }
  | { what: "flood"; at: V3; ports: number };

const ACROSS = 720, DOWN = 360, RAD = Math.PI / 180;
/** Neighbours to run to, with a knight's moves so that the ring comes out round. */
const STEPS = [[1, 0], [0, 1], [1, 1], [1, 2], [2, 1]].flatMap(([a, b]) => [[a, b], [-a, b], [a, -b], [-a, -b]]).filter(([a, b], i, all) => all.findIndex(([c, d]) => a === c && b === d) === i);
const radians = (nm: number) => nm / EARTH_NM;
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mix = (a: number, b: number, f: number) => a + (b - a) * Math.max(0, Math.min(1, f));

export class Forces {
  readonly all: Force[] = [];
  wave: Wave | null = null;
  onNews: (n: News) => void = () => {};
  onBlast: (at: V3, kind: Blast) => void = () => {};
  private readonly fleet: Fleet;
  private readonly oil: Oil;
  private readonly random: () => number;
  private nextId = 1;

  constructor(fleet: Fleet, oil: Oil, random: () => number = Math.random) {
    this.fleet = fleet;
    this.oil = oil;
    this.random = random;
    const lanes = () => this.lanes(), all = this.all;
    oil.also = { get busy() { return all.length > 0; }, lanes };
  }

  clear() {
    this.all.length = 0;
    this.wave = null;
  }

  isWater(at: V3): boolean {
    return !this.oil.isLand(...toDegrees(at));
  }

  /** Every lane these shut between them. */
  private lanes(): Set<number> {
    const out = new Set<number>();
    for (const f of this.all) if (f.known && f.nm > 0) for (const e of this.fleet.lanesNear(f.kind === "volcano" ? f.ash : f.at, radians(f.nm))) out.add(e);
    return out;
  }

  /** Puts one in the world. Says how many days warships need to get there, or why it cannot be done. */
  add(kind: Force["kind"], to: V3): { days: number } | "needs water" | "no group" {
    const now = this.fleet.now, rule = RULES[kind];
    if (kind !== "volcano" && !this.isWater(to)) return "needs water";
    const f: Force = {
      id: this.nextId++, kind, at: to, was: to, born: now, ends: now + rule.days, nm: 0, power: 1, known: kind === "volcano" || kind === "hurricane",
      track: null, left: 0, ash: to, next: 0,
    };
    if (kind === "warships") {
      if (this.all.filter((x) => x.kind === kind).length >= RULES.warships.groups) return "no group";
      f.track = this.fleet.rescue(to);
      f.left = f.track.nm[f.track.nm.length - 1];
      f.at = f.was = placeOn(f.track, 0);
      f.ends = Infinity;
    }
    if (kind === "mines") f.nm = RULES.mines.nm;
    if (kind === "submarine") f.nm = RULES.submarine.nm;
    if (kind === "hurricane") f.power = 0.25;
    this.all.push(f);
    this.oil.lookSoon();
    return { days: f.left / RULES.warships.knots / 24 };
  }

  /** Calls warships off, or takes anything else out of the world. */
  remove(id: number) {
    const i = this.all.findIndex((f) => f.id === id);
    if (i < 0) return;
    this.all.splice(i, 1);
    this.oil.lookSoon();
  }

  step(days: number) {
    for (let left = days; left > 0; left -= 0.125) {
      const d = Math.min(0.125, left);
      for (const f of [...this.all]) {
        if (!this.all.includes(f)) continue; // something else took it out just now
        f.was = f.at;
        this[f.kind](f, d);
        if (this.fleet.now >= f.ends || f.power <= 0.02) this.remove(f.id);
      }
    }
    this.run();
  }

  private lose(f: Force, what: "mine" | "torpedo" | "storm", wrecks: Wreck[]) {
    if (!wrecks.length) return;
    const tankers = this.oil.spill(wrecks);
    if (what !== "storm") for (const w of wrecks) this.onBlast(w.at, "torpedo");
    if (!f.known) this.oil.lookSoon();
    f.known = true;
    this.onNews({ what, at: wrecks[0].at, wrecks, tankers });
  }

  /** Steers as storms broadly do: west in the tropics, then towards the pole and back east. */
  private hurricane(f: Force, days: number) {
    const [lon, lat] = toDegrees(f.at), age = this.fleet.now - f.born, off = Math.abs(lat), side = lat < 0 ? -1 : 1, r = RULES.hurricane;
    const east = mix(-12, 20, (off - 18) / 17) + (this.random() - 0.5) * 14, pole = mix(3, 12, (off - 10) / 25) + (this.random() - 0.5) * 8;
    f.at = toEarth(lon + (east * days * 24) / 60 / Math.max(0.2, Math.cos(lat * RAD)), Math.max(-85, Math.min(85, lat + (side * pole * days * 24) / 60)));
    const weaker = (this.isWater(f.at) ? 0 : 0.45) + (age > r.days - 4 ? 0.3 : 0) + (off > 55 ? 0.3 : 0);
    f.power = Math.min(1, f.power + (weaker ? -weaker : 0.6) * days);
    f.nm = r.nm * (0.35 + 0.65 * f.power);
    this.lose(f, "storm", this.fleet.sink(f.at, radians(r.wrecks), 2, r.chance * f.power * days, this.random));
  }

  /** Ash spreads and leans with the wind: west in the tropics, east beyond them. */
  private volcano(f: Force) {
    const age = this.fleet.now - f.born, r = RULES.volcano, [lon, lat] = toDegrees(f.at);
    f.power = Math.min(1, age / 2 + 0.05, (r.days - age) / 10);
    f.nm = r.ash * (1 - Math.exp(-age / 9)) * Math.min(1, 0.4 + f.power);
    f.ash = toEarth(lon + ((Math.abs(lat) < 20 ? -1 : 1) * f.nm * 0.7) / 60 / Math.max(0.2, Math.cos(lat * RAD)), lat);
  }

  private mines(f: Force, days: number) {
    if (!f.known) this.lose(f, "mine", this.fleet.sink(f.at, radians(f.nm), 1, RULES.mines.chance * days, this.random));
  }

  private submarine(f: Force, days: number) {
    const r = RULES.submarine, prey = this.fleet.nearest(f.at, radians(r.sees));
    if (!prey) return;
    if (dot(prey, f.at) > Math.cos(radians(r.fires))) {
      if (this.fleet.now < f.next) return;
      f.next = this.fleet.now + r.reload;
      this.lose(f, "torpedo", this.fleet.sink(prey, 1e-4, 1));
      return;
    }
    // straight for it, feeling its way round land
    const go = radians(r.knots * 24 * days), k = dot(prey, f.at), along: V3 = [prey[0] - f.at[0] * k, prey[1] - f.at[1] * k, prey[2] - f.at[2] * k], l = Math.hypot(...along) || 1;
    const x: V3 = [along[0] / l, along[1] / l, along[2] / l], y: V3 = [f.at[1] * x[2] - f.at[2] * x[1], f.at[2] * x[0] - f.at[0] * x[2], f.at[0] * x[1] - f.at[1] * x[0]];
    for (const bend of [0, 0.6, -0.6, 1.2, -1.2, 1.9, -1.9]) {
      const c = Math.cos(bend) * Math.sin(go), s = Math.sin(bend) * Math.sin(go), n = Math.cos(go);
      const to: V3 = [f.at[0] * n + x[0] * c + y[0] * s, f.at[1] * n + x[1] * c + y[1] * s, f.at[2] * n + x[2] * c + y[2] * s];
      if (!this.isWater(to)) continue;
      f.at = to;
      return;
    }
  }

  private warships(f: Force, days: number) {
    const r = RULES.warships;
    if (f.track) {
      const total = f.track.nm[f.track.nm.length - 1];
      f.left -= r.knots * 24 * days;
      f.at = placeOn(f.track, Math.min(total, total - f.left));
      if (f.left <= 0) {
        f.track = null;
        f.nm = r.nm;
        f.known = true;
        f.ends = this.fleet.now + r.days;
        this.oil.lookSoon();
        this.onNews({ what: "blockade", at: f.at });
      }
    }
    for (const other of [...this.all]) {
      if ((other.kind !== "submarine" && other.kind !== "mines") || dot(other.at, f.at) < Math.cos(radians(r.hunts))) continue;
      if (other.kind === "mines") { // sweeping takes a few days
        if (!other.next) other.next = this.fleet.now + r.sweep;
        if (this.fleet.now < other.next) continue;
      } else this.onBlast(other.at, "torpedo");
      this.remove(other.id);
      this.onNews({ what: other.kind === "mines" ? "swept" : "caught", at: other.at });
    }
  }

  /** Starts a wave. It runs over open water only, so it bends round land. */
  quake(at: V3) {
    const nm = new Float32Array(ACROSS * DOWN).fill(1e6), [lon, lat] = toDegrees(at), wet = new Uint8Array(ACROSS * DOWN), done = new Uint8Array(ACROSS * DOWN);
    for (let j = 10; j < DOWN - 10; j++) for (let i = 0; i < ACROSS; i++) { // open if any quarter of the square is
      const x = i / 2 - 180, y = 90 - j / 2;
      wet[j * ACROSS + i] = [0.125, 0.375].some((a) => [0.125, 0.375].some((b) => !this.oil.isLand(x + a, y - b))) ? 1 : 0;
    }
    const start = Math.min(DOWN - 1, Math.floor((90 - lat) * 2)) * ACROSS + (Math.floor((lon + 180) * 2) % ACROSS), queue: number[][] = [[start]];
    nm[start] = 0;
    for (let q = 0; q < queue.length; q++) for (const c of queue[q] ?? []) { // squares in order of distance, ten miles at a time
      if (done[c]) continue;
      done[c] = 1;
      const j = Math.floor(c / ACROSS), i = c % ACROSS, wide = 30 * Math.max(0.02, Math.cos((90 - (j + 0.5) / 2) * RAD));
      const open = (di: number, dj: number) => j + dj >= 0 && j + dj < DOWN && wet[(j + dj) * ACROSS + ((i + di + ACROSS) % ACROSS)] === 1;
      for (const [di, dj] of STEPS) {
        const to = (j + dj) * ACROSS + ((i + di + ACROSS) % ACROSS);
        if (!open(di, dj) || done[to]) continue;
        const x = Math.sign(di), y = Math.sign(dj); // never across a corner of land
        if (di && dj && !(Math.abs(di) + Math.abs(dj) === 2 ? open(di, 0) && open(0, dj) : open(x, y) && open(Math.abs(di) === 2 ? x : 0, Math.abs(dj) === 2 ? y : 0))) continue;
        const d = nm[c] + Math.hypot(di * wide, dj * 30);
        if (d >= nm[to]) continue;
        nm[to] = d;
        (queue[Math.floor(d / 10)] ??= []).push(to);
      }
    }
    // carried a little way inland, so shores light up as it arrives
    for (let go = 0; go < 2; go++) {
      const from = nm.slice();
      for (let c = 0; c < nm.length; c++) if (!wet[c]) for (const to of [c - 1, c + 1, c - ACROSS, c + ACROSS]) if (from[to] < nm[c]) nm[c] = from[to] + 20;
    }
    this.wave = { nm, at, born: this.fleet.now, flooded: false };
  }

  /** How far the wave has run, in nautical miles. */
  get front(): number {
    return this.wave ? (this.fleet.now - this.wave.born) * 24 * RULES.tsunami.knots : -1;
  }

  private run() {
    const w = this.wave, r = RULES.tsunami;
    if (!w) return;
    if (!w.flooded && this.front >= r.shut) {
      w.flooded = true;
      const { net, ports } = this.fleet, lanes = new Set<number>();
      let hit = 0;
      for (const p of ports) {
        const [lon, lat] = toDegrees(p.at), c = Math.min(DOWN - 1, Math.floor((90 - lat) * 2)) * ACROSS + (Math.floor((lon + 180) * 2) % ACROSS);
        if (w.nm[c] > r.floods) continue;
        hit++;
        for (let k = net.first[p.node]; k < net.first[p.node + 1]; k++) lanes.add(net.lane[k]);
      }
      if (hit) {
        this.fleet.close([...lanes], r.days).name = `${hit} flooded ${hit === 1 ? "port" : "ports"}`;
        this.onNews({ what: "flood", at: w.at, ports: hit });
      }
    }
    if (this.front > r.far) this.wave = null;
  }
}
