import type { Blast, Weapon } from "./weapons";

/**
 * Every sound in chaos mode, made on the spot from oscillators and noise. There are no recordings, so nothing to download
 * or to license. Each effect is a function of an audio graph and a time, which lets a page play them and a test render them.
 */

type Out = { ctx: BaseAudioContext; to: AudioNode; noise: AudioBuffer };
/** Where a sound sits: -1 is left, 1 is right. Loudness is 1 for something right in front. */
export type Spot = { pan: number; loud: number };
const HERE: Spot = { pan: 0, loud: 1 };

/** A swell and a fall. Exponential curves cannot reach 0, so they stop just short of it. */
function shape(p: AudioParam, t: number, top: number, up: number, down: number) {
  p.setValueAtTime(0.0001, t);
  p.exponentialRampToValueAtTime(Math.max(0.0002, top), t + up);
  p.exponentialRampToValueAtTime(0.0001, t + up + down);
}

function gain(o: Out, value = 1, to: AudioNode = o.to): GainNode {
  const g = o.ctx.createGain();
  g.gain.value = value;
  g.connect(to);
  return g;
}

function place(o: Out, spot: Spot): Out {
  const pan = o.ctx.createStereoPanner();
  pan.pan.value = Math.max(-0.85, Math.min(0.85, spot.pan));
  pan.connect(o.to);
  return { ...o, to: gain(o, spot.loud, pan) };
}

function tone(o: Out, t: number, type: OscillatorType, from: number, to: number, top: number, up: number, down: number) {
  const osc = o.ctx.createOscillator(), g = gain(o, 0);
  osc.type = type;
  osc.frequency.setValueAtTime(from, t);
  osc.frequency.exponentialRampToValueAtTime(Math.max(1, to), t + up + down);
  shape(g.gain, t, top, up, down);
  osc.connect(g);
  osc.start(t);
  osc.stop(t + up + down + 0.05);
}

/** Noise through a filter that sweeps. */
function rush(o: Out, t: number, kind: BiquadFilterType, from: number, to: number, q: number, top: number, up: number, down: number, rate = 1) {
  const src = o.ctx.createBufferSource(), f = o.ctx.createBiquadFilter(), g = gain(o, 0);
  src.buffer = o.noise;
  src.loop = true;
  src.playbackRate.value = rate;
  f.type = kind;
  f.Q.value = q;
  f.frequency.setValueAtTime(from, t);
  f.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + up + down);
  shape(g.gain, t, top, up, down);
  src.connect(f).connect(g);
  src.start(t, Math.random() * 1.5);
  src.stop(t + up + down + 0.05);
}

/** A blast: a crack, a falling thump, a long roar, and debris coming down. Bigger ones are lower, longer and louder. */
function blast(o: Out, t: number, size: number) {
  const s = Math.max(0.2, Math.min(2.5, size)), long = 0.7 + 1.9 * s;
  rush(o, t, "highpass", 1800, 600, 0.5, 0.32 * Math.min(1, s), 0.003, 0.12);
  tone(o, t, "sine", 150 / Math.sqrt(s), 26, 0.85 * Math.min(1, 0.45 + 0.5 * s), 0.008, long * 0.8);
  tone(o, t + 0.02, "triangle", 74 / Math.sqrt(s), 22, 0.4 * Math.min(1, s), 0.02, long);
  rush(o, t, "lowpass", 2600, 90, 0.7, 0.6 * Math.min(1, 0.35 + 0.5 * s), 0.02, long * 1.25, 0.7);
  for (let i = 0; i < Math.min(9, 3 + 4 * s); i++) rush(o, t + 0.35 + Math.random() * long, "bandpass", 500 + Math.random() * 1800, 300, 3, 0.05, 0.004, 0.09 + Math.random() * 0.1);
}

