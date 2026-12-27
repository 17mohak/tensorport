import { rgb, SHIPS } from "../ships";
import { type Closure, EARTH_NM, type Fleet, placeOn, type V3 } from "./fleet";
import { Oil, OIL, readSea } from "./oil";
import { FINISH, FIRE, GROW, LANES, POINTS, QUAD, SHRINK } from "./shaders";

type Program = { id: WebGLProgram; u: Record<string, WebGLUniformLocation | null> };
type Target = { buffer: WebGLFramebuffer; texture: WebGLTexture; w: number; h: number };
type Hit = { at: V3; t: number; seed: number; sparks: Float32Array; closure: Closure; opened: number };
type Missile = { from: V3; to: V3; t0: number; hit: boolean };

/** What one hit does to shipping. Rules of the game, not facts. */
export const RULES = { radiusNm: 300, days: 30 };
const BLOOM = 0.07, FIRST = 0.8, GRAIN = 0.015, SMOKE = [0.1, 0.1, 0.1], SHARP = 1.25;
const SHAPE = "/chaos/shape.webp", SEA = "/chaos/sea.bin";
const MAX_HITS = 16, FLIGHT = 1.25, FOCAL = 2.9, TRAIL = 80, FAR = 3.6;
/** Milliseconds of each frame ships may spend working out new routes. */
const THINKING = 4;
/** Seconds the first fire burns on the landing page's globe before the camera moves, and how long the move takes. */
const BURN = 1.5, GLIDE = 2.6;
const SUN: V3 = norm([-0.84, 0.36, 0.3]);

/** Where the landing page's globe stands: what it faces, its radius, and its centre from the middle, in pixels. */
export type Stand = { lon: number; lat: number; scale: number; x: number; y: number };

