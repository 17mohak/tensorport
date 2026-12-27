import assert from "node:assert/strict";
import { test } from "node:test";
import { cargoOnShip, flat, fuelBill, lateGoods, SOURCES, sums } from "../src/lib/money.ts";
import { dollars } from "../src/lib/format.ts";
import { OUTLINES, SHIPS } from "../src/lib/ships.ts";

test("the fuel bill is tonnes times the dated price", () => {
  assert.deepEqual(fuelBill(flat(1000)), { low: 642_000, mid: 776_000, high: 827_000 });
});

test("a day's delay is the goods on board times the study's share", () => {
  assert.equal(cargoOnShip().mid, 6500 * 0.7 * 54_500);
  assert.ok(Math.abs(lateGoods(flat(1)).mid - 6500 * 0.7 * 54_500 * 0.0135) < 1);
});

test("every range holds its middle", () => {
  for (const s of [SOURCES.fuel, SOURCES.day, SOURCES.boxes, SOURCES.full]) assert.ok(s.low < s.mid && s.mid < s.high);
  const s = sums({ fuel: 5, containerDays: 7 }, null);
  assert.deepEqual(s, { tonnes: flat(5), days: flat(7) });
});

test("every outside figure names a source or admits it has none", () => {
  for (const s of Object.values(SOURCES)) assert.ok(s.href?.startsWith("https://") || s.from.includes("no source"), s.what);
});

test("dollars read as words", () => {
  assert.equal(dollars(303_352_000), "$303 million");
  assert.equal(dollars(26_040_000_000), "$26.0 billion");
  assert.equal(dollars(999_600_000), "$1.00 billion");
  assert.equal(dollars(5430), "$5,430");
  assert.equal(dollars(54_321), "$54,000");
});

test("each ship type has its own shape and colour, and none is red", () => {
  assert.equal(new Set(OUTLINES).size, SHIPS.length);
  assert.equal(new Set(SHIPS.map((s) => s.colour)).size, SHIPS.length);
  for (const { colour } of SHIPS) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16));
    assert.ok(!(r > 180 && g < 90 && b < 90), `${colour} is too close to the switch`);
  }
});
