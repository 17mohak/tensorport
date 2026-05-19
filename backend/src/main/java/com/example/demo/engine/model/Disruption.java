package com.example.demo.engine.model;

import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

/**
 * An immutable disruption event that affects specific nodes and/or edges
 * in the maritime graph.
 * <p>
 * Disruptions model real-world events such as:
 * <ul>
 *   <li>Hurricanes / typhoons — blocking a region</li>
 *   <li>Port strikes — blocking specific port nodes</li>
 *   <li>Canal closures (Suez, Panama) — blocking choke-point edges</li>
 *   <li>Mechanical failures — increasing congestion on an edge</li>
 *   <li>Piracy zones — applying avoidance penalties</li>
 * </ul>
 * <p>
 * Immutability is enforced via the record's canonical constructor
 * and defensive copies of the node/edge ID lists.
 *
 * @param id                  unique disruption identifier
 * @param type                category of the disruption
 * @param description         human-readable summary
 * @param severity            normalised severity [0.0, 1.0] — drives congestion multiplier
 * @param affectedNodeIds     IDs of nodes affected (may be empty)
 * @param affectedEdgeIds     IDs of edges affected (may be empty)
 * @param blocksTraversal     if true, affected nodes/edges become impassable
 * @param congestionMultiplier additional congestion factor applied (≥ 1.0)
 * @param startTime           when the disruption begins
 * @param endTime             when the disruption expires (null = indefinite)
 */
public record Disruption(
        String id,
        DisruptionType type,
        String description,
        double severity,
        List<String> affectedNodeIds,
        List<String> affectedEdgeIds,
        boolean blocksTraversal,
        double congestionMultiplier,
        Instant startTime,
        Instant endTime
) {

    public enum DisruptionType {
        HURRICANE,
        TYPHOON,
        PORT_STRIKE,
        CANAL_CLOSURE,
        MECHANICAL_FAILURE,
        PIRACY_ZONE,
        ICE_FIELD,
        MILITARY_EXERCISE,
        ENVIRONMENTAL_RESTRICTION,
        CUSTOM
    }

    /** Compact canonical constructor with validation & defensive copies. */
    public Disruption {
        Objects.requireNonNull(id, "id");
        Objects.requireNonNull(type, "type");
        Objects.requireNonNull(description, "description");
        Objects.requireNonNull(startTime, "startTime");
        if (severity < 0.0 || severity > 1.0)
            throw new IllegalArgumentException("Severity must be in [0.0, 1.0]: " + severity);
        if (congestionMultiplier < 1.0)
            throw new IllegalArgumentException("Congestion multiplier must be >= 1.0: " + congestionMultiplier);
        // Defensive copies — records expose component accessors directly.
        affectedNodeIds = List.copyOf(affectedNodeIds);
        affectedEdgeIds = List.copyOf(affectedEdgeIds);
    }

    // ── Factory helpers ──────────────────────────────────────────────

    /**
     * Creates a blocking hurricane disruption affecting the given node IDs.
     */
    public static Disruption hurricane(String description,
                                       double severity,
                                       List<String> nodeIds,
                                       List<String> edgeIds,
                                       Instant start,
                                       Instant end) {
        return new Disruption(
                UUID.randomUUID().toString(),
                DisruptionType.HURRICANE,
                description,
                severity,
                nodeIds,
                edgeIds,
                true,                           // blocks traversal
                1.0 + severity * 4.0,           // up to 5× congestion
                start,
                end
        );
    }

    /**
     * Creates a port strike disruption — blocks the port node.
     */
    public static Disruption portStrike(String description,
                                        List<String> portNodeIds,
                                        Instant start,
                                        Instant end) {
        return new Disruption(
                UUID.randomUUID().toString(),
                DisruptionType.PORT_STRIKE,
                description,
                0.8,
                portNodeIds,
                List.of(),
                true,
                3.0,
                start,
                end
        );
    }

    /**
     * Creates a canal closure disruption — blocks edges.
     */
    public static Disruption canalClosure(String description,
                                          List<String> edgeIds,
                                          Instant start,
                                          Instant end) {
        return new Disruption(
                UUID.randomUUID().toString(),
                DisruptionType.CANAL_CLOSURE,
                description,
                1.0,
                List.of(),
                edgeIds,
                true,
                5.0,
                start,
                end
        );
    }

    /**
     * Creates a congestion-only disruption (no blocking).
     */
    public static Disruption congestion(DisruptionType type,
                                        String description,
                                        double severity,
                                        List<String> nodeIds,
                                        List<String> edgeIds,
                                        double multiplier,
                                        Instant start,
                                        Instant end) {
        return new Disruption(
                UUID.randomUUID().toString(),
                type,
                description,
                severity,
                nodeIds,
                edgeIds,
                false,
                multiplier,
                start,
                end
        );
    }

    // ── Query helpers ────────────────────────────────────────────────

    /** Whether this disruption is currently active. */
    public boolean isActive(Instant now) {
        boolean started = !now.isBefore(startTime);
        boolean notExpired = endTime == null || now.isBefore(endTime);
        return started && notExpired;
    }

    /** Whether this disruption affects a specific node. */
    public boolean affectsNode(String nodeId) {
        return affectedNodeIds.contains(nodeId);
    }

    /** Whether this disruption affects a specific edge. */
    public boolean affectsEdge(String edgeId) {
        return affectedEdgeIds.contains(edgeId);
    }
}
