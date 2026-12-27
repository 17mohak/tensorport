package com.tensorport.engine;

import java.util.ArrayList;
import java.util.List;
import java.util.stream.IntStream;

/**
 * Every sensible way to sail between every pair of zones: the shortest route, plus the shortest route that avoids
 * each chokepoint the shortest one passes.
 */
public final class RouteBook {

    /** Routes longer than this multiple of the shortest are not considered in normal times. */
    static final double MAX_DETOUR = 1.8;

    /** {@code gates} is a bit mask of chokepoints passed; {@code nodes} runs from zone b to zone a. */
    public record Route(int gates, double nm, int closed, int[] nodes) {}

    public record Pair(int a, int b, Route[] routes) {}

    public final List<Pair> pairs;

    private RouteBook(List<Pair> pairs) {
        this.pairs = pairs;
    }

    public static RouteBook build(World w, int threads) {
        int n = w.zones.size();
        Pair[][] rows = new Pair[n][];
        Parallel.run(threads, IntStream.range(0, n), a -> {
            SeaNetwork.Tree[] shut = new SeaNetwork.Tree[SeaNetwork.GATES + 1];
            shut[0] = w.net.tree(w.zones.get(a).node(), 0);
            List<Pair> row = new ArrayList<>();
            for (int b = a + 1; b < n; b++) {
                int node = w.zones.get(b).node();
                double extra = w.zones.get(a).offset() + w.zones.get(b).offset();
                if (!shut[0].reaches(node)) continue;
                List<Route> routes = new ArrayList<>();
                routes.add(route(shut[0], node, extra));
                for (int g = 1; g <= SeaNetwork.GATES; g++) {
                    if ((routes.getFirst().gates() & SeaNetwork.bit(g)) == 0) continue;
                    if (shut[g] == null) shut[g] = w.net.tree(w.zones.get(a).node(), SeaNetwork.bit(g));
                    if (!shut[g].reaches(node)) continue;
                    Route r = route(shut[g], node, extra);
                    if (r.nm() > MAX_DETOUR * routes.getFirst().nm()) continue;
                    if (routes.stream().noneMatch(q -> q.gates() == r.gates())) routes.add(r);
                }
                row.add(new Pair(a, b, routes.toArray(Route[]::new)));
            }
            rows[a] = row.toArray(Pair[]::new);
        });
        List<Pair> all = new ArrayList<>();
        for (Pair[] r : rows) all.addAll(List.of(r));
        return new RouteBook(all);
    }

    private static Route route(SeaNetwork.Tree t, int node, double extra) {
        return new Route(t.gates(node), t.dist()[node] + extra, t.closedMask(), t.path(node));
    }
}
