package com.tensorport.engine;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.IntStream;

/**
 * A discrete-event simulation of ships on the lane network.
 *
 * <p>Time is in days. Between events a ship's position is a formula, so nothing is stepped and nothing drifts. Events
 * are departures, arrivals at a chokepoint, and the start of each day, when ships reconsider their route.
 */
public final class Simulator {

    /** Ships per day a canal can pass. Straits have no limit. */
    static final double[] CAPACITY = new double[SeaNetwork.GATES + 1];

    static {
        Arrays.fill(CAPACITY, Double.POSITIVE_INFINITY);
        CAPACITY[1] = 97;
        CAPACITY[2] = 36;
    }

    /**
     * What is uncertain. {@link #central()} is the best guess; the ensemble draws around it.
     *
     * @param giveUpRatio a detour longer than this many times the normal voyage is not worth sailing
     * @param patience    longest wait, in days, a ship accepts
     */
    public record Params(double choice, double canalNm, double giveUpRatio, double patience, double speed) {
        public static Params central() {
            return new Params(40, 1500, 3, 30, 1);
        }
    }

    public static final byte SAILING = 0, DIVERTED = 1, WAITING = 2;

    /** A stretch of one voyage: along {@code track} from mile {@code a} to {@code b} between two times. */
    public record Leg(int voyage, Track track, float a, float b, float t0, float t1, byte state) {}

    /** What became of each order, and the daily counts. Arrays are indexed by order. */
    public static final class Result {
        public final Demand.Order[] orders;
        public final boolean[] cancelled, diverted, waited;
        public final double[] nm, arrives, fuel;
        /** [gate - 1][type][day] ships passing. */
        public final int[][][] passed;
        /** [gate - 1][day] ships held at the end of the day. */
        public final int[][] waiting;
        public final List<Leg> legs;

        Result(Demand.Order[] orders, int days, boolean record) {
            this.orders = orders;
            int n = orders.length;
            cancelled = new boolean[n];
            diverted = new boolean[n];
            waited = new boolean[n];
            nm = new double[n];
            arrives = new double[n];
            fuel = new double[n];
            passed = new int[SeaNetwork.GATES][ShipType.COUNT][days];
            waiting = new int[SeaNetwork.GATES][days];
            legs = record ? new ArrayList<>() : null;
        }

        public double[] daily(int gate) {
            double[] out = new double[passed[0][0].length];
            for (int[] type : passed[gate - 1]) for (int d = 0; d < out.length; d++) out[d] += type[d];
            return out;
        }
    }

    private static final class Ship {
        int id, type;
        Demand.Order order;
        Track track;
        double knots, since, from; // at mile `from` at time `since`
        int nextGate, waitsFor, wait = -1;
        boolean diverted, holding, stopped, staysOut;
        int version; // events queued before the last change of plan carry an older number
    }

