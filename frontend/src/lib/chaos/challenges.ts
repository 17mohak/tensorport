import { lateGoods } from "../money.ts";
import { type Fleet, toEarth } from "./fleet.ts";
import type { Forces } from "./forces.ts";
import type { Oil } from "./oil.ts";
import type { Tool } from "./weapons.ts";

/**
 * Challenges: a limited set of weapons, a number of days and something to measure. Each is only data, so more can be added
 * here without touching the game. `Game` runs one; anything that wants to unlock levels or play against someone can read
 * its state and the stars it keeps.
 */

export type Scene = { fleet: Fleet; oil: Oil; forces: Forces };
export type Challenge = {
  id: string; name: string; brief: string;
  /** What may be used, and how often. */
  kit: Partial<Record<Tool, number>>;
  days: number;
  /** Longitude and latitude to face at the start. */
  face: [number, number];
  /** Puts things in the world before it starts. */
  setup?: (s: Scene) => void;
  /** What is counted, and what to call it. */
  measure: (s: Scene) => number;
  unit: "miles" | "ships" | "straits" | "dollars" | "square miles";
  /** For one, two and three stars. Falling numbers mean less is better, and then it always runs to its end. */
  goals: [number, number, number];
  /** Over early, when there is nothing left to decide. */
  over?: (s: Scene) => boolean;
};

const ALL: Tool[] = ["missile", "nuke", "cluster", "asteroid", "meteors", "laser", "mines", "submarine", "warships", "hurricane", "volcano", "tsunami"];

/** Straits and canals with every lane through them shut. */
export function straitsShut({ fleet }: Scene): number {
  const open = new Set<number>(), all = new Set<number>();
  fleet.net.gate.forEach((g, e) => {
    if (!g) return;
    all.add(g);
    if (!fleet.isShut(e)) open.add(g);
  });
  return all.size - open.size;
}

export const CHALLENGES: Challenge[] = [
  {
    id: "long-way", name: "The long way round", brief: "One nuke. Send ships as many extra miles as you can in 10 days.",
    kit: { nuke: 1 }, face: [-20, 20], days: 10, unit: "miles", goals: [1.5e6, 2.7e6, 3.4e6], measure: ({ fleet }) => fleet.bill.nm * fleet.each,
  },
  {
    id: "shut-the-doors", name: "Shut the doors", brief: "Three nukes, 28 straits and canals. Shut as many as you can. Some lie close enough to shut two at once.",
    kit: { nuke: 3 }, face: [20, 20], days: 6, unit: "straits", goals: [3, 5, 6], measure: straitsShut,
  },
  {
    id: "without-a-shot", name: "Without a shot", brief: "Three groups of warships. Make ships turn round without sinking any.",
    kit: { warships: 3 }, face: [60, 20], days: 20, unit: "ships", goals: [3000, 6000, 8000], measure: ({ fleet }) => fleet.bill.turned * fleet.each,
  },
  {
    id: "slick", name: "Slick", brief: "Tankers have gone down from Portugal to Ireland. Three crews, 30 days. Keep the oil off the coast.",
    kit: { clean: Infinity }, face: [-8, 42], days: 30, unit: "miles", goals: [1200, 900, 760], measure: ({ oil }) => oil.shore,
    setup: ({ oil }) => { for (const [lon, lat, n] of [[-10.2, 43.4, 5], [-6.2, 48.2, 5], [-10.4, 38.8, 5], [-3.4, 45.2, 5], [-7.2, 50.6, 4]]) oil.spill(Array.from({ length: n }, () => ({ at: toEarth(lon, lat), type: 4 }))); },
    over: ({ oil }) => oil.count < 3,
  },
  {
    id: "wolf-pack", name: "Wolf pack", brief: "Five submarines are loose across the world. You have three groups of warships at a time. Recall one to send it again.",
    kit: { warships: 8 }, face: [0, 15], days: 30, unit: "ships", goals: [300, 180, 100], measure: ({ fleet }) => fleet.bill.sunk * fleet.each,
    setup: ({ forces }) => { for (const [lon, lat] of [[-30, 44], [-20, -12], [75, 2], [128, 24], [18, 35]]) forces.add("submarine", toEarth(lon, lat)); },
    over: ({ forces }) => !forces.all.some((f) => f.kind === "submarine"),
  },
  {
    id: "bad-weather", name: "Bad weather", brief: "Nature only. Make the delay as costly as you can in 20 days.",
    kit: { hurricane: 3, volcano: 1, tsunami: 1 }, face: [-20, 20], days: 20, unit: "dollars", goals: [1.5e10, 4e10, 7e10],
    measure: ({ fleet }) => { const d = Math.max(0, fleet.bill.containerDays) * fleet.each; return lateGoods({ low: d, mid: d, high: d }).mid; },
  },
  {
    id: "black-gold", name: "Black gold", brief: "A submarine and two minefields. Have as much sea under oil at once as you can.",
    kit: { submarine: 1, mines: 2 }, face: [40, 15], days: 25, unit: "square miles", goals: [6e4, 1.5e5, 2.5e5], measure: ({ oil }) => oil.area,
  },
  {
    id: "one-of-each", name: "One of each", brief: "Every weapon, once. Turn, stop or sink as many ships as you can in 25 days.",
    kit: Object.fromEntries(ALL.map((t) => [t, 1])), face: [60, 20], days: 25, unit: "ships", goals: [1.2e4, 2.2e4, 3e4],
    measure: ({ fleet: { bill: b, each } }) => (b.turned + b.waited + b.cancelled + b.sunk) * each,
  },
];

