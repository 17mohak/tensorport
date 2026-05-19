package com.example.demo.engine.model;

import java.util.Objects;

/**
 * A directed, weighted edge in the maritime routing graph.
 * <p>
 * The effective traversal cost combines:
 * <ol>
 *   <li>Base geodesic distance (nautical miles)</li>
 *   <li>Dynamic congestion coefficient on the edge itself</li>
 *   <li>Node-level congestion factors at source and target</li>
 * </ol>
 * <p>
 * Thread-safety: mutable weight fields are {@code volatile} for
 * safe lock-free reads from concurrent pathfinding threads.
 */
public final class VesselEdge {

    private final String id;
    private final VesselNode source;
    private final VesselNode target;

    /** Static great-circle distance in nautical miles. Computed once. */
    private final double baseDistanceNM;

    /**
     * Dynamic congestion multiplier on this specific edge.
     * 1.0 = free-flow; higher = slower.
     * Written by disruption engine, read by pathfinding threads.
     */
    private volatile double congestionCoefficient;

    /** Whether this edge is currently impassable (e.g. canal closure). */
    private volatile boolean blocked;

    /** Maximum draft (depth) allowed on this waterway, in metres. */
    private final double maxDraftMetres;

    public VesselEdge(String id, VesselNode source, VesselNode target) {
        this(id, source, target, Double.MAX_VALUE);
    }

    public VesselEdge(String id, VesselNode source, VesselNode target, double maxDraftMetres) {
        this.id = Objects.requireNonNull(id, "id");
        this.source = Objects.requireNonNull(source, "source");
        this.target = Objects.requireNonNull(target, "target");
        this.baseDistanceNM = source.coord().distanceNM(target.coord());
        this.congestionCoefficient = 1.0;
        this.blocked = false;
        this.maxDraftMetres = maxDraftMetres;
    }

    // ── Cost Calculation ─────────────────────────────────────────────

    /**
     * Effective traversal cost considering all dynamic factors.
     * <p>
     * {@code cost = baseDistance × edgeCongestion × avg(srcNodeCongestion, tgtNodeCongestion)}
     * <p>
     * Returns {@link Double#POSITIVE_INFINITY} if the edge or either
     * endpoint is blocked.
     */
    public double effectiveCost() {
        if (blocked || source.isBlocked() || target.isBlocked()) {
            return Double.POSITIVE_INFINITY;
        }
        double nodeFactor = (source.congestionFactor() + target.congestionFactor()) / 2.0;
        return baseDistanceNM * congestionCoefficient * nodeFactor;
    }

    // ── Congestion / Disruption ──────────────────────────────────────

    public double congestionCoefficient() {
        return congestionCoefficient;
    }

    public void setCongestionCoefficient(double coefficient) {
        if (coefficient < 1.0) throw new IllegalArgumentException("Congestion coefficient must be >= 1.0");
        this.congestionCoefficient = coefficient;
    }

    public boolean isBlocked() {
        return blocked;
    }

    public void setBlocked(boolean blocked) {
        this.blocked = blocked;
    }

    // ── Accessors ────────────────────────────────────────────────────

    public String id()              { return id; }
    public VesselNode source()      { return source; }
    public VesselNode target()      { return target; }
    public double baseDistanceNM()  { return baseDistanceNM; }
    public double maxDraftMetres()  { return maxDraftMetres; }

    // ── Identity (by id) ─────────────────────────────────────────────

    @Override
    public boolean equals(Object o) {
        return this == o || (o instanceof VesselEdge e && id.equals(e.id));
    }

    @Override
    public int hashCode() {
        return id.hashCode();
    }

    @Override
    public String toString() {
        return "VesselEdge[" + id + " " + source.id() + " → " + target.id()
             + " base=" + String.format("%.1f NM", baseDistanceNM)
             + " cong=" + congestionCoefficient + "]";
    }
}
