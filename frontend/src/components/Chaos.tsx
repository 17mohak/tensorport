"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chaos as Earth, type Stand } from "@/lib/chaos/earth";
import { type Bill, CO2, Fleet, toDegrees, type V3 } from "@/lib/chaos/fleet";
import { type Challenge, keep, lessIsBetter, type Result, results } from "@/lib/chaos/challenges";
import type { Force } from "@/lib/chaos/forces";
import { OIL } from "@/lib/chaos/oil";
import { namer } from "@/lib/chaos/names";
import { sound } from "@/lib/chaos/sound";
import { ARSENAL, BLASTS, RULES, type Tool } from "@/lib/chaos/weapons";
import type { Lanes, Run, World } from "@/lib/data";
import { dollars, figure, short } from "@/lib/format";
import { flat, fuelBill, lateGoods } from "@/lib/money";
import { SHIPS } from "@/lib/ships";
import { Arsenal } from "./Arsenal";
import { amount, ChallengeList, ChallengeOver, Stars } from "./Challenges";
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
type Panel = { day: number; bill: Bill; shut: { id: number; name: string | V3; left: number; of: number }[]; loose: { id: number; name: string; state: string; recall: boolean }[]; settled: boolean; oil: Slick | null; game: Trial | null };
type Trial = { value: number; stars: number; daysLeft: number; left: Partial<Record<Tool, number>> };
type Slick = { area: number; shore: number; lanes: number; crews: { days: number | null }[] };
/** The last hit, in words. */
type News = { text: string; key: number };

const PACES = [["Stop", 0], ["Slow", 0.5], ["Fast", 2]] as const;
/** Milliseconds of darkness between the lights going out and the globe catching fire. */
const DARK = 1150;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** What a force is up to, in a few words. */
function stateOf(f: Force, now: number): string {
  if (f.kind === "warships") return f.track ? `${plural(Math.max(1, Math.ceil(f.left / RULES.warships.knots / 24)), "day")} away` : "blockading";
  if (f.kind === "mines") return f.known ? "found" : "not found yet";
  if (f.kind === "submarine") return f.known ? "hunting" : "unseen";
  if (f.kind === "hurricane") return `${Math.round(f.nm / 10) * 10} miles wide`;
  return `${plural(Math.max(1, Math.ceil(f.ends - now)), "day")} left`;
}

