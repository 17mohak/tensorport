"use client";

import { useEffect, useRef } from "react";
import type { Range, Run, Span } from "@/lib/data";
import { figure, short } from "@/lib/format";

export type Move = { gate: number; name: string; before: number; after: number; seen: number | null };

type Props = { run: Run | null; range: Range | null; moves: Move[]; watch: number; onWatch: (gate: number) => void };

export function Figures({ run, range, moves, watch, onWatch }: Props) {
  if (!run || !run.closed.length) {
    return (
      <section className="panel figures" aria-label="Results">
        <p className="note">Traffic here is simulated, and fitted to the ships PortWatch counted from January to October 2023.{run ? ` One mark is ${run.oneMarkIs} ships.` : ""}</p>
      </section>
    );
  }
  const c = run.cost;
  return (
    <section className="panel figures" aria-label="Results">
      <h2>{run.observed ? "Extra cost, modelled" : "What it costs"}</h2>
      <div className="grid">
        <Big key={run.key + "nm"} label="extra nautical miles" value={c.nm} span={range?.nm} />
        <Big key={run.key + "d"} label="extra ship-days" value={c.shipDays} span={range?.shipDays} />
        <Big key={run.key + "f"} label="extra tonnes of fuel" value={c.fuel} span={range?.fuel} />
        <Big key={run.key + "c"} label="extra tonnes of CO₂" value={c.co2} span={range?.co2} />
      </div>
      <p className="fates">
        <span><b>{c.diverted.toLocaleString("en-GB")}</b> took another way</span>
        <span><b>{c.waited.toLocaleString("en-GB")}</b> waited</span>
        <span><b>{c.cancelled.toLocaleString("en-GB")}</b> never sailed</span>
      </p>
      <table>
        <caption>{run.observed ? "Ships a day, last 60 days" : "Ships a day while closed"}</caption>
        <thead><tr><th scope="col">Elsewhere</th><th scope="col">{run.observed ? "before" : "normal"}</th><th scope="col">model</th>{run.observed && <th scope="col">real</th>}</tr></thead>
        <tbody>
          {moves.map((m) => (
            <tr key={m.gate} className={m.gate === watch ? "on" : ""}>
              <th scope="row"><button type="button" aria-pressed={m.gate === watch} onClick={() => onWatch(m.gate)}>{m.name}</button></th>
              <td>{Math.round(m.before)}</td><td><b>{Math.round(m.after)}</b></td>{run.observed && <td><b>{Math.round(m.seen ?? 0)}</b></td>}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="note">
        {range ? "Ranges cover uncertain settings, not a wrong model. " : ""}{run.observed && run.closed[0] === 6
          ? "For Hormuz this model does worse than guessing that nothing changes."
          : "In the 2024 Red Sea test this model found about two thirds of the real rise at the Cape."} <a href="/model/">Every miss</a>
      </p>
    </section>
  );
}

function Big({ label, value, span }: { label: string; value: number; span?: Span }) {
  const digits = useRef<HTMLSpanElement>(null), unit = useRef<HTMLElement>(null);
  useEffect(() => {
    const put = (v: number) => {
      const f = figure(v);
      if (digits.current) digits.current.textContent = f.digits;
      if (unit.current) unit.current.textContent = f.unit;
    };
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return put(value);
    let id = 0;
    const start = performance.now();
    const step = (now: number) => {
      const f = Math.min(1, (now - start) / 1400);
      put(value * (1 - (1 - f) ** 4));
      if (f < 1) id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [value]);
  const f = figure(value);
  return (
    <div className="figure">
      <p aria-label={`${f.digits} ${f.unit} ${label}`}><span ref={digits}>{f.digits}</span><small ref={unit}>{f.unit}</small></p>
      <span className="label">{label}</span>
      <span className="span">{span ? `${short(span.low)} to ${short(span.high)}` : " "}</span>
    </div>
  );
}
