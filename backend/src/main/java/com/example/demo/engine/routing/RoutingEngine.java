package com.example.demo.engine.routing;

import com.example.demo.engine.disruption.DisruptionEngine;
import com.example.demo.engine.graph.MaritimeGraph;
import com.example.demo.engine.model.RouteResult;
import com.example.demo.engine.model.Vessel;
import com.example.demo.engine.pathfinding.AStarPathfinder;

import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Concurrent routing orchestrator that manages path (re)calculation
 * for hundreds of active vessels simultaneously.
 * <p>
 * Uses Java 21 Virtual Threads (Project Loom) via a
 * {@code newVirtualThreadPerTaskExecutor} — each route computation
 * runs on a lightweight virtual thread that costs ~1 KB of stack
 * (vs ~1 MB for platform threads), enabling thousands of concurrent
 * pathfinding operations without heap exhaustion.
 * <p>
 * The {@link AStarPathfinder} is stateless and reentrant, so all
 * virtual threads share a single instance safely.
 */
public final class RoutingEngine implements AutoCloseable {

    private final MaritimeGraph graph;
    private final DisruptionEngine disruptionEngine;
    private final AStarPathfinder pathfinder;

    /** Virtual-thread executor for path computations. */
    private final ExecutorService virtualExecutor;

    /** Active vessels indexed by ID. */
    private final ConcurrentHashMap<String, Vessel> vessels;

    /** Diagnostics: total routes computed since engine start. */
    private final AtomicLong totalRoutesComputed;

    /** Diagnostics: total computation time in ms. */
    private final AtomicLong totalComputeTimeMs;

    /** Max concurrent computations (soft limit for backpressure). */
    private final Semaphore computeSemaphore;

    public RoutingEngine(MaritimeGraph graph, DisruptionEngine disruptionEngine) {
        this(graph, disruptionEngine, new AStarPathfinder(), 1000);
    }

    public RoutingEngine(MaritimeGraph graph,
                         DisruptionEngine disruptionEngine,
                         AStarPathfinder pathfinder,
                         int maxConcurrentRoutes) {
        this.graph = Objects.requireNonNull(graph);
        this.disruptionEngine = Objects.requireNonNull(disruptionEngine);
        this.pathfinder = Objects.requireNonNull(pathfinder);
        this.virtualExecutor = Executors.newVirtualThreadPerTaskExecutor();
        this.vessels = new ConcurrentHashMap<>();
        this.totalRoutesComputed = new AtomicLong();
        this.totalComputeTimeMs = new AtomicLong();
        this.computeSemaphore = new Semaphore(maxConcurrentRoutes);
    }

    // ── Vessel Management ────────────────────────────────────────────

    public void registerVessel(Vessel vessel) {
        vessels.put(vessel.id(), vessel);
    }

    public void removeVessel(String vesselId) {
        vessels.remove(vesselId);
    }

    public Vessel vessel(String id) { return vessels.get(id); }

    public Collection<Vessel> allVessels() {
        return Collections.unmodifiableCollection(vessels.values());
    }

    public int vesselCount() { return vessels.size(); }

    // ── Single-Vessel Routing ────────────────────────────────────────

    /**
     * Computes the optimal route for a single vessel asynchronously
     * on a virtual thread.
     */
    public CompletableFuture<RouteResult> computeRouteAsync(String vesselId) {
        Vessel v = vessels.get(vesselId);
        if (v == null) {
            return CompletableFuture.completedFuture(
                    RouteResult.noRoute(0, 0));
        }
        return CompletableFuture.supplyAsync(() -> computeRouteSync(v), virtualExecutor);
    }

    /**
     * Synchronous route computation with backpressure.
     * Called from virtual threads — the semaphore limits concurrency.
     */
    private RouteResult computeRouteSync(Vessel vessel) {
        try {
            computeSemaphore.acquire();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return RouteResult.noRoute(0, 0);
        }
        try {
            RouteResult result = pathfinder.findPath(
                    vessel.currentNode(), vessel.destination(), vessel);
            vessel.updateRoute(result);
            totalRoutesComputed.incrementAndGet();
            totalComputeTimeMs.addAndGet(result.computeTimeMs());
            return result;
        } finally {
            computeSemaphore.release();
        }
    }

    // ── Bulk Rerouting ───────────────────────────────────────────────

    /**
     * Triggers concurrent route recalculation for ALL registered vessels.
     * Returns a future that completes when every vessel has been rerouted.
     * <p>
     * Typical use: called after a disruption is registered to propagate
     * the new graph state to all active routes.
     */
    public CompletableFuture<BulkRouteResult> rerouteAll() {
        return rerouteVessels(new ArrayList<>(vessels.values()));
    }

