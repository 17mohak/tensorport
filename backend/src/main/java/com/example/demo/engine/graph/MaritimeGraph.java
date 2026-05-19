package com.example.demo.engine.graph;

import com.example.demo.engine.model.*;

import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Predicate;

/**
 * The global maritime routing graph — a geodesic directed graph of
 * {@link VesselNode}s connected by {@link VesselEdge}s.
 * <p>
 * Design decisions:
 * <ul>
 *   <li>Nodes and edges are stored in {@link ConcurrentHashMap}s for
 *       O(1) lock-free lookups by hundreds of concurrent virtual threads.</li>
 *   <li>Topology mutations (addNode/addEdge) are idempotent and rare —
 *       the graph is built once at startup and then treated as read-heavy.</li>
 *   <li>Disruption application mutates volatile fields on nodes/edges
 *       without acquiring graph-level locks.</li>
 * </ul>
 */
public final class MaritimeGraph {

    /** All nodes indexed by ID. */
    private final ConcurrentHashMap<String, VesselNode> nodes;

    /** All edges indexed by ID. */
    private final ConcurrentHashMap<String, VesselEdge> edges;

    public MaritimeGraph() {
        this.nodes = new ConcurrentHashMap<>(16_384, 0.75f, Runtime.getRuntime().availableProcessors());
        this.edges = new ConcurrentHashMap<>(65_536, 0.75f, Runtime.getRuntime().availableProcessors());
    }

    /**
     * Pre-sizes internal maps for the expected graph magnitude.
     *
     * @param expectedNodes estimated node count
     * @param expectedEdges estimated edge count
     */
    public MaritimeGraph(int expectedNodes, int expectedEdges) {
        int concurrency = Runtime.getRuntime().availableProcessors();
        this.nodes = new ConcurrentHashMap<>(expectedNodes, 0.75f, concurrency);
        this.edges = new ConcurrentHashMap<>(expectedEdges, 0.75f, concurrency);
    }

    // ── Topology Construction ────────────────────────────────────────

    /**
     * Adds a node to the graph. Idempotent — if a node with the same ID
     * already exists, the existing node is retained.
     *
     * @return the node now present in the graph (existing or new)
     */
    public VesselNode addNode(VesselNode node) {
        VesselNode existing = nodes.putIfAbsent(node.id(), node);
        return existing != null ? existing : node;
    }

    /**
     * Creates and adds a bidirectional edge pair between two nodes.
     * This is the most common topology operation for maritime graphs
     * where sea lanes are navigable in both directions.
     *
     * @return list containing both directed edges [forward, reverse]
     */
    public List<VesselEdge> addBidirectionalEdge(String edgeIdPrefix,
                                                  VesselNode from,
                                                  VesselNode to) {
        return addBidirectionalEdge(edgeIdPrefix, from, to, Double.MAX_VALUE);
    }

    public List<VesselEdge> addBidirectionalEdge(String edgeIdPrefix,
                                                  VesselNode from,
                                                  VesselNode to,
                                                  double maxDraftMetres) {
        VesselEdge forward = addEdge(new VesselEdge(edgeIdPrefix + "-fwd", from, to, maxDraftMetres));
        VesselEdge reverse = addEdge(new VesselEdge(edgeIdPrefix + "-rev", to, from, maxDraftMetres));
        return List.of(forward, reverse);
    }

    /**
     * Adds a directed edge and wires it into the source node's adjacency list.
     *
     * @return the edge now present in the graph
     */
    public VesselEdge addEdge(VesselEdge edge) {
        VesselEdge existing = edges.putIfAbsent(edge.id(), edge);
        if (existing != null) return existing;
        // Wire into adjacency list
        VesselNode src = nodes.get(edge.source().id());
        if (src != null) {
            src.addEdge(edge);
        }
        return edge;
    }

    // ── Lookups ──────────────────────────────────────────────────────

    public VesselNode node(String id) {
        return nodes.get(id);
    }

    public VesselEdge edge(String id) {
        return edges.get(id);
    }

    public boolean containsNode(String id) {
        return nodes.containsKey(id);
    }

    public boolean containsEdge(String id) {
        return edges.containsKey(id);
    }

    /** Unmodifiable view of all nodes. */
    public Collection<VesselNode> allNodes() {
        return Collections.unmodifiableCollection(nodes.values());
    }

    /** Unmodifiable view of all edges. */
    public Collection<VesselEdge> allEdges() {
        return Collections.unmodifiableCollection(edges.values());
    }

    public int nodeCount() {
        return nodes.size();
    }

    public int edgeCount() {
        return edges.size();
    }

    // ── Filtered Queries ─────────────────────────────────────────────

    /** Find all nodes matching a predicate (e.g. all CHOKE_POINTs). */
    public List<VesselNode> findNodes(Predicate<VesselNode> filter) {
        return nodes.values().stream().filter(filter).toList();
    }

    /** Find all edges matching a predicate. */
    public List<VesselEdge> findEdges(Predicate<VesselEdge> filter) {
        return edges.values().stream().filter(filter).toList();
    }

    /** Find the nearest node to a given coordinate. */
    public VesselNode nearestNode(GeoCoordinate coord) {
        VesselNode nearest = null;
        double minDist = Double.MAX_VALUE;
        for (VesselNode node : nodes.values()) {
            double d = coord.distanceNM(node.coord());
            if (d < minDist) {
                minDist = d;
                nearest = node;
            }
        }
        return nearest;
    }

    // ── Graph Statistics ─────────────────────────────────────────────

    /** Returns a diagnostic summary of the graph's current state. */
    public String diagnostics() {
        long blockedNodes = nodes.values().stream().filter(VesselNode::isBlocked).count();
        long blockedEdges = edges.values().stream().filter(VesselEdge::isBlocked).count();
        double avgCongestion = nodes.values().stream()
                .mapToDouble(VesselNode::congestionFactor)
                .average().orElse(1.0);

        return String.format(
                "MaritimeGraph[nodes=%d (blocked=%d), edges=%d (blocked=%d), avgCongestion=%.2f]",
                nodes.size(), blockedNodes, edges.size(), blockedEdges, avgCongestion
        );
    }

    @Override
    public String toString() {
        return diagnostics();
    }
}
