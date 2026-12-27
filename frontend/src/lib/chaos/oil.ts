import { ENGINES, EARTH_NM, type Fleet, placeOn, toDegrees, toEarth, type Track, type V3, type Wreck } from "./fleet.ts";

/**
 * Oil on the sea, as a few thousand drops. Each is carried by the average current that drifting buoys measured there, and
 * jostled by eddies too small for an average to show. It fades with time, sticks where it meets land, and shuts sea lanes
 * where it lies thick. Where no buoy has been, it only spreads.
 */

/** Rules of the game, not facts, except the eddies: their strength is a typical one for the open sea. */
export const OIL = {
  tanker: 90, ship: 8, // drops from each that sinks
  patch: 30, // nautical miles a fresh spill reaches
  eddies: 3000, // square metres a second
  life: 60, // days until about two thirds of what still floats is gone
  shuts: 5, opens: 2.5, // drops in a half-degree square of sea
  look: 1.5, // days between looks at which lanes are shut
  aim: 450, // nautical miles a click may miss by
  crews: 3, knots: 14, boom: 150, skim: 0.16, stay: 25, // nautical miles, share of the oil a day, days
};
const MOST = 12_000, W = 1440, H = 720, TANKER = ENGINES.length - 1, RAD = Math.PI / 180, METRES = 1852 * 60;

/** Currents on a half-degree grid from 90 N, 180 W, in fiftieths of a metre a second, and land on a quarter-degree one. */
export type Sea = { east: Int8Array; north: Int8Array; land: Uint8Array };

export async function readSea(raw: ArrayBuffer): Promise<Sea> {
  const magic = new Uint8Array(raw, 0, 2);
  // a host may already have unzipped it, so look before unzipping
  const buf = magic[0] === 0x1f && magic[1] === 0x8b
    ? await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer() : raw;
  const n = 720 * 360;
  return { east: new Int8Array(buf, 0, n), north: new Int8Array(buf, n, n), land: new Uint8Array(buf, 2 * n) };
}

export type Crew = {
  track: Track; left: number; at: V3;
  /** The day the boom went round the oil, or null while still on the way. */
  since: number | null;
};

export class Oil {
  readonly lon = new Float32Array(MOST);
  readonly lat = new Float32Array(MOST);
  count = 0;
  readonly crews: Crew[] = [];
  /** Which shores oil has reached, on the quarter-degree grid. */
  private readonly reached = new Uint8Array(W * H);
  /** The same, softened for drawing, and whether it changed since it was last drawn. */
  readonly coast = new Uint8Array(W * H);
  coastChanged = true;
  /** How thick the oil is, for drawing. */
  readonly film = new Uint8Array(W * H);
  /** Squares of coast with any tar on them. */
  private stained: number[] = [];
  private nextWeather = 0;
  /** Told when a crew has finished a patch. */
  onClean: (at: V3) => void = () => {};
  /** Nautical miles of coast ever blackened and still black, square nautical miles of oiled sea, and drops spilled and skimmed. */
  shore = 0;
  black = 0;
  area = 0;
  spilled = 0;
  skimmed = 0;
  /** Whatever else shuts lanes without anyone knowing for how long. Looked at together, so ships think again only once. */
  also: { busy: boolean; lanes: () => Iterable<number> } | null = null;
  private readonly sea: Sea;
  private readonly fleet: Fleet;
  private readonly random: () => number;
  private readonly cells: Uint32Array;
  private readonly first: Uint32Array;
  private readonly thick = new Float32Array(720 * 360);
  private lanes = new Set<number>();
  private nextLook = 0;
  private held = false; // some lane is shut

