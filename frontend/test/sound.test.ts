import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { type Effect, LANDING, LAUNCH, readPack } from "../src/lib/chaos/sound.ts";

const raw = new Uint8Array(readFileSync(new URL("../public/chaos/sounds.bin", import.meta.url))).buffer as ArrayBuffer;

test("every sound the page asks for is in the pack", () => {
  const pack = readPack(raw), asked = new Set<string>([...Object.values(LAUNCH), ...Object.values(LANDING)]);
  for (const file of ["lib/chaos/earth.ts", "components/Chaos.tsx", "components/RedSwitch.tsx"]) {
    const text = readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
    for (const call of text.matchAll(/(?:sound\.play|onSound)\(([^;]*?)\)/g)) for (const [, name] of call[1].matchAll(/"([a-z]+)"/g)) asked.add(name);
  }
  asked.delete("clean"); // also the name of a tool
  for (const name of [...asked, "clean"]) assert.ok(pack.get(name as Effect)?.length, `no recording of ${name}`);
  for (const [name, takes] of pack) for (const t of takes) {
    const b = new Uint8Array(t);
    assert.ok(b.length > 300 && (b[0] === 0xff || (b[0] === 0x49 && b[1] === 0x44)), `${name} is not an MP3`);
  }
});
