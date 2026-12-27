import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readLanes, readRun, type World } from "@/lib/data";
import { RAD } from "@/lib/project";
import { Coast, turnAt } from "@/lib/tidy";

const file = (name: string) => readFileSync(join(process.cwd(), "public/data", name));
const buffer = (b: Buffer) => new Uint8Array(b).buffer as ArrayBuffer;
const SIDE = 320;

/**
 * The departure from a port that turned most sharply, as the engine sails it and as it is drawn, in a square so many
 * miles across. Read from the run file while the page is built.
 */
export async function Shore({ port, miles }: { port: string; miles: number }) {
  const coast = JSON.parse(file("coastline.json").toString()) as number[][], world = JSON.parse(file("world.json").toString()) as World;
  const run = await readRun("normal", buffer(file("runs/normal.bin")), readLanes(buffer(file("lanes.bin"))), new Coast(coast));
  const zone = world.zones.indexOf(port), turn = (t: number) => {
    let most = 0;
    for (let i = run.trackStart[t] + 1; i < run.trackStart[t + 1] - 1 && run.points[4 * i + 2] < miles / 2; i++) {
      const p = (k: number) => run.points.subarray(4 * k, 4 * k + 2);
      if (run.points[4 * i + 2] - run.points[4 * i - 2] > 2) most = Math.max(most, turnAt(p(i - 1), p(i), p(i + 1)));
    }
    return most;
  };
  let leg = -1, sharpest = 0;
  run.legShip.forEach((s, i) => {
    if (run.shipFrom[s] !== zone || run.legA[i] !== 0 || run.legState[i] !== 0 || turn(run.legTrack[i]) <= sharpest) return;
    leg = i;
    sharpest = turn(run.legTrack[i]);
  });
  if (leg < 0) return null; // no ship sailed from there in this run, so there is nothing to show
  const track = run.legTrack[leg], first = 4 * run.trackStart[track], lon = run.points[first], lat = run.points[first + 1];
  const scale = SIDE / (miles / 60), at = (x: number, y: number) => [SIDE / 2 + (x - lon) * Math.cos(lat * RAD) * scale, SIDE / 2 - (y - lat) * scale];
  const near = (p: number[]) => p.every((v) => v > -SIDE && v < 2 * SIDE);
  const line = (pts: number[][]) => pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join("");
  const sailed = (points: Float32Array, start: Uint32Array) => {
    const out: number[][] = [];
    for (let i = start[track]; i < start[track + 1]; i++) {
      const p = at(points[4 * i], points[4 * i + 1]);
      out.push(p);
      if (!near(p)) break;
    }
    return line(out);
  };
  const shores = coast.flatMap((l) => {
    const runs: number[][][] = [[]];
    for (let i = 0; i < l.length; i += 2) {
      const p = at(l[i], l[i + 1]);
      if (near(p)) runs[runs.length - 1].push(p);
      else if (runs[runs.length - 1].length) runs.push([]);
    }
    return runs.filter((r) => r.length > 1).map(line);
  }).join("");
  return (
    <figure className="shore">
      {[["As the engine sails it", sailed(run.points, run.trackStart)], ["As it is drawn", sailed(run.path.points, run.path.start)]].map(([name, d]) => (
        <div key={name}>
          <svg viewBox={`0 0 ${SIDE} ${SIDE}`} role="img" aria-label={`${name}: a ship leaving ${port}`}>
            <path d={shores} fill="none" stroke="#8a8a8a" strokeWidth={1} />
            <path d={d} fill="none" stroke="#fff" strokeWidth={2.5} strokeLinejoin="round" />
            <circle cx={SIDE / 2} cy={SIDE / 2} r={5} fill="#000" stroke="#fff" strokeWidth={2} />
          </svg>
          <p>{name}</p>
        </div>
      ))}
      <figcaption>A departure from {port}, {miles} nautical miles across. The miles and the figures are the same in both.</figcaption>
    </figure>
  );
}