function norm(v: V3): V3 {
  const l = Math.hypot(...v);
  return [v[0] / l, v[1] / l, v[2] / l];
}
/** A planet to throw things at. Draws it, and moves the fleet on. */
export class Chaos {
  private gl: WebGL2RenderingContext;
  private scene: Program;
  private points: Program;
  private shrink: Program;
  private grow: Program;
  private finish: Program;
  private lanes: Program;
  private laneVao: WebGLVertexArrayObject;
  private laneFlow: WebGLBuffer;
  private laneOf!: Uint32Array;
  private flow!: Float32Array;
  private map: WebGLTexture | null = null;
  private film: WebGLTexture | null = null;
  private shore: WebGLTexture | null = null;
  private filmed = false;
  /** Ready once loaded. */
  oil!: Oil;
  /** What a click does. */
  tool: "fire" | "clean" = "fire";
  private noise: WebGLTexture;
  private pointBuffer: WebGLBuffer;
  private pointVao: WebGLVertexArrayObject;
  private empty: WebGLVertexArrayObject;
  private buffers: WebGLBuffer[] = [];
  private targets: Target[] = [];
  private hits: Hit[] = [];
  private missiles: Missile[] = [];
  private dots: number[] = [];
  private painted = 0;
  private yaw = -8;
  private pitch = 24;
  private spin = 1.6;
  private played = false; // it turns by itself only until someone takes hold
  private spinPitch = 0;
  private turned = 0;
  private dist = FAR;
  private near = FAR;
  private shift = [0, 0];
  /** The move from the landing page: where it began, and when. */
  private intro: { t0: number; dist: number; shift: number[] } | null = null;
  private spark: { at: V3; t0: number } | null = null;
  /** Days that pass in a second. */
  pace = 0.5;
  /** Told whenever something lands. */
  onHit: (c: Closure, sunk: number, tankers: number) => void = () => {};
  onCrew: (sent: ReturnType<Oil["send"]>) => void = () => {};
  private time = 0;
  private last = 0;
  private frame = 0;
  private held = false;
  private quality = 1;
  private timer: { ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number }; query: WebGLQuery | null } | null = null;
  /** Milliseconds the graphics card spent on a recent frame, for checking speed. */
  cost = 0;
  asleep = true;
  private gone = false;
  private hidden = false;
  private focal = FOCAL;

  constructor(private canvas: HTMLCanvasElement, readonly fleet: Fleet, private still: boolean) {
    const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "high-performance" });
    if (!gl || !gl.getExtension("EXT_color_buffer_float")) throw new Error("This needs a graphics card with WebGL 2 and floating-point colour.");
    this.gl = gl;
    this.scene = this.build(QUAD, FIRE);
    this.lanes = this.build(LANES.vertex, LANES.fragment, ["aCorner", "aFrom", "aTo", "aFlow"]);
    this.points = this.build(POINTS.vertex, POINTS.fragment, ["aPlace", "aInk"]);
    this.shrink = this.build(QUAD, SHRINK);
    this.grow = this.build(QUAD, GROW);
    this.finish = this.build(QUAD, FINISH);
    this.noise = this.makeNoise();
    this.empty = gl.createVertexArray();
    this.pointVao = gl.createVertexArray();
    this.pointBuffer = gl.createBuffer();
    gl.bindVertexArray(this.pointVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.pointBuffer);
    for (const i of [0, 1]) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, i * 16);
    }
    this.laneVao = gl.createVertexArray();
    this.laneFlow = gl.createBuffer();
    this.buildLanes();
    const ext = gl.getExtension("EXT_disjoint_timer_query_webgl2");
    if (ext) this.timer = { ext, query: null };
    this.resize();
  }

  async load() {
    const { gl } = this, sharp = gl.getExtension("EXT_texture_filter_anisotropic");
    const [got, sea] = await Promise.all([fetch(SHAPE), fetch(SEA)]);
    if (!got.ok || !sea.ok) throw new Error("The map of the Earth did not load.");
    const m = await createImageBitmap(await got.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
    const water = await readSea(await sea.arrayBuffer());
    if (this.gone) return m.close();
    this.oil = new Oil(water, this.fleet);
    if (m.width > (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number)) throw new Error("This graphics card cannot hold the map of the Earth.");
    this.map = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.map);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, m);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    m.close();
    [this.film, this.shore] = [this.oil.film, this.oil.coast].map((data) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1440, 720, 0, gl.RED, gl.UNSIGNED_BYTE, data);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      for (const f of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, f, gl.LINEAR);
      return t;
    });
    this.asleep = false;
    this.paint(); // so the shaders are ready before the lights go out
    this.asleep = true;
    this.frame = requestAnimationFrame(this.tick);
  }

  /** Starts. Given where another globe stands, it takes that place, catches fire, and moves to the middle. */
  start(from: Stand | null) {
    this.asleep = false;
    if (!from) return;
    const half = this.canvas.getBoundingClientRect().height / 2;
    this.yaw = from.lon;
    this.pitch = from.lat;
    if (this.still) return;
    this.dist = Math.sqrt(1 + (this.focal / (from.scale / half)) ** 2);
    this.shift = [from.x / half, -from.y / half];
    this.intro = { t0: this.time, dist: this.dist, shift: [...this.shift] };
    this.spark = { at: this.earth(norm([-0.62, -0.25, 0.75])), t0: this.time };
  }

  /** True once the camera has settled and there is something to aim at. */
  get settled() {
    return !this.asleep && !this.intro;
  }

  private buildLanes() {
    const { gl, fleet: { net } } = this, from: number[] = [], to: number[] = [], of: number[] = [];
    for (let e = 0; e < net.length.length; e++) {
      const a = net.at.subarray(3 * net.ends[2 * e], 3 * net.ends[2 * e] + 3), b = net.at.subarray(3 * net.ends[2 * e + 1], 3 * net.ends[2 * e + 1] + 3);
      const parts = Math.max(1, Math.ceil(net.length[e] / 200)); // long lanes bend with the sphere
      const at = (f: number) => norm([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]);
      for (let i = 0; i < parts; i++) {
        from.push(...at(i / parts));
        to.push(...at((i + 1) / parts));
        of.push(e);
      }
    }
    this.laneOf = Uint32Array.from(of);
    this.flow = new Float32Array(2 * of.length);
    gl.bindVertexArray(this.laneVao);
    const put = (i: number, size: number, data: Float32Array, each: number, buffer = gl.createBuffer()) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, i === 3 ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, gl.FLOAT, false, 0, 0);
      gl.vertexAttribDivisor(i, each);
      this.buffers.push(buffer);
    };
    put(0, 2, new Float32Array([0, -1, 0, 1, 1, -1, 1, 1]), 0);
    put(1, 3, new Float32Array(from), 1);
    put(2, 3, new Float32Array(to), 1);
    put(3, 2, this.flow, 1, this.laneFlow);
    gl.bindVertexArray(null);
  }

  /** Frees what it made but leaves the canvas usable, since React may mount on the same one again. */
  destroy() {
    const { gl } = this;
    this.gone = true;
    cancelAnimationFrame(this.frame);
    [this.map, this.film, this.shore, ...this.targets.map((t) => t.texture), this.noise].forEach((t) => gl.deleteTexture(t));
    this.targets.forEach((t) => gl.deleteFramebuffer(t.buffer));
    [this.scene, this.points, this.lanes, this.shrink, this.grow, this.finish].forEach((x) => gl.deleteProgram(x.id));
    [this.pointBuffer, ...this.buffers].forEach((b) => gl.deleteBuffer(b));
    [this.pointVao, this.laneVao, this.empty].forEach((v) => gl.deleteVertexArray(v));
    this.targets = [];
  }

  /** Puts out every fire and opens all water. */
  reset() {
    this.hits = [];
    this.missiles = [];
    this.fleet.heal();
    this.oil.clear();
  }

  resize() {
    if (this.gone) return;
    const dpr = Math.min(window.devicePixelRatio || 1, SHARP) * this.quality, box = this.canvas.getBoundingClientRect(), { gl } = this;
    this.hidden = box.width < 40 || box.height < 40;
    if (this.hidden) return;
    const w = Math.round(box.width * dpr), h = Math.round(box.height * dpr);
    this.focal = FOCAL * Math.min(1, (box.width / box.height) * 1.02); // a narrow window sees the whole planet too
    this.canvas.width = w;
    this.canvas.height = h;
    this.targets.forEach((t) => {
      gl.deleteTexture(t.texture);
      gl.deleteFramebuffer(t.buffer);
    });
    this.targets = [];
    for (let i = 0, a = w, b = h; i < 7 && Math.min(a, b) > 6; i++, a >>= 1, b >>= 1) this.targets.push(this.target(a, b));
  }

  grab(on: boolean) {
    this.played = true;
    this.held = on;
    const now = performance.now();
    if (on) this.spin = this.spinPitch = 0;
    else if (now - this.turned > 90) this.spin = this.spinPitch = 0; // held still before letting go
    this.turned = now;
  }

  turn(dx: number, dy: number) {
    const k = (this.dist - 1) * 0.105;
    // what is left over after letting go comes from the real speed of the hand, however often the mouse reports
    const now = performance.now(), dt = Math.max(8, now - this.turned) / 1000, most = 90;
    const ease = (old: number, speed: number) => Math.max(-most, Math.min(most, old + (speed * 0.5 - old) * Math.min(1, dt / 0.04)));
    this.turned = now;
    this.spin = ease(this.spin, (-dx * k) / dt);
    this.spinPitch = ease(this.spinPitch, (dy * k) / dt);
    this.yaw -= dx * k;
    this.pitch = Math.max(-80, Math.min(80, this.pitch + dy * k));
  }

  zoom(by: number) {
    this.near = Math.max(1.75, Math.min(5.5, this.near * by));
  }

  /** Sends a crew to the worst of the oil. */
  help() {
    const at = this.oil.worst();
    this.onCrew(at ? this.oil.send(at) : "no oil");
  }

  /** Fires at a place on the canvas, or sends a crew there, given in CSS pixels. Says whether there was anything there. */
  click(x: number, y: number): boolean {
    const box = this.canvas.getBoundingClientRect(), h = box.height / 2;
    const d = norm([(x - box.width / 2) / h - this.shift[0], -(y - h) / h - this.shift[1], -this.focal]), b = this.dist * d[2], q = b * b - (this.dist * this.dist - 1);
    if (q < 0) return false;
    const t = -b - Math.sqrt(q);
    const at = this.earth([d[0] * t, d[1] * t, this.dist + d[2] * t]);
    if (this.tool === "fire") this.fire(at);
    else this.onCrew(this.oil.send(norm(at)));
    return true;
  }

  fire(to: V3) {
    const side = this.missiles.length % 2 ? 1 : -1;
    // in from the edge of the view, over the horizon
    const start = this.earth(norm([side * (0.9 + Math.random() * 0.3), -0.75 + Math.random() * 0.9, 0.35]));
    this.missiles.push({ from: start, to: norm(to), t0: this.time, hit: false });
  }

  private world(e: V3): V3 {
    const a = (-this.yaw * Math.PI) / 180, p = (this.pitch * Math.PI) / 180;
    const x = e[0] * Math.cos(a) + e[2] * Math.sin(a), z = -e[0] * Math.sin(a) + e[2] * Math.cos(a);
    return [x, e[1] * Math.cos(p) - z * Math.sin(p), e[1] * Math.sin(p) + z * Math.cos(p)];
  }

  private earth(w: V3): V3 {
    const a = (this.yaw * Math.PI) / 180, p = (this.pitch * Math.PI) / 180;
    const y = w[1] * Math.cos(p) + w[2] * Math.sin(p), z = -w[1] * Math.sin(p) + w[2] * Math.cos(p);
    return [w[0] * Math.cos(a) + z * Math.sin(a), y, -w[0] * Math.sin(a) + z * Math.cos(a)];
  }

  private strike(at: V3) {
    const sparks = new Float32Array(4 * 240);
    for (let i = 0; i < 240; i++) {
      const a = Math.random() * 2 * Math.PI, out = Math.random() ** 0.7;
      const side = norm([Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5]), k = at[0] * side[0] + at[1] * side[1] + at[2] * side[2];
      const flat = norm([side[0] - at[0] * k, side[1] - at[1] * k, side[2] - at[2] * k]), up = 0.35 + 0.9 * (1 - out) * Math.abs(Math.sin(a)) + 0.25;
      sparks.set([flat[0] * out + at[0] * up, flat[1] * out + at[1] * up, flat[2] * out + at[2] * up, 0.35 + Math.random() * 0.75], 4 * i);
    }
    if (this.hits.length === MAX_HITS) this.fleet.open(this.hits.shift()!.closure.id); // the oldest fire makes room
    const before = this.fleet.bill.sunk, closure = this.fleet.strike(at, RULES.radiusNm / EARTH_NM, RULES.days);
    this.hits.push({ at, t: this.time, seed: Math.random(), sparks, closure, opened: closure.lanes.size ? Infinity : -1 });
    this.onHit(closure, this.fleet.bill.sunk - before, this.oil.spill(this.fleet.wrecks));
  }

  private tick = (now: number) => {
    this.frame = requestAnimationFrame(this.tick);
    const dt = Math.min(0.1, (now - this.last) / 1000 || 0);
    this.last = now;
    if (this.hidden || this.asleep) return;
    this.time += dt;
    if (this.intro) this.glide();
    else {
      this.fleet.step(dt * this.pace, THINKING);
      this.oil.step(dt * this.pace);
    }
    if (this.spark && this.time - this.spark.t0 > 7) this.spark = null;
    if (!this.held) {
      this.yaw += this.spin * dt;
      this.pitch = Math.max(-80, Math.min(80, this.pitch + this.spinPitch * dt));
      const rest = this.still || this.played ? 0 : 1.6, f = Math.exp(-dt * 2.4);
      this.spin = rest + (this.spin - rest) * f;
      this.spinPitch *= f;
    }
    if (!this.intro) this.dist += (this.near - this.dist) * (1 - Math.exp(-dt * 7));
    for (const m of this.missiles) if (!m.hit && this.time - m.t0 >= FLIGHT) {
      m.hit = true;
      this.strike(m.to);
    }
    this.missiles = this.missiles.filter((m) => this.time - m.t0 < FLIGHT + 2.5);
    this.measure(() => this.paint());
  };

  private glide() {
    const { t0, dist, shift } = this.intro!, x = Math.max(0, Math.min(1, (this.time - t0 - BURN) / GLIDE)), f = x * x * x * (x * (6 * x - 15) + 10);
    this.dist = dist + (this.near - dist) * f - 0.5 * Math.sin(Math.PI * f) ** 2; // a little closer on the way
    this.shift = [shift[0] * (1 - f), shift[1] * (1 - f)];
    if (x === 1) this.intro = null;
  }

  /** Times the frame on the graphics card itself, and trades sharpness for speed if it runs long. */
  private measure(paint: () => void) {
    const { gl, timer } = this;
    if (!timer) return paint();
    if (timer.query) {
      if (!gl.getQueryParameter(timer.query, gl.QUERY_RESULT_AVAILABLE)) return paint();
      const bad = gl.getParameter(timer.ext.GPU_DISJOINT_EXT), ms = (gl.getQueryParameter(timer.query, gl.QUERY_RESULT) as number) / 1e6;
      gl.deleteQuery(timer.query);
      timer.query = null;
      if (!bad) {
        this.cost = this.cost ? this.cost * 0.9 + ms * 0.1 : ms;
        const next = this.cost > 15 && this.quality > 0.55 ? this.quality * 0.88 : this.cost < 9 && this.quality < 1 ? Math.min(1, this.quality * 1.1) : this.quality;
        if (next !== this.quality) {
          this.cost *= (next / this.quality) ** 2;
          this.quality = next;
          this.resize();
        }
      }
    }
    timer.query = gl.createQuery();
    gl.beginQuery(timer.ext.TIME_ELAPSED_EXT, timer.query!);
    paint();
    gl.endQuery(timer.ext.TIME_ELAPSED_EXT);
  }

  private paint() {
    const { gl, time } = this, [screen, ...small] = this.targets;
    const age = (h: Hit) => time - h.t;
    let shakeX = 0, shakeY = 0;
    if (!this.still) for (const h of this.hits) if (age(h) < 1.6) {
      const k = 0.55 * Math.exp(-age(h) * 3.2);
      shakeX += Math.sin(time * 71) * k;
      shakeY += Math.cos(time * 87) * k;
    }
    this.yaw += shakeX;
    this.pitch += shakeY;
    const cols = [this.earth([1, 0, 0]), this.earth([0, 1, 0]), this.earth([0, 0, 1])];
    const toEarth3 = new Float32Array(cols.flat());
    const toWorld = new Float32Array([0, 1, 2].flatMap((r) => cols.map((c) => c[r])));

    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, screen.buffer);
    gl.viewport(0, 0, screen.w, screen.h);
    gl.useProgram(this.scene.id);
    gl.bindVertexArray(this.empty);
    const u = this.scene.u;
    gl.uniform2f(u.uSize, screen.w, screen.h);
    gl.uniform1f(u.uTime, time);
    gl.uniform1f(u.uDist, this.dist);
    gl.uniform1f(u.uFocal, this.focal);
    gl.uniform2fv(u.uShift, this.shift);
    gl.uniform4f(u.uSpark, ...(this.spark?.at ?? [0, 0, 1] as V3), this.spark ? time - this.spark.t0 : -1);
    gl.uniformMatrix3fv(u.uToEarth, false, toEarth3);
    gl.uniform3fv(u.uSun, this.earth(SUN));
    gl.uniform3fv(u.uSmoke, SMOKE);
    gl.uniform1i(u.uHits, this.hits.length);
    const a = new Float32Array(4 * MAX_HITS), b = new Float32Array(4 * MAX_HITS);
    this.hits.forEach((h, i) => {
      a.set([...h.at, h.t], 4 * i);
      if (h.opened === Infinity && !this.fleet.closures.includes(h.closure)) h.opened = time;
      b.set([h.opened < 0 ? 0 : h.closure.radius, h.seed, h.opened === Infinity ? 1 : Math.max(0, 1 - (time - h.opened) / 2)], 4 * i);
    });
    gl.uniform4fv(u["uHit[0]"], a);
    gl.uniform4fv(u["uKind[0]"], b);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.map);
    gl.uniform1i(u.uShape, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_3D, this.noise);
    gl.uniform1i(u.uNoise, 1);
    this.drawOil(u);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.drawLanes(toWorld, screen);
    this.drawPoints(toWorld, screen);

    // the glow: shrink the bright parts step by step, then add them back up
    gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(this.empty);
    const pass = (p: Program, from: Target, to: Target, first = 0) => {
      gl.useProgram(p.id);
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.buffer);
      gl.viewport(0, 0, to.w, to.h);
      gl.bindTexture(gl.TEXTURE_2D, from.texture);
      gl.uniform1i(p.u.uFrom, 0);
      gl.uniform2f(p.u.uTexel, 1 / from.w, 1 / from.h);
      if (p.u.uFirst) gl.uniform1f(p.u.uFirst, first);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    small.forEach((t, i) => pass(this.shrink, i ? small[i - 1] : screen, t, i ? 0 : FIRST));
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = small.length - 1; i > 0; i--) pass(this.grow, small[i], small[i - 1]);
    gl.disable(gl.BLEND);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    const f = this.finish;
    gl.useProgram(f.id);
    gl.bindTexture(gl.TEXTURE_2D, screen.texture);
    gl.uniform1i(f.u.uScene, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, small[0].texture);
    gl.uniform1i(f.u.uGlow, 1);
    gl.uniform1f(f.u.uBloom, BLOOM);
    gl.uniform1f(f.u.uGrain, GRAIN);
    gl.uniform1f(f.u.uTime, time % 10);
    gl.uniform1f(f.u.uAspect, screen.w / screen.h);
    const waves = new Float32Array(16);
    this.hits.filter((h) => age(h) < 1.8).slice(-4).forEach((h, i) => {
      const w = this.world(h.at);
      if (w[2] < 0.1) return;
      const z = this.dist - w[2];
      waves.set([0.5 + (((w[0] * this.focal) / z + this.shift[0]) / 2) * (screen.h / screen.w), 0.5 + ((w[1] * this.focal) / z + this.shift[1]) / 2, age(h) * 0.5, this.still ? 0 : Math.exp(-age(h) * 2.2)], 4 * i);
    });
    gl.uniform4fv(f.u["uBlast[0]"], waves);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.yaw -= shakeX;
    this.pitch -= shakeY;
  }

  /** Hands the shader where the oil is, the shores it reached, and the booms round it. */
  private drawOil(u: Program["u"]) {
    const { gl, oil } = this, put = (unit: number, texture: WebGLTexture | null, name: string, data: Uint8Array | null) => {
      gl.activeTexture(unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      if (data) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1440, 720, gl.RED, gl.UNSIGNED_BYTE, data);
      gl.uniform1i(u[name], unit - gl.TEXTURE0);
    };
    const fresh = (oil.count > 0 || this.filmed) && this.painted % 10 === 0; // it moves slowly, and one last time clears it
    if (fresh) {
      oil.spread();
      this.filmed = oil.count > 0;
    }
    put(gl.TEXTURE2, this.film, "uOil", fresh ? oil.film : null);
    put(gl.TEXTURE3, this.shore, "uCoast", oil.coastChanged && this.painted % 10 === 5 ? oil.coast : null);
    if (this.painted % 10 === 5) oil.coastChanged = false;
    const booms = new Float32Array(4 * OIL.crews);
    oil.crews.forEach((c, i) => c.since !== null && booms.set([...c.at, OIL.boom / EARTH_NM], 4 * i));
    gl.uniform4fv(u["uBoom[0]"], booms);
  }

  private view(p: Program, toWorld: Float32Array, screen: Target) {
    const { gl } = this, u = p.u;
    gl.useProgram(p.id);
    gl.uniformMatrix3fv(u.uToWorld, false, toWorld);
    gl.uniform2f(u.uSize, screen.w, screen.h);
    gl.uniform2fv(u.uShift, this.shift);
    gl.uniform1f(u.uDist, this.dist);
    gl.uniform1f(u.uFocal, this.focal);
    gl.uniform1f(u.uPx, screen.h / 900);
  }

  private drawLanes(toWorld: Float32Array, screen: Target) {
    const { gl, fleet, flow, laneOf } = this;
    if (this.painted % 24 === 0) fleet.count();
    if (this.painted % 4 === 0) {
      for (let i = 0; i < laneOf.length; i++) { // new ways light up over half a second
        flow[2 * i] += (fleet.usual[laneOf[i]] - flow[2 * i]) * 0.12;
        flow[2 * i + 1] += (fleet.aside[laneOf[i]] - flow[2 * i + 1]) * 0.12;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, this.laneFlow);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, flow);
    }
    this.view(this.lanes, toWorld, screen);
    gl.bindVertexArray(this.laneVao);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.DST_ALPHA, gl.ONE, gl.ZERO, gl.ONE); // behind the smoke
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, laneOf.length);
    gl.disable(gl.BLEND);
  }

  private drawPoints(toWorld: Float32Array, screen: Target) {
    const { gl, fleet } = this, glow: number[] = [];
    if (this.painted++ % 4 === 0) { // ships are slow, so working them out every fourth frame is plenty
      const dots: number[] = this.dots = [];
      const colours = SHIPS.map((s) => rgb(s.colour).map((c) => c ** 2.2));
      for (const v of fleet.at) {
        if (fleet.inPort(v)) continue;
        const e = placeOn(v.track, fleet.mile(v)), k = v.turned ? 2.2 : 0.8, c = colours[v.type];
        dots.push(e[0] * 1.003, e[1] * 1.003, e[2] * 1.003, v.turned ? 7.4 : 5, c[0] * k, c[1] * k, c[2] * k, 1);
      }
    }
    for (const c of this.oil.crews) { // white, larger than any other ship, with the way still to go marked out
      const total = c.track.nm[c.track.nm.length - 1], pulse = 1 + 0.4 * Math.sin(this.time * 6);
      glow.push(c.at[0] * 1.004, c.at[1] * 1.004, c.at[2] * 1.004, 15, 2.2 * pulse, 2.2 * pulse, 2.2 * pulse, 1);
      if (c.since === null) for (let nm = total - c.left + 60; nm < total; nm += Math.max(45, total / 120)) {
        const p = placeOn(c.track, nm);
        glow.push(p[0] * 1.003, p[1] * 1.003, p[2] * 1.003, 4.5, 1.6, 1.6, 1.6, 0.8);
      }
    }
    for (const m of this.missiles) {
      const s = (this.time - m.t0) / FLIGHT;
      for (let i = 0; i < TRAIL; i++) {
        const back = i / TRAIL, p = s - back * 0.5;
        if (p < 0 || p > 1) continue;
        const k = m.from.map((v, j) => v * (1 - p) + m.to[j] * p) as V3, l = Math.hypot(...k), up = 1 + 0.5 * Math.sin(Math.PI * Math.min(1, p)) ** 0.85 * (1 - p * 0.35);
        const fade = (1 - back) ** 2 * Math.max(0, 1 - Math.max(0, s - 1) * 1.3);
        const hot = i < 3 ? 9 : 1.6;
        glow.push((k[0] / l) * up, (k[1] / l) * up, (k[2] / l) * up, i < 3 ? 13 : 7 + back * 9, hot, hot * (0.75 - back * 0.45), hot * (0.42 - back * 0.4), fade * (i < 3 ? 1 : 0.4));
      }
    }
    for (const h of this.hits) {
      const t = this.time - h.t;
      if (t > 3.4) continue;
      for (let i = 0; i < 240; i++) {
        const life = h.sparks[4 * i + 3] * 3, x = t / life;
        if (x > 1) continue;
        const go = 0.3 * (1 - Math.exp(-t * 1.5)), drop = 0.045 * t * t;
        const p = [0, 1, 2].map((j) => h.at[j] * (1.004 - drop) + h.sparks[4 * i + j] * go) as V3;
        if (Math.hypot(...p) < 1) continue;
        const heat = (1 - x) ** 1.5 * 5;
        glow.push(...p, 4.5 * (1 - x * 0.6), heat, heat * (0.62 - 0.4 * x), heat * (0.24 - 0.22 * x), 0.9);
      }
    }
    this.view(this.points, toWorld, screen);
    gl.bindVertexArray(this.pointVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.pointBuffer);
    const u = this.points.u;
    gl.enable(gl.BLEND);
    for (const [list, hard] of [[this.dots, 1], [glow, 0]] as const) {
      if (!list.length) continue;
      gl.blendFunc(gl.SRC_ALPHA, hard ? gl.ONE_MINUS_SRC_ALPHA : gl.ONE);
      gl.uniform1f(u.uHard, hard);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(list), gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.POINTS, 0, list.length / 8);
    }
    gl.disable(gl.BLEND);
  }

  private target(w: number, h: number): Target {
    const { gl } = this, texture = gl.createTexture(), buffer = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, w, h);
    for (const s of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, s, gl.CLAMP_TO_EDGE);
    for (const s of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, s, gl.LINEAR);
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    return { buffer, texture, w, h };
  }

  /** Smooth random values that repeat without a seam. The same every time. */
  private makeNoise(): WebGLTexture {
    const { gl } = this, n = 48, v = new Uint8Array(n ** 3), t = gl.createTexture();
    let s = 1234567;
    for (let i = 0; i < v.length; i++) {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      v[i] = s >> 16;
    }
    gl.bindTexture(gl.TEXTURE_3D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.R8, n, n, n, 0, gl.RED, gl.UNSIGNED_BYTE, v);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    for (const f of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, f, gl.LINEAR);
    return t;
  }

  private build(vertex: string, fragment: string, names: string[] = []): Program {
    const { gl } = this, id = gl.createProgram();
    for (const [type, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, text);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error("Shader: " + gl.getShaderInfoLog(s));
      gl.attachShader(id, s);
    }
    names.forEach((n, i) => gl.bindAttribLocation(id, i, n));
    gl.linkProgram(id);
    if (!gl.getProgramParameter(id, gl.LINK_STATUS)) throw new Error("Shader: " + gl.getProgramInfoLog(id));
    const u: Program["u"] = {};
    for (let i = 0; i < (gl.getProgramParameter(id, gl.ACTIVE_UNIFORMS) as number); i++) {
      const name = gl.getActiveUniform(id, i)!.name;
      u[name] = gl.getUniformLocation(id, name);
    }
    return { id, u };
  }
}
