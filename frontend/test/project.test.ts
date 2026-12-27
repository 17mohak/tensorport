import assert from "node:assert/strict";
import { test } from "node:test";
import { between, distanceNm, project, RAD, RING, ringPoint, type View } from "../src/lib/project.ts";

const view = (k: number, lon = 45, lat = 16): View => ({ k, lon: lon * RAD, lat: lat * RAD, scale: 300, width: 1000, height: 800, shiftX: 0, shiftY: 0, turn: 0, floor: 1e6 });
const near = (a: number, b: number, d: number, why?: string) => assert.ok(Math.abs(a - b) <= d, `${why ?? ""} ${a} is not ${b}`);

test("whatever the curvature, the point being faced sits in the middle", () => {
  for (const k of [1, 0.7, 0.3, 0.05, 0]) {
    const p = project(view(k), 45, 16);
    near(p.x, 500, 0.01);
    near(p.y, 400, 0.01);
    near(p.facing, 1, 1e-9);
  }
});

test("rolled up, everything lies on one sphere", () => {
  for (let lon = -180; lon <= 180; lon += 13)
    for (let lat = -90; lat <= 90; lat += 11) {
      const p = project(view(1), lon, lat);
      near(Math.hypot((p.x - 500) / 300, (p.y - 400) / 300, p.facing), 1, 1e-9);
    }
});

test("unrolled, it is an even grid of longitude and latitude", () => {
  const v = view(0, 0, 0);
  for (let lon = -170; lon <= 170; lon += 34)
    for (let lat = -80; lat <= 80; lat += 20) {
      const p = project(v, lon, lat);
      near(p.x, 500 + lon * RAD * 300, 0.05);
      near(p.y, 400 - lat * RAD * 300, 0.05);
    }
});

test("unrolling moves every point smoothly", () => {
  for (const [lon, lat] of [[10, 5], [-120, 60], [170, -40]]) {
    let last = project(view(1), lon, lat);
    for (let k = 0.99; k >= 0; k -= 0.01) {
      const p = project(view(k), lon, lat);
      assert.ok(Math.hypot(p.x - last.x, p.y - last.y) < 30, `jump at k=${k}`);
      last = p;
    }
  }
});

test("long lanes follow the surface and do not cut through the globe", () => {
  // the old page drew one straight chord between Singapore and the Cape, inside the sphere
  const a: [number, number] = [103.8, 1.2], b: [number, number] = [20.9, -35];
  let sum = 0, last = a;
  for (let i = 1; i <= 40; i++) {
    const p = between(a, b, i / 40);
    sum += distanceNm(...last, ...p);
    last = p;
  }
  near(sum, distanceNm(...a, ...b), 1);
});

test("a lane over the date line takes the short way", () => {
  near(Math.abs(between([170, 0], [-170, 0], 0.5)[0]), 180, 1e-6);
});

test("rolled up, the ring is a circle and its index reads the longitude the globe faces", () => {
  const v = view(1);
  for (let lon = -180; lon < 180; lon += 15) {
    const p = ringPoint(v, lon, RING.inner);
    near(Math.hypot(p.x - 500, p.y - 400), RING.inner * 300, 1e-6);
  }
  const index = ringPoint(v, 45, RING.inner);
  near(index.x, 500, 1e-6);
  near(index.y, 400 + RING.inner * 300, 1e-6);
  near(index.tilt, 0, 1e-9);
});

test("on the landing page the index is at the left", () => {
  const p = ringPoint({ ...view(1), turn: Math.PI / 2 }, 45, 1.1);
  near(p.x, 500 - 330, 1e-6);
  near(p.y, 400, 1e-6);
});

test("unrolled, the ring is a ruler that agrees with the map above it", () => {
  const v = view(0, 30, 0);
  const y = ringPoint(v, 30, RING.inner).y;
  for (let lon = -140; lon <= 200; lon += 20) {
    const p = ringPoint(v, lon, RING.inner);
    near(p.x, project(v, lon, 0).x, 0.05, `longitude ${lon}`);
    near(p.y, y, 0.3);
    assert.ok(p.y > project(v, lon, -90).y, "below the map");
  }
});
