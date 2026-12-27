package com.example.demo.engine.chaos;

import com.example.demo.engine.disruption.DisruptionEngine;
import com.example.demo.engine.graph.MaritimeGraph;
import com.example.demo.engine.model.Disruption;
import com.example.demo.engine.model.Disruption.DisruptionType;
import com.example.demo.engine.routing.RoutingEngine;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.concurrent.ThreadLocalRandom;
import java.util.concurrent.atomic.AtomicReference;

/**
 * The Global Disruption Spawner — a scheduled "Chaos Engine" that
 * periodically generates random maritime events to keep the simulation
 * dynamic and force real-time fleet rerouting.
 * <p>
 * Every 30-60 seconds (randomised), there is a configurable chance
 * of spawning a major disruption event. When triggered, the engine:
 * <ol>
 *   <li>Selects a random scenario from the event catalogue</li>
 *   <li>Registers the disruption via {@link DisruptionEngine}</li>
 *   <li>Triggers targeted A* rerouting via {@link RoutingEngine}</li>
 *   <li>Publishes the event to a thread-safe observable for SSE</li>
 * </ol>
 */
@Component
public final class ChaosEngine {

    private static final Logger log = LoggerFactory.getLogger(ChaosEngine.class);

    /** Probability of spawning an event on each evaluation cycle [0.0, 1.0]. */
    private static final double EVENT_SPAWN_PROBABILITY = 0.40;

    /** Maximum concurrent active disruptions before throttling spawns. */
    private static final int MAX_ACTIVE_DISRUPTIONS = 5;

    private final MaritimeGraph graph;
    private final DisruptionEngine disruptionEngine;
    private final RoutingEngine routingEngine;

    /** Current global threat level — read by SSE telemetry. */
    private final AtomicReference<ThreatLevel> threatLevel;

    /** Tick counter for randomised spawn timing. */
    private volatile int ticksUntilNextEval;

    public ChaosEngine(MaritimeGraph graph,
                       DisruptionEngine disruptionEngine,
                       RoutingEngine routingEngine) {
        this.graph = Objects.requireNonNull(graph);
        this.disruptionEngine = Objects.requireNonNull(disruptionEngine);
        this.routingEngine = Objects.requireNonNull(routingEngine);
        this.threatLevel = new AtomicReference<>(ThreatLevel.DEFCON_5);
        this.ticksUntilNextEval = ThreadLocalRandom.current().nextInt(30, 61);
    }

    // ── Threat Levels ────────────────────────────────────────────────

    public enum ThreatLevel {
        DEFCON_5("All Clear"),
        DEFCON_4("Guarded"),
        DEFCON_3("Elevated"),
        DEFCON_2("High Alert"),
        DEFCON_1("Critical");

        private final String label;
        ThreatLevel(String label) { this.label = label; }
        public String label() { return label; }

        @Override
        public String toString() {
            return name().replace('_', ' ') + " — " + label;
        }
    }

    // ── Event Catalogue ──────────────────────────────────────────────

    /**
     * Predefined disruption scenarios with real-world maritime context.
     * Each scenario defines the disruption type, affected graph elements,
     * duration, and severity.
     */
    private record Scenario(
            String name,
            DisruptionType type,
            List<String> nodeIds,
            List<String> edgeIds,
            boolean blocks,
            double severity,
            double congestionMultiplier,
            int durationMinutes
    ) {}

    private static final List<Scenario> EVENT_CATALOGUE = List.of(
        new Scenario(
            "Category 5 Typhoon in South China Sea",
            DisruptionType.TYPHOON,
            List.of("SCS", "HKG"),
            List.of("HKG-SCS-fwd", "HKG-SCS-rev", "SCS-SG-fwd", "SCS-SG-rev"),
            true, 0.95, 5.0, 3
        ),
        new Scenario(
            "Suez Canal Grounding — Complete Blockage",
            DisruptionType.CANAL_CLOSURE,
            List.of(),
            List.of("SUZ-fwd", "SUZ-rev"),
            true, 1.0, 5.0, 5
        ),
        new Scenario(
            "Piracy Threat near Horn of Africa",
            DisruptionType.PIRACY_ZONE,
            List.of("GOA", "BAB"),
            List.of("GOA-BAB-fwd", "GOA-BAB-rev", "ARB-GOA-fwd", "ARB-GOA-rev"),
            false, 0.7, 3.5, 4
        ),
        new Scenario(
            "Panama Canal Drought Restrictions",
            DisruptionType.CANAL_CLOSURE,
            List.of(),
            List.of("PAN-EPC-fwd", "PAN-EPC-rev"),
            true, 0.8, 4.0, 6
        ),
        new Scenario(
            "Malacca Strait Military Exercise",
            DisruptionType.MILITARY_EXERCISE,
            List.of("MAL"),
            List.of("SG-MAL-fwd", "SG-MAL-rev", "MAL-BOB-fwd", "MAL-BOB-rev"),
            true, 0.6, 3.0, 2
        ),
        new Scenario(
            "North Atlantic Winter Storm",
            DisruptionType.HURRICANE,
            List.of("NAT"),
            List.of("NAT-NY-fwd", "NAT-NY-rev", "NAT-DOV-fwd", "NAT-DOV-rev"),
            false, 0.8, 4.0, 3
        ),
        new Scenario(
            "Port of Rotterdam Dock Workers Strike",
            DisruptionType.PORT_STRIKE,
            List.of("RT"),
            List.of("DOV-RT-fwd", "DOV-RT-rev"),
            true, 0.7, 3.0, 4
        ),
        new Scenario(
            "Strait of Hormuz Tensions",
            DisruptionType.MILITARY_EXERCISE,
            List.of("HRM"),
            List.of("ARB-HRM-fwd", "ARB-HRM-rev", "HRM-PGF-fwd", "HRM-PGF-rev"),
            true, 0.9, 4.5, 3
        ),
        new Scenario(
            "Indian Ocean Cyclone Warning",
            DisruptionType.HURRICANE,
            List.of("IND"),
            List.of("CMB-IND-fwd", "CMB-IND-rev", "ARB-IND-fwd", "ARB-IND-rev"),
            false, 0.75, 3.5, 2
        ),
        new Scenario(
            "Cape of Good Hope Rogue Waves",
            DisruptionType.ENVIRONMENTAL_RESTRICTION,
            List.of("CPT"),
            List.of("IND-CPT-fwd", "IND-CPT-rev", "CPT-SAT-fwd", "CPT-SAT-rev"),
            false, 0.6, 2.5, 2
        )
    );

