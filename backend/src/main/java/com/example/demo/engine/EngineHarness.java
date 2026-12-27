package com.example.demo.engine;

import com.example.demo.engine.disruption.DisruptionEngine;
import com.example.demo.engine.graph.MaritimeGraph;
import com.example.demo.engine.graph.MaritimeGraphBuilder;
import com.example.demo.engine.model.*;
import com.example.demo.engine.pathfinding.AStarPathfinder;
import com.example.demo.engine.routing.RoutingEngine;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CompletableFuture;

/**
 * Integration harness that exercises the full TensorPort routing engine.
 * <p>
 * Demonstrates:
 * <ol>
 *   <li>Graph construction with real-world coordinates</li>
 *   <li>Multi-vessel concurrent routing via virtual threads</li>
 *   <li>Dynamic disruption injection (Suez closure, hurricane)</li>
 *   <li>Automatic rerouting of affected vessels</li>
 *   <li>Performance diagnostics</li>
 * </ol>
 * <p>
 * Run with: {@code java --enable-preview -cp ... com.example.demo.engine.EngineHarness}
 * (on Java 21+ virtual threads are GA, no preview flag needed)
 */
public final class EngineHarness {

    public static void main(String[] args) throws Exception {
        System.out.println("═══════════════════════════════════════════════════");
        System.out.println("  TensorPort — Maritime Routing Engine Harness");
        System.out.println("═══════════════════════════════════════════════════\n");

        // ── 1. Build the global graph ───────────────────────────────
        MaritimeGraph graph = MaritimeGraphBuilder.buildGlobalGraph();
        System.out.println("[GRAPH] " + graph.diagnostics());

        DisruptionEngine disruptions = new DisruptionEngine(graph);
        AStarPathfinder pathfinder = new AStarPathfinder();    // optimal ε=1.0
        RoutingEngine engine = new RoutingEngine(graph, disruptions, pathfinder, 500);

        // ── 2. Register vessels ─────────────────────────────────────
        List<Vessel> testVessels = List.of(
            new Vessel("V001", "MV Ever Given",    16.0, 22.0,
                       graph.node("SH"), graph.node("RT")),
            new Vessel("V002", "MSC Oscar",        14.5, 21.0,
                       graph.node("BSN"), graph.node("NY")),
            new Vessel("V003", "CMA CGM Marco Polo", 15.2, 20.0,
                       graph.node("DXB"), graph.node("LA")),
            new Vessel("V004", "Maersk Eindhoven", 13.0, 23.0,
                       graph.node("TYO"), graph.node("HB")),
            new Vessel("V005", "OOCL Hong Kong",   14.0, 21.5,
                       graph.node("SG"), graph.node("NY"))
        );
        testVessels.forEach(engine::registerVessel);
        System.out.println("[VESSELS] " + engine.vesselCount() + " vessels registered\n");

        // ── 3. Compute initial routes (concurrent) ──────────────────
        System.out.println("── Phase 1: Initial Routing (no disruptions) ──────");
        var initialResult = engine.rerouteAll().join();
        System.out.println("[BULK] " + initialResult);
        initialResult.routes().forEach((vid, route) -> {
            Vessel v = engine.vessel(vid);
            System.out.printf("  %s (%s → %s): %s  path: %s%n",
                    vid, v.currentNode().id(), v.destination().id(),
                    route, route.pathString());
        });

        // ── 4. Inject Suez Canal closure ────────────────────────────
        System.out.println("\n── Phase 2: Suez Canal Closure ────────────────────");
        Instant now = Instant.now();
        Disruption suezClosure = Disruption.canalClosure(
                "Ever Given grounding — Suez blocked",
                List.of("SUZ-fwd", "SUZ-rev"),
                now,
                now.plus(7, ChronoUnit.DAYS));
        System.out.println("[DISRUPTION] Registering: " + suezClosure.description());

        var reroute1 = engine.applyDisruptionAndReroute(suezClosure).join();
        System.out.println("[REROUTE] " + reroute1);
        reroute1.routes().forEach((vid, route) -> {
            Vessel v = engine.vessel(vid);
            System.out.printf("  %s (%s → %s): %s  path: %s%n",
                    vid, v.currentNode().id(), v.destination().id(),
                    route, route.pathString());
        });

        // ── 5. Inject hurricane in Caribbean ────────────────────────
        System.out.println("\n── Phase 3: Hurricane in Caribbean ────────────────");
        Disruption hurricane = Disruption.hurricane(
                "Hurricane Maria — Caribbean impassable",
                0.9,
                List.of("CAR"),
                List.of(),
                now,
                now.plus(3, ChronoUnit.DAYS));
        System.out.println("[DISRUPTION] Registering: " + hurricane.description());

        var reroute2 = engine.applyDisruptionAndReroute(hurricane).join();
        System.out.println("[REROUTE] " + reroute2);
        reroute2.routes().forEach((vid, route) -> {
            Vessel v = engine.vessel(vid);
            System.out.printf("  %s (%s → %s): %s  path: %s%n",
                    vid, v.currentNode().id(), v.destination().id(),
                    route, route.pathString());
        });

        // ── 6. Stress test: 200 concurrent vessels ──────────────────
        System.out.println("\n── Phase 4: Stress Test (200 concurrent vessels) ──");
        var allNodes = new ArrayList<>(graph.allNodes());
        for (int i = 100; i < 300; i++) {
            VesselNode from = allNodes.get(i % allNodes.size());
            VesselNode to   = allNodes.get((i * 7 + 3) % allNodes.size());
            if (from.equals(to)) to = allNodes.get((i + 1) % allNodes.size());
            engine.registerVessel(new Vessel(
                    "STRESS-" + i, "StressVessel-" + i, 12.0, 20.0, from, to));
        }
        long stressStart = System.nanoTime();
        var stressResult = engine.rerouteAll().join();
        long stressMs = (System.nanoTime() - stressStart) / 1_000_000;
        System.out.printf("[STRESS] %d vessels rerouted in %dms (%d ok, %d failed)%n",
                engine.vesselCount(), stressMs,
                stressResult.succeeded(), stressResult.failed());

        // ── 7. Kinematic Simulation (10 ticks) ──────────────────────
        System.out.println("\n── Phase 5: Kinematic Simulation (10 × 1s ticks) ──");
        // Remove stress vessels for cleaner output
        for (int i = 100; i < 300; i++) engine.removeVessel("STRESS-" + i);

        // Re-route the 5 named vessels with clean routes
        engine.rerouteAll().join();

        for (int tick = 1; tick <= 10; tick++) {
            engine.simulationTick();
            System.out.printf("  [Tick %2d]%n", tick);
            for (Vessel v : testVessels) {
                var ks = v.kinematicState();
                System.out.printf("    %s  pos=%s  hdg=%5.1f°  spd=%.1fkn(base=%.0f wx=%.2f cong=%.0f%%)  "
                                + "leg=%d(%.1f%%)  remain=%.1fNM  ETA=%.0fs  [%s]%n",
                        v.id(),
                        ks.position(),
                        ks.bearingDeg(),
                        ks.effectiveSpeedKnots(),
                        ks.baseSpeedKnots(),
                        ks.weatherModifier(),
                        ks.congestionSlowdown() * 100,
                        ks.currentLegIdx(),
                        ks.legFraction() * 100,
                        ks.distanceRemainingNM(),
                        ks.etaSeconds(),
                        ks.weatherCondition());
            }
        }

        // ── 8. SSE Snapshot Test ─────────────────────────────────────
        System.out.println("\n── Phase 6: SSE Snapshot ──────────────────────────");
        var snapshot = engine.snapshotAll();
        System.out.printf("[SNAPSHOT] %d vessels, tick=%d%n",
                snapshot.size(), engine.tickCount());
        snapshot.forEach((vid, ks) -> {
            System.out.printf("  %s → %s hdg=%.0f° spd=%.1fkn %.1fNM remain [%s]%n",
                    vid, ks.position(), ks.bearingDeg(),
                    ks.effectiveSpeedKnots(), ks.distanceRemainingNM(),
                    ks.weatherCondition());
        });

        // ── 9. Diagnostics ──────────────────────────────────────────
        System.out.println("\n── Engine Diagnostics ─────────────────────────────");
        System.out.println(engine.diagnostics());
        System.out.println("[DISRUPTIONS] Active: " + disruptions.activeCount());
        disruptions.activeDisruptions().forEach(d ->
                System.out.println("  - " + d.type() + ": " + d.description()));

        engine.close();
        System.out.println("\n✓ Engine shut down successfully.");
    }
}
