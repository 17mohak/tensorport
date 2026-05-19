package com.example.demo.engine.model;

import java.util.Collections;
import java.util.List;

/**
 * Immutable result of a pathfinding computation.
 *
 * @param path          ordered list of nodes from origin to destination
 * @param totalCostNM   total weighted cost in nautical miles (includes congestion)
 * @param rawDistanceNM unweighted great-circle distance sum
 * @param nodesExpanded number of nodes the algorithm explored
 * @param computeTimeMs wall-clock time of computation in milliseconds
 * @param feasible      whether a valid path was found
 */
public record RouteResult(
        List<VesselNode> path,
        double totalCostNM,
        double rawDistanceNM,
        int nodesExpanded,
        long computeTimeMs,
        boolean feasible
) {

    public RouteResult {
        path = path == null ? List.of() : List.copyOf(path);
    }

    /** Sentinel for "no route found". */
    public static RouteResult noRoute(int nodesExpanded, long computeTimeMs) {
        return new RouteResult(
                List.of(),
                Double.POSITIVE_INFINITY,
                Double.POSITIVE_INFINITY,
                nodesExpanded,
                computeTimeMs,
                false
        );
    }

    /** Number of waypoints (nodes) in the path. */
    public int hops() {
        return Math.max(0, path.size() - 1);
    }

    /** Pretty-print the path as a chain of node IDs. */
    public String pathString() {
        if (path.isEmpty()) return "[no route]";
        var sb = new StringBuilder();
        for (int i = 0; i < path.size(); i++) {
            if (i > 0) sb.append(" → ");
            sb.append(path.get(i).id());
        }
        return sb.toString();
    }

    @Override
    public String toString() {
        return "RouteResult[feasible=" + feasible
             + " cost=" + String.format("%.1f NM", totalCostNM)
             + " hops=" + hops()
             + " expanded=" + nodesExpanded
             + " time=" + computeTimeMs + "ms]";
    }
}
