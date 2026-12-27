"""Download average surface currents measured by drifting buoys, and pack them for chaos mode's oil.

    python tools/build_currents.py <raw-dir>

Needs numpy, scipy and Pillow, and land.json from build_earth.py in the same folder. Writes frontend/public/chaos/sea.bin:
gzipped, first the current on a half-degree grid from 90 N and 180 W, as bytes east then north in fiftieths of a metre a second
(-128 where nobody has measured), then land on a quarter-degree grid, one bit each. Sources and terms are in NOTICE.md.
"""
import gzip, json, os, sys, urllib.request
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd
from scipy.io import netcdf_file

RAW = sys.argv[1]
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "frontend", "public", "chaos", "sea.bin")
ALL = "%5B0:1:1439%5D%5B0:1:631%5D"
URL = f"https://erddap.aoml.noaa.gov/gdp/erddap/griddap/drifter_annualmeans.nc?U{ALL},V{ALL},N{ALL}"
FILL = 3  # half-degree cells: how far a measured current is carried towards an unmeasured shore


def currents():
    path = os.path.join(RAW, "annual.nc")
    if not os.path.exists(path):
        with urllib.request.urlopen(URL, timeout=300) as r, open(path, "wb") as f:
            f.write(r.read())
    v = netcdf_file(path, mmap=False).variables
    top = int(round((89.875 - v["latitude"][-1]) / 0.25))
    out = []
    for name in ("U", "V"):
        fine = np.full((720, 1440), np.nan)
        got = v[name][:].T[::-1].astype(float)  # north first
        fine[top:top + got.shape[0]] = np.where(np.abs(got) < 10, got, np.nan)
        four = fine.reshape(360, 2, 720, 2)
        known = np.isfinite(four).sum((1, 3))
        out.append(np.where(known > 0, np.nansum(four, (1, 3)) / np.maximum(known, 1), np.nan))
    east, north = out
    gap = ~np.isfinite(east)
    far, (i, j) = nd.distance_transform_edt(np.concatenate([gap] * 3, 1), return_indices=True)
    far, i, j = far[:, 720:1440], i[:, 720:1440], j[:, 720:1440] % 720
    east, north = np.where(far <= FILL, east[i, j], np.nan), np.where(far <= FILL, north[i, j], np.nan)
    pack = lambda a: np.where(np.isfinite(a), np.clip(np.round(np.nan_to_num(a) * 50), -127, 127), -128).astype(np.int8)
    return pack(east), pack(north)


def land():
    k = 4  # drawn four times finer, and a cell is land when more than half of it is
    img = Image.new("L", (1440 * k, 720 * k))
    pen = ImageDraw.Draw(img)
    flat = lambda ring: [((x + 180) * 4 * k, (90 - y) * 4 * k) for x, y in ring]
    with open(os.path.join(RAW, "land.json")) as f:
        features = json.load(f)["features"]
    for g in (f["geometry"] for f in features):
        for polygon in g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]:
            pen.polygon(flat(polygon[0]), fill=1)
            for hole in polygon[1:]:
                pen.polygon(flat(hole), fill=0)
    return np.asarray(img).reshape(720, k, 1440, k).mean((1, 3)) > 0.5


if __name__ == "__main__":
    east, north = currents()
    data = east.tobytes() + north.tobytes() + np.packbits(land(), axis=1, bitorder="little").tobytes()
    with open(OUT, "wb") as f:
        f.write(gzip.compress(data, 9, mtime=0))
    print(f"{os.path.getsize(OUT) // 1024} KB, measured or near it: {(east != -128).mean():.0%} of the grid")
