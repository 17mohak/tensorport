"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { canRun, EngineOffline, keyOf, linkFor, loadLive, loadNow, loadRange, loadRun, loadStatics, parseLink, type Ask, type Live, type Now, type Range, type Run, type Target } from "@/lib/data";
import { date, mean } from "@/lib/format";
import { Globe, type Frame } from "@/lib/globe";
import { sums } from "@/lib/money";
import { project, RAD } from "@/lib/project";
import type { Facts } from "@/lib/facts";
import { Bezel, type BezelHandle } from "./Bezel";
import { Controls } from "./Controls";
import { Figures, type Move } from "./Figures";
import { Hero, Proof } from "./Landing";
import { tooSmall } from "./RedSwitch";
import { ShipCard } from "./ShipCard";
import { Legend } from "./Legend";
import { NAME } from "@/lib/name";
import { Logo } from "./Logo";
import { Timeline } from "./Timeline";
import { Tour, type Step } from "./Tour";
import { burnSums, Today } from "./Today";
import { Workings } from "./Workings";

declare global {
  interface Window { mohakTrack?: (action: string) => void } // from mohak.codes/t.js, see layout.tsx
}

type Stage = "landing" | "diving" | "live" | "leaving" | "chaos";
/** Fetched only once someone turns the key. */
const Chaos = dynamic(() => import("./Chaos"), { ssr: false });
const inChaos = () => new URLSearchParams(location.search).get("view") === "chaos";
/** How far into the dive the panels start building themselves round the map. */
const PANELS_AT = 0.7;
const FACING = 30; // the longitude live mode opens on, with Africa in the middle

type Statics = Awaited<ReturnType<typeof loadStatics>>;

const FIRST: Ask = { close: [1], days: 30, share: 100, speed: 0, seed: 7 };

const TOURED = "tensorport-toured";
/** The opening shows the logo (data-boot="wait"), then the globe alone ("draw"), then everything. layout.tsx starts it. */
const LOGO_FOR = 1100; // milliseconds from the start of the visit, so the needle is seen to settle

const toured = () => { try { return localStorage.getItem(TOURED) !== null; } catch { return false; } };

/** Chokepoints labelled at all times on a wide screen; the rest are named on hover. */
const NAMED = new Set([1, 2, 4, 5, 6, 7, 8]);

/** The prepared closures in words, such as "Suez Canal for 6 or 30 days", or in short when every one is ready. */
function listReady({ ready, world }: Statics): string {
  const days = new Map<string, string[]>();
  for (const key of ready) {
    const m = /^c(\d+)-d(\d+)-a100-v0-s7$/.exec(key);
    if (m) days.set(m[1], [...(days.get(m[1]) ?? []), m[2]]);
  }
  if (days.size === world.chokepoints.length) return "any one chokepoint, for 6 to 90 days";
  return [...days].map(([g, d]) => `${world.chokepoints[Number(g) - 1].name} for ${d.join(" or ")} days`).join(", ");
}

