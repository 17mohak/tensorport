package com.example.demo.controller;

import com.example.demo.engine.disruption.DisruptionEngine;
import com.example.demo.engine.graph.MaritimeGraph;
import com.example.demo.engine.model.Disruption;
import com.example.demo.engine.model.GeoCoordinate;
import com.example.demo.engine.model.VesselEdge;
import com.example.demo.engine.model.VesselNode;
import com.example.demo.engine.routing.RoutingEngine;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.concurrent.CompletableFuture;

/**
 * Generalized disruption REST API.
 * Accepts parameterized payloads — no hardcoded locations.
 */
@RestController
@RequestMapping("/api/disruptions")
public class DisruptionController {

    private static final Logger log = LoggerFactory.getLogger(DisruptionController.class);

    private final RoutingEngine routingEngine;
    private final MaritimeGraph graph;
    private final DisruptionEngine disruptionEngine;

    public DisruptionController(RoutingEngine routingEngine,
                                MaritimeGraph graph,
                                DisruptionEngine disruptionEngine) {
        this.routingEngine = routingEngine;
        this.graph = graph;
        this.disruptionEngine = disruptionEngine;
    }

    // ── POST /api/disruptions/blockade ────────────────────────────────

    public record BlockadePayload(String targetId, String type) {}

    @PostMapping("/blockade")
    public CompletableFuture<ResponseEntity<Map<String, Object>>> blockade(
            @RequestBody BlockadePayload payload) {

        String targetId = payload.targetId();
        String targetType = payload.type() != null ? payload.type().toUpperCase() : "NODE_OR_EDGE";

        List<String> affectedNodes = new ArrayList<>();
        List<String> affectedEdges = new ArrayList<>();

        // Dynamically resolve the target in the graph
        if (targetType.equals("EDGE") || targetType.equals("NODE_OR_EDGE")) {
            VesselEdge edge = graph.edge(targetId);
            if (edge != null) {
                affectedEdges.add(targetId);
                // Also block the reverse edge if it exists
                String reverseId = targetId.endsWith("-fwd")
                        ? targetId.replace("-fwd", "-rev")
                        : targetId.endsWith("-rev")
                        ? targetId.replace("-rev", "-fwd")
                        : null;
                if (reverseId != null && graph.edge(reverseId) != null) {
                    affectedEdges.add(reverseId);
                }
            }
        }

        if (targetType.equals("NODE") || targetType.equals("NODE_OR_EDGE")) {
            VesselNode node = graph.node(targetId);
            if (node != null) {
                affectedNodes.add(targetId);
                // Block all edges connected to this node
                for (VesselEdge e : node.outEdges()) {
                    affectedEdges.add(e.id());
                }
                // Find inbound edges too
                for (VesselEdge e : graph.allEdges()) {
                    if (e.target().id().equals(targetId)) {
                        affectedEdges.add(e.id());
                    }
                }
            }
        }

        if (affectedNodes.isEmpty() && affectedEdges.isEmpty()) {
            return CompletableFuture.completedFuture(
                    ResponseEntity.badRequest().body(Map.of(
                            "status", "error",
                            "message", "Target '" + targetId + "' not found in graph as " + targetType)));
        }

        Disruption disruption = new Disruption(
                UUID.randomUUID().toString(),
                Disruption.DisruptionType.CUSTOM,
                "Blockade on " + targetId,
                1.0,
                affectedNodes,
                affectedEdges,
                true,  // blocks traversal — sets weight to Infinity
                5.0,
                Instant.now(),
                Instant.now().plus(10, ChronoUnit.MINUTES)
        );

        log.warn("[API] Blockade: target={} type={} nodes={} edges={}",
                targetId, targetType, affectedNodes.size(), affectedEdges.size());

        return routingEngine.applyDisruptionAndReroute(disruption)
                .thenApply(result -> ResponseEntity.ok(Map.of(
                        "status", "success",
                        "disruptionId", disruption.id(),
                        "targetId", targetId,
                        "blockedNodes", affectedNodes,
                        "blockedEdges", affectedEdges,
                        "rerouted", result.succeeded() + result.failed(),
                        "rerouteTimeMs", result.totalElapsedMs()
                )));
    }

    // ── POST /api/disruptions/spatial ─────────────────────────────────

    public record SpatialPayload(double lat, double lon, double radiusKm,
                                  double severityMultiplier) {}

