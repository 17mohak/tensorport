package com.tensorport.engine;

import java.util.Arrays;

/** A line to sail: points with running distance, and the chokepoints met along it. Immutable and shared. */
public final class Track {

    /** Hundredths of a degree fit a short, and are finer than the lane data. */
    public final short[] lon, lat;
    public final float[] at;
    public final byte[] gates;
    public final float[] gateAt;
    /** Node behind each point, or -1 for a port or a turning point in open water. */
    final int[] node;

    private Track(short[] lon, short[] lat, float[] at, int[] node, byte[] gates, float[] gateAt) {
        this.lon = lon;
        this.lat = lat;
        this.at = at;
        this.node = node;
        this.gates = gates;
        this.gateAt = gateAt;
    }

    public float length() {
        return at[at.length - 1];
    }

    public int gateMask(double beyond) {
        int m = 0;
        for (int i = 0; i < gates.length; i++) if (gateAt[i] > beyond) m |= SeaNetwork.bit(gates[i]);
        return m;
    }

    /** Joins a start point, lane nodes (optionally back to front) and an end point. */
    static Track of(SeaNetwork net, double[] start, int[] nodes, boolean reverse, double[] end) {
        int n = nodes.length + 2;
        short[] lon = new short[n], lat = new short[n];
        float[] at = new float[n];
        int[] node = new int[n];
        byte[] gates = new byte[8];
        float[] gateAt = new float[8];
        int g = 0;
        double sum = 0, px = start[0], py = start[1];
        lon[0] = pack(px);
        lat[0] = pack(py);
        node[0] = node[n - 1] = -1;
        for (int i = 1; i < n; i++) {
            boolean last = i == n - 1;
            int u = last ? -1 : nodes[reverse ? nodes.length - i : i - 1];
            double x = last ? end[0] : net.lon[u], y = last ? end[1] : net.lat[u];
            double before = sum;
            if (!last && i > 1) {
                int prev = node[i - 1], e = net.laneBetween(prev, u);
                sum += net.length[e];
                if (net.gate[e] != 0) {
                    if (g == gates.length) {
                        gates = Arrays.copyOf(gates, 2 * g);
                        gateAt = Arrays.copyOf(gateAt, 2 * g);
                    }
                    double f = net.from[e] == prev ? net.gateAt[e] : 1 - net.gateAt[e];
                    gates[g] = (byte) net.gate[e];
                    gateAt[g++] = (float) (before + f * net.length[e]);
                }
            } else {
                sum += Geo.distance(px, py, x, y);
            }
            at[i] = (float) sum;
            node[i] = u;
            lon[i] = pack(x);
            lat[i] = pack(y);
            px = x;
            py = y;
        }
        return new Track(lon, lat, at, node, Arrays.copyOf(gates, g), Arrays.copyOf(gateAt, g));
    }

    private static short pack(double deg) {
        return (short) Math.round(deg * 100);
    }

    /** Index of the point at or just before {@code nm}. */
    int before(double nm) {
        int i = Arrays.binarySearch(at, (float) nm);
        if (i < 0) i = -i - 2;
        return Math.clamp(i, 0, at.length - 2);
    }

    public double[] position(double nm) {
        int i = before(nm);
        double span = at[i + 1] - at[i], f = span <= 0 ? 0 : Math.clamp((nm - at[i]) / span, 0, 1);
        return Geo.between(lon[i] / 100.0, lat[i] / 100.0, lon[i + 1] / 100.0, lat[i + 1] / 100.0, f);
    }
}
