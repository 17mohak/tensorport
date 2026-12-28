"""Bring the counts, storms and waves up to date, for the weekly build.

    python tools/refresh.py

Standard library only. Reads PortWatch from five weeks before the last day already held, because it revises recent
days. If its query service stays busy, the same days come from its prepared download of the whole table. Then checks that every chokepoint is there on every day before anything is written. Waves, storms and the list of
disruptions are extras: if one source does not answer, its last copy stays, with its own date.
"""
import csv, datetime as dt, gzip, io, json, os, sys, time, urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fetch_data import TYPES, every_row, query  # noqa: E402

DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "backend", "src", "main", "resources", "data")
GATES = 28
AGAIN = 35  # days
PATIENCE = 4  # refusals before a query is given up: there is a download or a last copy to use instead
# The whole of Daily_Chokepoints_Data as one file, kept ready by PortWatch's site; it costs the query service nothing.
EXPORT = ("https://hub.arcgis.com/api/v3/datasets/3da2b9ca97684916b75c4013f95d18ab_0/downloads/data"
          "?format=csv&spatialRefId=4326&where=1%3D1")
KNOWN = {1000000: (4, "Red Sea"), 10000004: (6, "Strait of Hormuz")}  # as in Live.java


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "tensorport"}), timeout=60) as r:
        return json.load(r)


def download(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "tensorport"}), timeout=180) as r:
        return r.read().decode("utf-8-sig")


def exported(since, before, tries=6):
    """The rows from `since` on, out of the download. Raises if it has not caught up with `before`, the last day held."""
    for attempt in range(tries):
        text = download(EXPORT)
        if text.startswith("date,"):
            break
        if attempt == tries - 1:  # the site answers with a note while it is still making the file
            raise RuntimeError("PortWatch's download is not ready: " + text[:200])
        time.sleep(30)
    rows = []
    for r in csv.DictReader(io.StringIO(text)):
        r["date"] = r["date"][:10].replace("/", "-")
        if r["date"] >= since.isoformat():
            rows.append(r)
    newest = max((r["date"] for r in rows), default="nothing")
    if not rows or newest < before:
        raise RuntimeError(f"PortWatch's download is older than the counts held: {newest}, not {before}")
    return rows


def recent(since, before):
    try:
        return every_row("Daily_Chokepoints_Data", at_once=1, patience=PATIENCE, where=f"date>=DATE '{since}'",
                         outFields="date,portid," + ",".join("n_" + t for t in TYPES))
    except Exception as e:
        print("the query did not get through, using the download:", repr(e), flush=True)
        return exported(since, before)


def merge(held, rows):
    """Puts fresh rows over the held ones. Raises if a chokepoint or a day would be missing."""
    for r in rows:
        held[(r["date"], int(r["portid"][10:]))] = [int(r["n_" + t] or 0) for t in TYPES]
    days = sorted({d for d, _ in held})
    first, last = dt.date.fromisoformat(days[0]), dt.date.fromisoformat(days[-1])
    if len(days) != (last - first).days + 1:
        raise SystemExit("a day is missing from the counts")
    if len(held) != len(days) * GATES:
        raise SystemExit("a chokepoint is missing on some day")
    return days


def transits():
    path = os.path.join(DATA, "transits.csv.gz")
    with gzip.open(path, "rt") as f:
        held = {(r[0], int(r[1])): [int(v) for v in r[2:]] for r in list(csv.reader(f))[1:]}
    before = max(d for d, _ in held)
    since = dt.date.fromisoformat(before) - dt.timedelta(days=AGAIN)
    days = merge(held, recent(since, before))
    text = io.StringIO()
    text.write("date,chokepoint," + ",".join(TYPES) + "\n")
    for (d, g), v in sorted(held.items()):
        text.write(f"{d},{g}," + ",".join(map(str, v)) + "\n")
    # no timestamp inside, so the file only changes when the counts do
    with open(path, "wb") as raw, gzip.GzipFile(fileobj=raw, mode="wb", mtime=0) as z:
        z.write(text.getvalue().encode())
    print("counts to", days[-1], "- were to", before)
    week = days[-7:]
    return days[-1], [{"gate": g, "perDay": round(sum(sum(held[(d, g)]) for d in week) / 7, 1)} for g in range(1, GATES + 1)]


def in_force():
    out = []
    for f in query("portwatch_disruptions_database", PATIENCE, where="eventtype='OT' AND todate IS NULL", outFields="eventid,fromdate")["features"]:
        a = f["attributes"]
        if a["eventid"] in KNOWN:
            gate, name = KNOWN[a["eventid"]]
            day = dt.datetime.fromtimestamp(a["fromdate"] / 1000, dt.timezone.utc).date().isoformat()
            out.append({"gate": gate, "name": name, "since": day})
    return {"inForce": sorted(out, key=lambda x: x["since"])}


def sea():
    with open(os.path.join(DATA, "chokepoints.csv"), encoding="utf8") as f:
        at = list(csv.DictReader(f))
    places = get("https://marine-api.open-meteo.com/v1/marine?current=wave_height&latitude=" + ",".join(p["lat"] for p in at)
                 + "&longitude=" + ",".join(p["lon"] for p in at))
    if len(places) != GATES:
        raise ValueError("expected every chokepoint")
    return {"seaAt": places[0]["current"]["time"] + "Z",
            "sea": [{"gate": i + 1, "waves": p["current"]["wave_height"]} for i, p in enumerate(places)]}


def storms():
    out = []
    for f in get("https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=TC")["features"]:
        p, (lon, lat) = f["properties"], f["geometry"]["coordinates"]
        if str(p["iscurrent"]).lower() == "true":
            out.append({"name": p["name"].replace("Tropical Cyclone ", ""), "lon": lon, "lat": lat, "level": p["alertlevel"],
                        "windKmh": round(p["severitydata"]["severity"], 1), "report": p["url"]["report"]})
    return {"stormsAt": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "storms": out}


def main():
    path = os.path.join(DATA, "live.json")
    with open(path, encoding="utf8") as f:
        live = json.load(f)
    live["trafficTo"], live["traffic"] = transits()  # nothing is published without the counts
    for part in (in_force, sea, storms):
        try:
            live.update(part())
        except Exception as e:
            print(part.__name__, "did not answer, keeping the last copy:", repr(e))
    with open(path, "w", encoding="utf8") as f:
        json.dump(live, f, separators=(",", ":"))


if __name__ == "__main__":
    main()