export const EFFECTS = {
  // the red switch
  cover: (o: Out, t: number) => { rush(o, t, "bandpass", 1500, 900, 2, 0.8, 0.002, 0.06); tone(o, t + 0.09, "square", 240, 120, 0.16, 0.002, 0.07); },
  key: (o: Out, t: number) => { for (const d of [0, 0.07, 0.17]) rush(o, t + d, "bandpass", 3200 - d * 6000, 1300, 5, 0.34, 0.001, 0.035); tone(o, t + 0.17, "triangle", 420, 180, 0.14, 0.002, 0.09); },
  charge: (o: Out, t: number) => { tone(o, t, "sawtooth", 55, 330, 0.1, 1.25, 0.08); tone(o, t, "sine", 110, 660, 0.16, 1.25, 0.08); },
  dark: (o: Out, t: number) => { // breakers going one after another, and the hum of everything running down
    for (const d of [0, 0.13, 0.31]) { rush(o, t + d, "lowpass", 2400, 300, 1, 0.5, 0.002, 0.13); tone(o, t + d, "sine", 95, 40, 0.5, 0.004, 0.2); }
    tone(o, t, "sawtooth", 190, 24, 0.1, 0.01, 1.05);
  },
  alarm: (o: Out, t: number) => { for (const d of [0, 0.75, 1.5]) { tone(o, t + d, "sawtooth", 330, 520, 0.075, 0.06, 0.52); tone(o, t + d, "square", 332, 523, 0.04, 0.06, 0.52); } },
  ignite: (o: Out, t: number) => { rush(o, t, "bandpass", 180, 1500, 0.6, 0.7, 0.7, 2.2, 0.8); tone(o, t, "sine", 38, 62, 0.6, 0.6, 2.4); },
  // going off
  missile: (o: Out, t: number) => { rush(o, t, "bandpass", 420, 2400, 1.2, 0.26, 0.25, 0.95); tone(o, t, "sawtooth", 85, 210, 0.05, 0.2, 0.9); },
  falling: (o: Out, t: number) => { rush(o, t, "lowpass", 140, 2200, 0.8, 0.7, 2.3, 0.3, 0.6); tone(o, t, "sawtooth", 210, 48, 0.1, 2.2, 0.35); tone(o, t, "sine", 44, 30, 0.4, 2.2, 0.35); },
  streak: (o: Out, t: number) => { rush(o, t, "bandpass", 2600, 700, 2, 0.45, 0.3, 0.7); },
  mines: (o: Out, t: number) => { for (const d of [0, 0.32, 0.6]) { tone(o, t + d, "triangle", 196, 176, 0.2, 0.002, 0.35); tone(o, t + d, "sine", 523, 505, 0.07, 0.002, 0.28); rush(o, t + d + 0.05, "lowpass", 900, 200, 1, 0.22, 0.02, 0.3); } },
  sonar: (o: Out, t: number) => { tone(o, t, "sine", 1180, 1150, 0.16, 0.006, 1.3); tone(o, t + 0.42, "sine", 1180, 1150, 0.045, 0.006, 1.2); },
  horn: (o: Out, t: number) => { for (const [f, d] of [[98, 0], [123.5, 0.02], [73.4, 0.01]]) { tone(o, t + d, "sawtooth", f, f * 0.99, 0.085, 0.12, 1.1); tone(o, t + 1.45 + d, "sawtooth", f, f * 0.985, 0.085, 0.1, 1.7); } },
  gale: (o: Out, t: number) => { rush(o, t, "bandpass", 260, 900, 2.5, 0.5, 1.1, 1.8, 0.8); rush(o, t + 0.4, "bandpass", 700, 340, 6, 0.18, 0.8, 1.6); },
  wave: (o: Out, t: number) => { tone(o, t, "sine", 30, 46, 0.7, 1.1, 2.6); rush(o, t, "lowpass", 120, 1100, 0.7, 0.6, 2.2, 2.6, 0.7); rush(o, t + 2.2, "highpass", 1400, 2600, 0.5, 0.13, 0.8, 1.9); },
  bell: (o: Out, t: number) => { for (const d of [0, 0.24]) for (const [f, g] of [[784, 0.13], [1960, 0.045], [2950, 0.02]]) tone(o, t + d, "sine", f, f * 0.998, g, 0.002, 1); },
  // the panel
  tick: (o: Out, t: number) => { rush(o, t, "bandpass", 2300, 1700, 3, 1.1, 0.002, 0.05); tone(o, t, "sine", 900, 700, 0.12, 0.002, 0.04); },
  refuse: (o: Out, t: number) => { for (const d of [0, 0.13]) tone(o, t + d, "square", 130, 122, 0.075, 0.004, 0.09); },
  star: (o: Out, t: number) => { tone(o, t, "triangle", 659, 659, 0.2, 0.004, 0.5); tone(o, t + 0.09, "triangle", 988, 988, 0.17, 0.004, 0.7); },
  won: (o: Out, t: number) => { [392, 494, 587, 784].forEach((f, i) => { tone(o, t + i * 0.13, "triangle", f, f, 0.19, 0.01, 1.1); tone(o, t + i * 0.13, "sawtooth", f / 2, f / 2, 0.035, 0.02, 1); }); },
  lost: (o: Out, t: number) => { [330, 277, 220, 147].forEach((f, i) => { tone(o, t + i * 0.22, "triangle", f, f * 0.97, 0.19, 0.01, 0.7); }); },
  // what it hits
  small: (o: Out, t: number) => blast(o, t, 0.4),
  medium: (o: Out, t: number) => blast(o, t, 0.6),
  large: (o: Out, t: number) => blast(o, t, 1),
  huge: (o: Out, t: number) => blast(o, t, 2.5),
  torpedo: (o: Out, t: number) => { tone(o, t, "sine", 105, 30, 0.7, 0.006, 0.75); rush(o, t, "lowpass", 520, 90, 1, 0.55, 0.01, 0.9, 0.6); rush(o, t + 0.2, "bandpass", 420, 1100, 3, 0.09, 0.1, 0.7); },
} satisfies Record<string, (o: Out, t: number) => void>;
export type Effect = keyof typeof EFFECTS;

