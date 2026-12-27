import { between, distanceNm } from "./project.ts";
import { Coast, tidy } from "./tidy.ts";

export type Chokepoint = {
  id: number; name: string; lon: number; lat: number;
  gate: [number, number, number, number]; usual: number; latest: number; weeks: number[];
};
export type World = { historyFrom: string; historyTo: string; chokepoints: Chokepoint[]; zones: string[]; types: string[] };

/** Lane graph. Node positions are in degrees. */
export type Lanes = { lon: Float32Array; lat: Float32Array; ends: Uint16Array; gate: Uint8Array };

export type Span = { mid: number; low: number; high: number };
export type Range = { nm: Span; shipDays: Span; fuel: Span; co2: Span; containerDays: Span };
export type Cost = { nm: number; shipDays: number; fuel: number; co2: number; containerDays: number; diverted: number; waited: number; cancelled: number };

type Column = { name: string; type: "u8" | "u16" | "i16" | "u32" | "f32"; at: number; length: number };
type Header = {
  days: number; seed: number; speedUp: number; closed: number[]; from: number; to: number; day0: string | null;
  fittedFrom: string; fittedTo: string;
  oneMarkIs: number; cost: Cost; range: Range | null; normal: number[][]; model: number[][]; waiting: number[][];
  observed: number[][] | null; columns: Column[];
};

/** A decoded run: the header plus typed columns, with tracks unpacked to lon, lat, running miles. */
export type Run = Omit<Header, "columns"> & {
  key: string;
  points: Float32Array; // lon, lat, nm, 0 for each track point
  trackStart: Uint32Array;
  /** The same tracks made fit to look at: see tidy.ts. Everything drawn or clicked uses these. */
  path: { points: Float32Array; start: Uint32Array };
  legT0: Float32Array; legT1: Float32Array; legA: Float32Array; legB: Float32Array;
  legTrack: Uint16Array; legShip: Uint16Array; legState: Uint8Array;
  trackNode: Uint16Array;
  shipStaysOut: Uint8Array;
  shipType: Uint8Array; shipFrom: Uint8Array; shipTo: Uint8Array; shipExtraNm: Float32Array; shipExtraDays: Float32Array; shipExtraFuel: Float32Array;
  laneNormal: Float32Array; laneClosed: Float32Array;
};

export function readLanes(buf: ArrayBuffer): Lanes {
  const [n, e] = new Uint32Array(buf, 0, 2);
  const packed = new Int16Array(buf, 8, 2 * n);
  const lon = new Float32Array(n), lat = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    lon[i] = packed[2 * i] / 100;
    lat[i] = packed[2 * i + 1] / 100;
  }
  return { lon, lat, ends: new Uint16Array(buf, 8 + 4 * n, 2 * e), gate: new Uint8Array(buf, 8 + 4 * n + 4 * e, e) };
}

/** Without a coastline the tracks are drawn just as the engine sailed them. */
export async function readRun(key: string, raw: ArrayBuffer, lanes: Lanes, coast?: Coast): Promise<Run> {
  const magic = new Uint8Array(raw, 0, 2);
  // a host may already have unzipped it, so look before unzipping
  const buf = magic[0] === 0x1f && magic[1] === 0x8b
    ? await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()
    : raw;
  const size = new Uint32Array(buf, 0, 1)[0];
  const { columns, ...head } = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, size))) as Header;
  const base = Math.ceil((4 + size) / 4) * 4;
  const kinds = { u8: Uint8Array, u16: Uint16Array, i16: Int16Array, u32: Uint32Array, f32: Float32Array };
  const col: Record<string, unknown> = {};
  for (const c of columns) col[c.name] = new kinds[c.type](buf, base + c.at, c.length);

  const start = col.trackStart as Uint32Array, node = col.trackNode as Uint16Array, ends = col.trackEnds as Int16Array;
  const points = new Float32Array(4 * node.length);
  for (let t = 0; t + 1 < start.length; t++) {
    let nm = 0;
    for (let i = start[t]; i < start[t + 1]; i++) {
      const e = i === start[t] ? 0 : 2;
      const lon = node[i] === 0xffff ? ends[4 * t + e] / 100 : lanes.lon[node[i]];
      const lat = node[i] === 0xffff ? ends[4 * t + e + 1] / 100 : lanes.lat[node[i]];
      if (i > start[t]) nm += distanceNm(points[4 * i - 4], points[4 * i - 3], lon, lat);
      points[4 * i] = lon;
      points[4 * i + 1] = lat;
      points[4 * i + 2] = nm;
    }
  }
  const run = { ...head, ...(col as object), key, points, path: { points, start } } as Run;
  if (coast) {
    run.path = tidy(run.path, coast);
    join(run);
  }
  return run;
}

