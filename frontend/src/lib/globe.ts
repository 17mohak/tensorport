import type { Lanes, Run } from "./data";
import { legPosition } from "./data";
import { between, distanceNm, FLAT, project, RAD, RING, type View, wrap } from "./project";
import { BEZEL, LANE, LINE, RIM, SHIP } from "./shaders";
import { ALL_TYPES, rgb, SHIPS } from "./ships";

type Program = { id: WebGLProgram; u: (name: string) => WebGLUniformLocation | null; a: (name: string) => number };

const TRACK_WIDTH = 2048; // the ship shader counts on this
const TURN_PER_SECOND = 2.2 * RAD;
const DIVE_SECONDS = 4.4;
const LANDING_LAT = 16 * RAD, GLOBE_LAT = 16 * RAD, MAP_LAT = 0;

/** `dive` runs from 0, half the globe at the right edge, to 1, in place for the live map. */
export type Frame = { view: View; time: number; dive: number };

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
  private ship: Program;
  private bezel: Program;
  private coast!: { vao: WebGLVertexArrayObject; count: number };
  private grid!: { vao: WebGLVertexArrayObject; count: number };
  private ringVao!: { vao: WebGLVertexArrayObject; count: number };
  private circle!: { vao: WebGLVertexArrayObject; count: number };
  private lanesVao: { vao: WebGLVertexArrayObject; count: number } | null = null;
  private shipsVao: { vao: WebGLVertexArrayObject; count: number } | null = null;
  private owned: { buffers: WebGLBuffer[]; vaos: WebGLVertexArrayObject[]; texture: WebGLTexture | null } = { buffers: [], vaos: [], texture: null };
  private run: Run | null = null;
  private k = 1;
  private kGoal = 1;
  private lon = 45 * RAD;
  private lat = LANDING_LAT;
  /** Ships in colour, or in white and told apart by shape alone. */
  coloured = true;
  /** One bit for each ship type drawn. */
  shown = ALL_TYPES;
  private dive = 0;
  private diveGoal = 0;
  /** Longitude when the dive began, and how far the globe turns on the way. */
  private sweep = { from: 0, by: 0 };
  /** True when leaving live mode with the globe already rolled up, so it is not unrolled just to roll up again. */
  private stayRound = false;
  private aim: { lon: number; lat: number } | null = null;
  private zoom = 1;
  private spin = true;
  private width = 1;
  private height = 1;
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
    this.ship = this.build(SHIP);
    this.bezel = this.build(BEZEL);
    this.dive = this.diveGoal = landing ? 0 : 1;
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

  get flat() {
    return this.kGoal < 0.5;
  }

  /** Leaves the landing page: to the middle, then flat, facing a longitude. */
  enter(lonDeg: number) {
    this.diveGoal = 1;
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
    if (this.dive < 1) return; // the dive decides until it is over
    this.kGoal = flat ? 0 : 1;
    this.zoom = 1;
    if (this.still) this.k = this.kGoal;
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
    if (this.dive < 1) this.spin = !this.still; // on the landing page it can be turned, and turns on
    else this.lat = Math.max(-1.4, Math.min(1.4, this.lat + dy / s));
    this.dirty = true;
  }

  zoomBy(factor: number) {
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
  }

  view(): View {
    const { width: w, height: h, dive: u } = this, wide = w >= 900;
    const away = 1 - ease(part(u, 0, 0.52));
    const k = u >= 1 ? this.k : this.stayRound ? 1 : 1 - ease(part(u, 0.44, 1));
    // live mode sits above the timeline and, when flat, between the side columns; phones have the whole box
    const foot = wide ? (h > 780 ? 226 : 190) : 0, room = h - foot, ring = RING.outer + 0.02;
    const globe = wide ? Math.min(w * 0.3, (room - 20) / 2 / ring) : Math.min(w * 0.42, (h * 0.44) / ring);
    const map = wide ? Math.min((w - 400) / (2 * Math.PI), (room - 84) / Math.PI) : Math.max(w / (2 * Math.PI), (h * 0.62) / Math.PI);
    const landing = wide ? Math.max(h, 700) * 0.42 : Math.min(w * 0.47, h * 0.4);
    // interpolate in the log so the size changes at an even rate, and push in a little on the way
    const live = mix(Math.log(map), Math.log(globe), k), push = 1 + 0.22 * Math.sin(Math.PI * part(u, 0, 0.66)) ** 2;
    const scale = Math.exp(mix(live, Math.log(landing), away)) * push * this.zoom;
    const liveY = wide ? -foot / 2 + 10 * (1 - k) : h * 0.02;
    return {
      k, scale, width: w, height: h, lon: this.lon, lat: u >= 1 ? this.lat : mix(MAP_LAT, LANDING_LAT, k),
      shiftX: (w / 2) * away, shiftY: mix(liveY, wide ? -40 : h * 0.04, away), turn: (Math.PI / 2) * away,
      floor: wide ? h / 2 - liveY - foot - 24 : h / 2 - liveY - 34,
    };
  }

  show(run: Run) {
    this.release();
    this.run = run;
    this.lanesVao = this.buildLanes(run);
    this.shipsVao = this.buildShips(run);
    this.dirty = true;
  }

  /** The ship nearest to a pixel, if one is close enough: its leg number. */
  pick(x: number, y: number, within = 12): number | null {
    const r = this.run;
    if (!r) return null;
    const v = this.view();
    let best: number | null = null, d = within;
    for (let i = 0; i < r.legT0.length; i++) {
      if (this.time < r.legT0[i] || this.time >= r.legT1[i] || !(this.shown >> r.shipType[r.legShip[i]] & 1)) continue;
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
    if (this.dive !== this.diveGoal) {
      const way = this.diveGoal ? 1 : -1.25; // leaving is a little quicker
      this.dive = Math.max(0, Math.min(1, this.dive + (way * dt) / DIVE_SECONDS));
      if (this.diveGoal) this.lon = wrap(this.sweep.from + this.sweep.by * ease(part(this.dive, 0, 0.62)));
      if (this.dive === 1) this.land();
      this.dirty = true;
    } else if (this.dive === 1 && this.k !== this.kGoal) {
      const step = dt / 1.7; // seconds to unroll
      this.unrolled = Math.max(0, Math.min(1, this.unrolled + (this.kGoal ? -step : step)));
      const e = this.unrolled;
      this.k = 1 - ease(e);
      if (e === 0 || e === 1) this.k = this.kGoal;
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
      this.lon = wrap(this.lon + TURN_PER_SECOND * dt);
      this.dirty = true;
    }
    if (!this.dirty || this.asleep) return;
    this.dirty = false;
    this.paint();
    this.onFrame({ view: this.view(), time: this.time, dive: this.dive });
  };
  private unrolled = 0;

  /** How far the closure's effects have spread, and how strongly they show, on this day. */
  private spread(): { reach: number; shut: number } {
    const r = this.run;
    if (!r || !r.closed.length || this.time < r.from) return { reach: 0, shut: 0 };
    if (this.still) return { reach: 9, shut: this.time < r.to ? 1 : 0 };
    return { reach: ((this.time - r.from) / 9) * 3.3, shut: 1 - Math.max(0, Math.min(1, (this.time - r.to) / 12)) };
  }

  private paint() {
    const { gl } = this, v = this.view(), k = Math.max(v.k, FLAT);
    const dpr = this.canvas.width / this.width;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const start = (p: Program) => {
      gl.useProgram(p.id);
      gl.uniform1f(p.u("uK"), k);
      gl.uniform2f(p.u("uCentre"), v.lon, v.lat);
      gl.uniform2f(p.u("uToClip"), (2 * v.scale) / v.width, (2 * v.scale) / v.height);
      gl.uniform2f(p.u("uShift"), (2 * v.shiftX) / v.width, (-2 * v.shiftY) / v.height);
    };
    start(this.line);
    gl.uniform1f(this.line.u("uBack"), 0.35);
    gl.uniform1f(this.line.u("uAlpha"), 0.13);
    gl.bindVertexArray(this.grid.vao);
    gl.drawArrays(gl.LINES, 0, this.grid.count);
    gl.uniform1f(this.line.u("uBack"), 0.16);
    gl.uniform1f(this.line.u("uAlpha"), 0.78);
    gl.bindVertexArray(this.coast.vao);
    gl.drawArrays(gl.LINES, 0, this.coast.count);
    if (v.k > 0.3) {
      start(this.rim);
      gl.uniform1f(this.rim.u("uAlpha"), 0.45 * Math.max(0, (v.k - 0.3) / 0.7) ** 2);
      gl.bindVertexArray(this.circle.vao);
      gl.drawArrays(gl.LINE_STRIP, 0, this.circle.count);
    }
    start(this.bezel);
    gl.uniform2f(this.bezel.u("uPixels"), v.width, v.height);
    gl.uniform1f(this.bezel.u("uScale"), v.scale);
    gl.uniform1f(this.bezel.u("uFloor"), v.floor);
    gl.uniform1f(this.bezel.u("uCurl"), v.k);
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
    if (this.shipsVao) {
      start(this.ship);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.owned.texture);
      gl.uniform1i(this.ship.u("uTrack"), 0);
      gl.uniform1f(this.ship.u("uTime"), this.time);
      // from small marks to outlines with deck lines as you zoom in
      gl.uniform1f(this.ship.u("uDot"), dpr * mix(10.5, 10.5 * Math.min(4.2, Math.max(1, v.scale / 190)), part(this.dive, 0.7, 1)));
      gl.uniform3fv(this.ship.u("uColours"), SHIPS.flatMap((s) => rgb(s.colour)));
      gl.uniform1f(this.ship.u("uColour"), this.coloured ? ease(part(this.dive, 0.7, 1)) : 0); // colour arrives with live mode
      gl.uniform1i(this.ship.u("uShown"), this.dive > 0 ? this.shown : ALL_TYPES);
      gl.uniform1f(this.ship.u("uBack"), 0.08);
      gl.bindVertexArray(this.shipsVao.vao);
      gl.drawArrays(gl.POINTS, 0, this.shipsVao.count);
    }
    gl.bindVertexArray(null);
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

  private buildShips(run: Run) {
    const { gl } = this, n = run.legT0.length;
    const leg = new Float32Array(4 * n), span = new Uint32Array(2 * n), state = new Float32Array(run.legState), type = Float32Array.from(run.legShip, (s) => run.shipType[s]);
    for (let i = 0; i < n; i++) {
      leg.set([run.legT0[i], run.legT1[i], run.legA[i], run.legB[i]], 4 * i);
      span[2 * i] = run.trackStart[run.legTrack[i]];
      span[2 * i + 1] = run.trackStart[run.legTrack[i] + 1] - 1;
    }
    const rows = Math.ceil(run.points.length / 4 / TRACK_WIDTH), texels = new Float32Array(4 * TRACK_WIDTH * rows);
    texels.set(run.points);
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, TRACK_WIDTH, rows, 0, gl.RGBA, gl.FLOAT, texels);
    for (const side of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, side, gl.NEAREST);
    this.owned.texture = texture;
    return this.vao(() => {
      this.attribute(this.ship, "aLeg", leg, 4, 0, true);
      this.attribute(this.ship, "aSpan", span, 2, 0, true);
      this.attribute(this.ship, "aState", state, 1, 0, true);
      this.attribute(this.ship, "aType", type, 1, 0, true);
    }, n, true);
  }

  private release() {
    const { gl } = this;
    this.owned.buffers.forEach((b) => gl.deleteBuffer(b));
    this.owned.vaos.forEach((v) => gl.deleteVertexArray(v));
    if (this.owned.texture) gl.deleteTexture(this.owned.texture);
    this.owned = { buffers: [], vaos: [], texture: null };
    this.lanesVao = this.shipsVao = null;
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

  private attribute(p: Program, name: string, data: Float32Array | Uint32Array, size: number, divisor = 0, owned = false) {
    const { gl } = this, b = gl.createBuffer(), at = p.a(name);
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(at);
    if (data instanceof Uint32Array) gl.vertexAttribIPointer(at, size, gl.UNSIGNED_INT, 0, 0);
    else gl.vertexAttribPointer(at, size, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(at, divisor);
    if (owned) this.owned.buffers.push(b);
  }

  private build(src: { vertex: string; fragment: string }): Program {
    const { gl } = this, id = gl.createProgram();
    for (const [type, text] of [[gl.VERTEX_SHADER, src.vertex], [gl.FRAGMENT_SHADER, src.fragment]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, text);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error("Shader: " + gl.getShaderInfoLog(s));
      gl.attachShader(id, s);
    }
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
