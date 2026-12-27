package com.tensorport.engine;

import java.util.Arrays;

/**
 * The shipping-lane graph: undirected, stored as flat arrays, never changed after loading.
 *
 * <p>Each lane may carry a gate number from 1 to 28, the chokepoint it passes. Closing a chokepoint means searching
 * with that bit set in a mask, so closures never touch shared state and any number of searches can run at once.
 */
public final class SeaNetwork {

    public static final int GATES = 28;

    public final double[] lon, lat;
    public final int[] from, to, gate;
    public final double[] length;
    /** How far along each lane its gate stands, from 0 at {@code from} to 1 at {@code to}. */
    public final double[] gateAt;
    private final int[] first, lane;

    public SeaNetwork(double[] lon, double[] lat, int[] from, int[] to, int[] gate, double[] gateAt) {
        this.lon = lon;
        this.lat = lat;
        this.from = from;
        this.to = to;
        this.gate = gate;
        this.gateAt = gateAt;
        length = new double[from.length];
        first = new int[lon.length + 1];
        for (int e = 0; e < from.length; e++) {
            length[e] = Geo.distance(lon[from[e]], lat[from[e]], lon[to[e]], lat[to[e]]);
            first[from[e] + 1]++;
            first[to[e] + 1]++;
        }
        for (int i = 0; i < lon.length; i++) first[i + 1] += first[i];
        int[] next = Arrays.copyOf(first, lon.length);
        lane = new int[2 * from.length];
        for (int e = 0; e < from.length; e++) {
            lane[next[from[e]]++] = e;
            lane[next[to[e]]++] = e;
        }
    }

    public int nodes() {
        return lon.length;
    }

    /** The lane joining two neighbouring nodes. */
    public int laneBetween(int a, int b) {
        for (int k = first[a]; k < first[a + 1]; k++) {
            int e = lane[k];
            if ((from[e] == a ? to[e] : from[e]) == b) return e;
        }
        throw new IllegalArgumentException("no lane between " + a + " and " + b);
    }

    public static int bit(int gate) {
        return 1 << (gate - 1);
    }

    /** Shortest distances from every node to {@code root}, with the lane to take from each. */
    public Tree tree(int root, int closedMask) {
        int n = nodes();
        double[] dist = new double[n];
        int[] via = new int[n];
        Arrays.fill(dist, Double.POSITIVE_INFINITY);
        Arrays.fill(via, -1);
        dist[root] = 0;
        int[] heap = new int[n + 1], pos = new int[n];
        int size = 1;
        heap[1] = root;
        pos[root] = 1;
        while (size > 0) {
            int u = heap[1];
            int last = heap[size--];
            if (size > 0) sink(heap, pos, dist, size, last);
            pos[u] = -1;
            for (int k = first[u]; k < first[u + 1]; k++) {
                int e = lane[k];
                if (gate[e] != 0 && (closedMask & bit(gate[e])) != 0) continue;
                int v = from[e] == u ? to[e] : from[e];
                double d = dist[u] + length[e];
                if (d < dist[v]) {
                    dist[v] = d;
                    via[v] = e;
                    if (pos[v] == 0) pos[v] = ++size;
                    rise(heap, pos, dist, pos[v], v);
                }
            }
        }
        return new Tree(this, root, closedMask, dist, via);
    }

    private static void sink(int[] heap, int[] pos, double[] dist, int size, int item) {
        int i = 1;
        while (2 * i <= size) {
            int c = 2 * i;
            if (c < size && dist[heap[c + 1]] < dist[heap[c]]) c++;
            if (dist[heap[c]] >= dist[item]) break;
            heap[i] = heap[c];
            pos[heap[i]] = i;
            i = c;
        }
        heap[i] = item;
        pos[item] = i;
    }

    private static void rise(int[] heap, int[] pos, double[] dist, int i, int item) {
        while (i > 1 && dist[heap[i / 2]] > dist[item]) {
            heap[i] = heap[i / 2];
            pos[heap[i]] = i;
            i /= 2;
        }
        heap[i] = item;
        pos[item] = i;
    }

    public int nearest(double x, double y) {
        int best = 0;
        double d = Double.POSITIVE_INFINITY;
        for (int i = 0; i < nodes(); i++) {
            double c = Geo.distance(x, y, lon[i], lat[i]);
            if (c < d) {
                d = c;
                best = i;
            }
        }
        return best;
    }

    /** All shortest paths into one node under one set of closures. */
    public record Tree(SeaNetwork net, int root, int closedMask, double[] dist, int[] via) {

        public boolean reaches(int node) {
            return dist[node] < Double.POSITIVE_INFINITY;
        }

        /** Nodes from {@code start} to the root, both included; null when there is no way through. */
        public int[] path(int start) {
            if (!reaches(start)) return null;
            int n = 1;
            for (int u = start; u != root; n++) u = next(u);
            int[] out = new int[n];
            int u = start;
            for (int i = 0; i < n; i++) {
                out[i] = u;
                if (u != root) u = next(u);
            }
            return out;
        }

        public int next(int node) {
            int e = via[node];
            return net.from[e] == node ? net.to[e] : net.from[e];
        }

        /** Chokepoints passed between {@code start} and the root. */
        public int gates(int start) {
            int mask = 0;
            for (int u = start; u != root; u = next(u)) if (net.gate[via[u]] != 0) mask |= bit(net.gate[via[u]]);
            return mask;
        }
    }
}
