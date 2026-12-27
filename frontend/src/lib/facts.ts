import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { World } from "./data";
import { date } from "./format";

export type Facts = {
  week: string;
  places: { name: string; now: number; usual: number }[];
  tests: { name: string; before: number; real: number; model: number }[];
  capeFound: number;
};

type Row = { name: string; before: number; after: number; predicted: number };

/** Every figure on the landing page, read from the data files while the page is built. */
export function facts(): Facts {
  const read = (name: string) => JSON.parse(readFileSync(join(process.cwd(), "public/data", name), "utf8"));
  const world = read("world.json") as World, rows = read("backtest.json").redSea.rows as Row[];
  const names: Record<number, string> = { 6: "Hormuz", 1: "Suez", 4: "Bab el-Mandeb", 7: "Cape of Good Hope", 5: "Malacca" };
  const test = (id: number) => ({ name: names[id], before: rows[id - 1].before, real: rows[id - 1].after, model: rows[id - 1].predicted });
  const cape = test(7);
  return {
    week: date(world.historyTo),
    places: [6, 1, 4, 7].map((id) => ({ name: names[id], now: world.chokepoints[id - 1].latest, usual: world.chokepoints[id - 1].usual })),
    tests: [cape, test(1), test(5)],
    capeFound: Math.round((100 * (cape.model - cape.before)) / (cape.real - cape.before)),
  };
}
