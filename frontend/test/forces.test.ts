import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { EARTH_NM, Fleet, toDegrees, toEarth, type V3 } from "../src/lib/chaos/fleet.ts";
import { Forces, type News } from "../src/lib/chaos/forces.ts";
import { Oil, readSea } from "../src/lib/chaos/oil.ts";
import { ARSENAL, RULES } from "../src/lib/chaos/weapons.ts";
import { readLanes, readRun } from "../src/lib/data.ts";

const file = (name: string) => new Uint8Array(readFileSync(new URL("../public/" + name, import.meta.url))).buffer as ArrayBuffer;
const lanes = readLanes(file("data/lanes.bin"));
const fleet = new Fleet(lanes, await readRun("normal", file("data/runs/normal.bin"), lanes));
let seed = 1, told: News[] = [];
const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const oil = new Oil(await readSea(file("chaos/sea.bin")), fleet, random), forces = new Forces(fleet, oil, random);
forces.onNews = (n) => told.push(n);
const start = () => { seed = 1; told = []; fleet.restart(); oil.clear(); forces.clear(); fleet.step(5, Infinity); };
const run = (days: number, each?: () => void) => { for (let i = 0; i < days * 4; i++) { fleet.step(0.25, Infinity); forces.step(0.25); oil.step(0.25); each?.(); } };
const apart = (a: V3, b: V3) => EARTH_NM * 2 * Math.asin(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / 2);
const sound = () => assert.ok(Object.values(fleet.bill).every((x) => Number.isFinite(x) && x >= -1e-6) && fleet.at.every((v) => fleet.inPort(v) || Number.isFinite(fleet.arrives(v))), JSON.stringify(fleet.bill));

test("every weapon has a name, a key of its own and says what it does", () => {
  assert.equal(new Set(ARSENAL.map((w) => w.key)).size, ARSENAL.length);
  assert.ok(ARSENAL.every((w) => w.name && w.does));
});

test("a hurricane goes west, turns for the pole, moves ships aside and dies", () => {
  start();
  assert.deepEqual(forces.add("hurricane", toEarth(-45, 15)), { days: 0 });
  const path: [number, number][] = [];
  run(25, () => forces.all[0] && path.push(toDegrees(forces.all[0].at)));
  assert.ok(path[12][0] < -46, "west at first");
  assert.ok(path.at(-1)![1] > 19, "then north");
  assert.ok(fleet.bill.turned > 0);
  assert.equal(forces.all.length, 0);
  run(3);
  assert.ok(!fleet.closures.length, "the water opens behind it");
  sound();
});

test("mines go unnoticed until a ship finds one", () => {
  start();
  forces.add("mines", toEarth(-9.8, 38.5));
  oil.step(0.01);
  assert.equal(fleet.closures.length, 0);
  run(12);
  assert.ok(told.some((n) => n.what === "mine"));
  assert.ok(forces.all[0].known && fleet.closures.some((c) => c.loose));
  assert.equal(told.filter((n) => n.what === "mine").length, 1, "after the first, ships keep away");
  assert.equal(forces.add("mines", toEarth(10, 50)), "needs water");
  sound();
});

test("a submarine hunts, keeps to the water, and warships catch it", () => {
  start();
  forces.add("submarine", toEarth(-20, 38));
  run(8, () => assert.ok(!forces.all[0] || forces.isWater(forces.all[0].at)));
  const sunk = told.filter((n) => n.what === "torpedo").length;
  assert.ok(sunk >= 2, `${sunk} torpedoed in eight days`);
  assert.ok(fleet.bill.sunk === sunk);
  forces.add("warships", forces.all[0].at);
  run(15);
  assert.ok(told.some((n) => n.what === "caught"));
  assert.ok(forces.all.every((f) => f.kind === "warships"));
  sound();
});

test("warships sail from a port, blockade, clear mines, and go when called off", () => {
  start();
  forces.add("mines", toEarth(57.5, 25));
  const sent = forces.add("warships", toEarth(57, 25.2));
  assert.ok(typeof sent === "object" && sent.days > 0 && sent.days < 5, JSON.stringify(sent));
  run(10);
  assert.ok(told.some((n) => n.what === "blockade") && told.some((n) => n.what === "swept"));
  assert.equal(fleet.bill.sunk <= 1, true, "a blockade sinks nobody");
  assert.ok(fleet.closures.some((c) => c.loose && c.lanes.size > 0) && fleet.bill.waited + fleet.bill.turned + fleet.bill.cancelled > 0);
  forces.remove(forces.all[0].id);
  run(2);
  assert.equal(fleet.closures.length, 0);
  for (let i = 0; i < RULES.warships.groups; i++) forces.add("warships", toEarth(-30, 30));
  assert.equal(forces.add("warships", toEarth(-30, 30)), "no group");
  sound();
});

test("ash spreads downwind and clears", () => {
  start();
  forces.add("volcano", toEarth(-18, 64));
  run(10);
  assert.ok(toDegrees(forces.all[0].ash)[0] > -14, "east, away from the tropics");
  assert.ok(forces.all[0].nm > 200);
  run(35);
  assert.equal(forces.all.length + fleet.closures.length, 0);
  sound();
});

test("a wave goes round land, spares ships at sea and shuts ports", () => {
  start();
  const before = fleet.bill.sunk, t = performance.now();
  forces.quake(toEarth(-12, 36));
  const took = performance.now() - t, nm = (lon: number, lat: number) => forces.wave!.nm[Math.floor((90 - lat) * 2) * 720 + Math.floor((lon + 180) * 2)];
  assert.ok(took < 400, `${took.toFixed(0)} ms`);
  const straight = apart(toEarth(-12, 36), toEarth(-60, 36));
  assert.ok(Math.abs(nm(-60, 36) / straight - 1) < 0.06, `${nm(-60, 36)} against ${straight}`);
  assert.ok(nm(35, -30) > 5500, "the far side of Africa is a long way round");
  assert.ok(nm(-80, 10) < 4500 && nm(-80, 6.5) > 9000, "it does not cross Panama");
  assert.equal(nm(34, 43), 1e6, "nor reach the Black Sea");
  run(1);
  const flood = told.find((n) => n.what === "flood");
  assert.ok(flood && "ports" in flood && flood.ports > 10);
  assert.equal(fleet.bill.sunk, before);
  assert.match(fleet.closures[0].name!, /flooded ports/);
  run(18);
  assert.equal(fleet.closures.length, 0);
  assert.equal(forces.wave, null);
  sound();
});