  constructor(sea: Sea, fleet: Fleet, random: () => number = Math.random) {
    this.sea = sea;
    this.fleet = fleet;
    this.random = random;
    // which squares of sea each lane passes, looked up every fifteen miles
    const { net } = fleet, cells: number[] = [], first = [0];
    for (let e = 0; e < net.length.length; e++) {
      const a = 3 * net.ends[2 * e], b = 3 * net.ends[2 * e + 1], n = Math.max(1, Math.ceil(net.length[e] / 15)), p = net.at;
      for (let i = 0, last = -1; i <= n; i++) {
        const f = i / n, x = p[a] + (p[b] - p[a]) * f, y = p[a + 1] + (p[b + 1] - p[a + 1]) * f, z = p[a + 2] + (p[b + 2] - p[a + 2]) * f, l = Math.hypot(x, y, z);
        const [lon, lat] = toDegrees([x / l, y / l, z / l]), c = square(lon, lat);
        if (c !== last) cells.push(last = c);
      }
      first.push(cells.length);
    }
    this.cells = Uint32Array.from(cells);
    this.first = Uint32Array.from(first);
  }

  clear() {
    this.count = this.shore = this.black = this.nextWeather = this.area = this.spilled = this.skimmed = this.nextLook = 0;
    this.crews.length = 0;
    this.coast.fill(0);
    this.reached.fill(0);
    this.film.fill(0);
    this.stained = [];
    this.coastChanged = true;
    this.lanes = new Set();
    this.held = false;
  }

  /** Looks at the lanes again at once. */
  lookSoon() {
    this.nextLook = 0;
  }

  /** Whether there is still anything to see or do about it. */
  get showing() {
    return this.count > 0 || this.black > 0 || this.crews.length > 0;
  }

  /** Nautical miles of sea lane shut by oil. */
  get shut() {
    let nm = 0;
    for (const e of this.lanes) nm += this.fleet.net.length[e];
    return nm;
  }

  isLand(lon: number, lat: number): boolean {
    const c = cell(lon, lat);
    return (this.sea.land[c >> 3] >> (c & 7) & 1) === 1;
  }

  /** The average current in metres a second, east and north. Null where nobody has measured it. */
  current(lon: number, lat: number): [number, number] | null {
    const x = (lon + 180) * 2 - 0.5, y = (90 - lat) * 2 - 0.5, i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
    let east = 0, north = 0, sum = 0;
    for (let k = 0; k < 4; k++) {
      const c = Math.max(0, Math.min(359, j + (k >> 1))) * 720 + ((i + (k & 1) + 720) % 720), w = (k & 1 ? fx : 1 - fx) * (k >> 1 ? fy : 1 - fy);
      if (this.sea.east[c] === -128) continue;
      east += this.sea.east[c] * w;
      north += this.sea.north[c] * w;
      sum += w;
    }
    return sum > 0.01 ? [east / sum / 50, north / sum / 50] : null;
  }

  /** Oil from ships that went down. Returns how many of them were tankers. */
  spill(wrecks: Wreck[]): number {
    let tankers = 0;
    for (const w of wrecks) {
      const [lon, lat] = toDegrees(w.at), tanker = w.type === TANKER, drops = tanker ? OIL.tanker : OIL.ship;
      if (tanker) tankers++;
      for (let i = 0; i < drops && this.count < MOST; i++) {
        for (let go = 0; go < 8; go++) { // somewhere wet nearby
          const y = lat + (this.normal() * OIL.patch) / 60 / 2, x = turn(lon + (this.normal() * OIL.patch) / 60 / 2 / Math.cos(y * RAD));
          if (this.isLand(x, y) && go < 7) continue;
          this.spilled++;
          if (this.isLand(x, y)) this.beach(x, y);
          else this.put(x, y);
          break;
        }
      }
    }
    if (wrecks.length > 2) this.nextLook = 0; // one ship alone can wait for the next look: making every ship think again is dear
    return tankers;
  }

  private put(lon: number, lat: number) {
    this.lon[this.count] = lon;
    this.lat[this.count++] = lat;
  }

  private take(i: number) {
    this.lon[i] = this.lon[--this.count];
    this.lat[i] = this.lat[this.count];
  }

