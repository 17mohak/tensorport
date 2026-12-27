"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Chaos as Earth, RULES, type Stand } from "@/lib/chaos/earth";
import { type Bill, CO2, Fleet, toDegrees, type V3 } from "@/lib/chaos/fleet";
import { OIL } from "@/lib/chaos/oil";
import { namer } from "@/lib/chaos/names";
import type { Lanes, Run, World } from "@/lib/data";
import { dollars, figure, short } from "@/lib/format";
import { flat, fuelBill, lateGoods } from "@/lib/money";
import { Drums } from "./Drums";
import { Workings } from "./Workings";

type Props = {
  world: World; lanes: Lanes; run: Run;
  /** Off while the key is turned but the button is not pressed: everything loads, nothing shows. */
  lit: boolean;
  /** Where the landing page's globe stands, to start from there. Null opens in the middle. */
  from: () => Stand | null;
  onTrouble: (why: string) => void; onLeave: () => void;
};
type Panel = { day: number; bill: Bill; shut: { id: number; at: V3; left: number }[]; settled: boolean; oil: Slick | null };
type Slick = { area: number; shore: number; lanes: number; crews: { days: number | null }[] };
/** The last hit, in words. */
type News = { text: string; key: number };

const PACES = [["Stop", 0], ["Slow", 0.5], ["Fast", 2]] as const;
/** Milliseconds of darkness between the lights going out and the globe catching fire. */
const DARK = 1150;

