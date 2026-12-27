package com.tensorport.engine;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.SplittableRandom;

/**
 * Finds a set of voyages that reproduces the ships counted at each chokepoint.
 *
 * <p>PortWatch says how many ships passed 28 lines, not where they were going, so many answers fit. The one chosen
 * is the closest, in relative entropy, to a gravity model: busy ports trade more, distant ports trade less. The dual
 * of that problem has one unknown per chokepoint, so Newton's method settles it in a few steps.
 */
public final class Calibrator {

    /**
     * @param distancePower how fast trade falls with distance
     * @param choice        how strongly ships prefer the shorter route; 20 means a 10% longer one is e^-2 as likely
     * @param canalNm       miles-equivalent of a Suez or Panama toll and wait
     */
    public record Settings(double distancePower, double choice, double canalNm) {}

    /** One stream of ships: a type, a pair of zones, a route, and ships per day over both directions. */
    public record Flow(int type, int pair, int route, double perDay) {}

    public record Fit(List<Flow> flows, double[][] modelled) {}

    static final int CANALS = SeaNetwork.bit(1) | SeaNetwork.bit(2);
    /** Flows below this rate are thinned: most are dropped and the rest raised to it, which keeps the average. */
    static final double KEEP = 1 / 2000.0;

    private final World world;
    private final RouteBook book;

    public Calibrator(World world, RouteBook book) {
        this.world = world;
        this.book = book;
    }

    public static double effectiveNm(RouteBook.Route r, double canalNm) {
        return r.nm() + canalNm * Integer.bitCount(r.gates() & CANALS);
    }

    /**
     * @param observed [gate - 1][type] mean ships per day
     * @param window   which port-call averages to use: 0 for 2023, 1 for 2025
     * @param skip     a chokepoint to leave out of the fit, or 0
     */
    public Fit fit(double[][] observed, int window, Settings s, int skip) {
        return fit(observed, window, s, skip, null);
    }

    /**
     * @param away share of each ship type known to be keeping out of the Red Sea, or null. The trade pattern the fit
     *             starts from then sends that share the other way round, or drops it where there is no other way.
     */
    public Fit fit(double[][] observed, int window, Settings s, int skip, double[] away) {
        double[][] modelled = new double[SeaNetwork.GATES][ShipType.COUNT];
        List<Flow> flows = new ArrayList<>();
        for (int t = 0; t < ShipType.COUNT; t++) fitType(t, observed, window, s, skip, away == null ? 0 : away[t], modelled, flows);
        return new Fit(flows, modelled);
    }

    private void fitType(int t, double[][] observed, int window, Settings s, int skip, double away, double[][] modelled,
                         List<Flow> flows) {
        int cap = 0;
        for (RouteBook.Pair p : book.pairs) cap += p.routes().length;
        double[] prior = new double[cap];
        int[] mask = new int[cap], pair = new int[cap];
        byte[] route = new byte[cap];
        int n = 0;
        for (int i = 0; i < book.pairs.size(); i++) {
            RouteBook.Pair p = book.pairs.get(i);
            double mass = world.zones.get(p.a()).calls()[window][t] * world.zones.get(p.b()).calls()[window][t];
            if (mass == 0) continue;
            double[] share = away == 0 ? shares(p.routes(), s) : sharesWithSomeAway(p.routes(), s, away);
            for (int r = 0; r < share.length; r++) {
                if (p.routes()[r].gates() == 0) continue; // unseen by every counter, so not modelled
                prior[n] = mass * Math.pow(Math.max(100, p.routes()[0].nm()), -s.distancePower()) * share[r];
                mask[n] = p.routes()[r].gates();
                pair[n] = i;
                route[n++] = (byte) r;
            }
        }
        int g = SeaNetwork.GATES;
        double[] c = new double[g], var = new double[g];
        double total = 0, priorTotal = 0;
        for (int j = 0; j < g; j++) {
            c[j] = observed[j][t];
            double sd = 0.02 * c[j] + 0.05;
            var[j] = sd * sd;
            if (j + 1 != skip) total += c[j];
        }
        for (int i = 0; i < n; i++) priorTotal += prior[i] * Integer.bitCount(mask[i] & ~(skip == 0 ? 0 : SeaNetwork.bit(skip)));
        for (int i = 0; i < n; i++) prior[i] *= total / priorTotal;

        double[] lambda = new double[g], x = new double[n];
        double[] y = counts(prior, mask, n, lambda, x);
        double value = dual(x, n, lambda, c, var);
        for (int step = 0; step < 100; step++) {
            double[] grad = new double[g];
            double worst = 0;
            for (int j = 0; j < g; j++) {
                if (j + 1 == skip) continue;
                grad[j] = c[j] - y[j] - var[j] * lambda[j];
                worst = Math.max(worst, Math.abs(grad[j]));
            }
            if (worst < 1e-7) break;
            double[][] h = new double[g][g];
            for (int i = 0; i < n; i++)
                for (int m = mask[i]; m != 0; m &= m - 1)
                    for (int k = mask[i], j = Integer.numberOfTrailingZeros(m); k != 0; k &= k - 1)
                        h[j][Integer.numberOfTrailingZeros(k)] += x[i];
            for (int j = 0; j < g; j++) {
                h[j][j] += var[j];
                if (j + 1 == skip) for (int k = 0; k < g; k++) h[j][k] = h[k][j] = j == k ? 1 : 0;
            }
            double[] move = solve(h, grad);
            double scale = 1;
            for (int back = 0; back < 40; back++, scale /= 2) { // the dual is concave, so shrink until it improves
                double[] trial = lambda.clone();
                for (int j = 0; j < g; j++) trial[j] += scale * move[j];
                double[] ty = counts(prior, mask, n, trial, x);
                double tv = dual(x, n, trial, c, var);
                if (tv >= value - 1e-12) {
                    lambda = trial;
                    y = ty;
                    value = tv;
                    break;
                }
            }
        }
        y = counts(prior, mask, n, lambda, x);
        for (int j = 0; j < g; j++) modelled[j][t] = y[j];
        SplittableRandom luck = new SplittableRandom(t);
        for (int i = 0; i < n; i++)
            if (x[i] >= KEEP || luck.nextDouble() < x[i] / KEEP) flows.add(new Flow(t, pair[i], route[i], Math.max(x[i], KEEP)));
    }