export type Result = { stars: number; best: number };
/** The better of two results, for keeping. */
export const lessIsBetter = (c: Challenge) => c.goals[2] < c.goals[0];
export function starsFor(c: Challenge, value: number): number {
  return c.goals.filter((g) => (lessIsBetter(c) ? value <= g : value >= g)).length;
}

export class Game {
  readonly challenge: Challenge;
  readonly left: Partial<Record<Tool, number>>;
  /** Set once it is over. */
  result: Result | null = null;
  /** The most, or for falling goals the latest, that has been measured. */
  value = 0;
  private readonly scene: Scene;
  private readonly began: number;

  /** The world should be fresh. */
  constructor(challenge: Challenge, scene: Scene) {
    this.challenge = challenge;
    this.scene = scene;
    this.left = { ...challenge.kit };
    this.began = scene.fleet.now;
    challenge.setup?.(scene);
  }

  may(tool: Tool): boolean {
    return !this.result && (this.left[tool] ?? 0) > 0;
  }

  used(tool: Tool) {
    this.left[tool] = (this.left[tool] ?? 0) - 1;
  }

  get daysLeft(): number {
    return Math.max(0, this.challenge.days - (this.scene.fleet.now - this.began));
  }

  get stars(): number {
    return starsFor(this.challenge, this.value);
  }

  /** Looks at how it is going. True when it has just ended. */
  check(): boolean {
    if (this.result) return false;
    const c = this.challenge, now = c.measure(this.scene), less = lessIsBetter(c);
    this.value = less ? now : Math.max(this.value, now);
    const done = this.daysLeft <= 0 || c.over?.(this.scene) || (!less && this.stars === 3);
    if (done) this.result = { stars: this.stars, best: this.value };
    return !!done;
  }
}

const KEPT = "tensorport-chaos-stars";

/** Best results so far, from this browser. Someone who blocks storage simply starts afresh each time. */
export function results(): Record<string, Result> {
  try {
    const got = JSON.parse(localStorage.getItem(KEPT) ?? "{}") as Record<string, Result>;
    return got && typeof got === "object" ? got : {};
  } catch {
    return {};
  }
}

export function keep(c: Challenge, r: Result): Record<string, Result> {
  const all = results(), was = all[c.id];
  if (!was || (lessIsBetter(c) ? r.best < was.best : r.best > was.best)) all[c.id] = r;
  try {
    localStorage.setItem(KEPT, JSON.stringify(all));
  } catch { /* nowhere to keep it */ }
  return all;
}
