package com.example.demo.engine.model;

import java.util.Collections;
import java.util.List;
import java.util.Objects;
import java.util.concurrent.CopyOnWriteArrayList;

/**
 * A node (vertex) in the maritime routing graph.
 * <p>
 * Represents a geospatial intersection, choke point, port,
 * or deep-sea waypoint that vessels may traverse.
 * <p>
 * Thread-safety: the adjacency list uses {@link CopyOnWriteArrayList}
 * because edges are read-heavy and writes (topology changes) are rare.
 * All volatile fields are safe for lock-free reads from virtual threads.
 */
public final class VesselNode {

    private final String id;
    private final String name;
    private final GeoCoordinate coordinate;
    private final NodeType type;

    /**
     * Base congestion coefficient [1.0 = free-flow, higher = slower].
     * Updated atomically by the disruption engine.
     */
    private volatile double congestionFactor;

    /** Whether this node is currently blocked by a disruption. */
    private volatile boolean blocked;

    /** Outbound edges — thread-safe for concurrent reads. */
    private final CopyOnWriteArrayList<VesselEdge> outEdges;

    public VesselNode(String id, String name, GeoCoordinate coordinate, NodeType type) {
        this.id = Objects.requireNonNull(id, "id");
        this.name = Objects.requireNonNull(name, "name");
        this.coordinate = Objects.requireNonNull(coordinate, "coordinate");
        this.type = Objects.requireNonNull(type, "type");
        this.congestionFactor = 1.0;
        this.blocked = false;
        this.outEdges = new CopyOnWriteArrayList<>();
    }

    // ── Adjacency ────────────────────────────────────────────────────

    public void addEdge(VesselEdge edge) {
        outEdges.addIfAbsent(edge);
    }

    public void removeEdge(VesselEdge edge) {
        outEdges.remove(edge);
    }

    /** Unmodifiable snapshot of outbound edges. */
    public List<VesselEdge> outEdges() {
        return Collections.unmodifiableList(outEdges);
    }

    // ── Congestion / Disruption ──────────────────────────────────────

    public double congestionFactor() {
        return congestionFactor;
    }

    public void setCongestionFactor(double factor) {
        if (factor < 1.0) throw new IllegalArgumentException("Congestion factor must be >= 1.0");
        this.congestionFactor = factor;
    }

    public boolean isBlocked() {
        return blocked;
    }

    public void setBlocked(boolean blocked) {
        this.blocked = blocked;
    }

    // ── Accessors ────────────────────────────────────────────────────

    public String id()          { return id; }
    public String name()        { return name; }
    public GeoCoordinate coord(){ return coordinate; }
    public NodeType type()      { return type; }

    // ── Heuristic helper ─────────────────────────────────────────────

    /**
     * Admissible A* heuristic: straight-line (great-circle) distance
     * to the target node, in nautical miles.
     */
    public double heuristicTo(VesselNode target) {
        return this.coordinate.distanceNM(target.coordinate);
    }

    // ── Identity ─────────────────────────────────────────────────────

    @Override
    public boolean equals(Object o) {
        return this == o || (o instanceof VesselNode n && id.equals(n.id));
    }

    @Override
    public int hashCode() {
        return id.hashCode();
    }

    @Override
    public String toString() {
        return "VesselNode[" + id + " \"" + name + "\" " + coordinate + " " + type + "]";
    }
}