export default function Chaos({ world, lanes, run, lit, from, onTrouble, onLeave }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null), earth = useRef<Earth | null>(null), down = useRef<{ x: number; y: number; far: number } | null>(null);
  const [ready, setReady] = useState(false), [shown, setShown] = useState(false), [pace, setPace] = useState(0.5);
  const [tool, setTool] = useState<"fire" | "clean">("fire");
  const [panel, setPanel] = useState<Panel | null>(null), [news, setNews] = useState<News | null>(null), [working, setWorking] = useState(false);
  const nameOf = useMemo(() => namer(world, run), [world, run]);
  const told = useRef({ onTrouble, from });
  useEffect(() => { told.current = { onTrouble, from }; });

  useEffect(() => {
    const el = canvas.current!;
    let gone = false, c: Earth;
    try {
      c = earth.current = new Earth(el, new Fleet(lanes, run), matchMedia("(prefers-reduced-motion: reduce)").matches);
    } catch (e) {
      told.current.onTrouble(e instanceof Error ? e.message : String(e));
      return;
    }
    if (process.env.NODE_ENV === "development") Object.assign(window, { chaos: c }); // for looking inside while building
    const size = new ResizeObserver(() => c.resize());
    size.observe(el);
    c.onCrew = (sent) => setNews({ key: performance.now(), text: sent === "no oil" ? "No loose oil there to clean up." : sent === "no crew" ? "All the crews are out. Wait for one to finish."
      : `A crew has sailed from the nearest port. It needs ${Math.max(1, Math.round(sent.days))} ${sent.days < 1.5 ? "day" : "days"}.` });
    c.onHit = (hit, sunk, tankers) => {
      const lost = sunk * run.oneMarkIs, [lon, lat] = toDegrees(hit.at!);
      const spill = tankers ? ` ${tankers * run.oneMarkIs} were tankers.${c.oil.current(lon, lat) ? "" : " No buoy has measured the current here, so the oil only spreads."}` : "";
      const ships = lost ? ` ${lost} ships sunk.${spill}` : "";
      setNews({ key: hit.id, text: hit.lanes.size ? `${nameOf(hit.at!)}: closed for ${RULES.days} days.${ships}` : `${nameOf(hit.at!)}: no sea lane within ${RULES.radiusNm} miles.${ships}` });
    };
    c.load().then(() => !gone && setReady(true)).catch((e) => !gone && told.current.onTrouble(e instanceof Error ? e.message : String(e)));
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      c.zoom(Math.exp(e.deltaY * 0.0009));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      gone = true;
      size.disconnect();
      el.removeEventListener("wheel", wheel);
      c.destroy();
    };
  }, [lanes, run, nameOf]);

  useEffect(() => {
    if (!lit || !ready) return;
    const start = told.current.from();
    const wait = setTimeout(() => {
      earth.current?.start(start);
      setShown(true);
    }, start ? DARK : 0);
    const read = () => {
      const c = earth.current;
      if (c) setPanel({
        day: c.fleet.now, bill: { ...c.fleet.bill }, settled: c.settled,
        shut: c.fleet.closures.filter((x) => !x.oil).map((x) => ({ id: x.id, at: x.at!, left: x.until - c.fleet.now })).sort((a, b) => b.id - a.id),
        oil: c.oil.spilled ? { area: c.oil.area, shore: c.oil.shore, lanes: c.oil.shut, crews: c.oil.crews.map((x) => ({ days: x.since === null ? x.left / OIL.knots / 24 : null })) } : null,
      });
    };
    const every = setInterval(read, 400);
    return () => {
      clearTimeout(wait);
      clearInterval(every);
    };
  }, [lit, ready]);

  useEffect(() => {
    if (!earth.current) return;
    earth.current.pace = pace;
    earth.current.tool = tool;
  }, [pace, tool]);

  useEffect(() => {
    if (!lit) return;
    const press = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector("dialog[open]")) return;
      if (e.key === " " && !(e.target as HTMLElement).closest("button, a, input")) setPace((p) => (p ? 0 : 0.5));
      else if (e.key.toLowerCase() === "r") earth.current?.reset();
      else if (e.key.toLowerCase() === "f") setTool("fire");
      else if (e.key.toLowerCase() === "c") setTool("clean");
      else return;
      e.preventDefault();
    };
    addEventListener("keydown", press);
    return () => removeEventListener("keydown", press);
  }, [lit]);

  const n = run.oneMarkIs, b = panel?.bill, on = shown && !!panel?.settled;
  const tonnes = flat((b?.fuel ?? 0) * n), late = flat((b?.containerDays ?? 0) * n);
  const rows = panel?.oil ? 4 : 9; // closures listed, leaving room for the oil
  const count = (v = 0) => (v * n).toLocaleString("en-GB");
  return (
    <section className="chaos" data-lit={lit || undefined} data-shown={shown || undefined} data-on={on || undefined} data-tool={tool} aria-label="Chaos mode" inert={!lit}>
      <canvas ref={canvas} aria-label="The Earth. Click to fire at it. The figures beside it give the results in text."
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          down.current = { x: e.clientX, y: e.clientY, far: 0 };
          earth.current?.grab(true);
        }}
        onPointerMove={(e) => {
          const d = down.current;
          if (!d) return;
          const dx = e.clientX - d.x, dy = e.clientY - d.y;
          d.far += Math.hypot(dx, dy);
          if (d.far > 5) earth.current?.turn(dx, dy);
          d.x = e.clientX;
          d.y = e.clientY;
        }}
        onPointerUp={(e) => {
          const d = down.current;
          down.current = null;
          earth.current?.grab(false);
          if (!d || d.far > 5 || !earth.current?.settled) return;
          const box = e.currentTarget.getBoundingClientRect();
          earth.current.click(e.clientX - box.left, e.clientY - box.top);
        }}
        onPointerCancel={() => { down.current = null; earth.current?.grab(false); }} />

      <div className="hud" inert={!on}>
        <header>
          <b>Chaos mode</b>
          <p>A game. The sea lanes and what ships do about it are worked out; the weapons are made up.</p>
          <button type="button" onClick={() => { earth.current?.reset(); setNews(null); }}>Start again</button>
          <button type="button" className="solid" onClick={onLeave}>Leave</button>
        </header>

        <div className="shut">
          {news && <p key={news.key} className="news" aria-live="polite">{news.text}</p>}
          <h2>Closed water</h2>
          {panel?.shut.length ? (
            <ul>
              {panel.shut.slice(0, rows).map((c) => (
                <li key={c.id}><i style={{ width: `${(c.left / RULES.days) * 100}%` }} /><span>{nameOf(c.at)}</span><span>{Math.ceil(c.left)} days</span></li>
              ))}
            </ul>
          ) : <p>All open. Hit a strait and watch the ships turn round.</p>}
          {panel && panel.shut.length > rows && <p>And {panel.shut.length - rows} more.</p>}
          {panel?.oil && (
            <div className="slick">
              <h2>Oil</h2>
              <dl>
                <div><dt>Sea under it</dt><dd>{short(panel.oil.area)} sq miles</dd></div>
                <div><dt>Coast blackened</dt><dd>{short(panel.oil.shore)} miles</dd></div>
                <div><dt>Sea lanes shut</dt><dd>{short(panel.oil.lanes)} miles</dd></div>
                {Array.from({ length: OIL.crews }, (_, i) => panel.oil!.crews[i]).map((c, i) => (
                  <div key={i}><dt>Crew {i + 1}</dt><dd>{!c ? <button type="button" onClick={() => earth.current?.help()} aria-label={`Send crew ${i + 1} to the worst of the oil`}>Send</button> : c.days === null ? "cleaning up" : `${Math.ceil(c.days)} ${c.days <= 1 ? "day" : "days"} away`}</dd></div>
                ))}
              </dl>
              <p className="source">Drifts on average currents measured by <a href="https://erddap.aoml.noaa.gov/gdp/erddap/info/drifter_annualmeans/index.html" target="_blank" rel="noreferrer">NOAA’s drifting buoys</a>.</p>
            </div>
          )}
        </div>

        <div className="toll figures">
          <h2>The bill so far</h2>
          <Money label="extra fuel" value={fuelBill(tonnes).mid} />
          <Money label="what the delay is worth" value={lateGoods(late).mid} />
          <button type="button" className="work" onClick={() => setWorking(true)}>Show the workings</button>
          <div className="grid">
            <Big label="extra nautical miles" value={(b?.nm ?? 0) * n} />
            <Big label="extra ship-days" value={(b?.days ?? 0) * n} />
            <Big label="tonnes of fuel" value={tonnes.mid} />
            <Big label="tonnes of CO₂" value={tonnes.mid * CO2} />
          </div>
          <p className="fates">
            <span><b>{count(b?.turned)}</b> took another way</span>
            <span><b>{count(b?.waited)}</b> waited</span>
            <span><b>{count(b?.cancelled)}</b> never sailed</span>
            <span><b>{count(b?.sunk)}</b> sunk</span>
          </p>
        </div>

        <footer>
          <p><span>Day</span> <Drums quick text={String(Math.floor(panel?.day ?? 0) + 1).padStart(3, "0")} /></p>
          <fieldset className="steps tools">
            <legend className="unseen">What a click does</legend>
            {([["Fire", "fire"], ["Clean up", "clean"]] as const).map(([name, v]) => (
              <label key={v}><input type="radio" name="chaos-tool" checked={tool === v} onChange={() => setTool(v)} /><span>{name}</span></label>
            ))}
          </fieldset>
          <fieldset className="steps">
            <legend className="unseen">Speed</legend>
            {PACES.map(([name, v]) => (
              <label key={name}><input type="radio" name="chaos-pace" checked={pace === v} onChange={() => setPace(v)} /><span>{name}</span></label>
            ))}
          </fieldset>
          <p className="hint">{tool === "fire" ? "Click to fire." : "Click near oil to send a crew."} Drag to turn. Scroll to zoom. Each dot is {n} ships.</p>
        </footer>
      </div>
      {working && (
        <Workings title="The money in this game" tonnes={tonnes} days={late}
          from={`Worked out in your browser: every ship that turned or waited, less the same voyage left alone. The whole cost is counted as soon as a ship changes its plan. Ships that sank are left out. One ship in ${n} is followed and the result multiplied.`}
          close={() => setWorking(false)} />
      )}
    </section>
  );
}

function Money({ label, value }: { label: string; value: number }) {
  const [digits, unit] = dollars(value).slice(1).split(" ");
  return (
    <div className="figure">
      <p><span aria-hidden>$</span><Drums quick text={digits} label={`${dollars(value)}, ${label}`} /><small aria-hidden>{unit}</small></p>
      <span className="label" aria-hidden>{label}</span>
    </div>
  );
}

function Big({ label, value }: { label: string; value: number }) {
  const f = figure(value);
  return (
    <div className="figure small">
      <p aria-label={`${f.digits} ${f.unit} ${label}`}><b>{f.digits}</b> {f.unit}</p>
      <span className="label" aria-hidden>{label}</span>
    </div>
  );
}
