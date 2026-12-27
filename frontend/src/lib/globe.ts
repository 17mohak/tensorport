import type { Lanes, Run } from "./data";
import { legPosition } from "./data";
import { between, distanceNm, FLAT, project, RAD, RING, type View, wrap } from "./project";
import { BEZEL, HEAD, LANE, LINE, RIM, TRAIL } from "./shaders";
import { rgb, SHIPS } from "./ships";

type Program = { id: WebGLProgram; u: (name: string) => WebGLUniformLocation | null; a: (name: string) => number };

const TRACK_WIDTH = 2048; // the ship shaders count on this
const SAIL_NAMES = ["aLeg", "aShip", "aLife"], SAIL_SIZES = [4, 4, 2], SAIL_FLOATS = 10;
const COLOURS = SHIPS.flatMap((s) => rgb(s.colour));
const TURN_PER_SECOND = 2.2 * RAD;
const DIVE_SECONDS = 4.4;
const LANDING_LAT = 16 * RAD, GLOBE_LAT = 16 * RAD, MAP_LAT = 0;

/** The opening, in seconds: the ring lights, the world draws itself, then the globe swings out to the right edge. */
const OPENING = { sweep: [0, 0.95], dawn: [0.3, 2.2], home: [1.6, 3.1], page: 2.15, whirl: 1.3, lon: -45 * RAD } as const;
const LIT = 9; // more than any angle: everything shows

/** `dive` runs from 0, half the globe at the right edge, to 1, in place for the live map. */
export type Frame = {
  view: View; time: number; dive: number; whirl: number;
  /** In the opening: how far round the ring has lit, in radians, and 0 to 1 as the globe swings out to its place. */
  sweep: number; home: number;
  /** Time for the rest of the page to come up: the globe is out of its way. */
  clear: boolean;
};

const part = (v: number, from: number, to: number) => Math.max(0, Math.min(1, (v - from) / (to - from)));
/** Starts and stops gently. */
const ease = (t: number) => t * t * t * (t * (6 * t - 15) + 10);
const mix = (a: number, b: number, f: number) => a + (b - a) * f;

/** Draws the world. It owns the camera and the clock, and only paints when something moves. */
export class Globe {
  time = 0;
  /** Days per second; 0 is paused. */
  pace = 0;
  /** Set while something else covers it, so it stops drawing. */
  asleep = false;
  private gl: WebGL2RenderingContext;
  private line: Program;
  private rim: Program;
  private lane: Program;
  private trail: Program;
  private head: Program;
  private bezel: Program;
  private coast!: { vao: WebGLVertexArrayObject; count: number };
  private grid!: { vao: WebGLVertexArrayObject; count: number };
  private ringVao!: { vao: WebGLVertexArrayObject; count: number };
  private circle!: { vao: WebGLVertexArrayObject; count: number };
  private lanesVao: { vao: WebGLVertexArrayObject; count: number } | null = null;
  /** Every leg, and a buffer refilled with only those to draw now. */
  private legs: { all: Float32Array; now: Float32Array; buffer: WebGLBuffer; strips: WebGLVertexArrayObject; points: WebGLVertexArrayObject } | null = null;
  private owned: { buffers: WebGLBuffer[]; vaos: WebGLVertexArrayObject[]; texture: WebGLTexture | null } = { buffers: [], vaos: [], texture: null };
  private run: Run | null = null;
  private k = 1;
  private kGoal = 1;
  private lon = 45 * RAD;
  private lat = LANDING_LAT;
  /** One bit for each ship type drawn in its own colour. The rest are white, and dim beside any that are lit. */
  lit = 0;
  private dive = 0;
  private diveGoal = 0;
  /** Longitude when the dive began, and how far the globe turns on the way. */
  private sweep = { from: 0, by: 0 };
  /** True when leaving live mode with the globe already rolled up, so it is not unrolled just to roll up again. */
  private stayRound = false;
  private aim: { lon: number; lat: number } | null = null;
  private zoom = 1;
  /** Set while a zoomed view eases back to full size, as it does when the sheet rolls or unrolls. */
  private easing = false;
  /** Globe or map, asked for while the dive was still running. It is carried out on landing. */
  private wish: boolean | null = null;
  private spin = true;
  /** Extra turning left over from a throw on the landing page, in radians a second. */
  private whirl = 0;
  private held = false;
  private dragged = 0;
  /** On the landing page ships go round the pointer as they would round a closed strait. Pixels, and 0 to 1. */
  private away = { x: 0, y: 0, now: 0, goal: 0 };
  private width = 1;
  private height = 1;
  /** Seconds into the opening, below 0 while it waits to be raised, and null once it is over. */
  private opening: number | null = null;
  private centred = false;
  private rush = 1;
  private frame = 0;
  private last = 0;
  private dirty = true;

