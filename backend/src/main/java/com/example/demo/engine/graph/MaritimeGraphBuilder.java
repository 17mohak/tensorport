package com.example.demo.engine.graph;

import com.example.demo.engine.model.*;

/**
 * Factory that constructs a realistic maritime graph with major
 * global shipping waypoints, choke points, and sea lanes.
 * <p>
 * The generated graph contains ~60 nodes and ~100 edges covering
 * all major trade routes. In production, this would be replaced
 * by loading from a geospatial database.
 */
public final class MaritimeGraphBuilder {

    private MaritimeGraphBuilder() {}

    /**
     * Builds a global maritime graph with real-world coordinates.
     */
    public static MaritimeGraph buildGlobalGraph() {
        MaritimeGraph g = new MaritimeGraph(100, 300);

        // ══════════════════════════════════════════════════════════
        //  MAJOR PORTS
        // ══════════════════════════════════════════════════════════
        var shanghai   = g.addNode(node("SH", "Shanghai",          31.2304, 121.4737, NodeType.PORT));
        var singapore  = g.addNode(node("SG", "Singapore",          1.3521, 103.8198, NodeType.PORT));
        var rotterdam  = g.addNode(node("RT", "Rotterdam",         51.9225,   4.4792, NodeType.PORT));
        var hamburg    = g.addNode(node("HB", "Hamburg",           53.5511,   9.9937, NodeType.PORT));
        var losAngeles = g.addNode(node("LA", "Los Angeles",       33.7490,-118.2437, NodeType.PORT));
        var newYork    = g.addNode(node("NY", "New York",          40.6892, -74.0445, NodeType.PORT));
        var dubai      = g.addNode(node("DXB","Dubai",             25.2048,  55.2708, NodeType.PORT));
        var mumbai     = g.addNode(node("BOM","Mumbai",            18.9220,  72.8347, NodeType.PORT));
        var tokyo      = g.addNode(node("TYO","Tokyo",             35.6762, 139.6503, NodeType.PORT));
        var busan      = g.addNode(node("BSN","Busan",             35.1796, 129.0756, NodeType.PORT));
        var capeTown   = g.addNode(node("CPT","Cape Town",        -33.9249,  18.4241, NodeType.PORT));
        var santos     = g.addNode(node("SSZ","Santos",           -23.9608, -46.3336, NodeType.PORT));
        var colón      = g.addNode(node("CLN","Colón",              9.3547, -79.9019, NodeType.PORT));
        var felixstowe = g.addNode(node("FXT","Felixstowe",        51.9536,   1.3511, NodeType.PORT));
        var piraeus    = g.addNode(node("PIR","Piraeus",           37.9475,  23.6378, NodeType.PORT));
        var algeciras  = g.addNode(node("ALG","Algeciras",         36.1408,  -5.4536, NodeType.PORT));
        var colombo    = g.addNode(node("CMB","Colombo",            6.9271,  79.8612, NodeType.PORT));
        var hongKong   = g.addNode(node("HKG","Hong Kong",        22.3193, 114.1694, NodeType.PORT));

        // ══════════════════════════════════════════════════════════
        //  CHOKE POINTS
        // ══════════════════════════════════════════════════════════
        var suezN      = g.addNode(node("SUZ-N","Suez Canal North",31.2653, 32.3019, NodeType.CHOKE_POINT));
        var suezS      = g.addNode(node("SUZ-S","Suez Canal South",29.9553, 32.5670, NodeType.CHOKE_POINT));
        var panama     = g.addNode(node("PAN",  "Panama Canal",     9.0800,-79.6800, NodeType.CHOKE_POINT));
        var malacca    = g.addNode(node("MAL",  "Strait of Malacca",2.5000,101.8000, NodeType.CHOKE_POINT));
        var gibraltar  = g.addNode(node("GIB",  "Strait of Gibraltar",35.9600,-5.3500, NodeType.CHOKE_POINT));
        var hormuz     = g.addNode(node("HRM",  "Strait of Hormuz",26.5667, 56.2500, NodeType.CHOKE_POINT));
        var babel      = g.addNode(node("BAB",  "Bab el-Mandeb",   12.5833, 43.3333, NodeType.CHOKE_POINT));
        var dover      = g.addNode(node("DOV",  "Strait of Dover", 51.0500,  1.4500, NodeType.CHOKE_POINT));

        // ══════════════════════════════════════════════════════════
        //  DEEP-SEA WAYPOINTS
        // ══════════════════════════════════════════════════════════
        var arabianSea = g.addNode(node("ARB","Arabian Sea WP",    15.0000, 65.0000, NodeType.DEEP_SEA));
        var bayBengal  = g.addNode(node("BOB","Bay of Bengal WP",  10.0000, 85.0000, NodeType.DEEP_SEA));
        var sChinaSea  = g.addNode(node("SCS","South China Sea WP",12.0000,112.0000, NodeType.DEEP_SEA));
        var nPacific   = g.addNode(node("NPC","North Pacific WP",  35.0000,180.0000, NodeType.DEEP_SEA));
        var sPacific   = g.addNode(node("SPC","South Pacific WP", -10.0000,-150.0000,NodeType.DEEP_SEA));
        var nAtlantic  = g.addNode(node("NAT","North Atlantic WP", 45.0000, -30.0000,NodeType.DEEP_SEA));
        var sAtlantic  = g.addNode(node("SAT","South Atlantic WP",-15.0000, -25.0000,NodeType.DEEP_SEA));
        var indianOcn  = g.addNode(node("IND","Indian Ocean WP",  -10.0000,  70.0000,NodeType.DEEP_SEA));
        var medSea     = g.addNode(node("MED","Mediterranean WP",  35.0000,  18.0000,NodeType.DEEP_SEA));
        var redSea     = g.addNode(node("RED","Red Sea WP",        20.0000,  38.0000,NodeType.DEEP_SEA));
        var gulfAden   = g.addNode(node("GOA","Gulf of Aden WP",   12.0000,  48.0000,NodeType.DEEP_SEA));
        var persianG   = g.addNode(node("PGF","Persian Gulf WP",   26.0000,  52.0000,NodeType.DEEP_SEA));
        var eqPacific  = g.addNode(node("EPC","Equatorial Pacific", 0.0000,-120.0000,NodeType.DEEP_SEA));
        var caribSea   = g.addNode(node("CAR","Caribbean Sea WP",  15.0000, -70.0000,NodeType.DEEP_SEA));

        // ══════════════════════════════════════════════════════════
        //  SEA LANES (bidirectional edges)
        // ══════════════════════════════════════════════════════════

        // Asia intra-regional
        g.addBidirectionalEdge("SH-HKG", shanghai, hongKong);
        g.addBidirectionalEdge("HKG-SCS", hongKong, sChinaSea);
        g.addBidirectionalEdge("SCS-SG",  sChinaSea, singapore);
        g.addBidirectionalEdge("SG-MAL",  singapore, malacca);
        g.addBidirectionalEdge("SH-BSN",  shanghai, busan);
        g.addBidirectionalEdge("BSN-TYO", busan, tokyo);
        g.addBidirectionalEdge("TYO-NPC", tokyo, nPacific);
        g.addBidirectionalEdge("SH-TYO",  shanghai, tokyo);

        // Malacca → Indian Ocean
        g.addBidirectionalEdge("MAL-BOB", malacca, bayBengal);
        g.addBidirectionalEdge("BOB-CMB", bayBengal, colombo);
        g.addBidirectionalEdge("CMB-BOM", colombo, mumbai);
        g.addBidirectionalEdge("CMB-IND", colombo, indianOcn);
        g.addBidirectionalEdge("BOM-ARB", mumbai, arabianSea);
        g.addBidirectionalEdge("ARB-IND", arabianSea, indianOcn);

        // Persian Gulf route
        g.addBidirectionalEdge("ARB-HRM", arabianSea, hormuz);
        g.addBidirectionalEdge("HRM-PGF", hormuz, persianG);
        g.addBidirectionalEdge("PGF-DXB", persianG, dubai);

        // Red Sea / Suez
        g.addBidirectionalEdge("ARB-GOA", arabianSea, gulfAden);
        g.addBidirectionalEdge("GOA-BAB", gulfAden, babel);
        g.addBidirectionalEdge("BAB-RED", babel, redSea);
        g.addBidirectionalEdge("RED-SUZ-S", redSea, suezS);
        g.addBidirectionalEdge("SUZ", suezS, suezN, 20.1); // Suez max draft ~20m
        g.addBidirectionalEdge("SUZ-N-MED", suezN, medSea);

        // Mediterranean
        g.addBidirectionalEdge("MED-PIR", medSea, piraeus);
        g.addBidirectionalEdge("MED-GIB", medSea, gibraltar);
        g.addBidirectionalEdge("GIB-ALG", gibraltar, algeciras);

        // Europe
        g.addBidirectionalEdge("GIB-NAT", gibraltar, nAtlantic);
        g.addBidirectionalEdge("NAT-DOV", nAtlantic, dover);
        g.addBidirectionalEdge("DOV-RT",  dover, rotterdam);
        g.addBidirectionalEdge("DOV-FXT", dover, felixstowe);
        g.addBidirectionalEdge("RT-HB",   rotterdam, hamburg);

        // Trans-Atlantic
        g.addBidirectionalEdge("NAT-NY",  nAtlantic, newYork);
        g.addBidirectionalEdge("NY-CAR",  newYork, caribSea);
        g.addBidirectionalEdge("CAR-CLN", caribSea, colón);
        g.addBidirectionalEdge("CLN-PAN", colón, panama);

        // Panama → Pacific
        g.addBidirectionalEdge("PAN-EPC", panama, eqPacific, 15.2); // Panama max draft ~15m
        g.addBidirectionalEdge("EPC-LA",  eqPacific, losAngeles);
        g.addBidirectionalEdge("EPC-SPC", eqPacific, sPacific);

        // Trans-Pacific
        g.addBidirectionalEdge("NPC-LA",  nPacific, losAngeles);
        g.addBidirectionalEdge("LA-EPC2", losAngeles, eqPacific);

        // South routes
        g.addBidirectionalEdge("IND-CPT", indianOcn, capeTown);
        g.addBidirectionalEdge("CPT-SAT", capeTown, sAtlantic);
        g.addBidirectionalEdge("SAT-SSZ", sAtlantic, santos);
        g.addBidirectionalEdge("SSZ-CAR", santos, caribSea);
        g.addBidirectionalEdge("SAT-NAT", sAtlantic, nAtlantic);

        // Cape route (alternative to Suez)
        g.addBidirectionalEdge("CPT-GIB", capeTown, gibraltar);

        return g;
    }

    private static VesselNode node(String id, String name,
                                    double lat, double lon, NodeType type) {
        return new VesselNode(id, name, new GeoCoordinate(lat, lon), type);
    }
}
