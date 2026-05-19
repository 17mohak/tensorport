package com.example.demo.engine.model;

import java.time.Instant;
import java.util.Objects;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Represents an active vessel (ship) with a current position,
 * origin, destination, and the most recently computed route.
 * <p>
 * Thread-safety: mutable state is guarded by {@link AtomicReference}
 * for the current route, and {@code volatile} for position tracking.
 * This allows hundreds of virtual threads to concurrently trigger
 * path recalculations without contention.
 */
public final class Vessel {

    /** Unique vessel identifier (IMO number or internal ID). */
    private final String id;

    /** Human-readable vessel name (e.g. "MV Ever Given"). */
    private final String name;

    /** Maximum vessel draft in metres — constrains passable edges. */
    private final double draftMetres;

    /** Speed in knots — used for ETA computation. */
    private final double speedKnots;

    /** Current position — updated as vessel progresses. */
    private volatile VesselNode currentNode;

    /** Destination port / waypoint. */
    private volatile VesselNode destination;

    /** Most recently computed optimal route (atomically swapped). */
    private final AtomicReference<RouteResult> currentRoute;

    /** Timestamp of last route computation. */
    private volatile Instant lastRouteComputedAt;

    public Vessel(String id, String name, double draftMetres, double speedKnots,
                  VesselNode currentNode, VesselNode destination) {
        this.id = Objects.requireNonNull(id, "id");
        this.name = Objects.requireNonNull(name, "name");
        if (draftMetres <= 0) throw new IllegalArgumentException("Draft must be positive");
        if (speedKnots <= 0) throw new IllegalArgumentException("Speed must be positive");
        this.draftMetres = draftMetres;
        this.speedKnots = speedKnots;
        this.currentNode = Objects.requireNonNull(currentNode, "currentNode");
        this.destination = Objects.requireNonNull(destination, "destination");
        this.currentRoute = new AtomicReference<>(null);
        this.lastRouteComputedAt = Instant.EPOCH;
    }

    // ── Route management ─────────────────────────────────────────────

    /**
     * Atomically updates the current route. Returns the previous route
     * (may be null on first computation).
     */
    public RouteResult updateRoute(RouteResult newRoute) {
        this.lastRouteComputedAt = Instant.now();
        return currentRoute.getAndSet(newRoute);
    }

    public RouteResult currentRoute() {
        return currentRoute.get();
    }

    // ── Position updates ─────────────────────────────────────────────

    public void advanceTo(VesselNode node) {
        this.currentNode = Objects.requireNonNull(node);
    }

    public void setDestination(VesselNode dest) {
        this.destination = Objects.requireNonNull(dest);
    }

    // ── Draft constraint ─────────────────────────────────────────────

    /** Whether the vessel can traverse an edge given its draft. */
    public boolean canTraverse(VesselEdge edge) {
        return draftMetres <= edge.maxDraftMetres();
    }

    // ── Accessors ────────────────────────────────────────────────────

    public String id()                  { return id; }
    public String name()                { return name; }
    public double draftMetres()         { return draftMetres; }
    public double speedKnots()          { return speedKnots; }
    public VesselNode currentNode()     { return currentNode; }
    public VesselNode destination()     { return destination; }
    public Instant lastRouteComputedAt(){ return lastRouteComputedAt; }

    /**
     * Estimated time of arrival in hours given a total distance in NM.
     */
    public double etaHours(double distanceNM) {
        return distanceNM / speedKnots;
    }

    @Override
    public boolean equals(Object o) {
        return this == o || (o instanceof Vessel v && id.equals(v.id));
    }

    @Override
    public int hashCode() {
        return id.hashCode();
    }

    @Override
    public String toString() {
        return "Vessel[" + id + " \"" + name + "\" at " + currentNode.id()
             + " → " + destination.id() + "]";
    }
}
