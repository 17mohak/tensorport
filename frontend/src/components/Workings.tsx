"use client";

import { useEffect, useRef } from "react";
import { dollars, short } from "@/lib/format";
import { cargoOnShip, fuelBill, lateGoods, SOURCES, type Sum } from "@/lib/money";

type Props = { title: string; tonnes: Sum; days: Sum; from: string; close: () => void };

const span = (s: Sum, f: (v: number) => string) => (s.low === s.high ? "" : `${f(s.low)} to ${f(s.high)}`);
const whole = (v: number) => Math.round(v).toLocaleString("en-GB");

/** Every step from the simulation to a sum of money, with the source and date of each outside figure. */
export function Workings({ title, tonnes, days, from, close }: Props) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = box.current;
    if (d && !d.open) d.showModal();
  }, []);
  const bill = fuelBill(tonnes), cargo = cargoOnShip(), late = lateGoods(days);
  const s = SOURCES;
  return (
    <dialog ref={box} className="workings" onClose={close} onClick={(e) => e.target === box.current && box.current?.close()} aria-labelledby="workings-title">
      <div>
        <button type="button" className="shut-it" onClick={() => box.current?.close()} aria-label="Close the workings">×</button>
        <h2 id="workings-title">{title}</h2>
        <table>
          <caption>Extra fuel</caption>
          <tbody>
            <Line sign="" n={`${whole(tonnes.mid)} tonnes`} range={span(tonnes, short)} what={from} />
            <Line sign="×" n={`$${s.fuel.mid}`} range={`$${s.fuel.low} to $${s.fuel.high}`} source={s.fuel} />
            <Line sign="=" n={dollars(bill.mid)} range={span(bill, dollars)} what="An estimate. Real ships pay different prices in different ports." total />
          </tbody>
        </table>
        <table>
          <caption>What the delay is worth</caption>
          <tbody>
            <Line sign="" n={`${whole(days.mid)} days`} range={span(days, short)} what={`Extra days, added up over container ships only. ${from}`} />
            <Line sign="×" n={whole(s.boxes.mid)} range={`${whole(s.boxes.low)} to ${whole(s.boxes.high)}`} source={s.boxes} />
            <Line sign="×" n={`${s.full.mid * 100}% full`} range={`${s.full.low * 100}% to ${s.full.high * 100}%`} source={s.full} />
            <Line sign="×" n={`$${whole(s.box.value)}`} range="" source={s.box} />
            <Line sign="" n={dollars(cargo.mid)} range={span(cargo, dollars)} what="So this is the value of the goods on one ship." />
            <Line sign="×" n={`${(s.day.mid * 100).toFixed(2)}% a day`} range={`${s.day.low * 100}% to ${(s.day.high * 100).toFixed(1)}%`} source={s.day} />
            <Line sign="=" n={dollars(late.mid)} range={span(late, dollars)} what="What the lost time is worth to the people waiting. Nobody is sent a bill for it, so it is not added to the fuel." total />
          </tbody>
        </table>
        <p>Left out: goods on tankers, bulk carriers, car carriers and general cargo ships, because the study covers goods that could also have gone by air. So are freight rates, insurance, canal tolls and goods that never sail.</p>
      </div>
    </dialog>
  );
}

function Line({ sign, n, range, what, source, total }: { sign: string; n: string; range: string; what?: string; source?: { what: string; from: string; href: string | null }; total?: boolean }) {
  return (
    <tr className={total ? "total" : ""}>
      <td className="sign">{sign}</td>
      <td className="n"><b>{n}</b>{range && <span>{range}</span>}</td>
      <td className="why">
        {source ? <>{source.what} <cite>{source.href ? <a href={source.href} target="_blank" rel="noreferrer">{source.from}</a> : source.from}</cite></> : what}
      </td>
    </tr>
  );
}