export function Simulator({ facts }: { facts: Facts }) {
  const [stage, setStage] = useState<Stage>("landing");
  const stageNow = useRef<Stage>("landing");
  const bezel = useRef<BezelHandle>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const marks = useRef(new Map<number, HTMLElement>());
  const storms = useRef(new Map<string, HTMLElement>());
  const card = useRef<HTMLDivElement>(null);
  const globe = useRef<Globe | null>(null);
  const [statics, setStatics] = useState<Statics | null>(null);
  const [target, setTarget] = useState<Target>({ kind: "normal" });
  const [run, setRun] = useState<Run | null>(null);
  const [range, setRange] = useState<{ key: string; range: Range } | null>(null);
  const [live, setLive] = useState<Live | null>(null);
  const [now, setNow] = useState<Now | null>(null);
  /** Ship types picked to be drawn in colour, and the one pointed at. One bit each. */
  const [lit, setLit] = useState(0);
  const [tried, setTried] = useState(0);
  const [working, setWorking] = useState(false);
  const [day, setDay] = useState(0);
  const [pace, setPace] = useState(0);
  const [flat, setFlat] = useState(false);
  const [busy, setBusy] = useState(true);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [watched, setWatched] = useState<{ key: string; gate: number } | null>(null);
  const [leg, setLeg] = useState<{ key: string; ship: number } | null>(null);
  const [copied, setCopied] = useState(false);
  const wanted = useRef(0);
  /** The short tour, offered the first time someone comes in from the landing page. */
  const [tour, setTour] = useState<Step>(0);
  const offer = useRef(false);
  /** Ordinary traffic, for chaos mode, from when the key is turned. */
  const [armed, setArmed] = useState<Run | null>(null);
  const [fuse, setFuse] = useState<string | null>(null);
  const [visits, setVisits] = useState(0); // the cover is shut again after each one

  // keep the last frame's details where the drawing loop can reach them without a render
  const runNow = useRef<Run | null>(null);
  const shipNow = useRef<number | null>(null);
  const drawn = useRef(-1);

  const moveTo = useCallback((next: Stage) => {
    stageNow.current = next;
    setStage(next);
  }, []);

  const place = useCallback((frame: Frame) => {
    const { view, time, dive } = frame;
    bezel.current?.update(frame);
    if (frame.clear && document.documentElement.dataset.boot === "draw") delete document.documentElement.dataset.boot;
    if (stageNow.current === "diving" && dive >= PANELS_AT) {
      moveTo("live");
      if (offer.current) setTour(1);
      offer.current = false;
    }
    if (stageNow.current === "leaving" && dive <= 0.3) moveTo("landing");
    const put = (el: HTMLElement | null | undefined, lon: number, lat: number) => {
      if (!el) return;
      const p = project(view, lon, lat);
      el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
      const on = p.facing > 0.12 && p.x > 0 && p.x < view.width && p.y > 0 && p.y < view.height;
      el.style.opacity = on ? "1" : "0";
      el.style.pointerEvents = on ? "" : "none";
    };
    for (const el of marks.current.values()) put(el, Number(el.dataset.lon), Number(el.dataset.lat));
    for (const el of storms.current.values()) put(el, Number(el.dataset.lon), Number(el.dataset.lat));
    if (card.current?.dataset.lon) put(card.current, Number(card.current.dataset.lon), Number(card.current.dataset.lat));
    const step = Math.floor(time * 10); // the page follows ten times a day, the canvas on every frame
    if (step !== drawn.current) {
      drawn.current = step;
      setDay(time);
      if (runNow.current && time >= runNow.current.days - 0.01 && runNow.current.closed.length) setPace(0);
    }
  }, [moveTo]);

  const open = useCallback(async (next: Target, data: Statics, from: number | null, view: boolean | null) => {
    const turn = ++wanted.current;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    setTarget(next);
    setBusy(true);
    setTrouble(null);
    setLeg(null);
    shipNow.current = null;
    try {
      const r = await loadRun(next, data.ready, data.lanes);
      if (turn !== wanted.current) return;
      const g = globe.current;
      if (!g) return;
      const fresh = !runNow.current || stageNow.current !== "live";
      runNow.current = r;
      g.show(r);
      g.seek(from ?? (r.closed.length ? Math.max(0, r.from - 1.5) : 0));
      setRun(r);
      if (r.closed.length) {
        const c = data.world.chokepoints[r.closed[0] - 1];
        g.face(r.closed[0] === 2 ? -80 : c.lon + 12, c.lat);
      }
      const toMap = view ?? (fresh || g.flat); // a new scenario keeps the reader's globe or map
      if (toMap !== g.flat) g.setFlat(toMap);
      setFlat(toMap);
      setPace(still ? 0 : r.closed.length ? 2 : 1);
      if (next.kind === "ask" && !r.range)
        loadRange(next.ask).then((x) => x && turn === wanted.current && setRange({ key: r.key, range: x }));
      return true;
    } catch (e) {
      if (turn !== wanted.current) return;
      setTrouble(e instanceof EngineOffline
        ? `That closure has to be simulated, and the engine is not answering. These are ready without it: ${listReady(data)}.`
        : `That did not work: ${e instanceof Error ? e.message : e}`);
      if (!runNow.current && next.kind !== "normal") { // a link that cannot be opened still gets ordinary traffic
        const calm = await loadRun({ kind: "normal" }, data.ready, data.lanes).catch(() => null);
        if (!calm || turn !== wanted.current || !globe.current) return;
        runNow.current = calm;
        globe.current.show(calm);
        setRun(calm);
        setTarget({ kind: "normal" });
        setPace(still ? 0 : 1);
      }
    } finally {
      if (turn === wanted.current) setBusy(false);
    }
  }, []);

  useEffect(() => {
    let gone = false;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const resize = new ResizeObserver(() => globe.current?.resize());
    requestAnimationFrame(() => requestAnimationFrame(() => { document.documentElement.dataset.ready = ""; })); // the logo is up: paint the rest behind it
    loadStatics().then((data) => {
      if (gone || !canvas.current) return;
      const chaos = inChaos() && !tooSmall(), direct = location.search !== "" && !inChaos();
      globe.current = new Globe(canvas.current, data.lanes, data.coast, still, !direct, place);
      if (direct) moveTo("live");
      else if (chaos) {
        moveTo("chaos");
        globe.current.asleep = true;
        loadRun({ kind: "normal" }, data.ready, data.lanes).then((r) => !gone && setArmed(r), () => {});
      } else delete document.documentElement.dataset.direct; // left over when someone came by a shared link first
      resize.observe(canvas.current);
      setStatics(data);
      const link = parseLink(location.search);
      open(link.target, data, link.day, direct ? link.flat : null).finally(() => {
        const page = document.documentElement, full = page.dataset.boot === "wait";
        setTimeout(() => {
          if (gone) return;
          const centred = page.dataset.boot === "wait"; // unless it took so long that the page went ahead without it
          if (centred) page.dataset.boot = "draw";
          globe.current?.raise(centred);
        }, full ? Math.max(0, LOGO_FOR - performance.now()) : 0);
      });
      const opened = wanted.current;
      loadLive().then((l) => !gone && setLive(l));
      loadNow().then(({ now: n, newer }) => {
        if (gone) return;
        setNow(n);
        // newer counts than the files this page came with: draw today's traffic again, unless the reader has moved on
        if (newer && link.target.kind !== "replay" && wanted.current === opened && globe.current)
          open(link.target, data, runNow.current ? globe.current.time : link.day, globe.current.flat);
        if (link.data && n && link.data !== n.to && link.target.kind === "ask")
          setTrouble(`This link was made with counts up to ${date(link.data)}. The figures now use counts up to ${date(n.to)}, so they may differ.`);
      });
    }).catch((e) => {
      if (gone) return;
      delete document.documentElement.dataset.boot;
      setBusy(false);
      setTrouble(e instanceof Error ? e.message : "The page could not load its data.");
    });
    return () => {
      gone = true;
      resize.disconnect();
      globe.current?.destroy();
      globe.current = null;
    };
  }, [moveTo, open, place]);

  useEffect(() => {
    if (globe.current) globe.current.pace = pace;
  }, [pace, run]);

  useEffect(() => {
    if (!globe.current) return;
    globe.current.lit = lit | tried;
    globe.current.redraw();
  }, [lit, tried, statics]);

  // new marks appear after a render, so place them once more
  useEffect(() => globe.current?.redraw(), [statics, live, leg, flat, stage]);

  const seek = useCallback((d: number) => globe.current?.seek(d), []);
  const unroll = useCallback((to: boolean) => {
    globe.current?.setFlat(to);
    setFlat(to);
  }, []);
  const go = useCallback((next: Target) => {
    if (!statics) return;
    // someone who goes ahead of the tour is not told it is an ordinary day: it catches up, or bows out
    setTour((t) => (t !== 1 || next.kind === "normal" ? t : next.kind === "ask" && keyOf(next.ask) === keyOf(FIRST) ? 2 : 0));
    open(next, statics, null, null).then((shown) => shown && next.kind !== "normal" && window.mohakTrack?.(next.kind === "ask" ? "closed" : "replayed"));
  }, [open, statics]);

  const enter = useCallback(() => {
    if (!globe.current || stageNow.current !== "landing") return;
    history.pushState(null, "", "?view=map");
    offer.current = !toured();
    const dive = () => {
      if (stageNow.current !== "landing") return;
      moveTo("diving");
      setFlat(true);
      globe.current?.enter(FACING);
    };
    if (scrollY < 4) return dive();
    // from further down the page, come back up first so the whole dive is seen
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    scrollTo({ top: 0, behavior: still ? "auto" : "smooth" });
    const start = performance.now();
    const wait = () => (scrollY < 4 || performance.now() - start > 1500 ? dive() : requestAnimationFrame(wait));
    requestAnimationFrame(wait);
  }, [moveTo]);

  const arm = useCallback(() => {
    setFuse(null);
    if (statics) loadRun({ kind: "normal" }, statics.ready, statics.lanes).then(setArmed, () => setFuse("Its data did not load."));
  }, [statics]);

  const ignite = useCallback(() => {
    if (stageNow.current !== "landing") return;
    scrollTo(0, 0);
    moveTo("chaos");
  }, [moveTo]);

  /** Out of chaos mode, back to the landing page. */
  const putOut = useCallback(() => {
    delete document.documentElement.dataset.direct;
    setArmed(null);
    setVisits((v) => v + 1);
    if (globe.current) {
      globe.current.asleep = false;
      globe.current.redraw();
    }
    moveTo("landing");
  }, [moveTo]);

  /** Where the landing page's globe stands now. It stops there, and chaos mode's globe takes over. */
  const stand = useCallback(() => {
    const g = globe.current;
    if (!g || g.asleep) return null;
    const v = g.view();
    g.asleep = true;
    return { lon: v.lon / RAD, lat: v.lat / RAD, scale: v.scale, x: v.shiftX, y: v.shiftY };
  }, []);

  const leave = useCallback(() => {
    if (!globe.current || !statics || stageNow.current === "landing" || stageNow.current === "leaving") return;
    delete document.documentElement.dataset.direct;
    moveTo("leaving");
    globe.current.leave();
    if (runNow.current?.key !== "normal") open({ kind: "normal" }, statics, null, null);
    setLeg(null);
    setTrouble(null);
  }, [moveTo, open, statics]);

  // the browser's back and forward buttons fly the same way
  useEffect(() => {
    const travel = () => {
      if (stageNow.current === "chaos") putOut();
      if (location.search === "") return leave();
      if (!statics || !globe.current) return;
      if (inChaos()) {
        if (tooSmall()) return;
        arm();
        return ignite();
      }
      const link = parseLink(location.search);
      if (stageNow.current === "landing") {
        moveTo("diving");
        setFlat(true);
        globe.current.enter(FACING);
      }
      if (link.target.kind !== "normal") open(link.target, statics, link.day, link.flat);
    };
    addEventListener("popstate", travel);
    return () => removeEventListener("popstate", travel);
  }, [arm, ignite, leave, moveTo, open, putOut, statics]);

  const ask = useMemo(() => (target.kind === "ask" ? target.ask : null), [target]);

  const toggle = useCallback((gate: number) => {
    const now = ask ?? { ...FIRST, close: [] };
    const close = now.close.includes(gate) ? now.close.filter((g) => g !== gate) : [...now.close, gate].slice(-4);
    if (!close.length) return go({ kind: "normal" });
    const next = { ...now, close };
    // with no engine to work out several at once, picking another chokepoint swaps it for the one that is closed
    go({ kind: "ask", ask: statics && close.length > 1 && !canRun(next, statics.ready) ? { ...FIRST, days: now.days, close: [gate] } : next });
  }, [ask, go, statics]);

  const endTour = useCallback(() => {
    setTour(0);
    try { localStorage.setItem(TOURED, "1"); } catch { /* private window: it is simply offered again */ }
  }, []);

  const can = useCallback((a: Ask) => !!statics && canRun(a, statics.ready), [statics]);

  const togglePlay = useCallback(() => {
    const g = globe.current, r = runNow.current;
    if (g && r && g.time >= r.days - 0.01) g.seek(0);
    setPace((p) => (p ? 0 : r?.closed.length ? 2 : 1));
  }, []);

  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest("input, select, textarea")) return;
      const g = globe.current, r = runNow.current;
      if (!g || !r || stageNow.current !== "live" || document.querySelector("dialog[open]")) return;
      const onButton = (e.target as HTMLElement).closest("button, a");
      if (e.key === " " && !onButton) togglePlay();
      else if (e.key === "ArrowRight") seek(Math.min(r.days - 0.01, g.time + 1));
      else if (e.key === "ArrowLeft") seek(Math.max(0, g.time - 1));
      else if (e.key.toLowerCase() === "m") unroll(!g.flat);
      else if (e.key === "+" || e.key === "=") g.zoomBy(1.25);
      else if (e.key === "-") g.zoomBy(0.8);
      else if (e.key === "Escape") {
        setLeg(null);
        endTour();
      }
      else return;
      e.preventDefault();
    };
    addEventListener("keydown", press);
    return () => removeEventListener("keydown", press);
  }, [endTour, seek, togglePlay, unroll]);

  useEffect(() => {
    const title = document.title;
    const look = () => { document.title = document.hidden ? "Nobody on the bridge" : title; };
    document.addEventListener("visibilitychange", look);
    return () => {
      document.removeEventListener("visibilitychange", look);
      document.title = title;
    };
  }, []);

  // the opening goes faster for anyone who starts using the page
  useEffect(() => {
    const hurry = () => globe.current?.hurry();
    const signs = ["pointerdown", "keydown", "wheel", "touchmove"] as const;
    signs.forEach((s) => addEventListener(s, hurry, { passive: true }));
    return () => signs.forEach((s) => removeEventListener(s, hurry));
  }, []);

  // dragging, pinching and picking a ship
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const moved = useRef(0);
  const at = (e: React.PointerEvent) => {
    const b = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - b.left, y: e.clientY - b.top };
  };
  const down = (e: React.PointerEvent) => {
    canvas.current?.setPointerCapture(e.pointerId);
    fingers.current.set(e.pointerId, at(e));
    moved.current = 0;
  };
  const move = (e: React.PointerEvent) => {
    const was = fingers.current.get(e.pointerId), now = at(e);
    if (!was) return void (e.pointerType === "mouse" && globe.current?.shy(now));
    moved.current += Math.hypot(now.x - was.x, now.y - was.y);
    const other = [...fingers.current].find(([id]) => id !== e.pointerId)?.[1];
    if (other && stageNow.current === "live") globe.current?.zoomBy(Math.hypot(now.x - other.x, now.y - other.y) / Math.max(1, Math.hypot(was.x - other.x, was.y - other.y)));
    else globe.current?.drag(now.x - was.x, now.y - was.y);
    fingers.current.set(e.pointerId, now);
  };
  const up = (e: React.PointerEvent) => {
    const was = fingers.current.get(e.pointerId);
    fingers.current.delete(e.pointerId);
    globe.current?.letGo();
    if (!was || moved.current > 6 || stageNow.current !== "live" || e.type === "pointercancel") return;
    const found = globe.current?.pick(was.x, was.y, e.pointerType === "mouse" ? 12 : 22) ?? null, r = runNow.current;
    shipNow.current = found === null || !r ? null : r.legShip[found];
    setLeg(found === null || !r ? null : { key: r.key, ship: r.legShip[found] });
  };
  useEffect(() => {
    const el = canvas.current;
    const wheel = (e: WheelEvent) => {
      if (stageNow.current !== "live") return; // on the landing page the wheel scrolls
      e.preventDefault();
      globe.current?.zoomBy(Math.exp(-e.deltaY * 0.0012));
    };
    el?.addEventListener("wheel", wheel, { passive: false });
    return () => el?.removeEventListener("wheel", wheel);
  }, []);

  const share = async () => {
    const url = location.origin + location.pathname + linkFor(target, globe.current?.time ?? 0, flat, run?.fittedTo);
    history.replaceState(null, "", url);
    await navigator.clipboard?.writeText(url).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }, () => {});
  };

  /** Chokepoints whose traffic changed most while the closure lasted. */
  const moves: Move[] = useMemo(() => {
    if (!run || !statics || !run.closed.length) return [];
    const replay = !!run.observed;
    const a = replay ? run.days - 60 : run.from + (run.to - run.from) / 3, b = run.to;
    return statics.world.chokepoints.map((c, i) => ({
      gate: c.id, name: c.name,
      before: replay ? mean(run.observed![i], 0, run.from) : mean(run.normal[i], a, b),
      after: mean(run.model[i], a, b),
      seen: replay ? mean(run.observed![i], a, b) : null,
    })).filter((m) => !run.closed.includes(m.gate) && m.before > 2)
      .sort((x, y) => Math.abs(y.after - y.before) - Math.abs(x.after - x.before)).slice(0, 4);
  }, [run, statics]);

  const watch = watched && run && watched.key === run.key ? watched.gate
    : run?.observed ? (run.closed[0] === 6 ? 5 : 7) : // where each replay is best judged
      moves.find((m) => m.after > m.before)?.gate ?? run?.closed[0] ?? 1;
  const inLive = stage === "live";
  const cps = statics?.world.chokepoints;
  const shownRange = run?.range ?? (range && run && range.key === run.key ? range.range : null);

  return (
    <>
    <div className="boot" aria-hidden><Logo /><p>Finding north.</p></div>
    <main className="app" data-stage={stage} data-tour={(inLive && tour) || undefined}>
      <header className="top">
        <Link className="name" href="/" onClick={(e) => {
          if (e.ctrlKey || e.metaKey || e.shiftKey) return;
          e.preventDefault();
          if (stageNow.current === "landing") return scrollTo({ top: 0 });
          history.pushState(null, "", location.pathname);
          leave();
        }}><Logo />{NAME}</Link>
        <nav aria-label="Pages">
          <a href="/model/">How wrong is it?</a>
          <a className="more" href="/story/">How it was built</a>
          <a className="code" href="https://github.com/17mohak/tensorport">Read the code</a>
          <a className="more by" href="https://mohak.codes">By Mohak Mandwani</a>
        </nav>
        <nav className="tools" aria-label="View" inert={!inLive}>
          <button type="button" onClick={share}>{copied ? "Link copied" : "Copy link"}</button>
          <button type="button" className="solid" aria-pressed={flat} onClick={() => unroll(!flat)}>{flat ? "Roll up" : "Unroll"}</button>
        </nav>
      </header>

      <div className="stage">
        <canvas ref={canvas} aria-label="World map of simulated shipping. The figures beside it give the same results in text."
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={() => globe.current?.shy(null)} />
        <Bezel ref={bezel} />
        {inLive && cps?.map((c) => {
          const closed = run?.closed.includes(c.id) ?? false;
          return (
            <button key={c.id} type="button" data-lon={c.lon} data-lat={c.lat} aria-pressed={closed}
              className={`mark${closed ? " closed" : live?.inForce?.some((f) => f.gate === c.id) ? " strained" : ""}${NAMED.has(c.id) || closed ? " named" : ""}${hover === c.id ? " hot" : ""}`}
              aria-label={closed ? `Reopen ${c.name}` : `Close ${c.name}`}
              ref={(el) => { if (el) marks.current.set(c.id, el); else marks.current.delete(c.id); }}
              onPointerEnter={(e) => e.pointerType === "mouse" && setHover(c.id)} onPointerLeave={() => setHover(null)}
              onFocus={(e) => e.target.matches(":focus-visible") && setHover(c.id)} onBlur={() => setHover(null)}
              onClick={() => { setHover(null); toggle(c.id); }}>
              <i /><span>{c.name.replace(" Strait", "").replace("Strait of ", "")}</span>
            </button>
          );
        })}
        {inLive && live?.storms.map((s) => (
          <a key={s.name} className="storm" href={s.report} target="_blank" rel="noreferrer" data-lon={s.lon} data-lat={s.lat}
            ref={(el) => { if (el) storms.current.set(s.name, el); else storms.current.delete(s.name); }}>
            <i /><span>{s.name}, {Math.round(s.windKmh)} km/h</span>
          </a>
        ))}
        {run && leg?.key === run.key && statics && (
          <ShipCard run={run} ship={leg.ship} day={day} world={statics.world} box={card} close={() => setLeg(null)} />
        )}
      </div>

      <div className="landing" inert={stage !== "landing"}><Hero facts={facts} onEnter={enter} red={{
        visit: visits, onArm: arm, trouble: fuse,
        onFire: () => { history.pushState(null, "", "?view=chaos"); ignite(); },
      }} /></div>
      {inLive && <h1 className="unseen">Live map</h1>}
      <div className="panels" inert={!inLive}>
      <Controls world={statics?.world ?? null} live={live} target={target} run={run} busy={busy} trouble={trouble} hover={hover}
        onToggle={toggle} onTarget={go} first={FIRST} can={can} onTour={() => setTour(1)} />
      {inLive && <Tour step={tour} run={run} busy={busy} onNext={setTour} onEnd={endTour}
        onClose={() => { setTour(2); go({ kind: "ask", ask: FIRST }); }} />}
      {run?.closed.length
        ? <Figures run={run} range={shownRange} moves={moves} watch={watch} onWatch={(gate) => setWatched({ key: run.key, gate })} onWorkings={() => setWorking(true)} />
        : <Today now={now} live={live} world={statics?.world ?? null} onWorkings={() => setWorking(true)} />}
      <Legend lit={lit} marks={run?.oneMarkIs ?? null} onLit={setLit} onTry={setTried} />
      <Timeline run={run} day={day} pace={pace} name={cps?.[watch - 1]?.name ?? ""} gate={watch}
        onSeek={seek} onPace={setPace} onPlay={togglePlay} />
      </div>
    </main>
    {working && run && (run.closed.length ? (
      <Workings title={run.observed ? "The money in this replay, at today’s prices" : "The money in this closure"} {...sums(run.cost, shownRange)}
        from="Worked out by the simulation: ships with the closure, less the same ships without it." close={() => setWorking(false)} />
    ) : now && (
      <Workings title="What keeping out of the Red Sea costs each day" {...burnSums(now)}
        from="Worked out by the model for one average day. The range comes from two real counts: what the Cape gained and what Bab el-Mandeb lost since 2023." close={() => setWorking(false)} />
    ))}
    {armed && statics && (
      <Chaos world={statics.world} lanes={statics.lanes} run={armed} lit={stage === "chaos"} from={stand}
        onTrouble={(why) => { setFuse(why); setArmed(null); if (stageNow.current === "chaos") { history.replaceState(null, "", location.pathname); putOut(); } }}
        onLeave={() => { history.pushState(null, "", location.pathname); putOut(); }} />
    )}
    {stage === "landing" && <Proof facts={facts} onEnter={enter} />}
    </>
  );
}
