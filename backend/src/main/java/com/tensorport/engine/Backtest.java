package com.tensorport.engine;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.stream.IntStream;

/**
 * Tests the model against events it was not fitted to.
 *
 * <p>The model is told one thing about the event: what share of each ship type stopped using the troubled
 * chokepoint. It then has to say what happens at the other 27.
 */
public final class Backtest {

    public record Event(String id, String name, int gate, Model.Era era, LocalDate from, LocalDate to) {}

    public static final Event RED_SEA = new Event("red-sea", "Red Sea, 2024", 4, Model.Era.BEFORE_RED_SEA,
            LocalDate.of(2024, 1, 1), LocalDate.of(2024, 12, 31));
    public static final Event HORMUZ = new Event("hormuz", "Strait of Hormuz, 2026", 6, Model.Era.BEFORE_HORMUZ,
            LocalDate.of(2026, 3, 1), LocalDate.of(2026, 12, 20));

    /** Ships per day at one chokepoint: seen before, seen after, and predicted for after with an 80% range. */
    public record Row(int gate, String name, double before, double after, double predicted, double low, double high) {}

    /**
     * Mean absolute errors, in ships per day, over the chokepoints the model was not told about.
     *
     * @param unchanged the error of simply saying nothing changes
     */
    public record Score(double model, double unchanged, int chokepoints) {}

    public record Report(Event event, double[] shareAvoiding, List<Row> rows, Score all, Score moved, double cancelledPerDay) {}

    private static final int DAYS = 120, SETTLED = 60, RUNS = 12;

    private Backtest() {}

    /** @param total true to pretend every ship stays away, whatever really happened */
    public static Report run(Model model, Event e, boolean total, int threads) {
        World w = model.world;
        double[][] before = w.transits.mean(e.era().from(), e.era().to()), after = w.transits.mean(e.from(), e.to());
        double[] share = new double[ShipType.COUNT];
        double[][] byDay = new double[ShipType.COUNT][DAYS + 1];
        for (int t = 0; t < share.length; t++) {
            share[t] = total ? 1 : Math.max(0, 1 - after[e.gate() - 1][t] / before[e.gate() - 1][t]);
            Arrays.fill(byDay[t], share[t]);
        }
        Scenario.Closure c = new Scenario.Closure(e.gate(), 0, DAYS + 1, byDay, false);
        Simulator sim = model.simulator(e.era());
        Scenario warm = new Scenario(List.of(c), DAYS, 0, 0);
        sim.prepare(warm, threads);
        double[][] base = new double[RUNS][], hit = new double[RUNS][];
        double[] lost = new double[RUNS];
        Parallel.run(threads, IntStream.range(0, RUNS), i -> {
            Simulator.Params p = Ensemble.vary(i);
            Simulator.Result b = sim.run(new Scenario(List.of(), DAYS, 0, 1000 + i), p, false);
            Simulator.Result r = sim.run(new Scenario(List.of(c), DAYS, 0, 1000 + i), p, false);
            base[i] = settled(b);
            hit[i] = settled(r);
            for (int k = 0; k < r.orders.length; k++)
                if (r.cancelled[k] && r.orders[k].departs() >= SETTLED) lost[i] += 1.0 / (DAYS - SETTLED);
        });
        List<Row> rows = new ArrayList<>();
        for (int g = 0; g < SeaNetwork.GATES; g++) {
            double seen = Arrays.stream(before[g]).sum();
            double[] p = new double[RUNS];
            // the simulated change is added to what was seen before, so a small misfit in normal times is not counted twice
            for (int i = 0; i < RUNS; i++) p[i] = Math.max(0, seen + hit[i][g] - base[i][g]);
            Arrays.sort(p);
            rows.add(new Row(g + 1, w.chokepoints.get(g).name(), seen, Arrays.stream(after[g]).sum(),
                    Arrays.stream(p).average().orElseThrow(), p[1], p[RUNS - 2]));
        }
        return new Report(e, share, rows, score(rows, e.gate(), 0), score(rows, e.gate(), 0.15),
                Arrays.stream(lost).average().orElseThrow());
    }

    /** Scores chokepoints whose real traffic moved by at least {@code change}. */
    private static Score score(List<Row> rows, int told, double change) {
        double m = 0, u = 0;
        int n = 0;
        for (Row r : rows) {
            if (r.gate() == told || Math.abs(r.after() / r.before() - 1) < change || r.before() < 2) continue;
            m += Math.abs(r.predicted() - r.after());
            u += Math.abs(r.before() - r.after());
            n++;
        }
        return new Score(m / n, u / n, n);
    }

    private static double[] settled(Simulator.Result r) {
        double[] out = new double[SeaNetwork.GATES];
        for (int g = 0; g < out.length; g++)
            for (int[] type : r.passed[g]) for (int d = SETTLED; d < DAYS; d++) out[g] += type[d] / (double) (DAYS - SETTLED);
        return out;
    }
}
