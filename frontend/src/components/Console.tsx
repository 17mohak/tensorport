"use client";

import { type ComponentProps, useEffect, useRef, useState } from "react";
import type { Facts } from "@/lib/facts";
import { magnetise } from "@/lib/needles";
import { Dial } from "./Dial";
import { RedSwitch } from "./RedSwitch";

const ships = (v: number) => (v < 10 ? v.toFixed(1) : Math.round(v).toString());
const CORNERS = ["nw", "ne", "sw", "se"];
const REMARKS = ["", "That screw was there for a reason.", "So was that one.", "One left. Think about it.", "And now it is hanging by the wires."];

/** The instrument panel under the headline: four real readings, a red switch, and a few things nobody should touch. */
export function Console({ facts, red }: { facts: Facts; red: ComponentProps<typeof RedSwitch> }) {
  const plate = useRef<HTMLElement>(null);
  const [magnet, setMagnet] = useState(false);
  const [out, setOut] = useState([false, false, false, false]);
  const missing = out.filter(Boolean).length;
  useEffect(() => magnetise(plate.current!, setMagnet), []);
  return (
    <section ref={plate} className="console" aria-label="Ships a day at four chokepoints" data-hanging={missing === 4 || undefined}>
      {facts.places.map((p) => (
        <Dial key={p.name} name={p.name} value={p.now} mark={p.usual} says={`${p.name}: ${ships(p.now)} ships a day last week, ${ships(p.usual)} in 2023`} />
      ))}
      <p className="key-note">
        {magnet ? "Please keep magnets away from the instruments. The printed numbers are still right."
          : REMARKS[missing] || `Ships a day. Needle: week to ${facts.week}. Triangle: 2023.`}
      </p>
      <RedSwitch key={red.visit} {...red} />
      {CORNERS.map((c, i) => ( // a joke for the pointer, so it stays out of the way of keyboards and screen readers
        <button key={c} type="button" className={`screw ${c}`} tabIndex={-1} aria-hidden data-out={out[i] || undefined}
          onClick={() => setOut((o) => o.map((v, k) => (k === i ? !v : v)))} />
      ))}
    </section>
  );
}