    /**
     * Reroutes a specific subset of vessels concurrently.
     */
    public CompletableFuture<BulkRouteResult> rerouteVessels(List<Vessel> toReroute) {
        long startNanos = System.nanoTime();

        List<CompletableFuture<SingleResult>> futures = toReroute.stream()
                .map(v -> CompletableFuture.supplyAsync(() -> {
                    RouteResult r = computeRouteSync(v);
                    return new SingleResult(v.id(), r);
                }, virtualExecutor))
                .toList();

        return CompletableFuture.allOf(futures.toArray(CompletableFuture[]::new))
                .thenApply(ignored -> {
                    Map<String, RouteResult> results = new LinkedHashMap<>();
                    int succeeded = 0, failed = 0;
                    for (var f : futures) {
                        SingleResult sr = f.join();
                        results.put(sr.vesselId, sr.result);
                        if (sr.result.feasible()) succeeded++;
                        else failed++;
                    }
                    long elapsedMs = (System.nanoTime() - startNanos) / 1_000_000;
                    return new BulkRouteResult(results, succeeded, failed, elapsedMs);
                });
    }

    /**
     * Reroutes only vessels whose current route passes through any
     * of the affected node or edge IDs. Avoids unnecessary recomputation
     * for vessels unaffected by a disruption.
     */
    public CompletableFuture<BulkRouteResult> rerouteAffected(
            Set<String> affectedNodeIds, Set<String> affectedEdgeIds) {

        List<Vessel> affected = vessels.values().stream()
                .filter(v -> {
                    RouteResult route = v.currentRoute();
                    if (route == null || !route.feasible()) return true;

                    // Check if any node in the current path is affected
                    var path = route.path();
                    for (var node : path) {
                        if (affectedNodeIds.contains(node.id())) return true;
                    }

                    // Check if any edge between consecutive path nodes is affected
                    if (!affectedEdgeIds.isEmpty()) {
                        for (int i = 0; i < path.size() - 1; i++) {
                            var from = path.get(i);
                            var to = path.get(i + 1);
                            for (var edge : from.outEdges()) {
                                if (edge.target().equals(to)
                                        && affectedEdgeIds.contains(edge.id())) {
                                    return true;
                                }
                            }
                        }
                    }
                    return false;
                })
                .toList();

        return rerouteVessels(affected);
    }

    // ── Disruption Integration ───────────────────────────────────────

    /**
     * Convenience: registers a disruption AND triggers targeted rerouting
     * of affected vessels in a single call.
     */
    public CompletableFuture<BulkRouteResult> applyDisruptionAndReroute(
            com.example.demo.engine.model.Disruption disruption) {
        disruptionEngine.register(disruption);
        return rerouteAffected(
                new HashSet<>(disruption.affectedNodeIds()),
                new HashSet<>(disruption.affectedEdgeIds()));
    }

    // ── Periodic Maintenance ─────────────────────────────────────────

    /**
     * Expires stale disruptions and reroutes all vessels if any were removed.
     * Intended to be called from a scheduled task (e.g. every 60 seconds).
     */
    public CompletableFuture<BulkRouteResult> expireAndReroute() {
        int expired = disruptionEngine.expireStale(Instant.now());
        if (expired > 0) return rerouteAll();
        return CompletableFuture.completedFuture(
                new BulkRouteResult(Map.of(), 0, 0, 0));
    }

    // ── Diagnostics ──────────────────────────────────────────────────

    public long totalRoutesComputed() { return totalRoutesComputed.get(); }
    public long totalComputeTimeMs()  { return totalComputeTimeMs.get(); }

    public double avgComputeTimeMs() {
        long count = totalRoutesComputed.get();
        return count == 0 ? 0 : (double) totalComputeTimeMs.get() / count;
    }

    public String diagnostics() {
        return String.format(
            "RoutingEngine[vessels=%d, routes=%d, avgTime=%.1fms, disruptions=%d] %s",
            vessels.size(), totalRoutesComputed.get(), avgComputeTimeMs(),
            disruptionEngine.activeCount(), graph.diagnostics());
    }

    // ── Lifecycle ────────────────────────────────────────────────────

    @Override
    public void close() {
        virtualExecutor.shutdown();
        try {
            if (!virtualExecutor.awaitTermination(10, TimeUnit.SECONDS)) {
                virtualExecutor.shutdownNow();
            }
        } catch (InterruptedException e) {
            virtualExecutor.shutdownNow();
            Thread.currentThread().interrupt();
        }
    }

    // ── Result types ─────────────────────────────────────────────────

    private record SingleResult(String vesselId, RouteResult result) {}

    public record BulkRouteResult(
            Map<String, RouteResult> routes,
            int succeeded,
            int failed,
            long totalElapsedMs
    ) {
        @Override public String toString() {
            return String.format("BulkRoute[ok=%d, fail=%d, time=%dms]",
                    succeeded, failed, totalElapsedMs);
        }
    }
}
