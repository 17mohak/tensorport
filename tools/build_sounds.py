"""Build chaos mode's sound effects from public-domain recordings.

    python tools/build_sounds.py <folder of unpacked sets>

Needs numpy, scipy and soundfile (only here, never at run time). Every source is CC0; NOTICE.md lists the sets. Each
effect is cut to start on its first sound, layered, balanced to a loudness for its job, and packed into one file:
a 4-byte length, a JSON index of [name, takes: [offset, length]], then the MP3s.
"""
import glob, io, json, os, sys
import numpy as np
import soundfile as sf
from scipy.signal import butter, resample_poly, sosfilt

RATE = 44100
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "frontend", "public", "chaos", "sounds.bin")
FILES = {}


def src(name, pitch=1.0, cut=None, fade=0.03, high=None, low=None, back=False, skip=0.0):
    """A recording, from the moment it starts. `pitch` below 1 is lower and slower."""
    x, rate = sf.read(FILES[name], always_2d=True)
    x = x.mean(1)
    x = x[max(0, np.argmax(np.abs(x) > 0.02 * np.abs(x).max()) - int(0.0008 * rate)) + int(skip * rate):]
    n = int(round(1000 * rate * pitch / RATE))
    x = resample_poly(x, 1000, n)
    if back:
        x = x[::-1]
    if cut:
        x = x[: int(cut * RATE)].copy()
    k = min(len(x), int(fade * RATE))
    x[-k:] *= np.cos(np.linspace(0, np.pi / 2, k)) ** 2
    if back:
        x[:k] *= np.linspace(0, 1, k)
    for kind, f in (("high", high), ("low", low)):
        if f:
            x = sosfilt(butter(2, f, kind, fs=RATE, output="sos"), x)
    return x / (np.abs(x).max() + 1e-9)


def mix(*parts):
    """Layers of (seconds in, level, sound)."""
    out = np.zeros(max(int(t * RATE) + len(x) for t, _, x in parts))
    for t, level, x in parts:
        i = int(t * RATE)
        out[i : i + len(x)] += level * x
    return out


def tone(seconds, freqs, partials, attack=0.01, release=0.05, wobble=0.0):
    """A steady tone from its partials, `freqs` being a number or a (from, to) glide."""
    t = np.arange(int(seconds * RATE)) / RATE
    f = np.geomspace(*freqs, len(t)) if isinstance(freqs, tuple) else np.full(len(t), float(freqs))
    turn = 2 * np.pi * np.cumsum(f * (1 + wobble * np.sin(2 * np.pi * 5.1 * t))) / RATE
    x = sum(a * np.sin(k * turn + k) * (k * f < 16000) for k, a in partials)
    a, r = int(attack * RATE), int(release * RATE)
    x[:a] *= np.sin(np.linspace(0, np.pi / 2, a)) ** 2
    x[-r:] *= np.cos(np.linspace(0, np.pi / 2, r)) ** 2
    return x / np.abs(x).max()


def horn():
    """A ship's horn: a low chord of reeds, each a little out of tune, opening as the air comes up."""
    reeds = [(k, 1 / k ** 0.75) for k in range(1, 26)]
    x = sum(g * tone(1.35, f, reeds, 0.07, 0.3) for f, g in ((87.3, 1), (87.9, 0.8), (110.4, 0.8), (130.6, 0.6)))
    shut, open_ = (sosfilt(butter(2, f, "low", fs=RATE, output="sos"), x) for f in (320, 1500))
    way = np.clip(np.arange(len(x)) / (0.16 * RATE), 0, 1)
    x = shut * (1 - way) + open_ * way
    for d, g in ((0.031, 0.3), (0.067, 0.22), (0.113, 0.16), (0.19, 0.1), (0.31, 0.06)):  # the harbour wall
        x = mix((0, 1, x), (d, g, x))
    return x


def ratchet():
    """Winding up for the button: clicks that come faster and higher until it lets go."""
    parts, t, i = [], 0.0, 0
    while t < 1.24:
        parts.append((t, 0.55 + 0.45 * t / 1.24, src("sfx100v2_switch_01", 0.85 + 0.75 * t / 1.24, 0.05, 0.02)))
        t += 0.105 * 0.915 ** i + 0.012
        i += 1
    rise = tone(1.28, (70, 420), [(1, 1), (2, 0.35), (3, 0.12)], 0.5, 0.015) * np.linspace(0, 1, int(1.28 * RATE)) ** 1.5
    return mix(*parts, (0, 0.4, rise))