/** A ship that turns off starts a new track; make it start where the old one is now drawn. */
function join(r: Run) {
  const last = new Map<number, number>();
  for (let i = 0; i < r.legShip.length; i++) {
    const before = last.get(r.legShip[i]);
    last.set(r.legShip[i], i);
    if (before === undefined || r.legTrack[before] === r.legTrack[i] || r.legA[i] > 0) continue;
    r.path.points.set(legPosition(r, before, r.legT1[before]), 4 * r.path.start[r.legTrack[i]]);
  }
}

/** Where a leg's ship is on day t, as [lon, lat] in degrees. The vertex shader does the same. */
export function legPosition(r: Run, leg: number, t: number): [number, number] {
  const f = (t - r.legT0[leg]) / Math.max(1e-6, r.legT1[leg] - r.legT0[leg]);
  const nm = r.legA[leg] + (r.legB[leg] - r.legA[leg]) * f;
  const { points, start } = r.path;
  let lo = start[r.legTrack[leg]], hi = start[r.legTrack[leg] + 1] - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (points[4 * mid + 2] <= nm) lo = mid;
    else hi = mid;
  }
  const a = points[4 * lo + 2], b = points[4 * hi + 2];
  const g = b > a ? Math.min(1, Math.max(0, (nm - a) / (b - a))) : 0;
  return between([points[4 * lo], points[4 * lo + 1]], [points[4 * hi], points[4 * hi + 1]], g);
}

export type Ask = { close: number[]; days: number; share: number; speed: number; seed: number };
export const DURATIONS = [6, 14, 30, 60, 90];

/** Must match RunKey.java. */
export function keyOf(a: Ask): string {
  return `c${[...new Set(a.close)].sort((x, y) => x - y).join(".")}-d${a.days}-a${a.share}-v${a.speed}-s${a.seed}`;
}

export type Target = { kind: "normal" } | { kind: "replay"; id: "red-sea" | "hormuz" } | { kind: "ask"; ask: Ask };

/** Reads a shared link. Anything unusable falls back to a sensible value. */
export function parseLink(search: string): { target: Target; day: number | null; flat: boolean | null; data: string | null } {
  const q = new URLSearchParams(search);
  const num = (name: string, fallback: number, low: number, high: number) => {
    const v = q.get(name);
    return v !== null && /^\d+(\.\d+)?$/.test(v) ? Math.min(high, Math.max(low, Number(v))) : fallback;
  };
  const day = q.has("day") ? num("day", 0, 0, 200) : null;
  const flat = q.has("view") ? q.get("view") === "map" : null;
  const data = /^\d{4}-\d\d-\d\d$/.test(q.get("data") ?? "") ? q.get("data") : null;
  const replay = q.get("replay");
  if (replay === "red-sea" || replay === "hormuz") return { target: { kind: "replay", id: replay }, day, flat, data };
  const close = [...new Set((q.get("close") ?? "").split(",").map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 28))].slice(0, 4);
  if (!close.length) return { target: { kind: "normal" }, day, flat, data };
  const days = num("days", 30, 6, 90);
  const ask: Ask = {
    close,
    days: DURATIONS.reduce((best, d) => (Math.abs(d - days) < Math.abs(best - days) ? d : best)),
    share: Math.round(num("share", 100, 10, 100)),
    speed: Math.round(num("speed", 0, 0, 20)),
    seed: Math.round(num("seed", 7, 0, 9999)),
  };
  return { target: { kind: "ask", ask }, day, flat, data };
}

export function linkFor(target: Target, day: number, flat: boolean, data?: string): string {
  const q = new URLSearchParams();
  if (target.kind === "replay") q.set("replay", target.id);
  if (target.kind === "ask") {
    const a = target.ask;
    q.set("close", a.close.join(","));
    q.set("days", String(a.days));
    if (a.share !== 100) q.set("share", String(a.share));
    if (a.speed) q.set("speed", String(a.speed));
    if (a.seed !== 7) q.set("seed", String(a.seed));
    if (data) q.set("data", data); // results change as new counts arrive, so say which these were
  }
  if (day >= 1) q.set("day", String(Math.floor(day)));
  q.set("view", flat ? "map" : "globe");
  return "?" + q.toString().replaceAll("%2C", ",");
}

