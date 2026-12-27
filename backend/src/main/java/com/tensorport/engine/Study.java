package com.tensorport.engine;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.stream.IntStream;

/** Runs a scenario beside the same days without it, and adds up what the closure cost. */
public final class Study {

    /** Closures begin on this day, so the timeline opens on ordinary traffic. */
    public static final int LEAD = 3;
    /** Days shown after reopening, long enough for queues to clear. */
    public static final int TAIL = 30;
    public static final int DRAWS = 9;
    /** Nothing closed. */
    public static final Scenario CALM = new Scenario(List.of(), 60, 0, 7);

    /** Totals over the whole timeline for ships that still sailed. */
    public record Cost(double nm, double shipDays, double fuel, double[] daysByType, int diverted, int waited, int cancelled) {
        public double co2() {
            return fuel * ShipType.CO2_PER_TONNE_FUEL;
        }
    }

    public record Span(double mid, double low, double high) {}

    public record Range(Span nm, Span shipDays, Span fuel, Span co2, Span containerDays) {}

    /** @param observed what PortWatch counted on the same days, as [gate - 1][day], or null outside a replay */
    public record Outcome(Scenario scenario, Model.Era era, Demand demand, Simulator.Result normal, Simulator.Result closed, Cost cost,
                          double[][] observed, LocalDate day0) {}

    private Study() {}

    public static Scenario closing(List<Integer> gates, int duration, double share, double speedUp, long seed) {
        int days = LEAD + duration + TAIL;
        return new Scenario(gates.stream().map(g -> Scenario.Closure.full(g, LEAD, LEAD + duration, share, days)).toList(),
                days, speedUp, seed);
    }

    public static Outcome run(Model model, Model.Era era, Scenario s, int threads) {
        Simulator sim = model.simulator(era);
        sim.prepare(s, threads);
        Simulator.Params p = Simulator.Params.central();
        Simulator.Result[] r = new Simulator.Result[2];
        Parallel.run(Math.min(2, threads), IntStream.range(0, 2), i -> r[i] = sim.run(i == 0 ? without(s) : s, p, true));
        return new Outcome(s, era, model.demand(era), r[0], r[1], cost(model.demand(era), r[0], r[1], 1), null, null);
    }

    /**
     * What keeping out of the Red Sea costs every day, on average: miles, ship-days and fuel beyond the shortest
     * route, less what ships already sailed round the Cape by choice in 2023.
     *
     * <p>{@code ships} is the model's count of ships a day on the longer way. Two real counts bracket it:
     * {@code least} is how much traffic the Cape gained since 2023, {@code most} how much Bab el-Mandeb lost.
     */
    public record Burn(double ships, double least, double most, double nm, double shipDays, double fuel, double co2, double containerDays) {}

    public static Burn burn(Model model) {
        double[] now = detours(model, model.now()), then = detours(model, Model.Era.BEFORE_RED_SEA);
        double[] d = new double[now.length];
        for (int i = 0; i < d.length; i++) d[i] = Math.max(0, now[i] - then[i]);
        World.Transits t = model.world.transits;
        double[][] seen = t.mean(model.now().from(), model.now().to()), before = t.mean(Model.Era.BEFORE_RED_SEA.from(), Model.Era.BEFORE_RED_SEA.to());
        double cape = Arrays.stream(seen[6]).sum() - Arrays.stream(before[6]).sum(), bab = Arrays.stream(before[3]).sum() - Arrays.stream(seen[3]).sum();
        return new Burn(d[0], Math.clamp(cape, 0, d[0]), Math.max(d[0], bab), d[1], d[2], d[3], d[3] * ShipType.CO2_PER_TONNE_FUEL, d[4]);
    }

    /** Ships a day whose shortest route is through Bab el-Mandeb but who sail another, and what the difference takes. */
    private static double[] detours(Model model, Model.Era era) {
        double[] sum = new double[5];
        int bit = SeaNetwork.bit(Model.RED_SEA);
        for (Calibrator.Flow f : model.demand(era).flows) {
            RouteBook.Route[] r = model.book.pairs.get(f.pair()).routes();
            if ((r[0].gates() & bit) == 0 || (r[f.route()].gates() & bit) != 0) continue;
            ShipType k = ShipType.values()[f.type()];
            double nm = r[f.route()].nm() - r[0].nm(), days = nm / k.knots / 24;
            sum[0] += f.perDay();
            sum[1] += f.perDay() * nm;
            sum[2] += f.perDay() * days;
            sum[3] += f.perDay() * days * k.fuelPerDay(k.knots);
            if (k == ShipType.CONTAINER) sum[4] += f.perDay() * days;
        }
        return sum;
    }

    /** How far the fitted voyages miss the counts, over all chokepoints, as a fraction. */
    public static double misfit(Model model, Model.Era era) {
        double[][] seen = model.world.transits.mean(era.from(), era.to());
        double[] got = new double[SeaNetwork.GATES];
        for (Calibrator.Flow f : model.demand(era).flows)
            for (int m = model.book.pairs.get(f.pair()).routes()[f.route()].gates(); m != 0; m &= m - 1)
                got[Integer.numberOfTrailingZeros(m)] += f.perDay();
        double miss = 0, all = 0;
        for (int g = 0; g < got.length; g++) {
            double s = Arrays.stream(seen[g]).sum();
            miss += Math.abs(s - got[g]);
            all += s;
        }
        return miss / all;
    }

