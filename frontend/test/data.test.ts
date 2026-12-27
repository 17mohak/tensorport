import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { type Ask, canRun, keyOf, legPosition, linkFor, parseLink, readLanes, readRun } from "../src/lib/data.ts";
import { figure } from "../src/lib/format.ts";
import { distanceNm } from "../src/lib/project.ts";
import { Coast, turnAt } from "../src/lib/tidy.ts";

const DATA = new URL("../public/data/", import.meta.url);
const file = (name: string) => new Uint8Array(readFileSync(new URL(name, DATA))).buffer as ArrayBuffer;
const lanes = readLanes(file("lanes.bin"));
const coast = new Coast(JSON.parse(readFileSync(new URL("coastline.json", DATA), "utf8")));
const ask: Ask = { close: [4, 1], days: 30, share: 75, speed: 10, seed: 3 };

test("a shared link brings back the same scenario", () => {
  const back = parseLink(linkFor({ kind: "ask", ask }, 12.7, true, "2026-12-20"));
  assert.deepEqual(back, { target: { kind: "ask", ask }, day: 12, flat: true, data: "2026-12-20" });
  assert.equal(parseLink("?close=1&data=yesterday").data, null);
  assert.deepEqual(parseLink(linkFor({ kind: "replay", id: "hormuz" }, 0, false)).target, { kind: "replay", id: "hormuz" });
});

test("a broken link still opens something sensible", () => {
  for (const q of ["", "?close=99", "?close=x&days=-4", "?close=", "?replay=atlantis", "?close=1.5"])
    assert.deepEqual(parseLink(q).target, { kind: "normal" });
  const t = parseLink("?close=1,1,2,3,4,5&days=1e9&share=-5&speed=999&seed=abc").target;
  assert.deepEqual(t, { kind: "ask", ask: { close: [1, 2, 3, 4], days: 30, share: 100, speed: 20, seed: 7 } });
});

test("scenario names match the engine's", () => {
  assert.equal(keyOf(ask), "c1.4-d30-a75-v10-s3");
  const ready = JSON.parse(readFileSync(new URL("runs/index.json", DATA), "utf8")) as string[];
  assert.ok(ready.includes(keyOf({ close: [1], days: 30, share: 100, speed: 0, seed: 7 })), "the opening scenario is prepared");
  const files = readdirSync(new URL("runs/", DATA));
  for (const key of [...ready, "normal", "replay-red-sea", "replay-hormuz"]) assert.ok(files.includes(`${key}.bin`), key);
});

test("ships in a prepared run move without jumping, and none crosses closed Suez", async () => {
  const run = await readRun("suez", file("runs/c1-d30-a100-v0-s7.bin"), lanes, coast);
  const last = new Map<number, number>();
  let joins = 0;
  for (let i = 0; i < run.legShip.length; i++) {
    const before = last.get(run.legShip[i]);
    if (before !== undefined) {
      const a = legPosition(run, before, run.legT1[before] - 1e-4), b = legPosition(run, i, run.legT0[i]);
      assert.ok(distanceNm(...a, ...b) < 5, `ship ${run.legShip[i]} jumped ${distanceNm(...a, ...b)} nm`);
      joins++;
    }
    last.set(run.legShip[i], i);
  }
  assert.ok(joins > 1000);
  for (let d = run.from; d < run.to; d++) assert.equal(run.model[0][d], 0);
});

test("ships near a port do not double back, and shortcuts do not add land", async () => {
  const run = await readRun("normal", file("runs/normal.bin"), lanes, coast);
  const count = ({ points, start }: { points: Float32Array; start: Uint32Array }) => {
    let sharp = 0, land = 0;
    for (let t = 0; t + 1 < start.length; t += 5) {
      const end = points[4 * start[t + 1] - 2], seen: [number, number][] = [];
      let i = start[t];
      for (let nm = 0; nm < Math.min(150, end); nm += 10) { // where the ship is every ten miles, so both lines are judged alike
        while (i < start[t + 1] - 2 && points[4 * i + 6] < nm) i++;
        const a = points[4 * i + 2], b = points[4 * i + 6], f = b > a ? Math.max(0, Math.min(1, (nm - a) / (b - a))) : 0;
        seen.push([points[4 * i] + (points[4 * i + 4] - points[4 * i]) * f, points[4 * i + 1] + (points[4 * i + 5] - points[4 * i + 1]) * f]);
      }
      for (let k = 1; k + 1 < seen.length; k++) if (turnAt(seen[k - 1], seen[k], seen[k + 1]) > Math.PI / 2) sharp++;
      for (let k = start[t]; k < start[t + 1] - 1 && points[4 * k + 2] < 150; k++)
        land += coast.crossings(points[4 * k], points[4 * k + 1], points[4 * k + 4], points[4 * k + 5]);
    }
    return { sharp, land };
  };
  const raw = count({ points: run.points, start: run.trackStart }), drawn = count(run.path);
  assert.ok(raw.sharp > 50 && drawn.sharp < raw.sharp / 8, `${raw.sharp} sharp turns before, ${drawn.sharp} after`);
  assert.ok(drawn.land <= raw.land, `${raw.land} coast crossings before, ${drawn.land} after`);
});

test("without an engine only prepared closures are offered", () => {
  const ready = JSON.parse(readFileSync(new URL("runs/index.json", DATA), "utf8")) as string[];
  const suez: Ask = { close: [1], days: 30, share: 100, speed: 0, seed: 7 };
  assert.ok(canRun(suez, ready));
  assert.ok(!canRun({ ...suez, share: 50 }, ready));
  assert.ok(!canRun({ ...suez, close: [1, 2] }, ready));
});

test("figures stay short and keep their size", () => {
  assert.deepEqual(figure(6_159_956), { digits: "6.16", unit: "million" });
  assert.deepEqual(figure(53_245), { digits: "53.2", unit: "thousand" });
  assert.deepEqual(figure(4085), { digits: "4,085", unit: "" });
  assert.deepEqual(figure(-12), { digits: "−12", unit: "" });
});
