import type { RefObject } from "react";
import { legPosition, type Run, type World } from "@/lib/data";
import { dollars } from "@/lib/format";
import { SOURCES } from "@/lib/money";
import { SHIPS } from "@/lib/ships";
import { Mark } from "./Mark";

type Props = { run: Run; ship: number; day: number; world: World; coloured: boolean; box: RefObject<HTMLDivElement | null>; close: () => void };

/** Follows one ship. Everything is worked out for the day on the clock, so it never goes stale. */
export function ShipCard({ run, ship, day, world, coloured, box, close }: Props) {
  let leg = -1, first = Infinity;
  for (let i = 0; i < run.legShip.length; i++) {
    if (run.legShip[i] !== ship) continue;
    first = Math.min(first, run.legT0[i]);
    if (day >= run.legT0[i] && day < run.legT1[i]) leg = i;
  }
  const [lon, lat] = leg >= 0 ? legPosition(run, leg, day) : [NaN, NaN];
  const state = leg < 0 ? (day < first ? "Not sailed yet" : "Arrived") : ["Under way", "Under way on another route", "Waiting"][run.legState[leg]];
  const nm = Math.round(run.shipExtraNm[ship]), days = run.shipExtraDays[ship], fuel = run.shipExtraFuel[ship], type = run.shipType[ship];
  return (
    <div ref={box} className={`ship${leg < 0 ? " ended" : ""}`} data-lon={leg >= 0 ? lon : undefined} data-lat={leg >= 0 ? lat : undefined}>
      <div>
        <button type="button" onClick={close} aria-label="Close ship details">×</button>
        <h3><Mark type={type} coloured={coloured} />{SHIPS[type].name}</h3>
        <p>{world.zones[run.shipFrom[ship]]} to {world.zones[run.shipTo[ship]]}</p>
        <p>{state}</p>
        {run.closed.length > 0 && <p>{Math.abs(nm) < 1 && Math.abs(days) < 0.05 ? "Not affected" : `${Math.abs(nm) < 1 ? "" : `${nm.toLocaleString("en-GB")} nm and `}${days.toFixed(1)} days longer`}</p>}
        {run.closed.length > 0 && fuel > 1 && <p>{Math.round(fuel).toLocaleString("en-GB")} tonnes more fuel, about {dollars(fuel * SOURCES.fuel.mid)}</p>}
        <p className="dim">Simulated ship</p>
      </div>
    </div>
  );
}