  private normal(): number {
    return Math.sqrt(-2 * Math.log(1 - this.random())) * Math.cos(2 * Math.PI * this.random());
  }

  private beach(lon: number, lat: number) {
    const c = cell(lon, lat), wide = Math.max(0.1, Math.cos(lat * RAD));
    if (!this.reached[c]) this.shore += miles(c);
    if (this.reached[c] !== 1) this.black += miles(c);
    this.reached[c] = 1; // 2 once it has been clean again
    const row = Math.floor(c / W), reach = Math.min(10, Math.ceil(2 / wide));
    for (let j = Math.max(0, row - 2); j <= Math.min(H - 1, row + 2); j++) for (let i = -reach; i <= reach; i++) {
      const at = j * W + (((c % W) + i + W) % W);
      if (!this.coast[at]) this.stained.push(at);
      this.coast[at] = Math.min(255, this.coast[at] + 90 * Math.exp(-((j - row) ** 2 + (i * wide) ** 2) / 1.8));
    }
    this.coastChanged = true;
  }

  /** Moves the oil and the crews on, and tells ships which lanes it shuts. */
  step(days: number) {
    this.weather();
    if (!this.count && !this.crews.length && !this.lanes.size && !this.also?.busy && !this.held) {
      this.area = 0;
      return;
    }
    for (let left = days; left > 0; left -= 0.25) this.drift(Math.min(0.25, left));
    this.work(days);
    if (this.fleet.now < this.nextLook) return;
    this.nextLook = this.fleet.now + OIL.look;
    this.look();
  }

  /** Tar wears off a coast in about three months, and within days where a crew is at work. */
  private weather() {
    if (this.fleet.now < this.nextWeather || !this.stained.length) return;
    this.nextWeather = this.fleet.now + 1;
    const booms = this.crews.filter((c) => c.since !== null).map((c) => toDegrees(c.at));
    this.stained = this.stained.filter((c) => {
      const [lon, lat] = middleOf(c);
      const v = this.coast[c] = Math.max(0, booms.some((b) => within(b, lon, lat, (2 * OIL.boom) / 60)) ? this.coast[c] * 0.72 - 4 : this.coast[c] - 3);
      if (v < 60 && this.reached[c] === 1) {
        this.reached[c] = 2;
        this.black = Math.max(0, this.black - miles(c));
      }
      return v > 0;
    });
    if (!this.stained.length) this.black = 0;
    this.coastChanged = true;
  }

  private drift(days: number) {
    const jostle = Math.sqrt(2 * OIL.eddies * 86400 * days) / METRES, along = (86400 * days) / METRES, gone = 1 - Math.exp(-days / OIL.life);
    const booms = this.crews.filter((c) => c.since !== null).map((c) => toDegrees(c.at)), skim = 1 - Math.exp(-days * OIL.skim), reach = OIL.boom / 60;
    for (let i = this.count - 1; i >= 0; i--) {
      if (this.random() < gone) {
        this.take(i);
        continue;
      }
      const lon = this.lon[i], lat = this.lat[i], c = this.current(lon, lat), wide = Math.max(0.05, Math.cos(lat * RAD));
      const y = Math.max(-89, Math.min(89, lat + (c ? c[1] * along : 0) + this.normal() * jostle));
      const x = turn(lon + ((c ? c[0] * along : 0) + this.normal() * jostle) / wide);
      const held = booms.find((b) => within(b, lon, lat, reach));
      if (held) {
        if (this.random() < skim) {
          this.take(i);
          this.skimmed++;
          continue;
        }
        if (!within(held, x, y, reach) || this.isLand(x, y)) continue; // the boom holds it, off the shore too
      }
      if (this.isLand(x, y)) {
        this.beach(x, y);
        this.take(i);
      } else {
        this.lon[i] = x;
        this.lat[i] = y;
      }
    }
  }

