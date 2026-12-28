"""Download the raw public data TensorPort is built from.

    python tools/fetch_data.py <raw-dir>

Standard library only. See NOTICE.md for sources and terms.
"""
import json, os, random, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

PORTWATCH = "https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services/"
FILES = {
    "marnet_20km.gpkg": "https://raw.githubusercontent.com/eurostat/searoute/master/modules/core/src/main/resources/marnet/marnet_plus_20km.gpkg",
    "coast50.json": "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_coastline.geojson",
    "pub151.pdf": "https://web.archive.org/web/2020id_/https://msi.nga.mil/api/publications/download?key=16694076/SFH00000/Pub151bk.pdf&type=view",
}
TYPES = ("container", "dry_bulk", "general_cargo", "roro", "tanker")
# Port calls averaged over the two calibration windows.
WINDOWS = {"calls_2023": ("2023-01-01", "2023-10-31"), "calls_2025": ("2025-03-01", "2026-02-28")}


def query(service, patience=12, **params):
    body = {"where": "1=1", "outFields": "*", "returnGeometry": "false", "f": "json", **params}
    data = urllib.parse.urlencode(body).encode()
    error, tries, busy = None, 0, 0
    while tries < 5 and busy < patience:
        try:
            with urllib.request.urlopen(PORTWATCH + service + "/FeatureServer/0/query", data, timeout=60) as r:
                out = json.load(r)
            if "error" not in out:
                return out
            error, code = RuntimeError(out["error"]), out["error"].get("code")
        except Exception as e:  # a network hiccup, or the same refusal sent as an HTTP status
            error, code = e, getattr(e, "code", None)
        if code == 429:  # everyone's requests share one allowance, counted by the minute
            busy += 1
            if busy < patience:
                print("PortWatch is busy, waiting a minute or so", flush=True)
                time.sleep(random.uniform(61, 90))  # not the same point of every minute
            continue
        tries += 1
        time.sleep(tries)
    raise error


def every_row(service, at_once=6, patience=12, **params):
    total = query(service, patience, returnCountOnly="true", **params)["count"]
    with ThreadPoolExecutor(at_once) as pool:
        pages = pool.map(lambda o: query(service, patience, resultOffset=o, resultRecordCount=1000,
                                         orderByFields="ObjectId", **params)["features"], range(0, total, 1000))
        rows = [f["attributes"] for page in pages for f in page]
    if len(rows) != total:
        raise RuntimeError(f"{service}: expected {total} rows, got {len(rows)}")
    return rows


def mean_calls(start, end):
    stats = [{"statisticType": "avg", "onStatisticField": "portcalls_" + t, "outStatisticFieldName": t} for t in TYPES]
    rows, offset = [], 0
    while True:
        page = query("Daily_Ports_Data", where=f"date>=DATE '{start}' AND date<=DATE '{end}'", outFields="",
                     groupByFieldsForStatistics="portid", outStatistics=json.dumps(stats),
                     orderByFields="portid", resultOffset=offset, resultRecordCount=1000)["features"]
        rows += [f["attributes"] for f in page]
        offset += len(page)
        if len(page) < 1000:
            return rows


def main(out):
    os.makedirs(out, exist_ok=True)
    jobs = {
        "transits.json": lambda: every_row("Daily_Chokepoints_Data"),
        "ports.json": lambda: every_row("PortWatch_ports_database"),
        **{k + ".json": (lambda w=w: mean_calls(*w)) for k, w in WINDOWS.items()},
    }
    def table(name):
        rows = jobs[name]()
        with open(os.path.join(out, name), "w", encoding="utf8") as f:
            json.dump(rows, f)
        print(name, len(rows), flush=True)

    def file(name):
        req = urllib.request.Request(FILES[name], headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=120) as r, open(os.path.join(out, name), "wb") as f:
            f.write(r.read())
        print(name, flush=True)

    with ThreadPoolExecutor(len(jobs) + len(FILES)) as pool:
        work = [pool.submit(table, n) for n in jobs] + [pool.submit(file, n) for n in FILES]
        for w in work:
            w.result()
    print("Then: pdftotext pub151.pdf pub151.txt")


if __name__ == "__main__":
    main(sys.argv[1])
