"""Turn the raw downloads into the compact files the engine and the page load.

    python tools/build_data.py <raw-dir>

Needs numpy and scipy (only for building data, never at run time).
"""
import collections, csv, gzip, json, math, os, re, sqlite3, struct, sys
import numpy as np
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import connected_components, dijkstra

RAW = sys.argv[1]
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "backend", "src", "main", "resources", "data")
TYPES = ("container", "dry_bulk", "general_cargo", "roro", "tanker")
R_NM = 3440.065
ZONE_RADIUS_NM = 300
MAX_SNAP_NM = 160  # drops Caspian ports, which have no sea route out
MIN_CALLS = 0.5  # a port needs one modelled call every two days to be used

# A gate is a line drawn across a strait by hand. A voyage passes the chokepoint when it crosses it.
GATES = {
    1: ((32.0, 30.6), (32.8, 30.6)), 2: ((-80.1, 8.9), (-79.3, 9.35)), 3: ((28.7, 41.1), (29.4, 41.1)),
    4: ((43.0, 12.4), (43.9, 12.9)), 5: ((101.9, 0.9), (103.1, 2.2)), 6: ((56.3, 25.9), (57.2, 27.3)),
    7: ((20.9, -34.0), (20.9, -68.0)), 8: ((-5.75, 35.6), (-5.75, 36.4)), 9: ((1.1, 51.3), (1.9, 50.7)),
    10: ((12.2, 55.4), (13.2, 55.6)), 11: ((118.8, 25.5), (120.9, 24.4)), 12: ((128.3, 35.2), (129.7, 32.9)),
    13: ((140.3, 41.7), (140.3, 40.9)), 14: ((120.9, 22.6), (121.3, 18.3)), 15: ((115.3, -8.4), (116.4, -8.4)),
    16: ((125.1, -8.15), (125.1, -9.0)), 17: ((121.3, 38.9), (120.8, 37.6)), 18: ((142.25, -9.0), (142.4, -11.1)),
    19: ((105.5, -5.6), (106.2, -6.2)), 20: ((117.2, 0.35), (120.1, 0.35)), 21: ((-69.6, -52.1), (-69.6, -53.1)),
    22: ((-87.4, 21.3), (-84.4, 22.2)), 23: ((-74.6, 20.4), (-72.9, 19.7)), 24: ((-68.7, 18.4), (-67.0, 18.2)),
    25: ((117.4, 8.7), (117.0, 6.7)), 26: ((-171.0, 66.1), (-163.0, 66.5)), 27: ((121.2, 12.6), (119.7, 12.0)),
    28: ((36.2, 45.2), (37.0, 45.2)),
}


def load(name):
    with open(os.path.join(RAW, name), encoding="utf8") as f:
        return json.load(f)


def nm(a, b):
    la1, la2 = math.radians(a[1]), math.radians(b[1])
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin(math.radians(b[0] - a[0]) / 2) ** 2
    return 2 * R_NM * math.asin(min(1, math.sqrt(h)))


def crosses(p, q, a, b):
    def side(o, u, v):
        return (u[0] - o[0]) * (v[1] - o[1]) - (u[1] - o[1]) * (v[0] - o[0])
    if abs(p[0] - q[0]) > 180:
        return False
    return side(p, q, a) * side(p, q, b) < 0 and side(a, b, p) * side(a, b, q) < 0


def read_network():
    index, nodes, edges = {}, [], {}

    def node(x, y):
        x, y = round(x, 3), round(y, 3)
        if x <= -180:
            x += 360
        if (x, y) not in index:
            index[x, y] = len(nodes)
            nodes.append((x, y))
        return index[x, y]

    for blob, passage in sqlite3.connect(os.path.join(RAW, "marnet_20km.gpkg")).execute('select geometry, pass from "type"'):
        if passage in ("northeast", "northwest"):  # Arctic routes: open for weeks a year, not a diversion
            continue
        body = blob[8 + (0, 32, 48, 48, 64)[(blob[3] >> 1) & 7]:]
        end = "<" if body[0] else ">"
        count = struct.unpack(end + "I", body[5:9])[0]
        xy = struct.unpack(f"{end}{2 * count}d", body[9:9 + 16 * count])
        ids = [node(xy[2 * i], xy[2 * i + 1]) for i in range(count)]
        for a, b in zip(ids, ids[1:]):
            if a != b:
                edges[min(a, b), max(a, b)] = nm(nodes[a], nodes[b])
    return nodes, edges


def matrix(n, edges):
    a = np.array([e[0] for e in edges]); b = np.array([e[1] for e in edges]); w = np.array(list(edges.values()))
    return csr_matrix((np.r_[w, w], (np.r_[a, b], np.r_[b, a])), shape=(n, n))


