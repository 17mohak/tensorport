import type { Blast, Weapon } from "./weapons";

/**
 * Chaos mode's sound: short recordings, played the moment something happens and never otherwise. There is no background
 * noise. They are made by tools/build_sounds.py from public-domain sets, and packed in one file that is fetched only when
 * someone reaches for the red switch. Playing one is a single buffer and a gain, so a busy frame cannot make it crackle.
 */
export type Effect =
  | "tick" | "detent" | "refuse" | "bell" | "clean" | "star" | "won" | "lost" | "cover" | "shut" | "key" | "charge" | "dark" | "alarm" | "ignite"
  | "missile" | "salvo" | "falling" | "streak" | "laser" | "zap" | "mines" | "sonar" | "horn" | "gale" | "wave"
  | "small" | "medium" | "large" | "huge" | "erupt" | "torpedo";

/** Where a sound sits: -1 is left, 1 is right. Loudness is 1 for something right in front, and low for the far side. */
export type Spot = { pan: number; loud: number };
const HERE: Spot = { pan: 0, loud: 1 };

/** What each weapon sounds like as it is used, and each blast as it lands. */
export const LAUNCH: Partial<Record<Weapon, Effect>> = {
  missile: "missile", nuke: "missile", cluster: "salvo", asteroid: "falling", meteors: "streak", laser: "laser", mines: "mines", submarine: "sonar",
  warships: "horn", hurricane: "gale", tsunami: "wave",
};
export const LANDING: Record<Blast, Effect> = {
  missile: "medium", nuke: "large", warhead: "small", asteroid: "huge", meteor: "small", burn: "zap", eruption: "erupt", torpedo: "torpedo",
};

/** The pack: a length, an index of where each take lies, then the recordings. */
export function readPack(raw: ArrayBuffer): Map<Effect, ArrayBuffer[]> {
  const size = new DataView(raw).getUint32(0, true), base = 4 + size;
  const index = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, size))) as Record<Effect, [number, number][]>;
  return new Map(Object.entries(index).map(([name, takes]) => [name as Effect, takes.map(([at, length]) => raw.slice(base + at, base + at + length))]));
}

type Take = { buffer: AudioBuffer; from: number };
type Voice = { name: Effect; start: number; end: number; loud: number; stop: () => void };

const PACK = "/chaos/sounds.bin", KEPT = "tensorport-chaos-mute", MOST = 14;
/** These have a pitch or a rhythm of their own, so they are played as recorded. The rest vary a little each time. */
const EXACT = new Set<Effect>(["bell", "clean", "star", "won", "lost", "charge", "alarm", "falling", "horn", "sonar", "refuse"]);
const saved = () => {
  try {
    return localStorage.getItem(KEPT) === "1";
  } catch {
    return false;
  }
};