  constructor(private canvas: HTMLCanvasElement, private lanes: Lanes, coast: number[][], private still: boolean, landing: boolean,
              private onFrame: (f: Frame) => void) {
    const gl = canvas.getContext("webgl2", { antialias: true, alpha: false, powerPreference: "high-performance" });
    if (!gl) throw new Error("This page needs WebGL 2, which this browser does not offer.");
    this.gl = gl;
    this.line = this.build(LINE);
    this.rim = this.build(RIM);
    this.lane = this.build(LANE);
    this.trail = this.build(TRAIL, SAIL_NAMES);
    this.head = this.build(HEAD, SAIL_NAMES);
    this.bezel = this.build(BEZEL);
    this.dive = this.diveGoal = landing ? 0 : 1;
    if (landing && !still) this.opening = -1;
    this.coast = this.hairlines(coast);
    this.grid = this.hairlines(graticule());
    const turn = new Float32Array(257).map((_, i) => (i / 256) * 2 * Math.PI);
    this.circle = this.vao(() => this.attribute(this.rim, "aTurn", turn, 1), 257);
    this.ringVao = this.buildRing();
    this.spin = !still;
    gl.clearColor(0, 0, 0, 1);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    this.resize();
    this.frame = requestAnimationFrame(this.tick);
  }

  destroy() {
    cancelAnimationFrame(this.frame);
    this.release();
  }

  /** Starts the opening: from the middle of the screen, or with the globe already in its place. */
  raise(centred: boolean) {
    if (this.opening === null || this.opening >= 0) return;
    this.opening = 0;
    this.centred = centred;
    if (centred) {
      this.lon = OPENING.lon;
      this.whirl = OPENING.whirl;
    }
    this.dirty = true;
  }

  /** Someone would rather get on with it. */
  hurry() {
    this.rush = 3.5;
  }

  private opened(name: "sweep" | "dawn" | "home") {
    if (this.opening === null) return 1;
    if (this.opening < 0) return 0;
    if (name === "home" && !this.centred) return 1;
    return part(this.opening, OPENING[name][0], OPENING[name][1]);
  }

  /** Whether it is a map, or on its way to being one. */
  get flat() {
    return this.wish ?? this.kGoal < 0.5;
  }

  /** Leaves the landing page: to the middle, then flat, facing a longitude. */
  enter(lonDeg: number) {
    this.diveGoal = 1;
    this.wish = null;
    this.kGoal = 0;
    this.stayRound = false;
    this.spin = false;
    this.aim = null;
    this.zoom = 1;
    let by = wrap(lonDeg * RAD - this.lon);
    while (by < 80 * RAD) by += 2 * Math.PI; // always a good turn eastwards
    this.sweep = { from: this.lon, by };
    if (this.still) {
      this.dive = 1;
      this.lon = wrap(this.lon + by);
      this.land();
    }
    this.dirty = true;
  }

  /** Back to the right edge. */
  leave() {
    this.stayRound = this.k === 1;
    this.diveGoal = 0;
    this.wish = null;
    this.zoom = 1;
    this.aim = null;
    this.sweep = { from: this.lon, by: 0 };
    if (this.still) this.dive = 0;
    this.spin = !this.still;
    this.dirty = true;
  }