/** What each weapon sounds like as it is used, and each blast as it lands. */
export const LAUNCH: Partial<Record<Weapon, Effect>> = {
  missile: "missile", nuke: "missile", cluster: "missile", asteroid: "falling", meteors: "streak", mines: "mines", submarine: "sonar", warships: "horn", hurricane: "gale", tsunami: "wave",
};
export const LANDING: Record<Blast, Effect> = {
  missile: "medium", nuke: "large", warhead: "small", asteroid: "huge", meteor: "small", burn: "small", eruption: "large", torpedo: "torpedo",
};

/** Two seconds of noise, softened a little: every rush, roar and crackle is cut from it. */
export function makeNoise(ctx: BaseAudioContext): AudioBuffer {
  const b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = b.getChannelData(0);
  let low = 0;
  for (let i = 0; i < d.length; i++) {
    const w = Math.random() * 2 - 1;
    low = 0.86 * low + 0.14 * w;
    d[i] = 0.55 * w + 1.3 * low;
  }
  return b;
}

/** A large empty hall, and a limiter, so that ten blasts at once stay under the ceiling. */
export function makeRoom(ctx: BaseAudioContext, to: AudioNode): AudioNode {
  const limit = ctx.createDynamicsCompressor(), input = ctx.createGain(), hall = ctx.createConvolver(), wet = ctx.createGain(), out = ctx.createGain();
  limit.threshold.value = -16;
  limit.knee.value = 8;
  limit.ratio.value = 14;
  limit.attack.value = 0.002;
  limit.release.value = 0.22;
  out.gain.value = 0.95;
  const n = Math.floor(ctx.sampleRate * 2.4), echo = ctx.createBuffer(2, n, ctx.sampleRate);
  for (const c of [0, 1]) {
    const d = echo.getChannelData(c);
    let low = 0;
    for (let i = 0; i < n; i++) {
      low = 0.7 * low + 0.3 * (Math.random() * 2 - 1);
      d[i] = low * (1 - i / n) ** 3.2;
    }
  }
  hall.buffer = echo;
  wet.gain.value = 0.24;
  input.connect(limit);
  input.connect(hall).connect(wet).connect(limit);
  limit.connect(out).connect(to);
  return input;
}

/** Sounds that go on, and swell and fade with what is happening. */
export type Scene = { fires: number; storm: number; eruption: number; submarines: number; laser: boolean };

const KEPT = "tensorport-chaos-mute";
const saved = () => {
  try {
    return localStorage.getItem(KEPT) === "1";
  } catch {
    return false;
  }
};

export class Sound {
  private ctx: AudioContext | null = null;
  private out: Out | null = null;
  private master: GainNode | null = null;
  private beds: Record<"hum" | "fire" | "wind" | "rumble" | "laser", GainNode> | null = null;
  private last = new Map<Effect, number>();
  private busy: number[] = [];
  private pinged = 0;
  private off = saved();

  get muted() {
    return this.off;
  }

