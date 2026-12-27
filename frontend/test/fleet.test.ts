import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ENGINES, EARTH_NM, Fleet, placeOn, toEarth, type V3 } from "../src/lib/chaos/fleet.ts";
import { namer } from "../src/lib/chaos/names.ts";
import { readLanes, readRun } from "../src/lib/data.ts";

const file = (name: string) => new Uint8Array(readFileSync(new URL("../public/data/" + name, import.meta.url))).buffer as ArrayBuffer;
const lanes = readLanes(file("lanes.bin"));
const normal = await readRun("normal", file("runs/normal.bin"), lanes);
const fleet = new Fleet(lanes, normal);
const gate = (g: number) => [...lanes.gate.keys()].filter((e) => lanes.gate[e] === g);
const run = (days: number) => { for (let i = 0; i < days * 4; i++) fleet.step(0.25, Infinity); };
const apart = (a: V3, b: V3) => EARTH_NM * 2 * Math.asin(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / 2);
const R = 240 / EARTH_NM;

test("ship figures match the Java engine's", () => {
  const java = readFileSync(new URL("../../backend/src/main/java/com/tensorport/engine/ShipType.java", import.meta.url), "utf8");
  const rows = [...java.matchAll(/[A-Z_]+\("\w+", ([\d.]+), ([\d_]+) \/ ([\d.]+), ([\d_]+) \/ ([\d.]+)\)/g)].map((m) => m.slice(1).map((v) => Number(v.replaceAll("_", ""))));
  assert.deepEqual(ENGINES, rows.map(([knots, a, b, c, d]) => ({ knots, main: a / b, other: c / d })));
});

test("with nothing hit, ships keep their usual voyages and cost nothing extra", () => {
  fleet.restart();
  const before = fleet.at.length;
  run(75); // past the end of the file, where departures come round again
  assert.ok(Math.abs(fleet.at.length / before - 1) < 0.12, `${before} ships at sea became ${fleet.at.length}`);
  assert.ok(fleet.at.every((v) => v.track === v.usual && !v.extra));
  assert.equal(fleet.bill.nm, 0);
});

for (const [g, name] of [[1, "Suez"], [4, "Bab el-Mandeb"], [5, "Malacca"], [7, "the Cape"], [8, "Gibraltar"], [11, "Taiwan"]] as const)
  test(`closing ${name} for 30 days costs about what the Java engine says`, async () => {
    const java = (await readRun("j", file(`runs/c${g}-d30-a100-v0-s7.bin`), lanes)).cost;
    fleet.restart();
    fleet.step(3, Infinity);
    fleet.close(gate(g), 30);
    run(60);
    const b = fleet.bill, n = fleet.each;
    // one ship in nine is followed here, so some of the gap is luck
    for (const [what, mine, its] of [["miles", b.nm, java.nm], ["fuel", b.fuel, java.fuel], ["ships turned", b.turned, java.diverted]] as const)
      assert.ok(Math.abs((mine * n) / its - 1) < 0.25, `${what}: ${Math.round(mine * n)} here, ${Math.round(its)} there`);
  });

test("nobody sails through a strike, jumps, or is lost track of", () => {
  fleet.restart();
  fleet.step(5, Infinity);
  const at = toEarth(-5.6, 36), last = new Map<object, V3>(), atSea = fleet.at.length;
  const c = fleet.strike(at, R, 30);
  assert.ok(c.lanes.size > 0 && fleet.bill.sunk > 0);
  assert.equal(fleet.at.length + fleet.bill.sunk, atSea);
  for (let i = 0; i < 29 * 8; i++) {
    fleet.step(0.125, Infinity);
    for (const v of fleet.at) {
      if (fleet.inPort(v)) continue;
      const p = placeOn(v.track, fleet.mile(v)), was = last.get(v);
      assert.ok(apart(p, at) > 240 - 45, `a ship is ${apart(p, at)} nm from the strike on day ${fleet.now}`);
      if (was) assert.ok(apart(p, was) < v.knots * 3 + 1, "a ship jumped");
      last.set(v, p);
    }
  }
  assert.ok(fleet.bill.turned > 0 && fleet.bill.nm > 0 && fleet.bill.fuel > 0);
  run(3);
  assert.equal(fleet.closures.length, 0, "the water opens again by itself");
  assert.equal(fleet.undecided, 0);
  fleet.heal();
  assert.ok(fleet.at.every((v) => v.track === v.usual) && fleet.bill.nm === 0);
});

test("many strikes at once leave the books straight", () => {
  fleet.restart();
  fleet.step(2, Infinity);
  for (const [lon, lat] of [[32.5, 30], [101, 3], [56, 26.5], [-79.7, 9], [18, -34.5], [1.5, 51], [120, 24], [105.5, -6]]) {
    fleet.strike(toEarth(lon, lat), R, 30);
    fleet.step(0.5, Infinity);
  }
  run(12);
  for (const v of fleet.at) assert.ok(Number.isFinite(fleet.arrives(v)) && fleet.arrives(v) > fleet.now, "every ship has somewhere to go");
  const b = fleet.bill;
  assert.ok([b.nm, b.days, b.fuel, b.turned, b.waited, b.sunk, b.cancelled].every((x) => Number.isFinite(x) && x >= 0), JSON.stringify(b));
});

test("ships far from a strike take no notice, and a strike on dry land shuts nothing", () => {
  fleet.restart();
  fleet.step(5, Infinity);
  assert.equal(fleet.strike(toEarth(90, 48), R, 30).lanes.size, 0);
  assert.equal(fleet.closures.length + fleet.undecided, 0);
});

test("places are named after the strait, else the port, else their position", () => {
  const nameOf = namer(JSON.parse(readFileSync(new URL("../public/data/world.json", import.meta.url), "utf8")), normal);
  assert.equal(nameOf(toEarth(32.5, 30.5)), "Suez Canal");
  assert.equal(nameOf(toEarth(-5.6, 36)), "Gibraltar Strait");
  assert.match(nameOf(toEarth(-46.3, -24)), /^Near /);
  assert.equal(nameOf(toEarth(-30.2, 0.4)), "0° N, 30° W");
});
