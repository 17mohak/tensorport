package com.example.demo.controller;

import com.example.demo.engine.model.Disruption;
import com.example.demo.engine.routing.RoutingEngine;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;

@RestController
@RequestMapping("/api/disruptions")
public class DisruptionController {

    private final RoutingEngine routingEngine;

    public DisruptionController(RoutingEngine routingEngine) {
        this.routingEngine = routingEngine;
    }

    @PostMapping
    public CompletableFuture<Map<String, Object>> applyDisruption(@RequestBody DisruptionPayload payload) {
        Disruption disruption = new Disruption(
                UUID.randomUUID().toString(),
                Disruption.DisruptionType.valueOf(payload.type().toUpperCase()),
                "API Disruption",
                payload.severity(),
                List.of(payload.nodeId()),
                List.of(), // edges
                payload.severity() >= 1.0,
                1.0 + (payload.severity() * 10.0),
                Instant.now(),
                Instant.now().plus(7, ChronoUnit.DAYS)
        );

        return routingEngine.applyDisruptionAndReroute(disruption)
                .thenApply(result -> Map.of(
                        "status", "success",
                        "disruptionId", disruption.id(),
                        "affectedVessels", result.routes().size()
                ));
    }

    public record DisruptionPayload(String nodeId, String type, double severity) {}
}