def main():
    os.makedirs(OUT, exist_ok=True)
    nodes, edges = read_network()
    label = connected_components(matrix(len(nodes), edges))[1]
    main_part = collections.Counter(label).most_common(1)[0]
    print("network", len(nodes), len(edges), "largest part", main_part[1])
    keep = {old: new for new, old in enumerate(i for i in range(len(nodes)) if label[i] == main_part[0])}
    nodes = [nodes[i] for i in keep]
    edges = {(keep[a], keep[b]): w for (a, b), w in edges.items() if a in keep}
    print("longest edge nm", round(max(edges.values())))

    gate_of = {}
    for c, (a, b) in GATES.items():
        hits = [e for e in edges if crosses(nodes[e[0]], nodes[e[1]], a, b)]
        for e in hits:
            assert e not in gate_of, (c, gate_of[e])
            gate_of[e] = c
        if not hits:
            print("!! no lane crosses gate", c)
    print("lanes per gate", dict(sorted(collections.Counter(gate_of.values()).items())))
    with open(os.path.join(OUT, "network.json"), "w") as f:
        json.dump({"nodes": [[round(x, 3), round(y, 3)] for x, y in nodes],
                   "edges": [[a, b, gate_of.get((a, b), 0)] for a, b in edges]}, f, separators=(",", ":"))

    transits = load("transits.json")
    names = {r["portid"]: r["portname"] for r in transits}
    centre = {f["portid"]: f for f in load_chokepoints()}
    with open(os.path.join(OUT, "chokepoints.csv"), "w", newline="", encoding="utf8") as f:
        w = csv.writer(f); w.writerow(["id", "name", "lon", "lat", "gate_lon1", "gate_lat1", "gate_lon2", "gate_lat2"])
        for c, (a, b) in GATES.items():
            p = centre[f"chokepoint{c}"]
            w.writerow([c, names[f"chokepoint{c}"], round(p["lon"], 3), round(p["lat"], 3), *a, *b])
    transits.sort(key=lambda r: (r["date"], int(r["portid"][10:])))
    # mtime=0 keeps the file byte-identical when the data has not changed
    with open(os.path.join(OUT, "transits.csv.gz"), "wb") as raw, gzip.GzipFile(fileobj=raw, mode="wb", mtime=0) as z:
        z.write(("date,chokepoint," + ",".join(TYPES) + "\n").encode())
        for r in transits:
            z.write((f"{r['date']},{r['portid'][10:]}," + ",".join(str(r["n_" + t] or 0) for t in TYPES) + "\n").encode())
    print("transits", len(transits), transits[0]["date"], transits[-1]["date"])

    # --- ports -> zones: a port joins a busier one nearby unless a gate lies between them
    calls = {w: {r["portid"]: r for r in load(w + ".json")} for w in ("calls_2023", "calls_2025")}
    xyz = lambda p: np.array([np.cos(np.radians(p[..., 1])) * np.cos(np.radians(p[..., 0])),
                              np.cos(np.radians(p[..., 1])) * np.sin(np.radians(p[..., 0])), np.sin(np.radians(p[..., 1]))]).T
    N = xyz(np.array(nodes))
    ports = []
    for p in load("ports.json"):
        c = [calls[w].get(p["portid"], {}) for w in calls]
        v = [[x.get(t) or 0 for t in TYPES] for x in c]
        if max(sum(v[0]), sum(v[1])) < MIN_CALLS:
            continue
        i = int(np.argmax(N @ xyz(np.array([p["lon"], p["lat"]]))))
        ports.append({**p, "node": i, "off": nm((p["lon"], p["lat"]), nodes[i]), "v": v})
    ports.sort(key=lambda p: (-sum(p["v"][0]) - sum(p["v"][1]), p["portid"]))
    far = [(p["portname"], round(p["off"])) for p in ports if p["off"] > MAX_SNAP_NM]
    print("ports", len(ports), "dropped, too far from any lane:", far[:20])
    open_edges = {e: w for e, w in edges.items() if e not in gate_of}
    M = matrix(len(nodes), open_edges)
    zones, reach = [], np.empty((0, len(nodes)))
    for p in ports:
        if p["off"] > MAX_SNAP_NM:
            continue
        j = -1
        if zones:
            d = reach[:, p["node"]]
            j = int(np.argmin(d))
            if not d[j] <= ZONE_RADIUS_NM:
                j = -1
        if j < 0:
            zones.append({"p": p, "v": np.zeros((2, 5)), "n": 0})
            reach = np.vstack([reach, dijkstra(M, indices=[p["node"]], limit=ZONE_RADIUS_NM)])
            j = len(zones) - 1
        zones[j]["v"] += np.array(p["v"]); zones[j]["n"] += 1
    print("zones", len(zones))
    with open(os.path.join(OUT, "zones.csv"), "w", newline="", encoding="utf8") as f:
        w = csv.writer(f)
        w.writerow(["id", "name", "country", "lon", "lat", "node", "offset_nm", "ports"]
                   + [f"{y}_{t}" for y in ("2023", "2025") for t in TYPES])
        for i, z in enumerate(zones):
            p = z["p"]
            w.writerow([i, p["portname"], p["country"], round(p["lon"], 3), round(p["lat"], 3), p["node"],
                        round(p["off"], 1), z["n"], *[round(x, 3) for x in z["v"].ravel()]])
    distances(nodes, N, xyz)
    coastline()