  /** Browsers allow sound only after a click or a key press, so this is called from one. */
  wake() {
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext({ latencyHint: "interactive" });
      } catch {
        return; // no sound on this machine
      }
      const { ctx } = this;
      this.master = ctx.createGain();
      this.master.gain.value = this.off ? 0 : 1;
      this.master.connect(ctx.destination);
      this.out = { ctx, to: makeRoom(ctx, this.master), noise: makeNoise(ctx) };
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  mute(on: boolean) {
    this.off = on;
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(on ? 0 : 1, this.ctx.currentTime, 0.03);
    try {
      localStorage.setItem(KEPT, on ? "1" : "0");
    } catch { /* it will ask again next time */ }
  }

  /** Plays one, and returns a way to cut it short. */
  play(name: Effect, spot: Spot = HERE): () => void {
    const { ctx, out } = this, nothing = () => {};
    if (!ctx || !out || this.off || spot.loud < 0.02) return nothing;
    const t = ctx.currentTime;
    this.busy = this.busy.filter((end) => end > t);
    // the same sound twice in a blink is just louder, and dozens at once are mud
    if (t - (this.last.get(name) ?? -1) < 0.045 || this.busy.length > 14) return nothing;
    this.last.set(name, t);
    this.busy.push(t + 1.6);
    const here = place(out, spot);
    EFFECTS[name](here, t + 0.005);
    return () => (here.to as GainNode).gain.setTargetAtTime(0, ctx.currentTime, 0.03);
  }

  /** The hum of the dark, fires, wind, a rumbling volcano and the laser. Starts silent and follows the scene. */
  private lay(o: Out): NonNullable<Sound["beds"]> {
    const loop = (kind: BiquadFilterType, freq: number, q: number, rate: number, sway: number, by: number) => {
      const src = o.ctx.createBufferSource(), f = o.ctx.createBiquadFilter(), g = gain(o, 0), lfo = o.ctx.createOscillator(), depth = o.ctx.createGain();
      src.buffer = o.noise;
      src.loop = true;
      src.playbackRate.value = rate;
      f.type = kind;
      f.frequency.value = freq;
      f.Q.value = q;
      lfo.frequency.value = sway;
      depth.gain.value = by;
      lfo.connect(depth).connect(f.frequency);
      src.connect(f).connect(g);
      src.start();
      lfo.start();
      return g;
    };
    const drone = (parts: [OscillatorType, number, number][]) => {
      const g = gain(o, 0);
      for (const [type, freq, level] of parts) {
        const osc = o.ctx.createOscillator();
        osc.type = type;
        osc.frequency.value = freq;
        osc.connect(gain(o, level, g));
        osc.start();
      }
      return g;
    };
    return {
      hum: drone([["sine", 41.2, 0.5], ["sine", 41.6, 0.5], ["triangle", 82.4, 0.12], ["sine", 123.9, 0.06]]),
      fire: loop("bandpass", 620, 0.7, 0.55, 0.7, 260),
      wind: loop("bandpass", 430, 3, 0.7, 0.19, 190),
      rumble: loop("lowpass", 95, 1, 0.35, 0.4, 30),
      laser: drone([["sawtooth", 110, 0.3], ["sawtooth", 110.9, 0.3], ["square", 1320, 0.05], ["sine", 55, 0.6]]),
    };
  }

  /** Called a few times a second with what is going on. */
  follow(s: Scene | null) {
    const { ctx, out } = this;
    if (!ctx || !out) return;
    if (!s && !this.beds) return;
    this.beds ??= this.lay(out);
    const to = (g: GainNode, v: number, speed = 0.5) => g.gain.setTargetAtTime(v, ctx.currentTime, speed);
    to(this.beds.hum, s ? 0.11 : 0);
    to(this.beds.fire, s ? Math.min(0.2, 0.05 * Math.sqrt(s.fires)) : 0);
    to(this.beds.wind, s ? Math.min(0.26, 0.2 * s.storm) : 0);
    to(this.beds.rumble, s ? Math.min(0.5, 0.45 * s.eruption) : 0);
    to(this.beds.laser, s?.laser ? 0.2 : 0, 0.05);
    if (s?.submarines && ctx.currentTime - this.pinged > 5.5) {
      this.pinged = ctx.currentTime;
      this.play("sonar", { pan: 0.2, loud: 0.45 });
    }
  }

  /** Holds its breath while the page is out of sight. */
  hush(on: boolean) {
    if (on) void this.ctx?.suspend();
    else void this.ctx?.resume();
  }
}

/** One for the page: the red switch starts it and chaos mode carries on with it. */
export const sound = new Sound();