  private land() {
    this.k = this.kGoal = 0;
    this.unrolled = 1;
    this.lat = MAP_LAT;
  }

  setFlat(flat: boolean) {
    if (this.dive < 1) {
      if (this.diveGoal) this.wish = flat;
      return;
    }
    this.wish = null;
    this.kGoal = flat ? 0 : 1;
    this.easing = !this.still;
    if (this.still) {
      this.k = this.kGoal;
      this.unrolled = flat ? 1 : 0;
      this.zoom = 1;
    }
    this.spin = false;
    this.aim = { lon: this.aim?.lon ?? this.lon, lat: flat ? MAP_LAT : GLOBE_LAT };
    this.dirty = true;
  }

  /** Turns the world so a place faces the reader. */
  face(lonDeg: number, latDeg: number) {
    this.spin = false;
    this.aim = { lon: lonDeg * RAD, lat: this.flat ? MAP_LAT : Math.max(-0.6, Math.min(0.6, latDeg * RAD)) };
    if (this.still) {
      this.lon = this.aim.lon;
      this.lat = this.aim.lat;
      this.aim = null;
    }
    this.dirty = true;
  }

  setSpin(on: boolean) {
    this.spin = on && !this.still;
    this.dirty = true;
  }

  drag(dx: number, dy: number) {
    const s = this.view().scale;
    this.spin = false;
    this.aim = null;
    this.lon = wrap(this.lon - dx / s);
    if (this.dive < 1) { // on the landing page it can be turned or thrown, and turns on
      const now = performance.now(), dt = Math.max(0.008, (now - this.dragged) / 1000);
      this.whirl = this.held && !this.still ? mix(this.whirl, Math.max(-9, Math.min(9, -dx / s / dt)), 0.35) : 0;
      this.dragged = now;
      this.held = true;
      this.spin = !this.still;
    }
    else this.lat = Math.max(-1.4, Math.min(1.4, this.lat + dy / s));
    this.dirty = true;
  }

  letGo() {
    if (performance.now() - this.dragged > 90) this.whirl = 0; // held still before letting go
    this.held = false;
  }

  /** Where the pointer rests, or null once it has left. */
  shy(at: { x: number; y: number } | null) {
    this.away.goal = at && this.dive === 0 && !this.still ? 1 : 0;
    if (at) {
      this.away.x = at.x;
      this.away.y = at.y;
    }
  }

  zoomBy(factor: number) {
    this.easing = false;
    this.zoom = Math.max(0.8, Math.min(12, this.zoom * factor));
    this.spin = false;
    this.dirty = true;
  }

  seek(day: number) {
    this.time = day;
    this.dirty = true;
  }

