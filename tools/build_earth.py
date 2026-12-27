"""Download open height data and a coastline, and build the map chaos mode draws the Earth from.

    python tools/build_earth.py <raw-dir>

Needs numpy, scipy and Pillow. Writes frontend/public/chaos/shape.webp. Sources and terms are in NOTICE.md.
"""
import json, os, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd

RAW = sys.argv[1]
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "frontend", "public", "chaos", "shape.webp")
TERRAIN = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/4/{x}/{y}.png"
LAND = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_land.geojson"
W, H = 4096, 2048


def fetch():
    jobs = [("land.json", LAND)] + [(f"t_{x}_{y}.png", TERRAIN.format(x=x, y=y)) for x in range(16) for y in range(16)]

    def get(job):
        path = os.path.join(RAW, job[0])
        if os.path.exists(path) and os.path.getsize(path) > 500:
            return
        for attempt in range(4):
            try:
                with urllib.request.urlopen(urllib.request.Request(job[1], headers={"User-Agent": "Mozilla/5.0"}), timeout=60) as r:
                    data = r.read()
                with open(path, "wb") as f:
                    f.write(data)
                return
            except OSError as e:
                error = e
                time.sleep(1 + attempt)
        raise error

    os.makedirs(RAW, exist_ok=True)
    with ThreadPoolExecutor(16) as pool:
        list(pool.map(get, jobs))


def shape():
    """Distance to the coast in red, height and depth in green, both around a middle of 128."""
    mercator = np.zeros((4096, 4096), np.float32)
    for x in range(16):
        for y in range(16):
            t = np.asarray(Image.open(os.path.join(RAW, f"t_{x}_{y}.png")).convert("RGB")).astype(np.float32)
            mercator[y * 256:y * 256 + 256, x * 256:x * 256 + 256] = t[..., 0] * 256 + t[..., 1] + t[..., 2] / 256 - 32768
    lat = np.radians(np.clip(90 - (np.arange(H) + 0.5) * 180 / H, -85, 85))
    rows = (1 - np.arcsinh(np.tan(lat)) / np.pi) / 2 * 4096 - 0.5
    high = nd.map_coordinates(mercator, np.meshgrid(rows, np.arange(W), indexing="ij"), order=1, mode="nearest")
    drawn = Image.new("L", (2 * W, 2 * H))
    pen = ImageDraw.Draw(drawn)
    flat = lambda ring: [((x + 180) / 360 * 2 * W, (90 - y) / 180 * 2 * H) for x, y in ring]
    with open(os.path.join(RAW, "land.json")) as f:
        features = json.load(f)["features"]
    for g in (f["geometry"] for f in features):
        for polygon in g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]:
            pen.polygon(flat(polygon[0]), fill=255)
            for hole in polygon[1:]:
                pen.polygon(flat(hole), fill=0)
    land = np.asarray(drawn) > 127
    around = np.concatenate([land[:, -256:], land, land[:, :256]], 1)  # so distance carries over the date line
    far = (nd.distance_transform_edt(around) - nd.distance_transform_edt(~around))[:, 256:-256]
    far = (far[::2, ::2] + far[1::2, ::2] + far[::2, 1::2] + far[1::2, 1::2]) / 8
    height = np.where(far > 0, 128 + 127 * np.sqrt(np.clip(high, 0, 6400) / 6400), 127 - 127 * np.sqrt(np.clip(-high, 0, 9000) / 9000))
    values = np.dstack([np.clip(128 + far * 5, 0, 255), height, np.zeros_like(far)])
    Image.fromarray(np.clip(values, 0, 255).astype(np.uint8)).save(OUT, lossless=True, method=4)


if __name__ == "__main__":
    fetch()
    shape()
