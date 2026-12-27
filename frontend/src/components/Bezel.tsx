"use client";

import { useImperativeHandle, useRef, type Ref } from "react";
import type { Frame } from "@/lib/globe";
import { RAD, RING, ringPoint, rulerDepth, wrap } from "@/lib/project";

const LONGITUDES = Array.from({ length: 12 }, (_, i) => i * 30 - 150);

export type BezelHandle = { update: (f: Frame) => void };

/** What is written on the ring: its longitudes, the index, and on the landing page a counter reading the index. */
export function Bezel({ ref }: { ref: Ref<BezelHandle> }) {
  const box = useRef<HTMLDivElement>(null), index = useRef<SVGSVGElement>(null), reading = useRef<HTMLDivElement>(null);
  const labels = useRef<(HTMLSpanElement | null)[]>([]), drums = useRef<(HTMLSpanElement | null)[]>([]), side = useRef<HTMLSpanElement>(null), word = useRef<HTMLSpanElement>(null);

  useImperativeHandle(ref, () => ({
    update({ view: v, dive, whirl, sweep, home }) {
      const lon = v.lon / RAD, depth = v.scale * (v.k + (1 - v.k) * rulerDepth(v.scale)); // the ring's own scale
      if (box.current) box.current.style.visibility = "visible"; // nothing on the ring has a place until now
      box.current?.style.setProperty("--mark", Math.max(11, Math.min(17, 0.046 * depth)).toFixed(1) + "px");
      LONGITUDES.forEach((l, i) => {
        const p = ringPoint(v, l, RING.label + (dive < 1 ? 0.028 * (v.turn / (Math.PI / 2)) : 0)), el = labels.current[i];
        if (!el) return;
        el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, -50%) rotate(${p.tilt.toFixed(4)}rad)`;
        el.style.opacity = String(Math.max(0, Math.min(1, (sweep - Math.abs(wrap(l * RAD - v.lon))) * 6))); // lit with its tick
      });
      const at = ringPoint(v, lon, RING.outer);
      if (index.current) index.current.style.opacity = String(Math.min(1, sweep * 4));
      if (index.current) index.current.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px) rotate(${v.turn.toFixed(4)}rad) scale(${((RING.outer - RING.inner) * depth / 38).toFixed(3)})`; // spans the ring
      if (reading.current) {
        reading.current.style.transform = `translate(${(at.x - 26).toFixed(1)}px, ${at.y.toFixed(1)}px) translate(-100%, -50%)`;
        reading.current.style.opacity = String(Math.max(0, 1 - dive * 9) * Math.max(0, home * 5 - 4));
      }
      if (dive > 0.12) return;
      const order = Math.abs(whirl) > 2.2 ? "Steady" : "Facing"; // what a helmsman is told when the ship swings too fast
      if (word.current && word.current.textContent !== order) word.current.textContent = order;
      // each drum waits until the one to its right rolls past nine, as real counters do
      let carry = Math.abs(lon) % 10;
      [1, 10, 100].forEach((unit, i) => {
        const digit = i === 0 ? carry : (Math.floor(Math.abs(lon) / unit) % 10) + Math.max(0, carry - 9);
        if (i > 0) carry = digit;
        const el = drums.current[2 - i];
        if (el) el.style.transform = `translateY(${(-digit * 100) / 11}%)`;
      });
      if (side.current) side.current.textContent = lon >= 0 ? "E" : "W";
    },
  }), []);

  return (
    <div ref={box} className="bezel" aria-hidden>
      {LONGITUDES.map((l, i) => (
        <span key={l} className="lon" ref={(el) => { labels.current[i] = el; }}>{Math.abs(l)}</span>
      ))}
      <svg ref={index} className="index" viewBox="-12 -40 24 44"><path d="M0-34L10 2H-10Z" fill="#fff" stroke="#000" strokeWidth={2} /></svg>
      <div ref={reading} className="reading">
        <span className="word" ref={word}>Facing</span>
        <span className="drums">
          {[0, 1, 2].map((i) => (
            <span key={i} className="drum free"><span ref={(el) => { drums.current[i] = el; }}>{"01234567890".split("").map((d, k) => <span key={k}>{d}</span>)}</span></span>
          ))}
        </span>
        <span>°<span ref={side}>E</span></span>
      </div>
    </div>
  );
}
