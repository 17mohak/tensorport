package com.example.demo.controller;

import com.example.demo.engine.chaos.ChaosEngine;
import com.example.demo.engine.model.Vessel;
import com.example.demo.engine.model.Vessel.KinematicState;
import com.example.demo.engine.model.VesselNode;
import com.example.demo.engine.routing.RoutingEngine;
import com.example.demo.engine.telemetry.GlobalTelemetry;
import com.example.demo.engine.telemetry.GlobalTelemetry.SystemStatus;
import com.example.demo.engine.telemetry.GlobalTelemetry.VesselTelemetry;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.time.Instant;
import java.util.*;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.stream.Collectors;

/**
 * SSE controller that streams {@link GlobalTelemetry} payloads to
 * connected WebGL frontends every second.
 * <p>
 * The payload is a strict-typed JSON object containing:
 * <ul>
 *   <li>{@code systemStatus} — threat level, active disruptions, fleet count</li>
 *   <li>{@code fleet} — per-vessel kinematic telemetry with lat/lng/bearing/speed</li>
 *   <li>{@code tick} — monotonic simulation tick counter</li>
 * </ul>
 */
@RestController
@RequestMapping("/api/vessels")
public class VesselStreamController {

    private static final Logger log = LoggerFactory.getLogger(VesselStreamController.class);

    private final RoutingEngine routingEngine;
    private final ChaosEngine chaosEngine;
    private final List<SseEmitter> emitters = new CopyOnWriteArrayList<>();

    public VesselStreamController(RoutingEngine routingEngine, ChaosEngine chaosEngine) {
        this.routingEngine = routingEngine;
        this.chaosEngine = chaosEngine;
    }

    /**
     * SSE endpoint — clients connect here for real-time telemetry.
     * Each connected client receives a {@link GlobalTelemetry} JSON
     * object every second.
     */
    @GetMapping("/stream")
    public SseEmitter streamVessels() {
        SseEmitter emitter = new SseEmitter(Long.MAX_VALUE);
        emitters.add(emitter);

        emitter.onCompletion(() -> emitters.remove(emitter));
        emitter.onTimeout(() -> emitters.remove(emitter));
        emitter.onError(e -> emitters.remove(emitter));

        // Send an initial snapshot immediately on connect
        try {
            emitter.send(SseEmitter.event()
                    .name("telemetry")
                    .data(buildTelemetry()));
        } catch (Exception e) {
            emitters.remove(emitter);
        }

        return emitter;
    }

    /**
     * Broadcasts the unified telemetry payload to all connected clients.
     * Runs on the Spring scheduler thread — never blocks the simulation.
     */
    @Scheduled(fixedRate = 1000)
    public void broadcastTelemetry() {
        if (emitters.isEmpty()) return;

        GlobalTelemetry telemetry = buildTelemetry();

        List<SseEmitter> dead = new ArrayList<>();
        for (SseEmitter emitter : emitters) {
            try {
                emitter.send(SseEmitter.event()
                        .name("telemetry")
                        .data(telemetry));
            } catch (Exception e) {
                dead.add(emitter);
            }
        }
        if (!dead.isEmpty()) {
            emitters.removeAll(dead);
        }
    }

    /**
     * Builds the complete telemetry payload from engine state.
     * All reads are from atomic snapshots — fully thread-safe.
     */
    private GlobalTelemetry buildTelemetry() {
        Collection<Vessel> vessels = routingEngine.allVessels();

        // ── Build fleet map ──────────────────────────────────────
        Map<String, VesselTelemetry> fleet = new LinkedHashMap<>();
        int arrivedCount = 0;

        for (Vessel v : vessels) {
            KinematicState ks = v.kinematicState();

            // Extract route path node IDs
            List<String> routePathIds = List.of();
            if (v.currentRoute() != null && v.currentRoute().feasible()) {
                routePathIds = v.currentRoute().path().stream()
                        .map(VesselNode::id)
                        .toList();
            }

            fleet.put(v.id(), VesselTelemetry.from(v.id(), ks, routePathIds, v.vesselClass()));

            if (ks.arrived()) arrivedCount++;
        }

        // ── Build system status ──────────────────────────────────
        ChaosEngine.ThreatLevel threat = chaosEngine.currentThreatLevel();

        SystemStatus status = new SystemStatus(
                threat.name(),
                threat.label(),
                chaosEngine.activeDisruptionLabels(),
                chaosEngine.activeDisruptionCount(),
                vessels.size(),
                arrivedCount,
                routingEngine.totalRoutesComputed(),
                routingEngine.avgComputeTimeMs()
        );

        return new GlobalTelemetry(
                status,
                fleet,
                routingEngine.tickCount(),
                Instant.now()
        );
    }
}
