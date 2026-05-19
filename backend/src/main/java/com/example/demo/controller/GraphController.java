package com.example.demo.controller;

import com.example.demo.engine.graph.MaritimeGraph;
import com.example.demo.engine.model.VesselEdge;
import com.example.demo.engine.model.VesselNode;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/graph")
public class GraphController {

    private final MaritimeGraph graph;

    public GraphController(MaritimeGraph graph) {
        this.graph = graph;
    }

    @GetMapping
    public Map<String, Object> getGraph() {
        Collection<VesselNode> allNodes = graph.allNodes();
        Collection<VesselEdge> allEdges = graph.allEdges();

        List<Map<String, Object>> nodes = allNodes.stream()
                .map(node -> (Map<String, Object>) Map.<String, Object>of(
                        "id", node.id(),
                        "name", node.name(),
                        "lat", node.coord().latitude(),
                        "lon", node.coord().longitude(),
                        "type", node.type().name()
                ))
                .collect(Collectors.toList());

        List<Map<String, Object>> edges = allEdges.stream()
                .map(edge -> (Map<String, Object>) Map.<String, Object>of(
                        "id", edge.id(),
                        "source", edge.source().id(),
                        "target", edge.target().id()
                ))
                .collect(Collectors.toList());

        return Map.of(
                "nodes", nodes,
                "edges", edges
        );
    }
}