    @PostMapping("/spatial")
    public CompletableFuture<ResponseEntity<Map<String, Object>>> spatial(
            @RequestBody SpatialPayload payload) {

        double lat = payload.lat();
        double lon = payload.lon();
        double radiusKm = payload.radiusKm();
        double severity = Math.clamp(payload.severityMultiplier(), 1.0, 20.0);

        GeoCoordinate epicenter = new GeoCoordinate(lat, lon);
        double radiusNM = radiusKm * 0.539957; // km to NM

        // Haversine spatial query: find all edges within radius
        List<String> affectedEdges = new ArrayList<>();
        List<String> affectedNodes = new ArrayList<>();

        for (VesselEdge edge : graph.allEdges()) {
            // Check midpoint of edge
            GeoCoordinate src = edge.source().coord();
            GeoCoordinate tgt = edge.target().coord();
            GeoCoordinate midpoint = new GeoCoordinate(
                    (src.latitude() + tgt.latitude()) / 2.0,
                    (src.longitude() + tgt.longitude()) / 2.0
            );

            double distSrc = epicenter.distanceNM(src);
            double distTgt = epicenter.distanceNM(tgt);
            double distMid = epicenter.distanceNM(midpoint);
            double minDist = Math.min(distSrc, Math.min(distTgt, distMid));

            if (minDist <= radiusNM) {
                affectedEdges.add(edge.id());
            }
        }

        for (VesselNode node : graph.allNodes()) {
            if (epicenter.distanceNM(node.coord()) <= radiusNM) {
                affectedNodes.add(node.id());
            }
        }

        if (affectedEdges.isEmpty() && affectedNodes.isEmpty()) {
            return CompletableFuture.completedFuture(
                    ResponseEntity.ok(Map.of(
                            "status", "no_targets",
                            "message", String.format(
                                    "No graph elements within %.0fkm of (%.4f, %.4f)",
                                    radiusKm, lat, lon),
                            "affectedEdges", 0,
                            "affectedNodes", 0)));
        }

        boolean isBlocking = severity >= 5.0;

        Disruption disruption = new Disruption(
                UUID.randomUUID().toString(),
                Disruption.DisruptionType.ENVIRONMENTAL_RESTRICTION,
                String.format("Spatial event at (%.2f, %.2f) r=%.0fkm", lat, lon, radiusKm),
                Math.clamp(severity / 20.0, 0.0, 1.0),
                affectedNodes,
                affectedEdges,
                isBlocking,
                severity,
                Instant.now(),
                Instant.now().plus(5, ChronoUnit.MINUTES)
        );

        log.warn("[API] Spatial disruption: ({}, {}) r={}km severity={} nodes={} edges={}",
                lat, lon, radiusKm, severity, affectedNodes.size(), affectedEdges.size());

        return routingEngine.applyDisruptionAndReroute(disruption)
                .thenApply(result -> ResponseEntity.ok(Map.of(
                        "status", "success",
                        "disruptionId", disruption.id(),
                        "epicenter", Map.of("lat", lat, "lon", lon),
                        "radiusKm", radiusKm,
                        "severityMultiplier", severity,
                        "blocking", isBlocking,
                        "affectedNodes", affectedNodes,
                        "affectedEdges", affectedEdges,
                        "rerouted", result.succeeded() + result.failed(),
                        "rerouteTimeMs", result.totalElapsedMs()
                )));
    }

    // ── GET /api/disruptions/active ───────────────────────────────────

    @GetMapping("/active")
    public Map<String, Object> activeDisruptions() {
        return Map.of(
                "count", disruptionEngine.activeCount(),
                "disruptions", disruptionEngine.activeDisruptions().stream()
                        .map(d -> Map.of(
                                "id", d.id(),
                                "type", d.type().name(),
                                "description", d.description(),
                                "severity", d.severity(),
                                "blocks", d.blocksTraversal(),
                                "nodeCount", d.affectedNodeIds().size(),
                                "edgeCount", d.affectedEdgeIds().size(),
                                "startTime", d.startTime().toString(),
                                "endTime", d.endTime() != null ? d.endTime().toString() : "indefinite"
                        ))
                        .toList()
        );
    }

    // ── DELETE /api/disruptions/{id} ──────────────────────────────────

    @DeleteMapping("/{id}")
    public CompletableFuture<ResponseEntity<Map<String, Object>>> revokeDisruption(
            @PathVariable String id) {
        Disruption revoked = disruptionEngine.revoke(id);
        if (revoked == null) {
            return CompletableFuture.completedFuture(
                    ResponseEntity.notFound().build());
        }
        return routingEngine.rerouteAll()
                .thenApply(result -> ResponseEntity.ok(Map.of(
                        "status", "revoked",
                        "disruptionId", id,
                        "rerouted", result.succeeded() + result.failed()
                )));
    }

    // ── GET /api/disruptions/graph-targets ────────────────────────────

    @GetMapping("/graph-targets")
    public Map<String, Object> graphTargets() {
        List<Map<String, Object>> nodes = graph.allNodes().stream()
                .map(n -> Map.<String, Object>of(
                        "id", n.id(),
                        "name", n.name(),
                        "type", n.type().name(),
                        "lat", n.coord().latitude(),
                        "lon", n.coord().longitude(),
                        "blocked", n.isBlocked()
                ))
                .toList();

        List<Map<String, Object>> edges = graph.allEdges().stream()
                .map(e -> Map.<String, Object>of(
                        "id", e.id(),
                        "from", e.source().id(),
                        "to", e.target().id(),
                        "blocked", e.isBlocked()
                ))
                .toList();

        return Map.of("nodes", nodes, "edges", edges);
    }
}