const API = process.env.NEXT_PUBLIC_API_URL ?? "";

async function bytes(url: string): Promise<ArrayBuffer> {
  const r = await fetch(url);
  if (!r.ok) {
    const why = await r.json().catch(() => null) as { error?: string } | null;
    throw new Error(why?.error ?? `${r.status} from ${url}`);
  }
  return r.arrayBuffer();
}

export async function loadStatics() {
  const [world, lanes, coast, ready] = await Promise.all([
    fetch("/data/world.json").then((r) => r.json() as Promise<World>),
    bytes("/data/lanes.bin").then(readLanes),
    fetch("/data/coastline.json").then((r) => r.json() as Promise<number[][]>),
    fetch("/data/runs/index.json").then((r) => r.json() as Promise<string[]>),
  ]);
  shore = new Coast(coast);
  return { world, lanes, coast, ready };
}

export class EngineOffline extends Error {}

const cache = new Map<string, Promise<Run>>();
/** Set once the coastline has loaded, which is before any run is. */
let shore: Coast | undefined;

/** Prepared scenarios come from a file; anything else is asked of the engine. */
export function loadRun(target: Target, ready: string[], lanes: Lanes): Promise<Run> {
  const key = target.kind === "normal" ? "normal" : target.kind === "replay" ? `replay-${target.id}` : keyOf(target.ask);
  let run = cache.get(key);
  if (!run) {
    run = fetchRun(key, target, ready).then((raw) => readRun(key, raw, lanes, shore));
    run.catch(() => cache.delete(key));
    cache.set(key, run);
    if (cache.size > 6) cache.delete(cache.keys().next().value!);
  }
  return run;
}

function queryOf(a: Ask): string {
  return `close=${a.close.join(",")}&days=${a.days}&share=${a.share}&speed=${a.speed}&seed=${a.seed}`;
}

/** Whether a scenario can be shown at all: prepared as a file, or simulated by an engine if the page has one. */
export const canRun = (ask: Ask, ready: string[]) => !!API || ready.includes(keyOf(ask));

/** Set once the engine turns out to have newer counts than the prepared files. */
let outdated = false;

async function fetchRun(key: string, target: Target, ready: string[]): Promise<ArrayBuffer> {
  if (target.kind === "replay" || (!outdated && (target.kind === "normal" || ready.includes(key)))) return bytes(`/data/runs/${key}.bin`);
  if (!API) throw new EngineOffline();
  return bytes(target.kind === "normal" ? `${API}/api/today` : `${API}/api/run?${queryOf(target.ask)}`).catch((e) => {
    throw e instanceof TypeError ? new EngineOffline() : e; // fetch throws TypeError when nobody answers
  });
}

export async function loadRange(a: Ask): Promise<Range | null> {
  if (!API) return null;
  const r = await fetch(`${API}/api/range?${queryOf(a)}`).catch(() => null);
  return r?.ok ? (r.json() as Promise<Range>) : null;
}

export type Live = {
  trafficTo: string; traffic: { gate: number; perDay: number }[];
  seaAt: string | null; sea: { gate: number; waves: number | null }[];
  inForce: { gate: number; name: string; since: string }[] | null;
  stormsAt: string | null; storms: { name: string; lon: number; lat: number; level: string; windKmh: number; report: string }[];
};

/** What live mode is fitted to, and what today's detours round the Red Sea cost each day. */
export type Now = {
  from: string; to: string; misfit: number; shipsPerDay: number;
  burn: { ships: number; least: number; most: number; nm: number; shipDays: number; fuel: number; co2: number; containerDays: number };
};

async function json<T>(url: string): Promise<T | null> {
  const r = await fetch(url).catch(() => null);
  return r?.ok ? (r.json() as Promise<T>) : null;
}

/** The engine's current copy, or the one saved with the page. */
export async function loadLive(): Promise<Live | null> {
  return (API ? await json<Live>(`${API}/api/live`) : null) ?? json<Live>("/data/live.json");
}

/** `newer` is true when the engine has been refitted since the page's files were made, so they are no longer used. */
export async function loadNow(): Promise<{ now: Now | null; newer: boolean }> {
  const [saved, engine] = await Promise.all([json<Now>("/data/now.json"), API ? json<Now>(`${API}/api/now`) : null]);
  if (!engine) return { now: saved, newer: false };
  if (!saved || engine.to > saved.to) {
    outdated = true;
    cache.clear();
  }
  return { now: engine, newer: outdated };
}