    private final Demand demand;
    private final SeaNetwork net;
    /** Trees into every zone, for the few sets of closures used last. */
    private final Map<Integer, SeaNetwork.Tree[]> detours = new LinkedHashMap<>(8, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<Integer, SeaNetwork.Tree[]> e) {
            return size() > 5;
        }
    };

    public Simulator(Demand demand) {
        this.demand = demand;
        this.net = demand.world.net;
    }

    private SeaNetwork.Tree detour(int mask, int zone) {
        SeaNetwork.Tree[] row;
        synchronized (detours) {
            row = detours.computeIfAbsent(mask, k -> new SeaNetwork.Tree[demand.world.zones.size()]);
        }
        SeaNetwork.Tree t = row[zone];
        if (t == null) t = row[zone] = net.tree(demand.world.zones.get(zone).node(), mask);
        return t;
    }

    /** Works out all detours for a closure ahead of time, on several threads. */
    public void prepare(Scenario s, int threads) {
        for (Scenario.Closure c : s.closures())
            Parallel.run(threads, IntStream.range(0, demand.world.zones.size()), z -> detour(SeaNetwork.bit(c.gate()), z));
    }

    public Result run(Scenario scenario, Params params, boolean record) {
        return new Run(scenario, params, record).go();
    }

    private final class Run {
        final Scenario sc;
        final Params p;
        final Result out;
        final Agenda agenda = new Agenda();
        final double[] nextSlot = new double[SeaNetwork.GATES + 1];
        final int[] inLine = new int[SeaNetwork.GATES + 1];
        final List<Ship> sea = new ArrayList<>();
        final Ship[] ships;

        Run(Scenario sc, Params p, boolean record) {
            this.sc = sc;
            this.p = p;
            Demand.Order[] orders = demand.draw(sc.seed(), -Scenario.WARM_UP, sc.days());
            out = new Result(orders, sc.days(), record);
            ships = new Ship[orders.length];
            Arrays.fill(nextSlot, -Scenario.WARM_UP);
        }

        Result go() {
            for (int i = 0; i < out.orders.length; i++) agenda.add(out.orders[i].departs(), i, 0);
            if (!sc.closures().isEmpty()) {
                for (int d = 0; d <= sc.days(); d++) agenda.add(d, -1, 0);
                for (Scenario.Closure c : sc.closures()) agenda.add(c.end(), -1, 0);
            }
            while (agenda.next()) {
                double t = agenda.time;
                if (agenda.ship < 0) reconsider(t);
                else if (ships[agenda.ship] == null) depart(agenda.ship, t);
                else if (ships[agenda.ship].version == agenda.version) atGate(ships[agenda.ship], t);
            }
            return out;
        }

        int avoided(Ship s, double t) {
            int m = s.staysOut ? SeaNetwork.bit(Model.RED_SEA) : 0;
            for (Scenario.Closure c : sc.closures())
                if (s.order.caution() < c.shareAt(s.type, t)) m |= SeaNetwork.bit(c.gate());
            return m;
        }

        void depart(int id, double t) {
            Ship s = ships[id] = new Ship();
            s.id = id;
            s.order = out.orders[id];
            ShipType type = ShipType.values()[demand.flows.get(s.order.flow()).type()];
            s.type = type.ordinal();
            s.knots = type.knots * s.order.speed() * p.speed();
            s.track = demand.usual(s.order);
            s.staysOut = demand.staysOut(s.order);
            s.since = t;
            int shut = avoided(s, t) & s.track.gateMask(0);
            if (shut != 0) {
                Track detour = chooseDetour(s, t);
                double wait = waitFor(s, t, 0);
                double byDetour = detour == null || detour.length() > p.giveUpRatio() * s.track.length()
                        ? Double.POSITIVE_INFINITY : detour.length() / fast(s) / 24;
                double byWaiting = wait > p.patience() ? Double.POSITIVE_INFINITY : s.track.length() / s.knots / 24 + wait;
                if (byDetour == Double.POSITIVE_INFINITY && byWaiting == Double.POSITIVE_INFINITY) {
                    out.cancelled[id] = true;
                    return;
                }
                if (byWaiting <= byDetour) { // stay in port and leave in time to arrive as it reopens
                    if (wait > 0) {
                        out.waited[id] = true;
                        s.since = t + wait;
                    }
                    s.holding = true;
                    line(s, 1);
                } else {
                    s.track = detour;
                    s.diverted = out.diverted[id] = true;
                    s.knots = fast(s);
                }
            }
            sea.add(s);
            plan(s);
        }

        double fast(Ship s) {
            double base = ShipType.values()[s.type].knots * s.order.speed() * p.speed();
            return base * (1 + sc.speedUp());
        }

        /** Joins (+1) or leaves (-1) the ships counting on a closed chokepoint to reopen. */
        void line(Ship s, int change) {
            if (change > 0) {
                for (Scenario.Closure c : sc.closures())
                    if ((s.track.gateMask(s.from) & SeaNetwork.bit(c.gate())) != 0) s.waitsFor |= SeaNetwork.bit(c.gate());
            }
            for (int m = s.waitsFor; m != 0; m &= m - 1) inLine[Integer.numberOfTrailingZeros(m) + 1] += change;
            if (change < 0) s.waitsFor = 0;
        }

        /**
         * Days the ship would lose by keeping its present track: until the chokepoint reopens and those ahead have
         * gone through. Infinite if nobody knows when it reopens.
         */
        double waitFor(Ship s, double t, double mile) {
            double worst = 0;
            for (int i = 0; i < s.track.gates.length; i++) {
                if (s.track.gateAt[i] <= mile) continue;
                double there = t + (s.track.gateAt[i] - mile) / s.knots / 24;
                for (Scenario.Closure c : sc.closures()) {
                    if (c.gate() != s.track.gates[i] || s.order.caution() >= c.shareAt(s.type, t)) continue;
                    worst = Math.max(worst, c.known() ? c.end() + inLine[c.gate()] / CAPACITY[c.gate()] - there : Double.POSITIVE_INFINITY);
                }
            }
            return worst;
        }

        /** Before sailing: a logit draw between the open usual routes and the shortest open one. */
        Track chooseDetour(Ship s, double t) {
            int shut = avoided(s, t);
            RouteBook.Route[] all = demand.pair(s.order).routes();
            World.Zone from = demand.origin(s.order), to = demand.destination(s.order);
            List<RouteBook.Route> open = new ArrayList<>();
            for (RouteBook.Route r : all) if ((r.gates() & shut) == 0) open.add(r);
            SeaNetwork.Tree tree = detour(shut, to.id());
            int[] nodes = tree.path(from.node());
            if (nodes != null) {
                int gates = tree.gates(from.node());
                if (open.stream().noneMatch(r -> r.gates() == gates))
                    open.add(new RouteBook.Route(gates, tree.dist()[from.node()] + from.offset() + to.offset(), shut, null));
            }
            if (open.isEmpty()) return null;
            double best = Double.POSITIVE_INFINITY, sum = 0;
            double[] nm = new double[open.size()], w = new double[open.size()];
            for (int i = 0; i < nm.length; i++) {
                RouteBook.Route r = open.get(i);
                nm[i] = Calibrator.effectiveNm(r, p.canalNm());
                for (int g = 1; g <= 2; g++) // a canal queue counts as the miles it costs
                    if ((r.gates() & SeaNetwork.bit(g)) != 0) nm[i] += Math.max(0, nextSlot[g] - t) * 24 * s.knots;
                best = Math.min(best, nm[i]);
            }
            for (int i = 0; i < nm.length; i++) sum += w[i] = Math.exp(-p.choice() * (nm[i] / best - 1));
            double x = s.order.pick() * sum;
            int i = 0;
            while (i < w.length - 1 && (x -= w[i]) > 0) i++;
            RouteBook.Route r = open.get(i);
            if (r.nodes() != null) return demand.along(s.order, r);
            return Track.of(net, Demand.at(from), nodes, false, Demand.at(to));
        }

        void plan(Ship s) {
            s.nextGate = 0;
            while (s.nextGate < s.track.gates.length && s.track.gateAt[s.nextGate] <= s.from) s.nextGate++;
            next(s);
        }

        void next(Ship s) {
            s.version++;
            if (s.nextGate < s.track.gates.length) {
                agenda.add(s.since + (s.track.gateAt[s.nextGate] - s.from) / s.knots / 24, s.id, s.version);
            } else {
                double t = sail(s, s.track.length());
                out.arrives[s.id] = t;
                s.stopped = true;
            }
        }

        /** Books the stretch from the last fixed point to {@code mile} and returns when the ship gets there. */
        double sail(Ship s, double mile) {
            double d = (mile - s.from) / s.knots / 24, t = s.since + d;
            if (mile > s.from) {
                out.nm[s.id] += mile - s.from;
                out.fuel[s.id] += d * ShipType.values()[s.type].fuelPerDay(s.knots / p.speed());
                if (out.legs != null) out.legs.add(new Leg(s.id, s.track, (float) s.from, (float) mile, (float) s.since, (float) t, s.diverted ? DIVERTED : SAILING));
                s.from = mile;
            }
            s.since = t;
            return t;
        }

        void hold(Ship s, double until, int gate) {
            double d = until - s.since;
            out.fuel[s.id] += d * ShipType.values()[s.type].otherFuelPerDay;
            for (int day = Math.max(0, (int) Math.ceil(s.since)); day < until && day < sc.days(); day++)
                out.waiting[gate - 1][day]++;
            if (out.legs != null && d > 0.02) {
                Leg last = s.wait < 0 ? null : out.legs.get(s.wait);
                if (last != null && last.track() == s.track && last.a() == (float) s.from) { // the same wait goes on
                    out.legs.set(s.wait, new Leg(s.id, s.track, last.a(), last.b(), last.t0(), (float) until, WAITING));
                } else {
                    s.wait = out.legs.size();
                    out.legs.add(new Leg(s.id, s.track, (float) s.from, (float) s.from, (float) s.since, (float) until, WAITING));
                }
            }
            s.since = until;
        }

        void atGate(Ship s, double t) {
            int g = s.track.gates[s.nextGate];
            sail(s, s.track.gateAt[s.nextGate]);
            if ((avoided(s, t) & SeaNetwork.bit(g)) != 0) {
                double end = t;
                for (Scenario.Closure c : sc.closures()) // without a known end, look again tomorrow
                    if (c.gate() == g && s.order.caution() < c.shareAt(s.type, t))
                        end = Math.max(end, c.known() ? c.end() : Math.min(c.end(), Math.floor(t) + 1));
                out.waited[s.id] = true;
                hold(s, end, g);
                s.version++;
                agenda.add(end, s.id, s.version);
                return;
            }
            if ((s.waitsFor & SeaNetwork.bit(g)) != 0) {
                s.waitsFor &= ~SeaNetwork.bit(g);
                inLine[g]--;
            }
            if (CAPACITY[g] < Double.POSITIVE_INFINITY) {
                double slot = Math.max(t, nextSlot[g]);
                nextSlot[g] = slot + 1 / CAPACITY[g];
                if (slot > t) hold(s, slot, g);
            }
            int day = (int) Math.floor(s.since);
            if (day >= 0 && day < sc.days()) out.passed[g - 1][s.type][day]++;
            s.nextGate++;
            next(s);
        }

        /** Each day, ships under way check whether a chokepoint ahead has closed, or whether a shorter way is open again. */
        void reconsider(double t) {
            sea.removeIf(s -> s.stopped);
            for (Ship s : sea) {
                if (s.since > t) continue; // standing in a queue, or not yet sailed
                double mile = s.from + (t - s.since) * s.knots * 24;
                int shut = avoided(s, t);
                if ((s.track.gateMask(mile) & shut) != 0) {
                    if (!s.holding) turn(s, t, mile, shut);
                } else if (s.diverted) {
                    turnBack(s, t, mile, shut);
                }
            }
        }

        private double bestVia;
        private int bestNode;

        /** Finds the better of carrying on to the next node or going back to the last one. Distance is in {@code bestVia}. */
        private void nearestWay(Ship s, double mile, SeaNetwork.Tree tree, int shut) {
            int i = s.track.before(mile), a = s.track.node[i], b = s.track.node[i + 1];
            bestVia = Double.POSITIVE_INFINITY;
            bestNode = -1;
            boolean blockedAhead = false, blockedBehind = false;
            for (int k = 0; k < s.track.gates.length; k++) {
                if ((SeaNetwork.bit(s.track.gates[k]) & shut) == 0) continue;
                double at = s.track.gateAt[k];
                if (at > mile && at < s.track.at[i + 1]) blockedAhead = true;
                if (at <= mile && at > s.track.at[i]) blockedBehind = true;
            }
            if (b >= 0 && !blockedAhead) {
                bestVia = s.track.at[i + 1] - mile + tree.dist()[b];
                bestNode = b;
            }
            if (a >= 0 && !blockedBehind && mile - s.track.at[i] + tree.dist()[a] < bestVia) {
                bestVia = mile - s.track.at[i] + tree.dist()[a];
                bestNode = a;
            }
        }

        void turn(Ship s, double t, double mile, int shut) {
            World.Zone to = demand.destination(s.order);
            SeaNetwork.Tree tree = detour(shut, to.id());
            nearestWay(s, mile, tree, shut);
            double wait = waitFor(s, t, mile);
            boolean canGo = bestVia < Double.POSITIVE_INFINITY
                    && mile + bestVia <= Math.max(p.giveUpRatio(), 1) * s.track.length();
            double byWaiting = wait > p.patience() ? Double.POSITIVE_INFINITY : (s.track.length() - mile) / s.knots / 24 + wait;
            if (canGo && bestVia / fast(s) / 24 < byWaiting) {
                change(s, mile, tree, to);
            } else if (wait < Double.POSITIVE_INFINITY) { // sail on and wait at the chokepoint
                s.holding = true;
                line(s, 1);
            }
        }

        void turnBack(Ship s, double t, double mile, int shut) {
            World.Zone to = demand.destination(s.order);
            SeaNetwork.Tree tree = detour(shut, to.id());
            nearestWay(s, mile, tree, shut);
            if (bestVia + to.offset() < 0.95 * (s.track.length() - mile)) change(s, mile, tree, to);
        }

        /** Leaves the present track where the ship is. Miles already sailed stay on the books. */
        void change(Ship s, double mile, SeaNetwork.Tree tree, World.Zone to) {
            sail(s, mile);
            double[] here = s.track.position(mile);
            s.track = Track.of(net, here, tree.path(bestNode), false, Demand.at(to));
            s.from = 0;
            s.diverted = out.diverted[s.id] = true;
            s.knots = fast(s);
            plan(s);
        }
    }

    /** A binary heap of (time, ship, version), with ties broken by order of arrival so runs repeat exactly. */
    private static final class Agenda {
        double time;
        int ship, version;
        private double[] times = new double[1 << 12];
        private long[] items = new long[1 << 12];
        private int[] order = new int[1 << 12];
        private int size, added;

        void add(double t, int ship, int version) {
            if (size + 1 >= times.length) {
                times = Arrays.copyOf(times, 2 * times.length);
                items = Arrays.copyOf(items, 2 * items.length);
                order = Arrays.copyOf(order, 2 * order.length);
            }
            int i = ++size, o = added++;
            while (i > 1 && less(t, o, i / 2)) {
                move(i / 2, i);
                i /= 2;
            }
            set(i, t, ((long) ship << 32) | version, o);
        }

        boolean next() {
            if (size == 0) return false;
            time = times[1];
            ship = (int) (items[1] >> 32);
            version = (int) items[1];
            double t = times[size];
            long item = items[size];
            int o = order[size--], i = 1;
            while (2 * i <= size) {
                int c = 2 * i;
                if (c < size && less(times[c + 1], order[c + 1], c)) c++;
                if (!less(times[c], order[c], t, o)) break;
                move(c, i);
                i = c;
            }
            if (size > 0) set(i, t, item, o);
            return true;
        }

        private boolean less(double t, int o, int j) {
            return less(t, o, times[j], order[j]);
        }

        private static boolean less(double t, int o, double t2, int o2) {
            return t < t2 || t == t2 && o < o2;
        }

        private void move(int from, int to) {
            set(to, times[from], items[from], order[from]);
        }

        private void set(int i, double t, long item, int o) {
            times[i] = t;
            items[i] = item;
            order[i] = o;
        }
    }
}