    // ── Scheduled Evaluation Loop ────────────────────────────────────

    /**
     * Evaluates every second whether to spawn a global event.
     * The actual spawn check only fires every 30-60 seconds (randomised
     * countdown), and even then has a probabilistic gate.
     */
    @Scheduled(fixedRate = 1000)
    public void evaluateChaos() {
        ticksUntilNextEval--;
        if (ticksUntilNextEval > 0) return;

        // Reset countdown: 30-60 seconds until next evaluation
        ticksUntilNextEval = ThreadLocalRandom.current().nextInt(30, 61);

        // Expire stale disruptions first
        int expired = disruptionEngine.expireStale(Instant.now());
        if (expired > 0) {
            log.info("[CHAOS] Expired {} disruptions", expired);
            routingEngine.rerouteAll();
        }

        // Throttle: don't spawn if we already have too many active
        if (disruptionEngine.activeCount() >= MAX_ACTIVE_DISRUPTIONS) {
            log.debug("[CHAOS] Throttled: {} active disruptions", disruptionEngine.activeCount());
            updateThreatLevel();
            return;
        }

        // Probabilistic spawn gate
        if (ThreadLocalRandom.current().nextDouble() > EVENT_SPAWN_PROBABILITY) {
            log.debug("[CHAOS] No event this cycle (RNG miss)");
            updateThreatLevel();
            return;
        }

        // ── Select and spawn a random scenario ──────────────────
        Scenario scenario = selectScenario();
        if (scenario == null) {
            updateThreatLevel();
            return;
        }

        Instant now = Instant.now();
        Disruption disruption = new Disruption(
                UUID.randomUUID().toString(),
                scenario.type(),
                scenario.name(),
                scenario.severity(),
                scenario.nodeIds(),
                scenario.edgeIds(),
                scenario.blocks(),
                scenario.congestionMultiplier(),
                now,
                now.plus(scenario.durationMinutes(), ChronoUnit.MINUTES)
        );

        log.warn("[CHAOS] ⚠ SPAWNING EVENT: {} (severity={}, blocks={}, duration={}min)",
                scenario.name(), scenario.severity(), scenario.blocks(),
                scenario.durationMinutes());

        // Register and trigger reactive A* rerouting for affected vessels
        routingEngine.applyDisruptionAndReroute(disruption)
                .thenAccept(result -> {
                    log.info("[CHAOS] Rerouted {} vessels ({} ok, {} failed) in {}ms",
                            result.succeeded() + result.failed(),
                            result.succeeded(), result.failed(),
                            result.totalElapsedMs());
                });

        updateThreatLevel();
    }

    /**
     * Selects a scenario that doesn't overlap with currently active disruptions.
     */
    private Scenario selectScenario() {
        List<Scenario> available = EVENT_CATALOGUE.stream()
                .filter(s -> {
                    // Skip if any of this scenario's edges/nodes are already disrupted
                    for (String eid : s.edgeIds()) {
                        if (!disruptionEngine.forEdge(eid).isEmpty()) return false;
                    }
                    for (String nid : s.nodeIds()) {
                        if (!disruptionEngine.forNode(nid).isEmpty()) return false;
                    }
                    return true;
                })
                .toList();

        if (available.isEmpty()) return null;
        return available.get(ThreadLocalRandom.current().nextInt(available.size()));
    }

    // ── Threat Level Computation ──────────────────────────────────────

    private void updateThreatLevel() {
        int active = disruptionEngine.activeCount();
        boolean hasBlocking = disruptionEngine.activeDisruptions().stream()
                .anyMatch(Disruption::blocksTraversal);

        ThreatLevel level;
        if (active == 0) {
            level = ThreatLevel.DEFCON_5;
        } else if (active == 1 && !hasBlocking) {
            level = ThreatLevel.DEFCON_4;
        } else if (active <= 2) {
            level = ThreatLevel.DEFCON_3;
        } else if (active <= 4) {
            level = ThreatLevel.DEFCON_2;
        } else {
            level = ThreatLevel.DEFCON_1;
        }
        threatLevel.set(level);
    }

    // ── Public Accessors (for SSE Telemetry) ─────────────────────────

    public ThreatLevel currentThreatLevel() {
        return threatLevel.get();
    }

    public List<String> activeDisruptionLabels() {
        return disruptionEngine.activeDisruptions().stream()
                .map(d -> d.type().name().replace('_', ' ') + " — " + d.description())
                .toList();
    }

    public int activeDisruptionCount() {
        return disruptionEngine.activeCount();
    }
}
