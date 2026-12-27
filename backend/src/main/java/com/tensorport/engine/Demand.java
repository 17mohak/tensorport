package com.tensorport.engine;

import java.util.Arrays;
import java.util.List;
import java.util.SplittableRandom;
import java.util.concurrent.atomic.AtomicReferenceArray;

/** The fitted flows, ready to be drawn from. */
public final class Demand {

    /** One ship that wants to sail. The random draws are fixed here, so two scenarios can be compared ship by ship. */
    public record Order(int flow, boolean reverse, double departs, double speed, double caution, double pick) {}

    public final World world;
    public final RouteBook book;
    public final List<Calibrator.Flow> flows;
    public final double perDay;
    /** Share of each ship type that stays out of the Red Sea whatever else happens, or null if none does. */
    final double[] standing;
    private final double[] cumulative;
    private final AtomicReferenceArray<Track> tracks;

    public Demand(World world, RouteBook book, List<Calibrator.Flow> flows, double[] standing) {
        this.standing = standing;
        this.world = world;
        this.book = book;
        this.flows = flows;
        cumulative = new double[flows.size()];
        double s = 0;
        for (int i = 0; i < cumulative.length; i++) cumulative[i] = s += flows.get(i).perDay();
        perDay = s;
        tracks = new AtomicReferenceArray<>(2 * flows.size());
    }

    Order[] draw(long seed, double from, double to) {
        SplittableRandom r = new SplittableRandom(seed);
        Order[] out = new Order[(int) (perDay * (to - from) * 1.1) + 100];
        int n = 0;
        for (double t = from - Math.log(1 - r.nextDouble()) / perDay; t < to; t -= Math.log(1 - r.nextDouble()) / perDay) {
            int f = Arrays.binarySearch(cumulative, r.nextDouble() * perDay);
            f = Math.min(f < 0 ? -f - 1 : f, cumulative.length - 1);
            double speed = 1 + 0.08 * Math.clamp(r.nextGaussian(), -2, 2);
            if (n == out.length) out = Arrays.copyOf(out, n * 2);
            out[n++] = new Order(f, r.nextBoolean(), t, speed, r.nextDouble(), r.nextDouble());
        }
        return Arrays.copyOf(out, n);
    }

    /**
     * Whether this ship already keeps out of the Red Sea: its shortest route goes through and it sails another, or it
     * does not go there and is one of the cautious.
     */
    boolean staysOut(Order o) {
        if (standing == null) return false;
        RouteBook.Route[] routes = pair(o).routes();
        int bit = SeaNetwork.bit(Model.RED_SEA);
        if ((routes[flows.get(o.flow()).route()].gates() & bit) != 0) return false;
        return (routes[0].gates() & bit) != 0 || o.caution() < standing[flows.get(o.flow()).type()];
    }

    RouteBook.Pair pair(Order o) {
        return book.pairs.get(flows.get(o.flow()).pair());
    }

    World.Zone origin(Order o) {
        return world.zones.get(o.reverse() ? pair(o).b() : pair(o).a());
    }

    World.Zone destination(Order o) {
        return world.zones.get(o.reverse() ? pair(o).a() : pair(o).b());
    }

    /**
     * The usual track of this order, built when first needed. Two runs may build it at once, but both then use the
     * first one stored: run files tell tracks apart by identity, so a second copy would change the file.
     */
    Track usual(Order o) {
        int k = 2 * o.flow() + (o.reverse() ? 1 : 0);
        Track t = tracks.get(k);
        if (t != null) return t;
        tracks.compareAndSet(k, null, along(o, pair(o).routes()[flows.get(o.flow()).route()]));
        return tracks.get(k);
    }

    /** Book routes are stored from zone b to zone a, so an order from a to b sails them back to front. */
    Track along(Order o, RouteBook.Route r) {
        return Track.of(world.net, at(origin(o)), r.nodes(), !o.reverse(), at(destination(o)));
    }

    static double[] at(World.Zone z) {
        return new double[] {z.lon(), z.lat()};
    }
}