  /** Oil within reach of a place: how many drops, and their middle. `loose` leaves out what a boom already holds. */
  private near(at: V3, nm: number, loose = false): { drops: number; middle: V3 } {
    const cos = Math.cos(nm / EARTH_NM), sum: V3 = [0, 0, 0];
    const booms = loose ? this.crews.filter((c) => c.since !== null).map((c) => toDegrees(c.at)) : [];
    let drops = 0;
    for (let i = 0; i < this.count; i++) {
      const p = toEarth(this.lon[i], this.lat[i]);
      if (p[0] * at[0] + p[1] * at[1] + p[2] * at[2] < cos || booms.some((b) => within(b, this.lon[i], this.lat[i], OIL.boom / 60))) continue;
      drops++;
      for (const k of [0, 1, 2]) sum[k] += p[k];
    }
    const l = Math.hypot(...sum) || 1;
    return { drops, middle: drops ? [sum[0] / l, sum[1] / l, sum[2] / l] : at };
  }

  /** The thickest oil that no boom is round and no crew is heading for. */
  worst(): V3 | null {
    const taken = this.crews.map((c) => (c.since === null ? placeOn(c.track, c.track.nm[c.track.nm.length - 1]) : c.at)), tally = new Map<number, number>();
    let best: V3 | null = null, most = 2;
    for (let i = 0; i < this.count; i++) {
      const c = square(this.lon[i], this.lat[i]), n = (tally.get(c) ?? 0) + 1;
      tally.set(c, n);
      if (n <= most) continue;
      const at = toEarth(this.lon[i], this.lat[i]);
      if (taken.some((t) => t[0] * at[0] + t[1] * at[1] + t[2] * at[2] > Math.cos(OIL.boom / EARTH_NM))) continue;
      [best, most] = [at, n];
    }
    return best;
  }

  /** Sends a crew from the nearest port to the oil near a place. Says how many days it needs, or why not. */
  send(to: V3): { days: number } | "no oil" | "no crew" {
    let near = to, least = OIL.aim / EARTH_NM;
    for (let i = 0; i < this.count; i++) { // the drop nearest the click, so a near miss still counts
      const p = toEarth(this.lon[i], this.lat[i]), d = Math.hypot(p[0] - to[0], p[1] - to[1], p[2] - to[2]);
      if (d < least) [near, least] = [p, d];
    }
    const { drops, middle } = this.near(near, OIL.boom);
    if (drops < 3) return "no oil";
    if (this.crews.length >= OIL.crews) return "no crew";
    const track = this.fleet.rescue(middle), nm = track.nm[track.nm.length - 1];
    this.crews.push({ track, left: nm, at: placeOn(track, 0), since: null });
    return { days: nm / OIL.knots / 24 };
  }

  private work(days: number) {
    for (let i = this.crews.length - 1; i >= 0; i--) {
      const c = this.crews[i], nm = c.track.nm[c.track.nm.length - 1];
      if (c.since === null) {
        c.left -= OIL.knots * 24 * days;
        c.at = placeOn(c.track, Math.min(nm, nm - c.left));
        if (c.left > 0) continue;
        const { drops, middle } = this.near(c.at, 3 * OIL.boom, true); // the oil has moved since they set out
        c.at = middle;
        c.since = this.fleet.now;
        if (drops < 3) this.crews.splice(i, 1);
      } else if (this.fleet.now - c.since > OIL.stay || this.near(c.at, OIL.boom).drops < 3) {
        this.mop(c.at);
        this.crews.splice(i, 1);
        this.onClean(c.at);
      }
    }
  }

  /** The last of it: nothing is left inside the boom, or thick on the shore beside it, when a crew goes home. */
  private mop(at: V3) {
    const b = toDegrees(at);
    for (let i = this.count - 1; i >= 0; i--) if (within(b, this.lon[i], this.lat[i], OIL.boom / 60)) {
      this.take(i);
      this.skimmed++;
    }
    for (const c of this.stained) if (within(b, ...middleOf(c), (2 * OIL.boom) / 60)) this.coast[c] = Math.min(this.coast[c], 40);
    this.nextWeather = 0;
  }

