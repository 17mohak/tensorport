package com.tensorport;

import static org.junit.jupiter.api.Assertions.*;

import com.tensorport.engine.*;
import java.nio.file.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class RoutingTest {
    static final World W = World.load();
    static final int SUEZ = 1, PANAMA = 2, BAB = 4, HORMUZ = 6, CAPE = 7;

    static int node(double lon, double lat) {
        return W.net.nearest(lon, lat);
    }

    static final int SINGAPORE = node(103.8, 1.2), ROTTERDAM = node(4.0, 52.0), KUWAIT = node(48.5, 29.2);

    @Test
    void closingSuezSendsSingaporeRotterdamRoundTheCape() {
        var open = W.net.tree(ROTTERDAM, 0);
        var shut = W.net.tree(ROTTERDAM, SeaNetwork.bit(SUEZ));
        assertTrue((open.gates(SINGAPORE) & SeaNetwork.bit(SUEZ)) != 0);
        assertTrue((shut.gates(SINGAPORE) & SeaNetwork.bit(CAPE)) != 0);
        assertEquals(0, shut.gates(SINGAPORE) & SeaNetwork.bit(SUEZ));
        // Port of Rotterdam gives 8,288 nm by Suez and 11,755 nm by the Cape
        assertEquals(8288, open.dist()[SINGAPORE], 8288 * 0.03);
        assertEquals(11755, shut.dist()[SINGAPORE], 11755 * 0.03);
    }

    @Test
    void theGulfHasNoOtherWayOut() {
        assertFalse(W.net.tree(ROTTERDAM, SeaNetwork.bit(HORMUZ)).reaches(KUWAIT));
    }

    @Test
    void closingAnyLaneNeverShortensARoute() {
        Random r = new Random(1);
        for (int i = 0; i < 40; i++) {
            int root = W.zones.get(r.nextInt(W.zones.size())).node();
            int less = r.nextInt(1 << 28) & r.nextInt(1 << 28), more = less | r.nextInt(1 << 28);
            var a = W.net.tree(root, less);
            var b = W.net.tree(root, more);
            for (int n = 0; n < W.net.nodes(); n++) assertTrue(b.dist()[n] >= a.dist()[n] - 1e-6);
        }
    }

    @Test
    void routesAreSymmetricAndPathsAddUp() {
        Random r = new Random(2);
        for (int i = 0; i < 20; i++) {
            int a = W.zones.get(r.nextInt(W.zones.size())).node(), b = W.zones.get(r.nextInt(W.zones.size())).node();
            var t = W.net.tree(b, 0);
            assertEquals(t.dist()[a], W.net.tree(a, 0).dist()[b], 1e-6);
            int[] p = t.path(a);
            double sum = 0;
            for (int k = 1; k < p.length; k++)
                sum += Geo.distance(W.net.lon[p[k - 1]], W.net.lat[p[k - 1]], W.net.lon[p[k]], W.net.lat[p[k]]);
            assertEquals(t.dist()[a], sum, 1e-6);
        }
    }

    @Test
    void interpolationCrossesTheDateLineTheShortWay() {
        double[] m = Geo.between(170, 0, -170, 0, 0.5);
        assertEquals(180, Math.abs(m[0]), 1e-6);
    }

    /** Every pair in NGA Pub. 151 over 500 nm whose two ports lie close to a lane. */
    @Test
    void distancesAgreeWithPub151() throws Exception {
        List<String[]> rows = new ArrayList<>();
        List<String> lines = Files.readAllLines(Path.of("src/test/resources/pub151.csv"));
        for (String l : lines.subList(1, lines.size()))
            rows.add(l.split(",(?=(?:[^\"]*\"[^\"]*\")*[^\"]*$)"));
        Map<String, double[]> snap = new HashMap<>();
        Map<Integer, SeaNetwork.Tree> trees = new HashMap<>();
        List<Double> err = new ArrayList<>(), abs = new ArrayList<>();
        List<String> worst = new ArrayList<>();
        for (String[] c : rows) {
            double[] a = snap.computeIfAbsent(c[2] + "," + c[3], k -> at(c[2], c[3]));
            double[] b = snap.computeIfAbsent(c[4] + "," + c[5], k -> at(c[4], c[5]));
            if (a[1] > 30 || b[1] > 30) continue;
            double pub = Double.parseDouble(c[6]);
            double got = trees.computeIfAbsent((int) a[0], k -> W.net.tree(k, 0)).dist()[(int) b[0]] + a[1] + b[1];
            err.add(got / pub - 1);
            abs.add(Math.abs(got / pub - 1));
            if (Math.abs(got / pub - 1) > 0.25) worst.add(c[0] + " > " + c[1] + " book " + (int) pub + " got " + (int) got);
        }
        Collections.sort(err);
        Collections.sort(abs);
        int n = abs.size();
        System.out.printf("PUB151 pairs=%d median=%.2f%% medianAbs=%.2f%% p90Abs=%.2f%% within5=%.1f%% over25=%d%n", n,
                100 * err.get(n / 2), 100 * abs.get(n / 2), 100 * abs.get(n * 9 / 10),
                100.0 * abs.stream().filter(x -> x <= 0.05).count() / n, worst.size());
        worst.stream().limit(25).forEach(System.out::println);
        assertTrue(n > 1000);
        assertTrue(abs.get(n / 2) < 0.03, "median error " + abs.get(n / 2));
    }

    static double[] at(String lon, String lat) {
        double x = Double.parseDouble(lon), y = Double.parseDouble(lat);
        int i = W.net.nearest(x, y);
        return new double[] {i, Geo.distance(x, y, W.net.lon[i], W.net.lat[i])};
    }
}