export default function Chaos({ world, lanes, run, lit, from, onTrouble, onLeave }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null), earth = useRef<Earth | null>(null), down = useRef<{ x: number; y: number; far: number } | null>(null);
  const [ready, setReady] = useState(false), [shown, setShown] = useState(false), [pace, setPace] = useState(0.5);
  const [tool, setTool] = useState<Tool>("nuke");
  const [panel, setPanel] = useState<Panel | null>(null), [news, setNews] = useState<News | null>(null), [working, setWorking] = useState(false);
  const nameOf = useMemo(() => namer(world, run), [world, run]);
  const [trial, setTrial] = useState<Challenge | null>(null), [over, setOver] = useState<Result | null>(null), [listing, setListing] = useState(false);
  const [kept, setKept] = useState<Record<string, Result>>(results), [muted, setMuted] = useState(sound.muted);
  const trialNow = useRef<Challenge | null>(null);
  const salvo = useRef({ kind: "", n: 0, sunk: 0, tankers: 0, t: 0 }); // several hits told as one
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
    if (process.env.NODE_ENV === "development") Object.assign(window, { chaos: c, sound }); // for looking inside while building
    const size = new ResizeObserver(() => c.resize());
    size.observe(el);
    c.onCrew = (sent) => setNews({ key: performance.now(), text: sent === "no oil" ? "No loose oil there to clean up." : sent === "no crew" ? "All the crews are out. Wait for one to finish."
      : `A crew has sailed from the nearest port. It needs ${Math.max(1, Math.round(sent.days))} ${sent.days < 1.5 ? "day" : "days"}.` });
    c.onSound = (e, spot) => sound.play(e, spot);
    c.onClean = (at, left) => setNews({ key: performance.now(), text: `${nameOf(at)}: the oil is up and the shore is clean.${left ? "" : " None is left at sea."}` });
    c.onSpent = () => {
      sound.play("refuse");
      setNews({ key: performance.now(), text: "None of those left in this challenge." });
    };
    c.onUsed = () => { if (c.game) setPace((p) => p || 0.5); }; // the clock waits for the first move
    c.onOver = (result) => {
      const t = trialNow.current;
      if (!t) return;
      setPace(0);
      setOver(result);
      setKept(keep(t, result));
      sound.play(result.stars ? "won" : "lost");
    };
    const say = (text: string) => setNews({ key: performance.now(), text }), n = run.oneMarkIs;
    const losses = (sunk: number, tankers: number, at?: V3) => (sunk ? ` ${plural(sunk * n, "ship")} sunk.` : "") + (tankers ? ` ${tankers * n} were tankers.` : "")
      + (tankers && at && !c.oil.current(...toDegrees(at)) ? " No buoy has measured the current here, so the oil only spreads." : "");
    c.onHit = ({ kind, at, closure, sunk, tankers }) => {
      const many = { warhead: "Cluster", meteor: "Meteors", burn: "Laser" }[kind as string], s = salvo.current;
      if (many) {
        const on = s.kind === kind && performance.now() - s.t < 4000;
        salvo.current = { kind, n: on ? s.n + 1 : 1, sunk: (on ? s.sunk : 0) + sunk, tankers: (on ? s.tankers : 0) + tankers, t: performance.now() };
        return say(`${many}: ${plural(salvo.current.n, "hit")}.${losses(salvo.current.sunk, salvo.current.tankers)}`);
      }
      const { nm, days } = BLASTS[kind];
      say(`${nameOf(at)}: ${closure.lanes.size ? `closed for ${days} days.` : `no sea lane within ${nm} miles.`}${losses(sunk, tankers, at)}`);
    };
    c.onForce = (kind, at, sent) => {
      if (typeof sent !== "object") sound.play("refuse");
      if (sent === "needs water") return say("That needs open water.");
      if (sent === "no group") return say("All three groups of warships are out. Recall one first.");
      if (kind === "warships") say(`Warships have sailed for ${nameOf(at)}. They need ${plural(Math.max(1, Math.round(sent.days)), "day")}.`);
      if (kind === "mines") say(`${nameOf(at)}: mines laid. No ship knows yet.`);
      if (kind === "submarine") say(`${nameOf(at)}: a submarine is on the hunt.`);
      if (kind === "hurricane") say(`${nameOf(at)}: a hurricane is forming.`);
      if (kind === "tsunami") say(`${nameOf(at)}: the sea floor has slipped. The wave is running.`);
    };
    const listen = () => {
      c.forces.onNews = (x) => {
        if (x.what === "mine") say(`${nameOf(x.at)}: a ship has found the mines.${losses(x.wrecks.length, x.tankers)} The rest keep away.`);
        else if (x.what === "torpedo") say(`${nameOf(x.at)}: torpedoed.${losses(x.wrecks.length, x.tankers)}`);
        else if (x.what === "storm") say(`${nameOf(x.at)}: caught in the storm.${losses(x.wrecks.length, x.tankers)}`);
        else if (x.what === "blockade") say(`${nameOf(x.at)}: blockaded. Nothing gets past until the warships go.`);
        else if (x.what === "caught") say(`${nameOf(x.at)}: warships have caught the submarine.`);
        else if (x.what === "swept") say(`${nameOf(x.at)}: warships have cleared the mines.`);
        else if (x.what === "flood") say(`The wave will shut ${plural(x.ports, "port")} for ${RULES.tsunami.days} days.`);
      };
    };
    c.load().then(() => {
      if (gone) return;
      listen();
      setReady(true);
    }).catch((e) => !gone && told.current.onTrouble(e instanceof Error ? e.message : String(e)));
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
    if (start) setTimeout(() => sound.play("alarm"), 350);
    const wait = setTimeout(() => {
      if (start) sound.play("ignite");
      earth.current?.start(start);
      setShown(true);
    }, start ? DARK : 0);
    const read = () => {
      const c = earth.current;
      if (!c) return;
      setPanel({
        game: c.game && { value: c.game.value, stars: c.game.stars, daysLeft: c.game.daysLeft, left: { ...c.game.left } },
        day: c.fleet.now, bill: { ...c.fleet.bill }, settled: c.settled,
        shut: c.fleet.closures.filter((x) => !x.loose).map((x) => ({ id: x.id, name: x.name ?? x.at!, left: x.until - c.fleet.now, of: x.until - x.from })).sort((a, b) => b.id - a.id),
        loose: c.forces.all.map((f) => ({ id: f.id, name: ARSENAL.find((w) => w.id === f.kind)!.name, state: stateOf(f, c.fleet.now), recall: f.kind === "warships" })),
        oil: c.oil.showing ? { area: c.oil.area, shore: c.oil.black, lanes: c.oil.shut, crews: c.oil.crews.map((x) => ({ days: x.since === null ? x.left / OIL.knots / 24 : null })) } : null,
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

  // a shared link gives no click to start the sound with, so the first one here does
  useEffect(() => {
    if (!lit) return;
    const wake = () => sound.wake(), hide = () => sound.hush(document.hidden);
    addEventListener("pointerdown", wake);
    addEventListener("keydown", wake);
    document.addEventListener("visibilitychange", hide);
    return () => {
      removeEventListener("pointerdown", wake);
      removeEventListener("keydown", wake);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [lit]);

  const choose = useCallback((t: Tool) => {
    const left = earth.current?.game?.left;
    if (left && !left[t]) return void sound.play("refuse");
    sound.play("tick");
    setTool(t);
  }, []);
  const silence = useCallback(() => {
    sound.wake();
    sound.mute(!sound.muted);
    sound.play("tick");
    setMuted(sound.muted);
  }, []);
  /** Starts a challenge, or goes back to doing as you please. */
  const begin = useCallback((c: Challenge | null) => {
    trialNow.current = c;
    earth.current?.play(c);
    setTrial(c);
    setOver(null);
    setListing(false);
    setNews(c && { key: performance.now(), text: "The clock starts with your first move." });
    setPace(c ? 0 : 0.5);
    if (c) setTool(ARSENAL.find((w) => c.kit[w.id])!.id);
  }, []);
  const again = useCallback(() => {
    if (trialNow.current) return begin(trialNow.current);
    earth.current?.reset();
    setNews(null);
  }, [begin]);

  useEffect(() => {
    if (!lit) return;
    const press = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector("dialog[open]")) return;
      if (e.key === " " && !(e.target as HTMLElement).closest("button, a, input")) setPace((p) => (p ? 0 : 0.5));
      else if (e.key.toLowerCase() === "r") again();
      else if (e.key.toLowerCase() === "m") silence();
      else if (ARSENAL.some((w) => w.key === e.key.toLowerCase())) choose(ARSENAL.find((w) => w.key === e.key.toLowerCase())!.id);
      else if (e.key.startsWith("Arrow") && !(e.target as HTMLElement).closest("input")) {
        earth.current?.grab(true);
        earth.current?.turn(e.key === "ArrowLeft" ? 24 : e.key === "ArrowRight" ? -24 : 0, e.key === "ArrowUp" ? 24 : e.key === "ArrowDown" ? -24 : 0);
        earth.current?.grab(false);
      } else if (e.key === "Enter" && earth.current?.settled && !(e.target as HTMLElement).closest("button, a")) earth.current.click(innerWidth / 2, innerHeight / 2); // the middle of the view
      else return;
      e.preventDefault();
    };
    addEventListener("keydown", press);
    return () => removeEventListener("keydown", press);
  }, [lit, again, choose, silence]);

  const at = (e: React.PointerEvent): [number, number] => {
    const box = e.currentTarget.getBoundingClientRect();
    return [e.clientX - box.left, e.clientY - box.top];
  };
  const n = run.oneMarkIs, b = panel?.bill, on = shown && !!panel?.settled;
  const tonnes = flat((b?.fuel ?? 0) * n), late = flat((b?.containerDays ?? 0) * n);
  const rows = Math.max(trial ? 1 : 2, (panel?.oil ? 4 : 9) - (trial ? 3 : 0) - (panel?.loose.length ?? 0)); // closures listed, leaving room for the oil and the rest
  const shut = new Map<string, { left: number; of: number; n: number }>(); // several hits on one place make one line
  for (const c of panel?.shut ?? []) {
    const name = typeof c.name === "string" ? c.name : nameOf(c.name), was = shut.get(name);
    shut.set(name, was ? { ...(c.left > was.left ? c : was), n: was.n + 1 } : { left: c.left, of: c.of, n: 1 });
  }
  // the ones that can be called off come first, and any that are alike share a line
  const loose = (panel?.loose ?? []).filter((f) => f.recall).map((f) => ({ ...f, n: 1 }));
  for (const f of (panel?.loose ?? []).filter((x) => !x.recall)) {
    const same = loose.find((x) => x.name === f.name && x.state === f.state && !x.recall);
    if (same) same.n++;
    else loose.push({ ...f, n: 1 });
  }
  const chosen = ARSENAL.find((w) => w.id === tool)!;
  const count = (v = 0) => (v * n).toLocaleString("en-GB");
  return (
    <section className="chaos" data-lit={lit || undefined} data-shown={shown || undefined} data-on={on || undefined} data-tool={tool} aria-label="Chaos mode" inert={!lit}>
      <canvas ref={canvas} aria-label="The Earth. Click to fire at it. The figures beside it give the results in text."
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          down.current = { x: e.clientX, y: e.clientY, far: 0 };
          earth.current?.grab(true);
          if (tool === "laser" && earth.current?.settled) earth.current.burn(...at(e));
        }}
        onPointerMove={(e) => {
          const d = down.current;
          if (!d) return;
          const dx = e.clientX - d.x, dy = e.clientY - d.y;
          d.far += Math.hypot(dx, dy);
          if (tool === "laser") earth.current?.burn(...at(e));
          else if (d.far > 5) earth.current?.turn(dx, dy);
          d.x = e.clientX;
          d.y = e.clientY;
        }}
        onPointerUp={(e) => {
          const d = down.current;
          down.current = null;
          earth.current?.grab(false);
          earth.current?.burn(null);
          if (d && d.far <= 5 && earth.current?.settled) earth.current.click(...at(e));
        }}
        onPointerCancel={() => { down.current = null; earth.current?.grab(false); earth.current?.burn(null); }} />

      <div className="hud" inert={!on}>
        <header>
          <b>Chaos mode</b>
          <p>A game. The sea lanes and what ships do about it are worked out; the weapons are made up.</p>
          <button type="button" onClick={() => { sound.play("tick"); setListing(true); }}>Challenges</button>
          <button type="button" className="mute" aria-pressed={muted} onClick={silence}>
            <svg viewBox="0 0 24 24" aria-hidden><path d={muted ? "M4 9H8L13 5V19L8 15H4ZM17 9L22 15M22 9L17 15" : "M4 9H8L13 5V19L8 15H4ZM16 9C17.5 10.5 17.5 13.5 16 15M18.5 6.5C22 9.5 22 14.5 18.5 17.5"} /></svg>
            {muted ? "Sound off" : "Sound on"}
          </button>
          <button type="button" onClick={() => { sound.play("shut"); again(); }}>Start again</button>
          <button type="button" className="solid" onClick={onLeave}>Leave</button>
        </header>

        <div className="shut">
          {trial && panel?.game && (
            <div className="trial">
              <h2>{trial.name} <Stars n={panel.game.stars} /></h2>
              <p>{trial.brief}</p>
              <p className="now"><b>{amount(trial, panel.game.value)}</b> <span>{plural(Math.ceil(panel.game.daysLeft), "day")} left</span></p>
              <p className="goals">{lessIsBetter(trial) ? "Stay under" : "Stars at"} {trial.goals.map((g) => (trial.unit === "dollars" ? dollars(g) : short(g))).join(", ")}</p>
              <button type="button" onClick={() => begin(null)}>Give up</button>
            </div>
          )}
          {news && <p key={news.key} className="news" aria-live="polite">{news.text}</p>}
          {!!loose.length && (
            <ul className="loose" aria-label="Loose in the world">
              {loose.map((f) => (
                <li key={f.id}><span>{f.name}{f.n > 1 && ` ×${f.n}`}</span><span>{f.state}{f.recall && <button type="button" onClick={() => earth.current?.forces.remove(f.id)}>Recall</button>}</span></li>
              ))}
            </ul>
          )}
          <h2>Closed water</h2>
          {shut.size ? (
            <ul>
              {[...shut].slice(0, rows).map(([name, c]) => (
                <li key={name}><i style={{ width: `${(c.left / c.of) * 100}%` }} /><span>{name}{c.n > 1 && ` ×${c.n}`}</span><span>{plural(Math.ceil(c.left), "day")}</span></li>
              ))}
            </ul>
          ) : <p>{panel?.loose.length ? "Nothing with an end date." : "All open. Hit a strait and watch the ships turn round."}</p>}
          {shut.size > rows && <p>And {shut.size - rows} more.</p>}
          {panel?.oil && (
            <div className="slick">
              <h2>Oil</h2>
              <dl>
                <div><dt>Sea under it</dt><dd>{short(panel.oil.area)} sq miles</dd></div>
                <div><dt>Coast blackened</dt><dd>{short(panel.oil.shore)} miles</dd></div>
                <div><dt>Sea lanes shut</dt><dd>{short(panel.oil.lanes)} miles</dd></div>
                {(!trial || trial.kit.clean) && Array.from({ length: OIL.crews }, (_, i) => panel.oil!.crews[i]).map((c, i) => (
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
          <div className="captions">
          <ul className="key" aria-label={`Ships. Each dot is ${n}.`}>
            {SHIPS.map((x) => <li key={x.key}><i style={{ background: x.colour }} />{x.plural}</li>)}
            <li><svg viewBox="0 0 10 18" aria-hidden><path d="M5 0C8 5 8 9 8 18H2C2 9 2 5 5 0Z" /></svg>Warships</li>
          </ul>
          <p className="hint" aria-live="polite"><b>{chosen.name}.</b> {chosen.does}</p>
          </div>
          <p className="date"><span>Day</span> <Drums quick text={String(Math.floor(panel?.day ?? 0) + 1).padStart(3, "0")} /></p>
          <Arsenal tool={tool} onTool={choose} left={trial ? panel?.game?.left ?? trial.kit : null} />
          <fieldset className="steps">
            <legend className="unseen">Speed</legend>
            {PACES.map(([name, v]) => (
              <label key={name}><input type="radio" name="chaos-pace" checked={pace === v} onChange={() => { sound.play("detent"); setPace(v); }} /><span>{name}</span></label>
            ))}
          </fieldset>
        </footer>
      </div>
      {listing && <ChallengeList kept={kept} onPick={begin} close={() => setListing(false)} />}
      {trial && over && (
        <ChallengeOver key={trial.id} challenge={trial} result={over} best={kept[trial.id] ?? over} onAgain={() => begin(trial)} onNext={begin}
          onList={() => { begin(null); setListing(true); }} close={() => trialNow.current === trial && over && begin(null)} />
      )}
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
