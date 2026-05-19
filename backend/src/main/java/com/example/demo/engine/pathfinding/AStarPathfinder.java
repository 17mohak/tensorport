package com.example.demo.engine.pathfinding;

import com.example.demo.engine.model.*;

import java.util.*;

/**
 * A dynamic A* pathfinding engine over the maritime graph.
 * <p>
 * This is a <strong>stateless, reentrant</strong> algorithm — all working
 * state lives on the call stack, making it safe to invoke concurrently
 * from hundreds of virtual threads without any synchronisation.
 * <p>
 * Key design choices:
 * <ul>
 *   <li><strong>Admissible heuristic:</strong> Haversine great-circle
 *       distance guarantees optimality (never overestimates).</li>
 *   <li><strong>Dynamic edge weights:</strong> {@code effectiveCost()}
 *       is evaluated at expansion time, reflecting any disruption
 *       registered between queue insertions.</li>
 *   <li><strong>Draft-aware:</strong> edges that violate a vessel's
 *       draft constraint are skipped.</li>
 *   <li><strong>Blocked-aware:</strong> nodes/edges flagged as blocked
 *       return {@code POSITIVE_INFINITY} from {@code effectiveCost()},
 *       which the algorithm treats as impassable.</li>
 *   <li><strong>Memory-efficient:</strong> uses primitive-key maps
 *       where possible and a compact open-node record.</li>
 * </ul>
 */
public final class AStarPathfinder {

    /** Maximum nodes to expand before aborting (prevents runaway on huge graphs). */
    private static final int MAX_EXPANSIONS = 500_000;

    /** Heuristic weight ε for weighted A*. 1.0 = optimal. >1.0 = faster but suboptimal. */
    private final double epsilon;

    /**
     * Creates an optimal A* pathfinder (ε = 1.0).
     */
    public AStarPathfinder() {
        this(1.0);
    }

    /**
     * Creates a weighted A* pathfinder.
     *
     * @param epsilon heuristic weight. 1.0 = optimal A*.
     *                Values in (1.0, 2.0] give bounded-suboptimal
     *                paths with significantly fewer expansions.
     */
    public AStarPathfinder(double epsilon) {
        if (epsilon < 1.0) throw new IllegalArgumentException("Epsilon must be >= 1.0");
        this.epsilon = epsilon;
    }

    // ── Core A* ──────────────────────────────────────────────────────