    /** Logit split between routes by relative length. */
    static double[] shares(RouteBook.Route[] routes, Settings s) {
        double best = Double.POSITIVE_INFINITY, sum = 0;
        double[] out = new double[routes.length];
        for (RouteBook.Route r : routes) best = Math.min(best, effectiveNm(r, s.canalNm()));
        for (int i = 0; i < out.length; i++) sum += out[i] = Math.exp(-s.choice() * (effectiveNm(routes[i], s.canalNm()) / best - 1));
        for (int i = 0; i < out.length; i++) out[i] /= sum;
        return out;
    }

    /** As {@link #shares}, but a share of the ships only considers routes that keep out of the Red Sea. */
    static double[] sharesWithSomeAway(RouteBook.Route[] routes, Settings s, double away) {
        double[] free = shares(routes, s);
        RouteBook.Route[] outside = Arrays.stream(routes).filter(r -> (r.gates() & SeaNetwork.bit(Model.RED_SEA)) == 0).toArray(RouteBook.Route[]::new);
        if (outside.length == routes.length) return free;
        double[] cautious = outside.length == 0 ? new double[0] : shares(outside, s);
        for (int i = 0, j = 0; i < free.length; i++) {
            free[i] *= 1 - away;
            if ((routes[i].gates() & SeaNetwork.bit(Model.RED_SEA)) == 0) free[i] += away * cautious[j++];
        }
        return free;
    }

    private static double[] counts(double[] prior, int[] mask, int n, double[] lambda, double[] x) {
        double[] y = new double[SeaNetwork.GATES];
        for (int i = 0; i < n; i++) {
            double e = 0;
            for (int m = mask[i]; m != 0; m &= m - 1) e += lambda[Integer.numberOfTrailingZeros(m)];
            x[i] = prior[i] * Math.exp(Math.min(50, e));
            for (int m = mask[i]; m != 0; m &= m - 1) y[Integer.numberOfTrailingZeros(m)] += x[i];
        }
        return y;
    }

    private static double dual(double[] x, int n, double[] lambda, double[] c, double[] var) {
        double v = 0;
        for (int i = 0; i < n; i++) v -= x[i];
        for (int j = 0; j < lambda.length; j++) v += lambda[j] * c[j] - var[j] * lambda[j] * lambda[j] / 2;
        return v;
    }

    /** Gaussian elimination with partial pivoting. */
    static double[] solve(double[][] a, double[] b) {
        int n = b.length;
        double[] x = b.clone();
        for (int c = 0; c < n; c++) {
            int p = c;
            for (int r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
            double[] row = a[c]; a[c] = a[p]; a[p] = row;
            double v = x[c]; x[c] = x[p]; x[p] = v;
            for (int r = c + 1; r < n; r++) {
                double f = a[r][c] / a[c][c];
                if (f == 0) continue;
                for (int k = c; k < n; k++) a[r][k] -= f * a[c][k];
                x[r] -= f * x[c];
            }
        }
        for (int r = n - 1; r >= 0; r--) {
            for (int k = r + 1; k < n; k++) x[r] -= a[r][k] * x[k];
            x[r] /= a[r][r];
        }
        return x;
    }
}
