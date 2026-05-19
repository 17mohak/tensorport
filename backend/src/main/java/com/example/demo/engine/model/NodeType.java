package com.example.demo.engine.model;

/**
 * Classification of a {@link VesselNode} within the maritime graph.
 * Affects heuristic tuning and congestion modelling.
 */
public enum NodeType {

    /** Open-ocean deep-sea waypoint — minimal congestion risk. */
    DEEP_SEA,

    /** Coastal waypoint near landmass — moderate congestion. */
    COASTAL,

    /** Narrow strategic choke point (Suez, Panama, Strait of Malacca, etc.). */
    CHOKE_POINT,

    /** Major port / terminal — high congestion, potential queuing delays. */
    PORT,

    /** Anchorage or waiting area — used as overflow buffer near ports. */
    ANCHORAGE
}
