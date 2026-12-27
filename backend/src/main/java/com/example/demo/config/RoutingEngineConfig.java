package com.example.demo.config;

import com.example.demo.engine.disruption.DisruptionEngine;
import com.example.demo.engine.graph.MaritimeGraph;
import com.example.demo.engine.graph.MaritimeGraphBuilder;
import com.example.demo.engine.model.Vessel;
import com.example.demo.engine.model.VesselClass;
import com.example.demo.engine.model.VesselNode;
import com.example.demo.engine.pathfinding.AStarPathfinder;
import com.example.demo.engine.routing.RoutingEngine;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.util.ArrayList;
import java.util.List;
import java.util.Random;

@Configuration
public class RoutingEngineConfig {

    private static final Logger log = LoggerFactory.getLogger(RoutingEngineConfig.class);

    private static final String[] VESSEL_PREFIXES = {
        "MV", "MSC", "CMA CGM", "Maersk", "OOCL", "Evergreen", "Hapag-Lloyd",
        "Yang Ming", "ONE", "ZIM", "Cosco", "PIL", "Wan Hai", "HMM", "K Line"
    };

    private static final String[] VESSEL_NAMES = {
        "Atlas", "Titan", "Horizon", "Meridian", "Voyager", "Navigator",
        "Endeavour", "Discovery", "Fortuna", "Vanguard", "Resolute",
        "Pacific Star", "Nordic Wind", "Orient Express", "Sea Dragon",
        "Golden Gate", "Blue Ridge", "Iron Duke", "Silver Cloud", "Red Falcon",
        "Storm Petrel", "Arctic Fox", "Trade Wind", "Coral Bay", "Thunder Bay"
    };

    @Bean
    public MaritimeGraph maritimeGraph() {
        return MaritimeGraphBuilder.buildGlobalGraph();
    }

    @Bean
    public DisruptionEngine disruptionEngine(MaritimeGraph graph) {
        return new DisruptionEngine(graph);
    }

    private static final VesselClass[] CLASS_DISTRIBUTION = {
        VesselClass.ULCV, VesselClass.ULCV, VesselClass.ULCV, VesselClass.ULCV,       // 35%
        VesselClass.ULCV, VesselClass.ULCV, VesselClass.ULCV,
        VesselClass.VLCC, VesselClass.VLCC, VesselClass.VLCC,                          // 30%
        VesselClass.VLCC, VesselClass.VLCC, VesselClass.VLCC,
        VesselClass.DRY_BULK, VesselClass.DRY_BULK, VesselClass.DRY_BULK,              // 25%
        VesselClass.DRY_BULK, VesselClass.DRY_BULK,
        VesselClass.FEEDER, VesselClass.FEEDER,                                         // 10%
    };

    @Bean
    public RoutingEngine routingEngine(MaritimeGraph graph, DisruptionEngine disruptions) {
        RoutingEngine engine = new RoutingEngine(graph, disruptions, new AStarPathfinder(), 1000);

        List<Vessel> flagships = List.of(
            new Vessel("V001", "MV Ever Given",       16.0, 22.0, VesselClass.ULCV,     graph.node("SH"),  graph.node("RT")),
            new Vessel("V002", "MSC Oscar",           14.5, 21.0, VesselClass.ULCV,     graph.node("BSN"), graph.node("NY")),
            new Vessel("V003", "CMA CGM Marco Polo",  15.2, 20.0, VesselClass.ULCV,     graph.node("DXB"), graph.node("LA")),
            new Vessel("V004", "Maersk Eindhoven",    13.0, 23.0, VesselClass.VLCC,     graph.node("TYO"), graph.node("HB")),
            new Vessel("V005", "OOCL Hong Kong",      14.0, 21.5, VesselClass.DRY_BULK, graph.node("SG"),  graph.node("NY"))
        );
        flagships.forEach(engine::registerVessel);

        List<VesselNode> allNodes = new ArrayList<>(graph.allNodes());
        Random rng = new Random(42);
        int fleetTarget = 495;
        int registered = 0;

        for (int i = 0; i < fleetTarget; i++) {
            int fromIdx = (i * 7 + 13) % allNodes.size();
            int toIdx = (i * 11 + 3) % allNodes.size();
            if (fromIdx == toIdx) toIdx = (toIdx + 1) % allNodes.size();

            VesselNode from = allNodes.get(fromIdx);
            VesselNode to = allNodes.get(toIdx);

            String prefix = VESSEL_PREFIXES[i % VESSEL_PREFIXES.length];
            String name = VESSEL_NAMES[i % VESSEL_NAMES.length];
            String vesselName = prefix + " " + name;
            VesselClass vc = CLASS_DISTRIBUTION[i % CLASS_DISTRIBUTION.length];
            double draft = 11.0 + rng.nextDouble() * 5.0;
            double speed = vc.typicalSpeedKnots() + (rng.nextDouble() - 0.5) * 4.0;

            engine.registerVessel(new Vessel(
                    String.format("F%03d", i + 6), vesselName, draft, speed, vc, from, to));
            registered++;
        }

        log.info("[FLEET] Registered {} flagships + {} procedural vessels = {} total",
                flagships.size(), registered, engine.vesselCount());

        engine.rerouteAll().join();

        log.info("[FLEET] Initial routing complete for {} vessels", engine.vesselCount());
        return engine;
    }
}
