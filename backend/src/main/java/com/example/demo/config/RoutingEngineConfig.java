package com.example.demo.config;

import com.example.demo.engine.disruption.DisruptionEngine;
import com.example.demo.engine.graph.MaritimeGraph;
import com.example.demo.engine.graph.MaritimeGraphBuilder;
import com.example.demo.engine.model.Vessel;
import com.example.demo.engine.pathfinding.AStarPathfinder;
import com.example.demo.engine.routing.RoutingEngine;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.util.List;

@Configuration
public class RoutingEngineConfig {

    @Bean
    public MaritimeGraph maritimeGraph() {
        return MaritimeGraphBuilder.buildGlobalGraph();
    }

    @Bean
    public DisruptionEngine disruptionEngine(MaritimeGraph graph) {
        return new DisruptionEngine(graph);
    }

    @Bean
    public RoutingEngine routingEngine(MaritimeGraph graph, DisruptionEngine disruptions) {
        RoutingEngine engine = new RoutingEngine(graph, disruptions, new AStarPathfinder(), 500);
        
        List<Vessel> testVessels = List.of(
            new Vessel("V001", "MV Ever Given",    16.0, 22.0, graph.node("SH"), graph.node("RT")),
            new Vessel("V002", "MSC Oscar",        14.5, 21.0, graph.node("BSN"), graph.node("NY")),
            new Vessel("V003", "CMA CGM Marco Polo", 15.2, 20.0, graph.node("DXB"), graph.node("LA")),
            new Vessel("V004", "Maersk Eindhoven", 13.0, 23.0, graph.node("TYO"), graph.node("HB")),
            new Vessel("V005", "OOCL Hong Kong",   14.0, 21.5, graph.node("SG"), graph.node("NY"))
        );
        testVessels.forEach(engine::registerVessel);
        
        // Initial routing
        engine.rerouteAll().join();
        
        return engine;
    }
}
