package com.example.demo.engine.model;

import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.concurrent.ThreadLocalRandom;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Represents an active vessel (ship) with dynamic kinematic state:
 * weather-modified speed, congestion-aware slowdown, and real-time
 * interpolated positioning — all readable by SSE threads lock-free.
 * <p>
 * Thread-safety contract:
 * <ul>
 *   <li>{@link #kinematicState()} returns an immutable snapshot via
 *       {@link AtomicReference} — SSE threads read this lock-free.</li>
 *   <li>{@link #advanceTick(double)} is called by the single simulation
 *       thread and atomically publishes a new {@link KinematicState}.</li>
 *   <li>{@link #updateRoute(RouteResult)} atomically swaps the route
 *       and resets kinematic progression to leg 0.</li>
 * </ul>
 */
public final class Vessel {

    // ── Immutable Identity ───────────────────────────────────────────

    private final String id;
    private final String name;
    private final double draftMetres;
    private final double baseSpeedKnots;
    private final VesselClass vesselClass;

    // ── Dynamic Speed ────────────────────────────────────────────────

    /** Weather/current modifier fluctuating speed ±15%. Range [0.85, 1.15]. */
    private volatile double weatherModifier;

    /** Congestion slowdown applied when inside choke points / ports. [0.0, 1.0]. */
    private volatile double congestionSlowdown;

    /** Ticks until next weather modifier recalculation. */
    private volatile int weatherRecalcCountdown;

    /** Weather condition label for telemetry display. */
    private volatile String weatherCondition;

    // ── Graph-level position (discrete node) ─────────────────────────

    private volatile VesselNode currentNode;
    private volatile VesselNode destination;

    // ── Route ────────────────────────────────────────────────────────

    private final AtomicReference<RouteResult> currentRoute;
    private volatile Instant lastRouteComputedAt;

    // ── Kinematic State (the hot-path for SSE reads) ─────────────────

    /**
     * Immutable snapshot of the vessel's real-time interpolated position.
     * Published atomically on every simulation tick.
     *
     * @param position             interpolated lat/lng
     * @param bearingDeg           current heading [0, 360)
     * @param effectiveSpeedKnots  actual speed after weather + congestion
     * @param baseSpeedKnots       nominal speed before modifiers
     * @param weatherModifier      current weather multiplier
     * @param weatherCondition     human-readable weather label
     * @param congestionSlowdown   congestion factor [0.0 = free, 1.0 = stopped]
     * @param currentLegIdx        leg index in RouteResult.path()
     * @param legFraction          progress within current leg [0.0, 1.0)
     * @param distanceTravelledNM  total distance since route start
     * @param distanceRemainingNM  remaining distance to destination
     * @param etaSeconds           ETA in seconds at current effective speed
     * @param arrived              true if vessel reached final destination
     * @param currentNodeId        most recent graph node ID
     * @param destinationNodeId    destination node ID
     * @param vesselName           human-readable vessel name
     * @param timestamp            snapshot wall-clock time
     */
    public record KinematicState(
            GeoCoordinate position,
            double bearingDeg,
            double effectiveSpeedKnots,
            double baseSpeedKnots,
            double weatherModifier,
            String weatherCondition,
            double congestionSlowdown,
            int currentLegIdx,
            double legFraction,
            double distanceTravelledNM,
            double distanceRemainingNM,
            double etaSeconds,
            boolean arrived,
            String currentNodeId,
            String destinationNodeId,
            String vesselName,
            Instant timestamp
    ) {
        public static KinematicState atNode(VesselNode node, VesselNode dest,
                                            String name, double baseSpeed) {
            return new KinematicState(
                    node.coord(), 0, baseSpeed, baseSpeed, 1.0,
                    "Clear", 0.0,
                    0, 0, 0, 0, 0,
                    false, node.id(), dest.id(), name, Instant.now());
        }
    }

    private final AtomicReference<KinematicState> kinematicRef;

    // ── Weather Condition Labels ──────────────────────────────────────

    private static final String[] WEATHER_CONDITIONS = {
            "Clear Skies", "Light Crosswind", "Moderate Swell",
            "Following Current", "Headwind Gusts", "Choppy Seas",
            "Calm Waters", "Strong Tailwind", "Adverse Current"
    };

    // ── Constructor ──────────────────────────────────────────────────

    public Vessel(String id, String name, double draftMetres, double speedKnots,
                  VesselNode currentNode, VesselNode destination) {
        this(id, name, draftMetres, speedKnots, VesselClass.ULCV, currentNode, destination);
    }

    public Vessel(String id, String name, double draftMetres, double speedKnots,
                  VesselClass vesselClass, VesselNode currentNode, VesselNode destination) {
        this.id = Objects.requireNonNull(id, "id");
        this.name = Objects.requireNonNull(name, "name");
        if (draftMetres <= 0) throw new IllegalArgumentException("Draft must be positive");
        if (speedKnots <= 0) throw new IllegalArgumentException("Speed must be positive");
        this.draftMetres = draftMetres;
        this.baseSpeedKnots = speedKnots;
        this.vesselClass = Objects.requireNonNull(vesselClass, "vesselClass");
        this.weatherModifier = 1.0;
        this.congestionSlowdown = 0.0;
        this.weatherCondition = "Clear Skies";
        this.weatherRecalcCountdown = ThreadLocalRandom.current().nextInt(3, 8);
        this.currentNode = Objects.requireNonNull(currentNode, "currentNode");
        this.destination = Objects.requireNonNull(destination, "destination");
        this.currentRoute = new AtomicReference<>(null);
        this.lastRouteComputedAt = Instant.EPOCH;
        this.kinematicRef = new AtomicReference<>(
                KinematicState.atNode(currentNode, destination, name, speedKnots));
    }

    // ── Dynamic Speed Calculation ─────────────────────────────────────

    /**
     * Computes the effective speed after weather and congestion modifiers.
     * <p>
     * Formula: {@code effectiveSpeed = baseSpeed × weatherModifier × (1 − congestionSlowdown)}
     * <p>
     * Congestion slowdown ranges:
     * <ul>
     *   <li>CHOKE_POINT node → 60% slowdown (speed × 0.40)</li>
     *   <li>PORT node → 45% slowdown (speed × 0.55)</li>
     *   <li>COASTAL node → 15% slowdown</li>
     *   <li>DEEP_SEA → no slowdown</li>
     * </ul>
     */
    public double effectiveSpeedKnots() {
        return baseSpeedKnots * weatherModifier * (1.0 - congestionSlowdown);
    }

    /**
     * Recalculates the weather modifier — called every few ticks to
     * simulate fluctuating ocean conditions.
     * Produces a Gaussian-distributed modifier centered at 1.0 with σ=0.05,
     * clamped to [0.85, 1.15].
     */
    private void recalcWeather() {
        ThreadLocalRandom rng = ThreadLocalRandom.current();
        double raw = 1.0 + rng.nextGaussian() * 0.05;
        this.weatherModifier = Math.clamp(raw, 0.85, 1.15);
        this.weatherCondition = WEATHER_CONDITIONS[rng.nextInt(WEATHER_CONDITIONS.length)];
        this.weatherRecalcCountdown = rng.nextInt(5, 12); // next recalc in 5-12 ticks
    }

    /**
     * Updates congestion slowdown based on the node type the vessel
     * is currently traversing toward.
     */
    private void updateCongestion(VesselNode nextNode) {
        if (nextNode == null) {
            this.congestionSlowdown = 0.0;
            return;
        }
        this.congestionSlowdown = switch (nextNode.type()) {
            case CHOKE_POINT -> 0.60;  // dramatic slowdown
            case PORT        -> 0.45;
            case ANCHORAGE   -> 0.35;
            case COASTAL     -> 0.15;
            case DEEP_SEA    -> 0.0;
        };
        // Stack with node's own disruption congestion factor
        if (nextNode.congestionFactor() > 1.0) {
            double disruptionPenalty = Math.min(0.3, (nextNode.congestionFactor() - 1.0) * 0.1);
            this.congestionSlowdown = Math.min(0.95, this.congestionSlowdown + disruptionPenalty);
        }
    }

    // ── Route management ─────────────────────────────────────────────

    public RouteResult updateRoute(RouteResult newRoute) {
        this.lastRouteComputedAt = Instant.now();
        RouteResult prev = currentRoute.getAndSet(newRoute);

        if (newRoute != null && newRoute.feasible() && !newRoute.path().isEmpty()) {
            VesselNode start = newRoute.path().getFirst();
            double totalDist = computeRawPathDistance(newRoute.path(), 0, 0.0);
            double bearing = 0;
            if (newRoute.path().size() > 1) {
                bearing = start.coord().bearingTo(newRoute.path().get(1).coord());
                updateCongestion(newRoute.path().get(1));
            }
            double effSpeed = effectiveSpeedKnots();
            kinematicRef.set(new KinematicState(
                    start.coord(), bearing, effSpeed, baseSpeedKnots,
                    weatherModifier, weatherCondition, congestionSlowdown,
                    0, 0.0, 0.0, totalDist,
                    effSpeed > 0 ? (totalDist / effSpeed) * 3600 : Double.MAX_VALUE,
                    false, start.id(), destination.id(), name, Instant.now()));
        }
        return prev;
    }

    public RouteResult currentRoute() {
        return currentRoute.get();
    }

    // ── Kinematic Tick (with dynamic speed) ───────────────────────────

    /**
     * Advances this vessel along its route by a given time delta,
     * applying weather modifiers and congestion slowdown.
     */
    public KinematicState advanceTick(double deltaSeconds) {
        RouteResult route = currentRoute.get();
        KinematicState prev = kinematicRef.get();

        if (route == null || !route.feasible() || prev.arrived()) {
            return prev;
        }

        // ── Weather recalculation ────────────────────────────────
        weatherRecalcCountdown--;
        if (weatherRecalcCountdown <= 0) {
            recalcWeather();
        }

        List<VesselNode> path = route.path();
        if (path.size() < 2) {
            KinematicState arrived = new KinematicState(
                    prev.position(), 0, 0, baseSpeedKnots,
                    weatherModifier, weatherCondition, 0,
                    0, 1.0, prev.distanceTravelledNM(), 0, 0,
                    true, currentNode.id(), destination.id(), name, Instant.now());
            kinematicRef.set(arrived);
            return arrived;
        }

        int legIdx = prev.currentLegIdx();
        double legFrac = prev.legFraction();

        // ── Update congestion based on current leg target ────────
        if (legIdx < path.size() - 1) {
            updateCongestion(path.get(legIdx + 1));
        }

        // ── Distance budget with dynamic speed ───────────────────
        double effSpeed = effectiveSpeedKnots();
        double distBudgetNM = effSpeed * (deltaSeconds / 3600.0);
        double totalTravelled = prev.distanceTravelledNM();

        // ── Walk forward through legs ────────────────────────────
        while (distBudgetNM > 1e-12 && legIdx < path.size() - 1) {
            VesselNode legStart = path.get(legIdx);
            VesselNode legEnd   = path.get(legIdx + 1);
            double legDistNM    = legStart.coord().distanceNM(legEnd.coord());

            if (legDistNM < 1e-12) {
                legIdx++;
                legFrac = 0.0;
                continue;
            }

            double remainingOnLeg = legDistNM * (1.0 - legFrac);

            if (distBudgetNM < remainingOnLeg) {
                double advanceFrac = distBudgetNM / legDistNM;
                legFrac += advanceFrac;
                totalTravelled += distBudgetNM;
                distBudgetNM = 0;
            } else {
                distBudgetNM -= remainingOnLeg;
                totalTravelled += remainingOnLeg;
                this.currentNode = legEnd;

                legIdx++;
                legFrac = 0.0;

                // Update congestion for the NEW leg target
                if (legIdx < path.size() - 1) {
                    updateCongestion(path.get(legIdx + 1));
                    effSpeed = effectiveSpeedKnots();
                    // Recalculate budget with new speed
                    distBudgetNM = effSpeed * (distBudgetNM / effSpeed);
                }
            }
        }

        // ── Compute interpolated position ────────────────────────
        boolean arrived = (legIdx >= path.size() - 1);
        GeoCoordinate position;
        double bearing;

        if (arrived) {
            VesselNode finalNode = path.getLast();
            position = finalNode.coord();
            bearing = prev.bearingDeg();
            this.currentNode = finalNode;
            legFrac = 1.0;
            legIdx = path.size() - 2;
        } else {
            VesselNode legStart = path.get(legIdx);
            VesselNode legEnd   = path.get(legIdx + 1);
            position = legStart.coord().interpolateTo(legEnd.coord(), legFrac);
            bearing  = position.bearingTo(legEnd.coord());
        }

        // ── Remaining distance ───────────────────────────────────
        double distRemaining = 0;
        if (!arrived) {
            VesselNode legStart = path.get(legIdx);
            VesselNode legEnd   = path.get(legIdx + 1);
            double currentLegDist = legStart.coord().distanceNM(legEnd.coord());
            distRemaining = currentLegDist * (1.0 - legFrac);
            for (int i = legIdx + 1; i < path.size() - 1; i++) {
                distRemaining += path.get(i).coord().distanceNM(path.get(i + 1).coord());
            }
        }

        effSpeed = effectiveSpeedKnots();
        double etaSec = (effSpeed > 0 && !arrived)
                ? (distRemaining / effSpeed) * 3600.0
                : 0;

        KinematicState newState = new KinematicState(
                position, bearing, effSpeed, baseSpeedKnots,
                weatherModifier, weatherCondition, congestionSlowdown,
                legIdx, legFrac, totalTravelled, distRemaining, etaSec,
                arrived, currentNode.id(), destination.id(), name, Instant.now());

        kinematicRef.set(newState);
        return newState;
    }

    // ── SSE Read Access (lock-free) ──────────────────────────────────

    public KinematicState kinematicState() {
        return kinematicRef.get();
    }

    // ── Discrete position ────────────────────────────────────────────

    public void advanceTo(VesselNode node) {
        this.currentNode = Objects.requireNonNull(node);
    }

    public void setDestination(VesselNode dest) {
        this.destination = Objects.requireNonNull(dest);
    }

    // ── Draft constraint ─────────────────────────────────────────────

    public boolean canTraverse(VesselEdge edge) {
        return draftMetres <= edge.maxDraftMetres();
    }

    // ── Accessors ────────────────────────────────────────────────────

    public String id()                  { return id; }
    public String name()                { return name; }
    public double draftMetres()         { return draftMetres; }
    public double speedKnots()          { return baseSpeedKnots; }
    public VesselNode currentNode()     { return currentNode; }
    public VesselNode destination()     { return destination; }
    public Instant lastRouteComputedAt(){ return lastRouteComputedAt; }
    public double weatherModifier()     { return weatherModifier; }
    public double congestionSlowdown()  { return congestionSlowdown; }
    public String weatherCondition()    { return weatherCondition; }
    public VesselClass vesselClass()     { return vesselClass; }

    public double etaHours(double distanceNM) {
        double eff = effectiveSpeedKnots();
        return eff > 0 ? distanceNM / eff : Double.MAX_VALUE;
    }

    // ── Internal helpers ─────────────────────────────────────────────

    private static double computeRawPathDistance(List<VesselNode> path,
                                                  int fromLeg,
                                                  double legFraction) {
        if (path.size() < 2) return 0;
        double total = 0;
        for (int i = fromLeg; i < path.size() - 1; i++) {
            double legDist = path.get(i).coord().distanceNM(path.get(i + 1).coord());
            if (i == fromLeg) {
                total += legDist * (1.0 - legFraction);
            } else {
                total += legDist;
            }
        }
        return total;
    }

    // ── Identity ─────────────────────────────────────────────────────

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
        KinematicState ks = kinematicRef.get();
        return "Vessel[" + id + " \"" + name + "\" "
             + ks.position() + " spd=" + String.format("%.1fkn", ks.effectiveSpeedKnots())
             + " hdg=" + String.format("%.0f\u00b0", ks.bearingDeg())
             + " " + ks.weatherCondition()
             + " \u2192 " + destination.id() + "]";
    }
}