export class Sound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private bus: AudioNode | null = null;
  private pack: Promise<ArrayBuffer> | null = null;
  private takes = new Map<Effect, Take[]>();
  private lastTake = new Map<Effect, number>();
  private voices: Voice[] = [];
  /** Asked for while still being unpacked: played late only if it would not be noticed. */
  private waiting: { name: Effect; spot: Spot; at: number }[] = [];
  private off = saved();

  get muted() {
    return this.off;
  }

  /** Fetches the recordings, so they are there by the first click. Safe to call often. */
  ready() {
    this.pack ??= fetch(PACK).then((r) => {
      if (!r.ok) throw new Error(`${r.status} for the sounds`);
      return r.arrayBuffer();
    }).catch((e) => {
      this.pack = null; // try again next time
      throw e;
    });
    this.pack.catch(() => {}); // without its sounds the game still works
    return this.pack;
  }

  /** Browsers allow sound only after a click or a key press, so this is called from one. */
  wake() {
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext({ latencyHint: "interactive" });
      } catch {
        return; // no sound on this machine
      }
      const { ctx } = this, limit = ctx.createDynamicsCompressor();
      this.master = ctx.createGain();
      this.master.gain.value = this.off ? 0 : 1;
      // only catches several blasts at once: a single one passes untouched
      limit.threshold.value = -5;
      limit.knee.value = 3;
      limit.ratio.value = 20;
      limit.attack.value = 0.001;
      limit.release.value = 0.09;
      limit.connect(this.master).connect(ctx.destination);
      this.bus = limit;
      this.ready().then((raw) => this.unpack(raw)).catch(() => {});
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  private async unpack(raw: ArrayBuffer) {
    const ctx = this.ctx!;
    await Promise.all([...readPack(raw)].map(async ([name, files]) => {
      this.takes.set(name, await Promise.all(files.map(async (f) => {
        const buffer = await ctx.decodeAudioData(f), d = buffer.getChannelData(0);
        let i = 0; // decoders pad the start by different amounts, so find the first sound
        while (name !== "falling" && i < d.length && Math.abs(d[i]) < 0.004) i++; // that one swells from nothing, and ends on the impact
        return { buffer, from: Math.max(0, i / buffer.sampleRate - 0.0008) };
      })));
      const now = performance.now();
      for (const w of this.waiting.filter((x) => x.name === name)) if (now - w.at < 260) this.play(name, w.spot);
      this.waiting = this.waiting.filter((x) => x.name !== name);
    }));
  }

  mute(on: boolean) {
    this.off = on;
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(on ? 0 : 1, this.ctx.currentTime, 0.012);
    try {
      localStorage.setItem(KEPT, on ? "1" : "0");
    } catch { /* it will ask again next time */ }
  }

  /** Plays one, and returns a way to cut it short. */
  play(name: Effect, spot: Spot = HERE): () => void {
    const { ctx, bus } = this, nothing = () => {};
    if (!ctx || !bus || this.off || spot.loud < 0.02) return nothing;
    const takes = this.takes.get(name);
    if (!takes) {
      this.waiting.push({ name, spot, at: performance.now() });
      return nothing;
    }
    const t = ctx.currentTime;
    this.voices = this.voices.filter((v) => v.end > t);
    if (this.voices.some((v) => v.name === name && t - v.start < 0.03)) return nothing; // the same thing twice in a blink is just louder
    if (this.voices.length >= MOST) { // the faintest of the older ones makes room
      const [old] = [...this.voices].sort((a, b) => a.loud - b.loud || a.start - b.start);
      old.stop();
      this.voices.splice(this.voices.indexOf(old), 1);
    }
    const k = takes.length > 1 ? (this.lastTake.get(name) ?? -1) + 1 + Math.floor(Math.random() * (takes.length - 1)) : 0; // never the same take twice running
    const { buffer, from } = takes[k % takes.length], rate = EXACT.has(name) ? 1 : 0.97 + Math.random() * 0.06;
    this.lastTake.set(name, k % takes.length);
    const source = ctx.createBufferSource(), level = ctx.createGain(), pan = ctx.createStereoPanner(), chain: AudioNode[] = [source];
    source.buffer = buffer;
    source.playbackRate.value = rate;
    level.gain.value = spot.loud;
    pan.pan.value = Math.max(-0.8, Math.min(0.8, spot.pan));
    if (spot.loud < 0.5) { // the planet is in the way
      const dull = ctx.createBiquadFilter();
      dull.type = "lowpass";
      dull.frequency.value = 900;
      chain.push(dull);
    }
    chain.push(level, pan, bus);
    chain.reduce((a, b) => (a.connect(b), b));
    source.onended = () => pan.disconnect();
    source.start(t, from);
    const stop = () => {
      level.gain.setTargetAtTime(0, ctx.currentTime, 0.012);
      source.stop(ctx.currentTime + 0.08);
    };
    this.voices.push({ name, start: t, end: t + (buffer.duration - from) / rate, loud: spot.loud, stop });
    return stop;
  }

  /** Holds its breath while the page is out of sight. */
  hush(on: boolean) {
    if (on) void this.ctx?.suspend();
    else void this.ctx?.resume();
  }
}

/** One for the page: the red switch starts it and chaos mode carries on with it. */
export const sound = new Sound();
