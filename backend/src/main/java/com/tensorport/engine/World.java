package com.tensorport.engine;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.zip.GZIPInputStream;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Everything loaded from the data snapshot: lanes, chokepoints, port zones and daily transits. */
public final class World {

    public record Chokepoint(int id, String name, double lon, double lat, double[] gate) {}

    /** A busy port standing for itself and its smaller neighbours. {@code calls} is [window][ship type], per day. */
    public record Zone(int id, String name, String country, double lon, double lat, int node, double offset,
                       double[][] calls) {}

    public final SeaNetwork net;
    public final List<Chokepoint> chokepoints;
    public final List<Zone> zones;
    public final Transits transits;

    private World(SeaNetwork net, List<Chokepoint> chokepoints, List<Zone> zones, Transits transits) {
        this.net = net;
        this.chokepoints = chokepoints;
        this.zones = zones;
        this.transits = transits;
    }

    public static World load() {
        try {
            List<Chokepoint> cps = chokepoints();
            return new World(network(cps), cps, zones(), Transits.read(open("transits.csv.gz")));
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    public World with(Transits newer) {
        return new World(net, chokepoints, zones, newer);
    }

    public Chokepoint chokepoint(int id) {
        return chokepoints.get(id - 1);
    }

    static InputStream open(String name) throws IOException {
        InputStream in = World.class.getResourceAsStream("/data/" + name);
        if (in == null) throw new IOException("missing data file " + name);
        return name.endsWith(".gz") ? new GZIPInputStream(in, 1 << 16) : in;
    }

    private static SeaNetwork network(List<Chokepoint> cps) throws IOException {
        JsonNode root;
        try (InputStream in = open("network.json")) {
            root = JsonMapper.shared().readTree(in);
        }
        JsonNode nodes = root.get("nodes"), edges = root.get("edges");
        double[] lon = new double[nodes.size()], lat = new double[nodes.size()];
        for (int i = 0; i < lon.length; i++) {
            lon[i] = nodes.get(i).get(0).asDouble();
            lat[i] = nodes.get(i).get(1).asDouble();
        }
        int[] a = new int[edges.size()], b = new int[edges.size()], g = new int[edges.size()];
        for (int i = 0; i < a.length; i++) {
            a[i] = edges.get(i).get(0).asInt();
            b[i] = edges.get(i).get(1).asInt();
            g[i] = edges.get(i).get(2).asInt();
        }
        double[] at = new double[a.length];
        for (int i = 0; i < a.length; i++) {
            if (g[i] != 0) at[i] = crossing(cps.get(g[i] - 1).gate(), lon[a[i]], lat[a[i]], lon[b[i]], lat[b[i]]);
        }
        return new SeaNetwork(lon, lat, a, b, g, at);
    }

    /** Where the lane from p to q meets the gate line, as a fraction of the lane. */
    private static double crossing(double[] gate, double px, double py, double qx, double qy) {
        double gx = gate[2] - gate[0], gy = gate[3] - gate[1], lx = qx - px, ly = qy - py;
        double t = ((gate[0] - px) * gy - (gate[1] - py) * gx) / (lx * gy - ly * gx);
        return Math.clamp(t, 0.01, 0.99);
    }

    public static List<Chokepoint> chokepoints() throws IOException {
        List<Chokepoint> out = new ArrayList<>();
        for (String[] c : rows("chokepoints.csv")) {
            out.add(new Chokepoint(Integer.parseInt(c[0]), c[1], num(c[2]), num(c[3]),
                    new double[] {num(c[4]), num(c[5]), num(c[6]), num(c[7])}));
        }
        return List.copyOf(out);
    }

    private static List<Zone> zones() throws IOException {
        List<Zone> out = new ArrayList<>();
        for (String[] c : rows("zones.csv")) {
            double[][] calls = new double[2][ShipType.COUNT];
            for (int i = 0; i < 10; i++) calls[i / 5][i % 5] = num(c[8 + i]);
            out.add(new Zone(Integer.parseInt(c[0]), c[1], c[2], num(c[3]), num(c[4]), Integer.parseInt(c[5]),
                    num(c[6]), calls));
        }
        return List.copyOf(out);
    }

    /** Splits simple CSV, honouring quoted fields (a few port names contain commas). */
    static List<String[]> rows(String name) throws IOException {
        List<String[]> out = new ArrayList<>();
        try (BufferedReader r = new BufferedReader(new InputStreamReader(open(name), StandardCharsets.UTF_8))) {
            r.readLine();
            for (String line; (line = r.readLine()) != null; ) {
                List<String> cells = new ArrayList<>();
                StringBuilder cell = new StringBuilder();
                boolean quoted = false;
                for (char ch : line.toCharArray()) {
                    if (ch == '"') quoted = !quoted;
                    else if (ch == ',' && !quoted) {
                        cells.add(cell.toString());
                        cell.setLength(0);
                    } else cell.append(ch);
                }
                cells.add(cell.toString());
                out.add(cells.toArray(String[]::new));
            }
        }
        return out;
    }

    private static double num(String s) {
        return Double.parseDouble(s);
    }

    /** Daily ships per chokepoint and type, as PortWatch counted them. */
    public static final class Transits {
        public final LocalDate start;
        private final int[][][] counts; // [day][gate - 1][type]

        private Transits(LocalDate start, int[][][] counts) {
            this.start = start;
            this.counts = counts;
        }

        static Transits read(InputStream in) throws IOException {
            try (BufferedReader r = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8))) {
                r.readLine();
                LocalDate start = null;
                List<int[][]> days = new ArrayList<>();
                for (String line; (line = r.readLine()) != null; ) {
                    String[] c = line.split(",");
                    LocalDate d = LocalDate.parse(c[0]);
                    if (start == null) start = d;
                    int i = (int) (d.toEpochDay() - start.toEpochDay());
                    while (days.size() <= i) days.add(new int[SeaNetwork.GATES][ShipType.COUNT]);
                    for (int t = 0; t < ShipType.COUNT; t++) days.get(i)[Integer.parseInt(c[1]) - 1][t] = Integer.parseInt(c[2 + t]);
                }
                return new Transits(start, days.toArray(int[][][]::new));
            }
        }

        /**
         * These counts with some days replaced or added. {@code fresh} is [day][gate - 1][type] from {@code from} on,
         * and must follow on without a gap.
         */
        public Transits with(LocalDate from, int[][][] fresh) {
            int at = index(from);
            if (at < 0 || at > counts.length) throw new IllegalArgumentException("a gap before " + from);
            int[][][] all = java.util.Arrays.copyOf(counts, Math.max(counts.length, at + fresh.length));
            System.arraycopy(fresh, 0, all, at, fresh.length);
            return new Transits(start, all);
        }

        public boolean sameAs(Transits o) {
            return start.equals(o.start) && java.util.Arrays.deepEquals(counts, o.counts);
        }

        public int days() {
            return counts.length;
        }

        public LocalDate end() {
            return start.plusDays(counts.length - 1);
        }

        public int index(LocalDate d) {
            return (int) (d.toEpochDay() - start.toEpochDay());
        }

        public int count(int day, int gate, int type) {
            return counts[day][gate - 1][type];
        }

        public int total(int day, int gate) {
            int s = 0;
            for (int c : counts[day][gate - 1]) s += c;
            return s;
        }

        /** Mean ships per day over whole dates, as [gate - 1][type]. */
        public double[][] mean(LocalDate from, LocalDate to) {
            double[][] m = new double[SeaNetwork.GATES][ShipType.COUNT];
            int a = index(from), b = index(to);
            for (int d = a; d <= b; d++)
                for (int g = 0; g < SeaNetwork.GATES; g++)
                    for (int t = 0; t < ShipType.COUNT; t++) m[g][t] += counts[d][g][t] / (double) (b - a + 1);
            return m;
        }
    }
}