def load_chokepoints():
    path = os.path.join(RAW, "choke.json")
    if os.path.exists(path):
        return [f["attributes"] for f in load("choke.json")["features"]]
    import fetch_data
    return fetch_data.every_row("PortWatch_chokepoints_database")


def distances(nodes, N, xyz):
    """Port-to-port distances from NGA Pub. 151, matched by the coordinates the book prints."""
    text = open(os.path.join(RAW, "pub151.txt"), encoding="latin1").read()
    head = re.compile(r"((?:^[A-Z][^a-z\n(]*(?:\([^)\n]*\))?[^a-z\n(]*\n?)+)\s*\((\d+).(\d+)'(\d+)\"?([NS])\.,\s*(\d+).(\d+)'(\d+)\"?([EW])\.\)\s*to:", re.M)
    found = list(head.finditer(text))
    place, blocks = {}, []
    clean = lambda s: re.sub(r"[^a-z, ]", "", " ".join(s.lower().split())).strip(" ,")
    for i, m in enumerate(found):
        g = m.groups()
        lat = (int(g[1]) + int(g[2]) / 60) * (1 if g[4] == "N" else -1)
        lon = (int(g[5]) + int(g[6]) / 60) * (1 if g[8] == "E" else -1)
        name = clean(g[0].strip().split("\n\n")[-1])
        place[name] = (lon, lat)
        blocks.append((name, text[m.end(): found[i + 1].start() if i + 1 < len(found) else None]))
    # the book misprints a few positions (Izmir is given as 21 E); drop places far from PortWatch's
    known = collections.defaultdict(list)
    for p in load("ports.json"):
        known[clean(p["portname"])].append((p["lon"], p["lat"]))
    wrong = [n for n, at in place.items() if n.split(",")[0] in known
             and min(nm(at, k) for k in known[n.split(",")[0]]) > 60]
    print("Pub 151 positions that disagree with PortWatch, dropped:", len(wrong))
    for n in wrong:
        del place[n]
    pairs = {}
    for name, body in blocks:
        if name not in place:
            continue
        body = " ".join(body.split())
        for dest, d in re.findall(r"([A-Z][A-Za-z .'\-]+, [A-Z][A-Za-z .,]+?), (\d{1,2},\d{3}|\d{2,3})(?= |$)", body):
            dest, d = clean(dest), int(d.replace(",", ""))
            if dest in place and dest != name:
                pairs[tuple(sorted((name, dest)))] = d
    rows, dropped = [], 0
    for (a, b), d in sorted(pairs.items()):
        if d < nm(place[a], place[b]) * 0.98:  # shorter than a great circle: a misread line
            dropped += 1
        elif d >= 500:
            rows.append([a, b, *(round(x, 3) for x in place[a] + place[b]), d])
    print("Pub 151: places", len(place), "pairs kept", len(rows), "misread", dropped)
    path = os.path.join(ROOT, "backend", "src", "test", "resources", "pub151.csv")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", newline="", encoding="utf8") as f:
        w = csv.writer(f); w.writerow(["from", "to", "lon1", "lat1", "lon2", "lat2", "nm"]); w.writerows(rows)


def coastline():
    lines = []
    for f in load("coast50.json")["features"]:
        g = f["geometry"]
        for line in g["coordinates"] if g["type"] == "MultiLineString" else [g["coordinates"]]:
            pts = [(round(x, 2), round(y, 2)) for x, y in line]
            pts = [p for i, p in enumerate(pts) if i == 0 or p != pts[i - 1]]
            span = max(max(p[0] for p in pts) - min(p[0] for p in pts), max(p[1] for p in pts) - min(p[1] for p in pts))
            if span >= 0.35 and len(pts) > 2:
                lines.append([v for p in pts for v in p])
    path = os.path.join(ROOT, "frontend", "public", "data", "coastline.json")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f:
        json.dump(lines, f, separators=(",", ":"))
    print("coastline", len(lines), "lines", sum(len(l) for l in lines) // 2, "points", os.path.getsize(path) // 1024, "KB")


if __name__ == "__main__":
    main()