    /**
     * Computes the shortest safe path from {@code origin} to
     * {@code destination}, respecting the given vessel's draft constraints.
     * <p>
     * This method is <strong>thread-safe</strong> — it allocates all
     * working state on the stack/heap of the calling thread.
     *
     * @param origin      starting node
     * @param destination goal node
     * @param vessel      the vessel (may be null to skip draft checks)
     * @return immutable {@link RouteResult} with the computed path
     */
    public RouteResult findPath(VesselNode origin, VesselNode destination, Vessel vessel) {
        Objects.requireNonNull(origin, "origin");
        Objects.requireNonNull(destination, "destination");

        long startNanos = System.nanoTime();
        int expansions = 0;

        // Trivial case
        if (origin.equals(destination)) {
            long elapsed = (System.nanoTime() - startNanos) / 1_000_000;
            return new RouteResult(List.of(origin), 0, 0, 0, elapsed, true);
        }

        // Blocked origin or destination — fail fast
        if (origin.isBlocked() || destination.isBlocked()) {
            long elapsed = (System.nanoTime() - startNanos) / 1_000_000;
            return RouteResult.noRoute(0, elapsed);
        }

        // ── Working structures (thread-local, no shared state) ───────

        // g-scores: best known cost from origin to each node
        Map<String, Double> gScore = new HashMap<>(4096);

        // Parent pointers for path reconstruction
        Map<String, String> cameFrom = new HashMap<>(4096);

        // Node ID → VesselNode lookup for reconstruction
        Map<String, VesselNode> nodeById = new HashMap<>(4096);

        // Priority queue ordered by f-score = g + ε·h
        PriorityQueue<ScoredNode> openSet = new PriorityQueue<>();

        // Closed set — expanded nodes
        Set<String> closedSet = new HashSet<>(4096);

        // ── Initialise ──────────────────────────────────────────────

        gScore.put(origin.id(), 0.0);
        nodeById.put(origin.id(), origin);
        double h0 = origin.heuristicTo(destination);
        openSet.add(new ScoredNode(origin, 0.0, epsilon * h0));

        // ── Main loop ───────────────────────────────────────────────

        while (!openSet.isEmpty() && expansions < MAX_EXPANSIONS) {
            ScoredNode current = openSet.poll();
            String currentId = current.node.id();

            // Skip stale entries (node already expanded with a better g)
            if (closedSet.contains(currentId)) continue;
            closedSet.add(currentId);
            expansions++;

            // ── Goal reached ────────────────────────────────────────
            if (currentId.equals(destination.id())) {
                long elapsed = (System.nanoTime() - startNanos) / 1_000_000;
                List<VesselNode> path = reconstructPath(cameFrom, nodeById, origin.id(), destination.id());
                double rawDist = computeRawDistance(path);
                return new RouteResult(path, current.g, rawDist, expansions, elapsed, true);
            }

            // ── Expand neighbours ───────────────────────────────────
            for (VesselEdge edge : current.node.outEdges()) {
                VesselNode neighbour = edge.target();
                String neighbourId = neighbour.id();

                // Skip already-expanded nodes
                if (closedSet.contains(neighbourId)) continue;

                // Draft constraint
                if (vessel != null && !vessel.canTraverse(edge)) continue;

                // Dynamic cost (reflects current disruptions)
                double edgeCost = edge.effectiveCost();
                if (!Double.isFinite(edgeCost)) continue; // blocked

                double tentativeG = current.g + edgeCost;
                Double bestG = gScore.get(neighbourId);

                if (bestG == null || tentativeG < bestG) {
                    gScore.put(neighbourId, tentativeG);
                    cameFrom.put(neighbourId, currentId);
                    nodeById.put(neighbourId, neighbour);

                    double h = neighbour.heuristicTo(destination);
                    double f = tentativeG + epsilon * h;
                    openSet.add(new ScoredNode(neighbour, tentativeG, f));
                }
            }
        }

        // No path found
        long elapsed = (System.nanoTime() - startNanos) / 1_000_000;
        return RouteResult.noRoute(expansions, elapsed);
    }

    // ── Path reconstruction ──────────────────────────────────────────

    private List<VesselNode> reconstructPath(Map<String, String> cameFrom,
                                              Map<String, VesselNode> nodeById,
                                              String originId,
                                              String destinationId) {
        LinkedList<VesselNode> path = new LinkedList<>();
        String current = destinationId;
        while (current != null) {
            path.addFirst(nodeById.get(current));
            if (current.equals(originId)) break;
            current = cameFrom.get(current);
        }
        return Collections.unmodifiableList(path);
    }

    private double computeRawDistance(List<VesselNode> path) {
        double total = 0;
        for (int i = 1; i < path.size(); i++) {
            total += path.get(i - 1).coord().distanceNM(path.get(i).coord());
        }
        return total;
    }

    // ── Internal priority-queue entry ────────────────────────────────

    /**
     * Lightweight node wrapper for the open set, ordered by f-score.
     * Avoids holding references to the entire working map.
     */
    private record ScoredNode(VesselNode node, double g, double f) implements Comparable<ScoredNode> {
        @Override
        public int compareTo(ScoredNode other) {
            int cmp = Double.compare(this.f, other.f);
            if (cmp != 0) return cmp;
            // Tie-break: prefer higher g (closer to goal)
            return Double.compare(other.g, this.g);
        }
    }
}
