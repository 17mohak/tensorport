package com.tensorport.engine;

import java.util.List;

/**
 * What the user asked for. The same scenario and seed always give the same voyages.
 *
 * @param days    length of the timeline
 * @param speedUp extra speed on a detour, as a fraction: 0.1 is ten percent faster
 */
public record Scenario(List<Closure> closures, int days, double speedUp, long seed) {

    /** Days of ordinary traffic simulated before day 0, longer than any voyage takes. */
    public static final int WARM_UP = 80;

    /**
     * One chokepoint avoided for a while.
     *
     * @param share  share of ships that stay away, as [ship type][day of the timeline]
     * @param known  whether ships know when it will reopen; if not, nobody waits for it
     */
    public record Closure(int gate, double start, double end, double[][] share, boolean known) {

        public static Closure full(int gate, double start, double end, double share, int days) {
            double[][] s = new double[ShipType.COUNT][days + 1];
            for (double[] row : s)
                for (int d = (int) start; d <= days && d < end; d++) row[d] = share;
            return new Closure(gate, start, end, s, true);
        }

        double shareAt(int type, double t) {
            if (t < start || t >= end) return 0;
            double[] row = share[type];
            return row[Math.clamp((int) t, 0, row.length - 1)];
        }
    }
}