  /** Finds the lanes that oil lies thick on, and passes them on with any others. A shut lane opens only once it is well clear, so lanes do not flicker. */
  private look() {
    const { thick, cells, first } = this;
    thick.fill(0);
    for (let i = 0; i < this.count; i++) thick[square(this.lon[i], this.lat[i])]++;
    // a film too thin to matter breaks up in days, instead of leaving freckles on the sea for months
    for (let i = this.count - 1; i >= 0; i--) {
      const c = square(this.lon[i], this.lat[i]);
      if (thick[c] > 1 || this.random() > 0.2) continue;
      thick[c] = 0;
      this.take(i);
    }
    this.area = 0;
    for (let c = 0; c < thick.length; c++) {
      if (!thick[c]) continue;
      const wide = Math.max(0.1, Math.cos((90 - (Math.floor(c / 720) + 0.5) / 2) * RAD));
      this.area += 900 * wide;
      thick[c] /= wide; // squares are narrower towards the poles
    }
    const now = new Set<number>();
    for (let e = 0; e + 1 < first.length; e++) {
      const limit = this.lanes.has(e) ? OIL.opens : OIL.shuts;
      for (let k = first[e]; k < first[e + 1]; k++) if (thick[cells[k]] >= limit) {
        now.add(e);
        break;
      }
    }
    this.lanes = now;
    const all = new Set(now);
    if (this.also) for (const e of this.also.lanes()) all.add(e);
    this.held = all.size > 0;
    this.fleet.setLoose(all, 2 * OIL.look); // twice as long as needed, so nobody slips in between looks
  }

  /** Draws the drops into `film`, each a soft spot. */
  spread() {
    const { film } = this;
    film.fill(0);
    for (let n = 0; n < this.count; n++) {
      const x = (this.lon[n] + 180) * 4, y = (90 - this.lat[n]) * 4, wide = Math.max(0.12, Math.cos(this.lat[n] * RAD));
      const reach = Math.min(12, Math.ceil(2.4 / wide)), i0 = Math.floor(x), j0 = Math.floor(y);
      for (let j = -2; j <= 2; j++) {
        const row = j0 + j;
        if (row < 0 || row >= H) continue;
        const dy = row + 0.5 - y;
        for (let i = -reach; i <= reach; i++) {
          const dx = (i0 + i + 0.5 - x) * wide, k = 24 * Math.exp(-(dx * dx + dy * dy) / 1.9), at = row * W + ((i0 + i + W) % W);
          film[at] = Math.min(255, film[at] + k);
        }
      }
    }
  }
}

const turn = (lon: number) => (lon >= 180 ? lon - 360 : lon < -180 ? lon + 360 : lon);
/** Coast in one square of the quarter-degree grid, whichever way the shore runs. */
const miles = (c: number) => (15 * (1 + Math.max(0.1, Math.cos((90 - (Math.floor(c / W) + 0.5) / 4) * RAD)))) / 2;
const middleOf = (c: number): [number, number] => [((c % W) + 0.5) / 4 - 180, 90 - (Math.floor(c / W) + 0.5) / 4];
const cell = (lon: number, lat: number) => Math.max(0, Math.min(H - 1, Math.floor((90 - lat) * 4))) * W + (Math.floor((lon + 180) * 4) % W);
const square = (lon: number, lat: number) => Math.max(0, Math.min(359, Math.floor((90 - lat) * 2))) * 720 + (Math.floor((lon + 180) * 2) % 720);
function within(b: [number, number], lon: number, lat: number, degrees: number): boolean {
  const dy = lat - b[1], dx = turn(lon - b[0]) * Math.cos(b[1] * RAD);
  return dx * dx + dy * dy < degrees * degrees;
}
