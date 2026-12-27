import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { type Challenge, CHALLENGES, Game, keep, lessIsBetter, results, starsFor } from "../src/lib/chaos/challenges.ts";
import { EARTH_NM, Fleet, toEarth } from "../src/lib/chaos/fleet.ts";
import { type Force, Forces } from "../src/lib/chaos/forces.ts";
import { Oil, readSea } from "../src/lib/chaos/oil.ts";
import { ARSENAL, type Blast, BLASTS } from "../src/lib/chaos/weapons.ts";
import { readLanes, readRun } from "../src/lib/data.ts";

const file = (name: string) => new Uint8Array(readFileSync(new URL("../public/" + name, import.meta.url))).buffer as ArrayBuffer;
const lanes = readLanes(file("data/lanes.bin"));
const fleet = new Fleet(lanes, await readRun("normal", file("data/runs/normal.bin"), lanes));
let seed = 1;
const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const oil = new Oil(await readSea(file("chaos/sea.bin")), fleet, random), forces = new Forces(fleet, oil, random), scene = { fleet, oil, forces };
const hit = (kind: Blast, lon: number, lat: number) => { fleet.strike(toEarth(lon, lat), BLASTS[kind].nm / EARTH_NM, BLASTS[kind].days); oil.spill(fleet.wrecks); };
const add = (kind: Force["kind"], lon: number, lat: number) => assert.equal(typeof forces.add(kind, toEarth(lon, lat)), "object", `${kind} at ${lon}, ${lat}`);

/** Plays one to its end, doing something at the start and something each quarter of a day. */
function play(id: string, first: () => void = () => {}, then: () => void = () => {}) {
  const c = CHALLENGES.find((x) => x.id === id)!;
  seed = 7;
  fleet.restart();
  oil.clear();
  forces.clear();
  const g = new Game(c, scene);
  first();
  for (let i = 0; !g.check(); i++) {
    assert.ok(i < c.days * 4 + 2, "it ends on time");
    then();
    fleet.step(0.25, Infinity);
    forces.step(0.25);
    oil.step(0.25);
  }
  return g.result!;
}

/** What a good player would do. Every challenge needs one, so that each is known to be winnable. */
const GOOD: Record<string, [first?: () => void, then?: () => void]> = {
  "long-way": [() => hit("nuke", -80, 12)],
  "shut-the-doors": [() => { hit("nuke", 121, -7); hit("nuke", 107, -1); hit("nuke", 120, 6); }],
  "without-a-shot": [() => { add("warships", 119.5, 24); add("warships", 100, 4); add("warships", 1.5, 51); }],
  slick: [undefined, () => { const at = oil.worst(); if (at) oil.send(at); }],
  "wolf-pack": [undefined, () => {
    for (const f of forces.all.filter((x) => x.kind === "warships" && !x.track)) forces.remove(f.id);
    const sent = forces.all.filter((x) => x.kind === "warships").length;
    forces.all.filter((x) => x.kind === "submarine").slice(sent).forEach((s) => forces.add("warships", s.at)); // refused when all are out
  }],
  "bad-weather": [() => { add("hurricane", 115, 15); add("hurricane", 130, 22); add("hurricane", 124, 19); hit("eruption", 105, -6); add("volcano", 105, -6); forces.quake(toEarth(120, 20)); }],
  "black-gold": [() => { add("submarine", 62, 20); add("mines", 57, 25); add("mines", 80, 5.5); }],
  "one-of-each": [() => { hit("nuke", 103.5, 1.3); hit("asteroid", 119.5, 24); hit("missile", 32.5, 30); add("submarine", 80, 4); add("warships", -7, 36); add("mines", 56.5, 25.5); add("hurricane", 130, 22); forces.quake(toEarth(122, 28)); }],
};

for (const c of CHALLENGES) test(`"${c.name}" can be won, and not by doing nothing`, () => {
  const good = play(c.id, ...GOOD[c.id]), idle = play(c.id);
  assert.ok(good.stars >= 2, `a good player gets ${good.stars} stars with ${Math.round(good.best)}`);
  assert.equal(idle.stars, 0, `doing nothing scores ${Math.round(idle.best)}`);
});

test("challenges are well formed, and goals run one way", () => {
  assert.equal(new Set(CHALLENGES.map((c) => c.id)).size, CHALLENGES.length);
  for (const c of CHALLENGES) {
    const [a, b, d] = c.goals;
    assert.ok(lessIsBetter(c) ? a > b && b > d : a < b && b < d, c.id);
    assert.ok(Object.keys(c.kit).every((k) => ARSENAL.some((w) => w.id === k)));
  }
  const c = CHALLENGES.find((x) => x.id === "slick")!;
  assert.deepEqual([5000, c.goals[0], c.goals[1], 0].map((v) => starsFor(c, v)), [0, 1, 2, 3]);
});

test("weapons run out", () => {
  fleet.restart();
  const g = new Game(CHALLENGES[0], scene);
  assert.ok(g.may("nuke") && !g.may("asteroid"));
  g.used("nuke");
  assert.ok(!g.may("nuke"));
});

test("only a better result replaces the one kept, and blocked storage does no harm", () => {
  const more = CHALLENGES[0] as Challenge, less = CHALLENGES.find((c) => lessIsBetter(c))!;
  assert.deepEqual(results(), {});
  assert.ok(keep(more, { stars: 1, best: 5 })); // nowhere to store in Node
  const box = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => box.set(k, v) } });
  keep(more, { stars: 2, best: 20 });
  keep(more, { stars: 1, best: 10 });
  keep(less, { stars: 1, best: 20 });
  keep(less, { stars: 2, best: 10 });
  assert.equal(results()[more.id].best, 20);
  assert.equal(results()[less.id].best, 10);
  box.set("tensorport-chaos-stars", "{nonsense");
  assert.deepEqual(results(), {});
});
