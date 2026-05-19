package com.example.demo.controller;

import com.example.demo.engine.model.Vessel;
import com.example.demo.engine.model.VesselNode;
import com.example.demo.engine.routing.RoutingEngine;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/vessels")
public class VesselStreamController {

    private final RoutingEngine routingEngine;
    private final ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor();

    public VesselStreamController(RoutingEngine routingEngine) {
        this.routingEngine = routingEngine;
    }

    @GetMapping("/stream")
    public SseEmitter streamVessels() {
        SseEmitter emitter = new SseEmitter(Long.MAX_VALUE);
        
        executor.execute(() -> {
            try {
                while (true) {
                    Collection<Vessel> vessels = routingEngine.allVessels();
                    List<Map<String, Object>> vesselData = vessels.stream().map(v -> {
                        List<String> pathNodes = List.of();
                        if (v.currentRoute() != null && v.currentRoute().path() != null) {
                            pathNodes = v.currentRoute().path().stream()
                                    .map(VesselNode::id)
                                    .collect(Collectors.toList());
                        }
                        
                        return Map.of(
                                "id", v.id(),
                                "name", v.name(),
                                "lat", v.currentNode().coord().latitude(),
                                "lon", v.currentNode().coord().longitude(),
                                "path", pathNodes
                        );
                    }).collect(Collectors.toList());

                    emitter.send(SseEmitter.event().data(vesselData));
                    Thread.sleep(1000); // 1 update per second
                }
            } catch (IOException | InterruptedException e) {
                emitter.completeWithError(e);
            }
        });

        return emitter;
    }
}
