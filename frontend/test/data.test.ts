import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { type Ask, keyOf, legPosition, linkFor, parseLink, readLanes, readRun } from "../src/lib/data.ts";
import { figure } from "../src/lib/format.ts";
import { distanceNm } from "../src/lib/project.ts";

const DATA = new URL("../public/data/", import.meta.url);
const file = (name: string) => new Uint8Array(readFileSync(new URL(name, DATA))).buffer as ArrayBuffer;
const lanes = readLanes(file("lanes.bin"));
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
  const run = await readRun("suez", file("runs/c1-d30-a100-v0-s7.bin"), lanes);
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

test("figures stay short and keep their size", () => {
  assert.deepEqual(figure(6_159_956), { digits: "6.16", unit: "million" });
  assert.deepEqual(figure(53_245), { digits: "53.2", unit: "thousand" });
  assert.deepEqual(figure(4085), { digits: "4,085", unit: "" });
  assert.deepEqual(figure(-12), { digits: "−12", unit: "" });
});
