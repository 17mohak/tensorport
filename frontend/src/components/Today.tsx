"use client";

import { useEffect, useState } from "react";
import type { Live, Now, World } from "@/lib/data";
import { date, dollars } from "@/lib/format";
import { fuelBill } from "@/lib/money";
import { Drums } from "./Drums";

type Props = { now: Now | null; live: Live | null; world: World | null; onWorkings: () => void };

/** How much of the day has gone, in UTC. */
const gone = () => (Date.now() % 86_400_000) / 86_400_000;

/** Live mode with nothing closed: what is already disrupted today, and what it is costing. */
export function Today({ now, live, world, onWorkings }: Props) {
  const [part, setPart] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setPart(gone());
    const first = setTimeout(tick, 0), id = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, []);
  if (!now || !world) return <section className="panel figures" aria-label="Today" />;
  const b = now.burn, day = burnSums(now).tonnes, bill = fuelBill(day);
  return (
    <section className="panel figures today" aria-label="Today">
      <h2>Disrupted right now</h2>
      <ul className="force">
        {live?.inForce?.map((f) => {
          const c = world.chokepoints[f.gate - 1], n = live.traffic.find((t) => t.gate === f.gate)?.perDay ?? c.latest;
          return (
            <li key={f.gate}>
              <b>{f.name}</b> since {date(f.since)}
              <span>{n < 10 ? n.toFixed(1) : Math.round(n)} ships a day, {Math.round(c.usual)} in 2023</span>
            </li>
          );
        })}
      </ul>
      <div className="meter">
        <h2>Extra fuel burned today</h2>
        <p>{part !== null && <Drums quick text={Math.floor(part * b.fuel).toString().padStart(5, "0")} label={`${Math.floor(part * b.fuel)} tonnes`} />}<small>tonnes</small></p>
        <p className="note">
          About {Math.round(b.ships)} ships a day go round Africa to keep out of the Red Sea ({Math.round(b.least)} to {Math.round(b.most)}). Counted from
          midnight UTC at last month’s average rate.
        </p>
      </div>
      <dl>
        <div><dt>Extra fuel, each day</dt><dd>{Math.round(b.fuel).toLocaleString("en-GB")} t</dd></div>
        <div><dt>Its cost, each day</dt><dd>{dollars(bill.mid)}</dd></div>
        <div className="range"><dt>range</dt><dd>{dollars(bill.low)} to {dollars(bill.high)}</dd></div>
        <div><dt>Extra CO₂, each day</dt><dd>{Math.round(b.co2).toLocaleString("en-GB")} t</dd></div>
      </dl>
      <button type="button" className="work" onClick={onWorkings}>Show the workings</button>
      <p className="note">
        Ships are simulated. They are fitted to real counts from {date(now.from)} to {date(now.to)}, and miss them by {(now.misfit * 100).toFixed(1)}%.
      </p>
    </section>
  );
}

/** The day's extra fuel and container days, with the range the two real counts allow. */
export function burnSums(now: Now) {
  const b = now.burn, low = b.least / b.ships, high = b.most / b.ships;
  return {
    tonnes: { low: b.fuel * low, mid: b.fuel, high: b.fuel * high },
    days: { low: b.containerDays * low, mid: b.containerDays, high: b.containerDays * high },
  };
}