    private static Scenario without(Scenario s) {
        return new Scenario(List.of(), s.days(), 0, s.seed());
    }

    static Cost cost(Demand demand, Simulator.Result normal, Simulator.Result closed, double fuelFactor) {
        double nm = 0, days = 0, fuel = 0;
        double[] byType = new double[ShipType.COUNT];
        int d = 0, w = 0, c = 0;
        for (int i = 0; i < closed.orders.length; i++) {
            if (closed.cancelled[i]) {
                c++;
                continue;
            }
            if (closed.diverted[i]) d++;
            else if (closed.waited[i]) w++;
            nm += closed.nm[i] - normal.nm[i];
            days += closed.arrives[i] - normal.arrives[i];
            byType[demand.flows.get(closed.orders[i].flow()).type()] += closed.arrives[i] - normal.arrives[i];
            fuel += closed.fuel[i] - normal.fuel[i];
        }
        return new Cost(nm, days, fuel * fuelFactor, byType, d, w, c);
    }

    /** Repeats the scenario with other settings and other ships. The range is the middle 80% of the draws. */
    public static Range range(Model model, Model.Era era, Scenario s, int threads) {
        Simulator sim = model.simulator(era);
        sim.prepare(s, threads);
        Cost[] c = new Cost[DRAWS];
        Parallel.run(threads, IntStream.range(0, DRAWS), i -> {
            Scenario other = new Scenario(s.closures(), s.days(), s.speedUp(), s.seed() + 101L * i);
            Simulator.Params p = Ensemble.vary(i);
            c[i] = cost(model.demand(era), sim.run(without(other), p, false), sim.run(other, p, false), Ensemble.fuelFactor(i));
        });
        return new Range(span(c, Cost::nm), span(c, Cost::shipDays), span(c, Cost::fuel), span(c, Cost::co2),
                span(c, x -> x.daysByType()[ShipType.CONTAINER.ordinal()]));
    }

    private static Span span(Cost[] c, java.util.function.ToDoubleFunction<Cost> f) {
        double[] v = Arrays.stream(c).mapToDouble(f).toArray();
        double mid = v[0];
        Arrays.sort(v);
        return new Span(mid, Math.min(mid, v[1]), Math.max(mid, v[v.length - 2]));
    }

    /** One of the two real events, day by day. Each morning ships know last week's traffic and nothing later. */
    public static Outcome replay(Model model, Backtest.Event e, LocalDate shut, int threads) {
        World.Transits seen = model.world.transits;
        int days = 120;
        LocalDate day0 = shut.minusDays(14);
        double[][] usual = seen.mean(e.era().from(), e.era().to());
        double[][] share = new double[ShipType.COUNT][days + 1];
        for (int t = 0; t < share.length; t++)
            for (int d = 14; d <= days; d++) {
                double week = 0;
                for (int k = 0; k < 7; k++) week += seen.count(seen.index(day0) + d - k, e.gate(), t) / 7.0;
                share[t][d] = Math.clamp(1 - week / usual[e.gate() - 1][t], 0, 1);
            }
        Scenario s = new Scenario(List.of(new Scenario.Closure(e.gate(), 14, days + 1, share, false)), days, 0, 7);
        Outcome o = run(model, e.era(), s, threads);
        double[][] observed = new double[SeaNetwork.GATES][days];
        for (int g = 0; g < SeaNetwork.GATES; g++)
            for (int d = 0; d < days; d++) observed[g][d] = seen.total(seen.index(day0) + d, g + 1);
        return new Outcome(s, e.era(), o.demand(), o.normal(), o.closed(), o.cost(), observed, day0);
    }

    /** Ships per day on every lane between two times. */
    static float[] laneFlow(SeaNetwork net, Simulator.Result r, double from, double to) {
        float[] flow = new float[net.length.length];
        float one = (float) (1 / (to - from));
        for (Simulator.Leg l : r.legs) {
            if (l.a() == l.b() || l.t1() < from || l.t0() > to) continue;
            Track k = l.track();
            double pace = (l.t1() - l.t0()) / (l.b() - l.a());
            for (int i = k.before(l.a()); i < k.at.length - 1 && k.at[i] < l.b(); i++) {
                if (k.node[i] < 0 || k.node[i + 1] < 0) continue;
                double mid = (k.at[i] + k.at[i + 1]) / 2, t = l.t0() + (mid - l.a()) * pace;
                if (mid >= l.a() && mid < l.b() && t >= from && t < to) flow[net.laneBetween(k.node[i], k.node[i + 1])] += one;
            }
        }
        return flow;
    }

    static List<Integer> gates(Scenario s) {
        List<Integer> out = new ArrayList<>();
        for (Scenario.Closure c : s.closures()) if (!out.contains(c.gate())) out.add(c.gate());
        return out;
    }
}
