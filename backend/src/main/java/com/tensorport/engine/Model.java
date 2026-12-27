package com.tensorport.engine;

import java.time.LocalDate;
import java.util.HashMap;
import java.util.Map;

/** The lane network with voyages fitted to it, for whichever stretch of real traffic is asked for. */
public final class Model {

    public static final Calibrator.Settings SETTINGS = new Calibrator.Settings(1, 40, 1500);
    static final int RED_SEA = 4;

    /**
     * A stretch of real traffic to fit voyages to.
     *
     * @param window   which port-call averages seed the fit: 0 for 2023, 1 for March 2025 to February 2026
     * @param standing whether ships already staying away from the Red Sea keep doing so when something else closes
     */
    public record Era(String name, int window, LocalDate from, LocalDate to, boolean standing) {

        public static final Era BEFORE_RED_SEA = new Era("BEFORE_RED_SEA", 0, LocalDate.of(2023, 1, 1), LocalDate.of(2023, 10, 31), false);
        public static final Era BEFORE_HORMUZ = new Era("BEFORE_HORMUZ", 1, LocalDate.of(2025, 3, 1), LocalDate.of(2026, 2, 28), false);
        public static final int WEEKS = 4;

        /** The last four weeks counted. */
        public static Era now(World.Transits t) {
            return new Era("NOW", 1, t.end().minusDays(7 * WEEKS - 1), t.end(), true);
        }
    }

    public final World world;
    public final RouteBook book;
    private final Map<Era, Demand> demand = new HashMap<>();
    private final Map<Era, Simulator> simulator = new HashMap<>();

    public Model(World world, int threads) {
        this(world, RouteBook.build(world, threads));
    }

    private Model(World world, RouteBook book) {
        this.world = world;
        this.book = book;
    }

    /** The same network with newer counts. The slow part, finding the routes, is shared. */
    public Model with(World.Transits newer) {
        return new Model(world.with(newer), book);
    }

    public Era now() {
        return Era.now(world.transits);
    }

    public synchronized Demand demand(Era era) {
        return demand.computeIfAbsent(era, e -> {
            double[][] seen = world.transits.mean(e.from(), e.to());
            double[] away = e.standing() ? awayFromRedSea(seen) : null;
            return new Demand(world, book, new Calibrator(world, book).fit(seen, e.window(), SETTINGS, 0, away).flows(), away);
        });
    }

    /** Share of each ship type now missing from Bab el-Mandeb, against 2023. */
    private double[] awayFromRedSea(double[][] now) {
        double[] before = world.transits.mean(Era.BEFORE_RED_SEA.from(), Era.BEFORE_RED_SEA.to())[RED_SEA - 1];
        double[] out = new double[ShipType.COUNT];
        for (int t = 0; t < out.length; t++) out[t] = Math.clamp(1 - now[RED_SEA - 1][t] / before[t], 0, 1);
        return out;
    }

    public synchronized Simulator simulator(Era era) {
        Demand d = demand(era);
        return simulator.computeIfAbsent(era, e -> new Simulator(d));
    }
}