  redraw() {
    this.dirty = true;
  }

  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1), box = this.canvas.getBoundingClientRect();
    this.width = Math.max(1, box.width);
    this.height = Math.max(1, box.height);
    this.canvas.width = Math.round(this.width * dpr);
    this.canvas.height = Math.round(this.height * dpr);
    this.dirty = true;
    if (this.frame && !this.asleep) this.paint(); // a resized canvas is blank, and would be shown so until the next frame
  }

  view(): View {
    const { width: w, height: h, dive: u } = this, wide = w >= 900;
    const away = 1 - ease(part(u, 0, 0.52));
    const k = u >= 1 ? this.k : this.stayRound ? 1 : 1 - ease(part(u, 0.44, 1));
    // live mode sits above the timeline and, when flat, between the side columns; phones have the whole box
    const foot = wide ? (h > 780 ? 226 : 190) : 0, room = h - foot, ring = RING.outer + 0.02;
    const globe = wide ? Math.min(w * 0.3, (room - 20) / 2 / ring) : Math.min(w * 0.42, (h * 0.42) / ring);
    const map = wide ? Math.min((w - 400) / (2 * Math.PI), (room - 84) / Math.PI) : Math.max(w / (2 * Math.PI), (h * 0.74) / Math.PI);
    const landing = wide ? Math.max(h, 700) * 0.42 : Math.min(w * 0.47, h * 0.4);
    // interpolate in the log so the size changes at an even rate, and push in a little on the way
    const live = mix(Math.log(map), Math.log(globe), k), push = 1 + 0.22 * Math.sin(Math.PI * part(u, 0, 0.66)) ** 2;
    const scale = Math.exp(mix(live, Math.log(landing), away)) * push * this.zoom;
    const liveY = wide ? -foot / 2 + 10 * (1 - k) : h * mix(0.07, 0.04, k); // below the two lines of links
    // the opening holds the globe in the middle, coming closer, then lets it swing out
    const home = ease(this.opened("home")), swing = 1 + 0.12 * Math.sin(Math.PI * home) ** 2;
    const middle = Math.min(w, h) * 0.33 * mix(0.8, 1, ease(part(this.opening ?? 0, 0, OPENING.home[1])));
    return {
      k, scale: home < 1 ? Math.exp(mix(Math.log(middle), Math.log(scale), home)) * swing : scale, width: w, height: h, lon: this.lon, lat: u >= 1 ? this.lat : mix(MAP_LAT, LANDING_LAT, k),
      shiftX: (w / 2) * away * home, shiftY: mix(liveY, wide ? -40 : h * 0.04, away) * home, turn: (Math.PI / 2) * away * home,
      floor: wide ? h / 2 - liveY - foot - 24 : h / 2 - liveY - 34,
    };
  }

  show(run: Run) {
    this.release();
    this.run = run;
    this.lanesVao = this.buildLanes(run);
    this.legs = this.buildLegs(run);
    this.dirty = true;
  }

  /** The ship nearest to a pixel, if one is close enough: its leg number. */
  pick(x: number, y: number, within = 12): number | null {
    const r = this.run;
    if (!r) return null;
    const v = this.view();
    let best: number | null = null, d = within;
    for (let i = 0; i < r.legT0.length; i++) {
      if (this.time < r.legT0[i] || this.time >= r.legT1[i]) continue;
      const p = project(v, ...legPosition(r, i, this.time));
      if (p.facing <= 0) continue;
      const e = Math.hypot(p.x - x, p.y - y);
      if (e < d) {
        d = e;
        best = i;
      }
    }
    return best;
  }

  private tick = (now: number) => {
    this.frame = requestAnimationFrame(this.tick);
    const dt = Math.min(0.2, (now - this.last) / 1000);
    this.last = now;
    if (this.run && this.pace > 0) {
      this.time += dt * this.pace;
      if (this.time >= this.run.days) this.time = this.run.closed.length ? this.run.days - 0.001 : 0;
      this.dirty = true;
    }
    if (this.opening !== null) {
      if (this.opening >= 0) this.opening += Math.min(dt, 0.05) * this.rush; // a slow first frame must not skip it
      if (this.opening > OPENING.home[1]) this.opening = null;
      this.dirty = true;
    }
    if (this.dive !== this.diveGoal) {
      const way = this.diveGoal ? 1 : -1.25; // leaving is a little quicker
      this.dive = Math.max(0, Math.min(1, this.dive + (way * dt) / DIVE_SECONDS));
      if (this.diveGoal) this.lon = wrap(this.sweep.from + this.sweep.by * ease(part(this.dive, 0, 0.62)));
      if (this.dive === 1) {
        this.land();
        if (this.wish === false) this.setFlat(false);
        this.wish = null;
      }
      this.dirty = true;
    } else if (this.dive === 1 && this.k !== this.kGoal) {
      const step = dt / 1.7; // seconds to unroll
      this.unrolled = Math.max(0, Math.min(1, this.unrolled + (this.kGoal ? -step : step)));
      const e = this.unrolled;
      this.k = 1 - ease(e);
      if (e === 0 || e === 1) this.k = this.kGoal;
      this.dirty = true;
    }
    if (this.easing) {
      this.zoom = Math.exp(Math.log(this.zoom) * Math.exp(-dt * 2.4));
      if (Math.abs(this.zoom - 1) < 0.002) {
        this.zoom = 1;
        this.easing = false;
      }
      this.dirty = true;
    }
    if (this.aim) {
      const f = 1 - Math.exp(-dt * 3.2), dl = wrap(this.aim.lon - this.lon), dp = this.aim.lat - this.lat;
      this.lon = wrap(this.lon + dl * f);
      this.lat += dp * f;
      if (Math.abs(dl) + Math.abs(dp) < 0.002) this.aim = null;
      this.dirty = true;
    }
    if (this.spin) {
      if (!this.held) this.lon = wrap(this.lon + (TURN_PER_SECOND + this.whirl) * dt);
      if (!this.held) this.whirl *= Math.exp(-0.75 * dt);
      this.dirty = true;
    }
    if (this.dive > 0) this.away.goal = this.whirl = 0;
    if (Math.abs(this.away.goal - this.away.now) > 0.002) {
      this.away.now += (this.away.goal - this.away.now) * (1 - Math.exp(-dt * 7));
      this.dirty = true;
    }
    if (!this.dirty || this.asleep) return;
    this.dirty = false;
    this.paint();
    this.onFrame({ view: this.view(), time: this.time, dive: this.dive, whirl: this.whirl,
      sweep: this.ringLit(), home: this.opened("home"), clear: this.opening === null || this.opening >= OPENING.page });
  };
  private unrolled = 0;

  /** How far round the ring has lit, and how far the world has been drawn. */
  private ringLit() {
    return this.opening === null ? LIT : ease(this.opened("sweep")) * (Math.PI + 0.1);
  }
  private dawn() {
    return this.opening === null ? LIT : this.opened("dawn") ** 1.4 * (Math.PI + 1);
  }

  /** How far the closure's effects have spread, and how strongly they show, on this day. */
  private spread(): { reach: number; shut: number } {
    const r = this.run;
    if (!r || !r.closed.length || this.time < r.from) return { reach: 0, shut: 0 };
    if (this.still) return { reach: 9, shut: this.time < r.to ? 1 : 0 };
    return { reach: ((this.time - r.from) / 9) * 3.3, shut: 1 - Math.max(0, Math.min(1, (this.time - r.to) / 12)) };
  }

  private paint() {
    const { gl } = this, v = this.view(), k = Math.max(v.k, FLAT);
    const dpr = this.canvas.width / this.width, dawn = this.dawn(), sweep = this.ringLit();
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const start = (p: Program) => {
      gl.useProgram(p.id);
      gl.uniform1f(p.u("uK"), k);
      gl.uniform2f(p.u("uCentre"), v.lon, v.lat);
      gl.uniform2f(p.u("uToClip"), (2 * v.scale) / v.width, (2 * v.scale) / v.height);
      gl.uniform2f(p.u("uShift"), (2 * v.shiftX) / v.width, (-2 * v.shiftY) / v.height);
      gl.uniform3f(p.u("uAway"), (this.away.x - v.width / 2 - v.shiftX) / v.scale, (v.height / 2 + v.shiftY - this.away.y) / v.scale, (this.away.now * 120) / v.scale);
      gl.uniform1f(p.u("uDawn"), dawn);
    };
    start(this.line);
    gl.uniform1f(this.line.u("uBack"), 0.35);
    gl.uniform1f(this.line.u("uAlpha"), 0.13);
    gl.bindVertexArray(this.grid.vao);
    gl.drawArrays(gl.LINES, 0, this.grid.count);
    gl.uniform1f(this.line.u("uBack"), 0.16);
    gl.uniform1f(this.line.u("uAlpha"), mix(0.78, 0.5, part(this.dive, 0.7, 1))); // on the live map the ships come first
    gl.bindVertexArray(this.coast.vao);
    gl.drawArrays(gl.LINES, 0, this.coast.count);
    if (v.k > 0.3) {
      start(this.rim);
      gl.uniform1f(this.rim.u("uAlpha"), 0.45 * Math.max(0, (v.k - 0.3) / 0.7) ** 2 * Math.min(1, sweep / Math.PI));
      gl.bindVertexArray(this.circle.vao);
      gl.drawArrays(gl.LINE_STRIP, 0, this.circle.count);
    }
    start(this.bezel);
    gl.uniform2f(this.bezel.u("uPixels"), v.width, v.height);
    gl.uniform1f(this.bezel.u("uScale"), v.scale);
    gl.uniform1f(this.bezel.u("uFloor"), v.floor);
    gl.uniform1f(this.bezel.u("uCurl"), v.k);
    gl.uniform1f(this.bezel.u("uSweep"), sweep);
    gl.uniform2f(this.bezel.u("uTurn"), Math.cos(v.turn), Math.sin(v.turn));
    gl.uniform1f(this.bezel.u("uAlpha"), mix(0.62, 1, v.turn / (Math.PI / 2)));
    gl.bindVertexArray(this.ringVao.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.ringVao.count);
    if (this.lanesVao) {
      const { reach, shut } = this.spread();
      start(this.lane);
      gl.uniform2f(this.lane.u("uPixels"), v.width, v.height);
      gl.uniform1f(this.lane.u("uReach"), reach);
      gl.uniform1f(this.lane.u("uShut"), shut);
      gl.bindVertexArray(this.lanesVao.vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.lanesVao.count);
    }
    if (this.legs) this.paintShips(this.legs, v, dpr, start);
    gl.bindVertexArray(null);
  }

  private paintShips(legs: NonNullable<Globe["legs"]>, v: View, dpr: number, start: (p: Program) => void) {
    const { gl } = this, { all, now } = legs;
    // the tail keeps about the same length on screen, a little longer as you zoom in: a ship makes some 340 miles a day
    const tail = (17 * Math.min(5, Math.max(1, Math.sqrt(v.scale / 190)))) / ((340 / 3440) * v.scale);
    let n = 0;
    for (let i = 0; i < all.length; i += SAIL_FLOATS)
      if (this.time >= all[i] && this.time < all[i + 1] + tail) now.set(all.subarray(i, i + SAIL_FLOATS), SAIL_FLOATS * n++);
    gl.bindBuffer(gl.ARRAY_BUFFER, legs.buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, now, 0, SAIL_FLOATS * n);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.owned.texture);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR); // lights add up without burning out
    for (const p of [this.trail, this.head]) {
      start(p);
      gl.uniform1i(p.u("uTrack"), 0);
      gl.uniform1f(p.u("uTime"), this.time);
      gl.uniform1f(p.u("uDpr"), dpr);
      gl.uniform1f(p.u("uBack"), 0.08);
      gl.uniform3fv(p.u("uColours"), COLOURS);
      gl.uniform1i(p.u("uLit"), this.lit);
      gl.uniform1f(p.u("uInk"), ease(part(this.dive, 0.7, 1))); // colour belongs to live mode
    }
    gl.uniform1f(this.head.u("uDot"), mix(7, 7.5 * Math.min(2.6, Math.max(1, (v.scale / 190) ** 0.6)), part(this.dive, 0.7, 1)));
    gl.useProgram(this.trail.id);
    gl.uniform2f(this.trail.u("uPixels"), this.canvas.width, this.canvas.height);
    gl.uniform1f(this.trail.u("uTail"), tail);
    gl.uniform1f(this.trail.u("uGlow"), Math.min(0.75, 0.33 * Math.sqrt(v.scale / 130)));
    gl.bindVertexArray(legs.strips);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 2 * (TRAIL.steps + 1), n);
    gl.useProgram(this.head.id);
    gl.bindVertexArray(legs.points);
    gl.drawArrays(gl.POINTS, 0, n);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  /** The ring's two edges, a tick every two degrees, longer at ten and longest at thirty. */
  private buildRing() {
    const ends: number[] = [], width: number[] = [];
    const add = (a: number, ra: number, b: number, rb: number, w: number) => {
      ends.push(a * RAD, ra, b * RAD, rb);
      width.push(w);
    };
    for (let lon = -180; lon < 180; lon += 2) {
      const big = lon % 30 === 0, mid = lon % 10 === 0;
      add(lon, RING.inner, lon, big ? 1.085 : mid ? 1.068 : 1.052, big ? 2.4 : 1.1);
      for (const rho of [RING.inner, RING.outer]) add(lon, rho, lon + 2, rho, 1.2);
    }
    return this.vao(() => {
      this.attribute(this.bezel, "aCorner", new Float32Array([0, -1, 0, 1, 1, -1, 1, 1]), 2);
      this.attribute(this.bezel, "aEnds", new Float32Array(ends), 4, 1);
      this.attribute(this.bezel, "aWidth", new Float32Array(width), 1, 1);
    }, width.length);
  }

  private buildLanes(run: Run) {
    const { lon, lat, ends } = this.lanes, gates: [number, number][] = [];
    for (let e = 0; e < this.lanes.gate.length; e++)
      if (run.closed.includes(this.lanes.gate[e])) gates.push([lon[ends[2 * e]], lat[ends[2 * e]]]);
    const at: number[] = [], flow: number[] = [], where: number[] = [];
    for (let e = 0; e < run.laneNormal.length; e++) {
      const n = run.laneNormal[e], c = run.laneClosed[e];
      if (n < 0.04 && c < 0.04) continue;
      const a: [number, number] = [lon[ends[2 * e]], lat[ends[2 * e]]], b: [number, number] = [lon[ends[2 * e + 1]], lat[ends[2 * e + 1]]];
      const nm = distanceNm(...a, ...b), parts = Math.max(1, Math.ceil(nm / 150));
      for (let i = 0; i < parts; i++) { // long lanes bend along the great circle
        const p = between(a, b, i / parts), q = between(a, b, (i + 1) / parts);
        at.push(p[0] * RAD, p[1] * RAD, q[0] * RAD, q[1] * RAD);
        flow.push(n, c);
        where.push((nm * i) / parts, gates.length ? Math.min(...gates.map((g) => distanceNm(...p, ...g))) / 3440 : 0);
      }
    }
    const corners = new Float32Array([0, -1, 0, 1, 1, -1, 1, 1]);
    return this.vao(() => {
      this.attribute(this.lane, "aCorner", corners, 2, 0, true);
      this.attribute(this.lane, "aEnds", new Float32Array(at), 4, 1, true);
      this.attribute(this.lane, "aFlow", new Float32Array(flow), 2, 1, true);
      this.attribute(this.lane, "aWhere", new Float32Array(where), 2, 1, true);
    }, at.length / 4, true);
  }

  private buildLegs(run: Run): NonNullable<Globe["legs"]> {
    const { gl } = this, n = run.legT0.length, all = new Float32Array(SAIL_FLOATS * n), { points, start } = run.path;
    const sails = new Float32Array(run.shipType.length).fill(Infinity), arrives = new Float32Array(run.shipType.length).fill(-Infinity);
    for (let i = 0; i < n; i++) {
      const s = run.legShip[i];
      sails[s] = Math.min(sails[s], run.legT0[i]);
      arrives[s] = Math.max(arrives[s], run.legT1[i]);
    }
    for (let i = 0; i < n; i++) {
      const t = run.legTrack[i], s = run.legShip[i];
      all.set([run.legT0[i], run.legT1[i], run.legA[i], run.legB[i], start[t], start[t + 1] - 1, run.legState[i], run.shipType[s], sails[s], arrives[s]], SAIL_FLOATS * i);
    }
    const rows = Math.ceil(points.length / 4 / TRACK_WIDTH), texels = new Float32Array(4 * TRACK_WIDTH * rows);
    texels.set(points);
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, TRACK_WIDTH, rows, 0, gl.RGBA, gl.FLOAT, texels);
    for (const side of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, side, gl.NEAREST);
    this.owned.texture = texture;
    const buffer = gl.createBuffer(), now = new Float32Array(all.length);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, all.byteLength, gl.DYNAMIC_DRAW);
    this.owned.buffers.push(buffer);
    // one leg for each strip, or one for each point
    const [strips, dots] = [1, 0].map((divisor) => this.vao(() => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      SAIL_SIZES.reduce((at, size, i) => {
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i, size, gl.FLOAT, false, 4 * SAIL_FLOATS, 4 * at);
        gl.vertexAttribDivisor(i, divisor);
        return at + size;
      }, 0);
    }, 0, true).vao);
    return { all, now, buffer, strips, points: dots };
  }

  private release() {
    this.legs = null;
    const { gl } = this;
    this.owned.buffers.forEach((b) => gl.deleteBuffer(b));
    this.owned.vaos.forEach((v) => gl.deleteVertexArray(v));
    if (this.owned.texture) gl.deleteTexture(this.owned.texture);
    this.owned = { buffers: [], vaos: [], texture: null };
    this.lanesVao = null;
  }

  private hairlines(lines: number[][]) {
    let n = 0;
    for (const l of lines) n += l.length / 2 - 1;
    const out = new Float32Array(6 * n);
    let o = 0;
    for (const l of lines)
      for (let i = 0; i + 3 < l.length; i += 2) {
        const mid = ((l[i] + l[i + 2]) / 2) * RAD;
        out.set([l[i] * RAD, l[i + 1] * RAD, mid, l[i + 2] * RAD, l[i + 3] * RAD, mid], o);
        o += 6;
      }
    return this.vao(() => this.attribute(this.line, "aPlace", out, 3), 2 * n);
  }

  private vao(fill: () => void, count: number, owned = false) {
    const { gl } = this, vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    fill();
    gl.bindVertexArray(null);
    if (owned) this.owned.vaos.push(vao);
    return { vao, count };
  }

  private attribute(p: Program, name: string, data: Float32Array, size: number, divisor = 0, owned = false) {
    const { gl } = this, b = gl.createBuffer(), at = p.a(name);
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, size, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(at, divisor);
    if (owned) this.owned.buffers.push(b);
  }

  /** `names` are given fixed places, so programs can share one set of buffers. */
  private build(src: { vertex: string; fragment: string }, names: string[] = []): Program {
    const { gl } = this, id = gl.createProgram();
    for (const [type, text] of [[gl.VERTEX_SHADER, src.vertex], [gl.FRAGMENT_SHADER, src.fragment]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, text);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error("Shader: " + gl.getShaderInfoLog(s));
      gl.attachShader(id, s);
    }
    names.forEach((n, i) => gl.bindAttribLocation(id, i, n));
    gl.linkProgram(id);
    if (!gl.getProgramParameter(id, gl.LINK_STATUS)) throw new Error("Shader: " + gl.getProgramInfoLog(id));
    const found = new Map<string, WebGLUniformLocation | null>();
    return {
      id,
      a: (name) => gl.getAttribLocation(id, name),
      u: (name) => {
        if (!found.has(name)) found.set(name, gl.getUniformLocation(id, name));
        return found.get(name)!;
      },
    };
  }
}

/** Meridians and parallels every 15 degrees. */
function graticule(): number[][] {
  const out: number[][] = [];
  for (let lon = -180; lon < 180; lon += 15) {
    const l: number[] = [];
    for (let lat = -90; lat <= 90; lat += 3) l.push(lon, lat);
    out.push(l);
  }
  for (let lat = -75; lat <= 75; lat += 15) {
    const l: number[] = [];
    for (let lon = -180; lon <= 180; lon += 3) l.push(lon, lat);
    out.push(l);
  }
  return out;
}