def effects():
    s = src
    pops = lambda *at: [(t, g, s("cannon_02", p, 0.4, 0.15)) for t, g, p in at]
    return {
        # the panel: short, dry and close. Loudness is in decibels, over the loudest twentieth of a second
        "tick": (-20, [mix((0, 1, s("sfx100v2_switch_01", p, 0.08)), (0, 0.5, s("click_005", 0.6))) for p in (1, 1.06, 0.95)]),
        "detent": (-24, [s("toggle_001", p) for p in (1, 1.05)]),
        "refuse": (-20, [mix((0, 1, s("error_005", 1.0, 0.16)), (0.11, 0.9, s("error_005", 0.94, 0.2)))]),
        "bell": (-19, [mix((0, 1, s("bell_01", 0.8, 0.9, 0.5)), (0.27, 0.85, s("bell_01", 0.8, 1.2, 0.8)))]),
        "clean": (-20, [mix((0, 1, s("confirmation_002")), (0, 0.35, s("splash_09")))]),
        "star": (-19, [s("confirmation_001", 1.0)]),
        "won": (-17, [mix((0, 0.9, s("confirmation_001", 0.84)), (0.15, 0.9, s("confirmation_001", 1.0)), (0.3, 1, s("confirmation_002", 1.0)), (0.3, 0.35, s("bell_01", 0.8, 1.2, 0.8)))]),
        "lost": (-18, [mix((0, 1, s("gong_02", 0.62, 1.4, 0.9)), (0, 0.4, s("error_006", 0.7)))]),
        # the red switch
        "cover": (-17, [mix((0, 1, s("metal_open_01", 1.0, 0.4, 0.2)), (0, 0.5, s("sfx100v2_switch_02", 0.8, 0.1)))]),
        "shut": (-15, [mix((0, 1, s("metal_slam_01", 1.15, 0.4, 0.2)), (0, 0.4, s("click_005", 0.5)))]),
        "key": (-18, [mix((0, 0.6, s("keys_02", 1.0, 0.2, 0.08)), (0.15, 1, s("switch_02", 0.85, 0.12)))]),
        "charge": (-19, [ratchet()]),
        "dark": (-12, [mix((0, 1, s("slam_02")), (0, 0.5, s("metal_slam_01", 0.8)), (0.17, 0.9, s("slam_02", 0.86)), (0.38, 1, s("slam_02", 0.7)), (0.38, 0.5, s("metal_slam_01", 0.62)),
                           (0.02, 0.22, tone(1.0, (170, 28), [(k, 1 / k) for k in range(1, 9)], 0.02, 0.4)))]),
        "alarm": (-19, [mix(*[(t, 1, sosfilt(butter(2, [300, 2600], "band", fs=RATE, output="sos"), tone(0.2, f, [(k, 1 / k) for k in range(1, 30, 2)], 0.004, 0.02))) for t, f in ((0, 466), (0.22, 622), (0.56, 466), (0.78, 622))])]),
        "ignite": (-10, [mix((0, 1, s("explosion_01", 0.62, 2.2, 1.2)), (0, 1, s("lowFrequency_explosion_000", 0.8, 2.2, 0.8)), (0.02, 0.28, s("thrusterFire_003", 0.8, 1.9, 1.6, low=2600)))]),
        # going off
        "missile": (-16, [mix(*pops((0, 0.9, p)), (0.02, 0.8, s("rocket_01", 1.7 * p, 0.85, 0.35))) for p in (1, 0.94, 1.07)]),
        "salvo": (-15, [mix(*pops((0, 0.9, 1), (0.07, 0.8, 1.12), (0.15, 0.85, 0.94), (0.22, 0.8, 1.06)), (0.05, 0.7, s("rocket_01", 1.8, 0.85, 0.35)))]),
        "falling": (-13, [mix((0, 1, s("sfx100v2_thunder_01", 1.35, 2.56, 0.02, back=True, skip=0.6)[-int(2.56 * RATE):]), (0, 0.1, tone(2.56, (1500, 420), [(1, 1), (2, 0.2)], 1.2, 0.01)))]),
        "streak": (-19, [s("sfx100v2_air_02", p, 0.8, 0.3) for p in (1.5, 1.7)]),
        "laser": (-16, [mix((0, 1, s("laserLarge_001")), (0, 0.4, s("cannon_02", 1.4, 0.1)))]),
        "zap": (-22, [mix((0, 1, s(n, p, 0.16, 0.08)), (0, 0.6, s("explosionCrunch_000", 1.7, 0.22, 0.12))) for n, p in (("laserSmall_000", 0.8), ("laserSmall_003", 0.75), ("laserSmall_000", 0.9))]),
        "mines": (-18, [mix(*[(t, g, x) for t, p in ((0, 1), (0.17, 0.9), (0.31, 1.08)) for g, x in ((1, s("splash_10", 0.8 * p, 0.2)), (0.3, s("metal_hit_02", 0.7 * p, 0.2)))])]),
        "sonar": (-20, [s("sonar_ping_0", 1.5, 1.3, 0.9, high=180)]),
        "horn": (-15, [horn()]),
        "gale": (-14, [mix((0, 1, s("sfx100v2_thunder_01", 1.1, 2.3, 1.7, skip=0.62)), (0, 0.5, s("bang_09", 0.7)))]),
        "wave": (-13, [mix((0, 1, s("WaterSurfaceExplosion02", 0.55, 2.6, 1.7)), (0.35, 0.5, s("splash_07", 0.62, 1.8, 1.2)))]),
        # what it hits
        "small": (-14, [mix((0, 1, s("bang_09", p)), (0, 0.9, s("explosionCrunch_000", 1.15 * p, 0.6, 0.4))) for p in (1, 1.1, 0.92)]),
        "medium": (-11, [mix((0, 0.7, s("bang_09", 0.85 * p)), (0, 1, s("explosionCrunch_001", p, 1.2, 0.9)), (0, 0.7, s("cannon_04", 0.8 * p))) for p in (1, 1.07, 0.93)]),
        "large": (-8, [mix((0, 0.7, s("bang_09", 0.7 * p)), (0, 1, s("Chunky%20Explosion", p, 3.0, 2.0, skip=0.17)), (0, 0.9, s("lowFrequency_explosion_000", 0.9 * p, 2.0, 1.0))) for p in (1, 0.92)]),
        "huge": (-6, [mix((0, 0.8, s("bang_09", 0.55)), (0, 1, s("Chunky%20Explosion", 0.62, 4.6, 3.4, skip=0.17)), (0, 1, s("lowFrequency_explosion_000", 0.55, 3.5, 2)), (0.02, 0.5, s("explosionCrunch_004", 0.6, 3.0, 2)),
                          *[(t, 0.16, s(n, p, 0.7, 0.4)) for t, n, p in ((1.0, "sfx100v2_stones_01", 0.8), (1.35, "sfx100v2_stones_03", 0.7), (1.8, "sfx100v2_stones_02", 0.75), (2.2, "sfx100v2_stones_01", 0.6))])]),
        "erupt": (-9, [mix((0, 1, s("lowFrequency_explosion_000", 0.65, 3.0, 1.8)), (0, 0.8, s("explosionCrunch_004", 0.7, 2.8, 1.8)), (0, 0.5, s("bang_09", 0.6)),
                           *[(t, 0.2, s("sfx100v2_stones_0%d" % k, p, 0.7, 0.4)) for t, k, p in ((0.6, 1, 0.9), (0.95, 3, 0.8), (1.4, 2, 0.8))])]),
        "torpedo": (-11, [mix((0, 1, s(n, 0.85, 1.5, 1.0)), (0, 0.6, s("lowFrequency_explosion_001", 0.9))) for n in ("WaterSurfaceExplosion06", "WaterSurfaceExplosion08")]),
    }


