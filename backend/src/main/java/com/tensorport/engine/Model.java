package com.tensorport.engine;

import java.time.LocalDate;

/** The two calibrated states of the world: before the Red Sea attacks, and the year before Hormuz emptied. */
public final class Model {

    public static final Calibrator.Settings SETTINGS = new Calibrator.Settings(1, 40, 1500);

    /** Average traffic over {@code from} to {@code to} is what the voyages are fitted to. */
    public enum Era {
        BEFORE_RED_SEA(0, LocalDate.of(2023, 1, 1), LocalDate.of(2023, 10, 31)),
        BEFORE_HORMUZ(1, LocalDate.of(2025, 3, 1), LocalDate.of(2026, 2, 28));

        public final int window;
        public final LocalDate from, to;

        Era(int window, LocalDate from, LocalDate to) {
            this.window = window;
            this.from = from;
            this.to = to;
        }
    }

    public final World world;
    public final RouteBook book;
    private final Demand[] demand = new Demand[Era.values().length];
    private final Simulator[] simulator = new Simulator[Era.values().length];

    public Model(World world, int threads) {
        this.world = world;
        book = RouteBook.build(world, threads);
    }

    public synchronized Demand demand(Era era) {
        int i = era.ordinal();
        if (demand[i] == null) {
            double[][] seen = world.transits.mean(era.from, era.to);
            demand[i] = new Demand(world, book, new Calibrator(world, book).fit(seen, era.window, SETTINGS, 0).flows());
        }
        return demand[i];
    }

    public synchronized Simulator simulator(Era era) {
        int i = era.ordinal();
        if (simulator[i] == null) simulator[i] = new Simulator(demand(era));
        return simulator[i];
    }
}
