import type { Run, World } from "../data.ts";
import { EARTH_NM, toDegrees, toEarth, type V3 } from "./fleet.ts";

/** Says in words where something is: a named strait if one is near, else a port, else its position. */
export function namer(world: World, run: Run) {
  const places: { name: string; at: V3; within: number }[] = world.chokepoints.map((c) => ({ name: c.name, at: toEarth(c.lon, c.lat), within: 300 }));
  const ports = new Map<number, V3>();
  run.legShip.forEach((ship, i) => {
    const end = 4 * (run.trackStart[run.legTrack[i] + 1] - 1);
    if (!ports.has(run.shipTo[ship])) ports.set(run.shipTo[ship], toEarth(run.points[end], run.points[end + 1]));
  });
  for (const [zone, at] of ports) places.push({ name: `Near ${world.zones[zone].replace(/ [[(].*$/, "")}`, at, within: 300 });
  return (at: V3): string => {
    let best = "", least = Infinity;
    places.forEach((p, i) => {
      const nm = EARTH_NM * Math.acos(Math.min(1, p.at[0] * at[0] + p.at[1] * at[1] + p.at[2] * at[2]));
      const rank = nm + (i < world.chokepoints.length ? 0 : 1000); // straits first
      if (nm < p.within && rank < least) [best, least] = [p.name, rank];
    });
    if (best) return best;
    const [lon, lat] = toDegrees(at).map(Math.round);
    return `${Math.abs(lat)}° ${lat < 0 ? "S" : "N"}, ${Math.abs(lon)}° ${lon < 0 ? "W" : "E"}`;
  };
}