def master(x, loud):
    """Sets the loudness, keeps clicks from being sharper than they are loud, and rounds off peaks instead of clipping."""
    x = sosfilt(butter(2, 28, "high", fs=RATE, output="sos"), x)
    w = int(0.05 * RATE)
    x = x * 10 ** (loud / 20) / np.sqrt(np.convolve(x * x, np.ones(w) / w, "same").max())
    top = 0.32 if loud <= -19 else 0.5 if loud <= -15 else 2.0
    x *= min(1, top / np.abs(x).max())
    over = np.abs(x) > 0.6
    x[over] = np.sign(x[over]) * (0.6 + 0.33 * np.tanh((np.abs(x[over]) - 0.6) / 0.33))
    x[-64:] *= np.linspace(1, 0, 64)
    return np.concatenate([x, np.zeros(400)]).astype(np.float32)


def main(folder):
    for ext in ("ogg", "wav", "mp3"):
        for p in glob.glob(os.path.join(folder, "**", "*." + ext), recursive=True):
            FILES.setdefault(os.path.basename(p)[: -len(ext) - 1], p)
    FILES["splash_07"] = next(p for p in glob.glob(os.path.join(folder, "**", "splash_07.ogg"), recursive=True))
    index, blob = {}, b""
    for name, (loud, takes) in effects().items():
        index[name] = []
        for x in takes:
            y, f = master(x, loud), io.BytesIO()
            sf.write(f, y, RATE, format="MP3", subtype="MPEG_LAYER_III", bitrate_mode="VARIABLE", compression_level=0.35)
            index[name].append([len(blob), len(f.getvalue())])
            blob += f.getvalue()
        print(f"{name:8} {len(takes)} x {len(takes[0]) / RATE:.2f} s")
    head = json.dumps(index, separators=(",", ":")).encode()
    with open(OUT, "wb") as f:
        f.write(len(head).to_bytes(4, "little") + head + blob)
    print(os.path.getsize(OUT) // 1024, "KB")


if __name__ == "__main__":
    main(sys.argv[1])
