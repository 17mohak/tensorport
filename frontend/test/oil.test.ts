import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Fleet, toDegrees, toEarth, type V3 } from "../src/lib/chaos/fleet.ts";
import { Oil, OIL, readSea } from "../src/lib/chaos/oil.ts";
import { readLanes, readRun } from "../src/lib/data.ts";

const file = (name: string) => new Uint8Array(readFileSync(new URL("../public/" + name, import.meta.url))).buffer as ArrayBuffer;
const lanes = readLanes(file("data/lanes.bin"));
const fleet = new Fleet(lanes, await readRun("normal", file("data/runs/normal.bin"), lanes));
const sea = await readSea(file("chaos/sea.bin"));
let seed = 1;
const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const oil = new Oil(sea, fleet, random);
const start = () => { seed = 1; fleet.restart(); oil.clear(); fleet.step(5, Infinity); };
const run = (days: number) => { for (let i = 0; i < days * 4; i++) { fleet.step(0.25, Infinity); oil.step(0.25); } };
const tankers = (lon: number, lat: number, n: number) => oil.spill(Array.from({ length: n }, () => ({ at: toEarth(lon, lat), type: 4 })));
const middle = () => {
  const s: V3 = [0, 0, 0];
  for (let i = 0; i < oil.count; i++) toEarth(oil.lon[i], oil.lat[i]).forEach((v, k) => { s[k] += v / oil.count; });
  const l = Math.hypot(...s);
  return toDegrees([s[0] / l, s[1] / l, s[2] / l]);
};

test("known currents run the way they should", () => {
  const at = (lon: number, lat: number) => oil.current(lon, lat)!;
  assert.ok(at(-74, 36)[0] > 0.4 && at(-74, 36)[1] > 0.3, "the Gulf Stream runs north-east");
  assert.ok(at(136, 33)[0] > 0.5, "the Kuroshio runs east");
  assert.ok(at(28, -34)[0] < -0.3 && at(28, -34)[1] < -0.2, "the Agulhas runs south-west");
  assert.ok(at(90, -50)[0] > 0.1, "the Southern Ocean runs east");
  assert.equal(oil.current(52, 27), null, "no buoy has been in the Persian Gulf");
  assert.ok(oil.isLand(10, 50) && !oil.isLand(-30, 30));
});

test("oil drifts with the current it is in", () => {
  start();
  tankers(-74, 36, 10);
  const [lon, lat] = middle();
  run(12);
  const [x, y] = middle();
  assert.ok(x > lon + 4 && y > lat + 0.5, `went from ${lon.toFixed(1)}, ${lat.toFixed(1)} to ${x.toFixed(1)}, ${y.toFixed(1)}`);
});

test("oil blackens the coast, shuts lanes, and lets them open again", () => {
  start();
  tankers(-9.6, 43, 8);
  run(2);
  const early = oil.shut;
  assert.ok(early > 0, "lanes off Finisterre shut");
  assert.ok(fleet.closures.some((c) => c.loose) && fleet.bill.turned > 0);
  run(12);
  assert.ok(oil.shore > 50, `${oil.shore} miles of coast`);
  run(70);
  assert.ok(oil.shut < early / 4, `${oil.shut} of ${early} still shut`);
  assert.ok(oil.shore > 0 && oil.black < oil.shore, "tar wears off, but the count of what was reached stands");
  run(150);
  assert.deepEqual([oil.count, oil.black, oil.area, oil.showing, oil.coast.some((v) => v > 0)], [0, 0, 0, false, false], "in the end nothing is left");
});

test("no ship sails into an oiled lane, and the books stay straight", () => {
  start();
  tankers(57, 24.8, 8); // off Hormuz, where some have no other way
  tankers(103.8, 1.2, 8);
  oil.step(0.01);
  const on = (v: (typeof fleet.at)[number]) => { const m = fleet.mile(v); let i = 0; while (i < v.track.lane.length - 1 && v.track.nm[i + 1] <= m) i++; return v.track.nm[i] < m - 1e-6 ? v.track.lane[i] : -1; };
  let was = new Map(fleet.at.map((v) => [v, on(v)]));
  for (let i = 0; i < 160; i++) {
    const shut = new Set(fleet.closures.find((c) => c.loose)?.lanes);
    fleet.step(0.125, Infinity);
    for (const v of fleet.at) {
      const lane = on(v), before = was.get(v);
      if (lane >= 0 && shut.has(lane) && before !== undefined) assert.equal(before, lane, `a ship entered lane ${lane} on day ${fleet.now}`);
      assert.ok(fleet.inPort(v) || Number.isFinite(fleet.arrives(v)));
    }
    was = new Map(fleet.at.map((v) => [v, on(v)]));
    oil.step(0.125);
  }
  assert.ok(Object.values(fleet.bill).every((x) => Number.isFinite(x) && x >= -1e-6), JSON.stringify(fleet.bill));
  assert.ok(fleet.bill.waited > 0);
});

test("a crew sails to the oil, rings it, and keeps it off the coast", () => {
  const spoiled = (help: boolean) => {
    start();
    tankers(-10.3, 43.4, 6);
    if (help) {
      const sent = oil.send(toEarth(-10.3, 43.4));
      assert.ok(typeof sent === "object" && sent.days < 3, JSON.stringify(sent));
    }
    run(25);
    return oil.shore;
  };
  const alone = spoiled(false), helped = spoiled(true);
  assert.ok(helped < 0.8 * alone, `${helped.toFixed(0)} miles of coast with help, ${alone.toFixed(0)} without`);
  assert.ok(oil.skimmed > 100);
  assert.equal(oil.send(toEarth(-150, 0)), "no oil");
  run(10);
  assert.equal(oil.crews.length, 0, "the crew goes home");
  let near = 0;
  for (let i = 0; i < oil.count; i++) if (Math.hypot(oil.lon[i] + 10.3, oil.lat[i] - 43.4) < 1) near++;
  assert.ok(near < 3, `${near} drops left where the crew worked`);
  start();
  tankers(-30, 30, 3);
  tankers(60, -10, 9);
  const worst = toDegrees(oil.worst()!);
  assert.ok(Math.abs(worst[0] - 60) < 3 && Math.abs(worst[1] + 10) < 3, "the thickest oil comes first");
  oil.send(oil.worst()!);
  assert.ok(toDegrees(oil.worst()!)[0] < 0, "the next crew goes to the other slick");
  assert.ok(typeof oil.send(toEarth(-30, 35)) === "object", "a click may miss by a little");
  start();
  tankers(-30, 30, 10);
  for (let i = 0; i < OIL.crews; i++) assert.ok(typeof oil.send(toEarth(-30, 30)) === "object");
  assert.equal(oil.send(toEarth(-30, 30)), "no crew");
  run(8);
  const booms = oil.crews.filter((c) => c.since !== null).map((c) => c.at);
  assert.ok(booms.every((a, i) => booms.every((b, j) => i === j || Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > 0.01)), "no two crews ring the same patch");
});

test("oil from sixteen strikes stays quick to move and draw", () => {
  start();
  for (let i = 0; i < 16; i++) tankers(-60 + i * 9, -30, 8);
  let t = performance.now();
  for (let i = 0; i < 20; i++) oil.step(0.01);
  const step = (performance.now() - t) / 20;
  t = performance.now();
  for (let i = 0; i < 5; i++) oil.spread();
  const draw = (performance.now() - t) / 5;
  assert.ok(step < 40 && draw < 60, `${step} ms to move, ${draw} ms to draw`);
});
