package com.example.demo.engine.telemetry;

import com.example.demo.engine.model.Vessel.KinematicState;
import com.example.demo.engine.model.VesselClass;

import java.time.Instant;
import java.util.List;
import java.util.Map;

/**
 * Unified telemetry payload streamed to the WebGL frontend via SSE.
 * This is a strict-typed record hierarchy that serialises to the
 * exact JSON schema required by the frontend.
 * <p>
 * Thread-safety: all fields are immutable records built from
 * atomic snapshots — safe to serialise from any thread.
 */
public record GlobalTelemetry(
        SystemStatus systemStatus,
        Map<String, VesselTelemetry> fleet,
        long tick,
        Instant timestamp
) {

    /**
     * Global system status — threat level, active disruptions, fleet size.
     */
    public record SystemStatus(
            String threatLevel,
            String threatLabel,
            List<String> activeDisruptions,
            int activeDisruptionCount,
            int globalActiveVessels,
            int arrivedVessels,
            long totalRoutesComputed,
            double avgRouteTimeMs
    ) {}

    /**
     * Per-vessel telemetry snapshot — all fields the WebGL renderer needs.
     */
    public record VesselTelemetry(
            String vesselId,
            String vesselName,
            double lat,
            double lon,
            double bearing,
            double effectiveSpeed,
            double baseSpeed,
            double weatherModifier,
            String weatherCondition,
            double congestionSlowdown,
            int currentLeg,
            double legProgress,
            double distanceTravelledNM,
            double distanceRemainingNM,
            double etaSeconds,
            boolean arrived,
            String currentNodeId,
            String destinationNodeId,
            List<String> routePath,
            String vesselClass,
            String cargoType,
            double cargoValueUSD,
            double fuelTonsPerDay
    ) {

        public static VesselTelemetry from(String vesselId, KinematicState ks,
                                            List<String> routePathIds,
                                            VesselClass vc) {
            return new VesselTelemetry(
                    vesselId,
                    ks.vesselName(),
                    ks.position().latitude(),
                    ks.position().longitude(),
                    ks.bearingDeg(),
                    ks.effectiveSpeedKnots(),
                    ks.baseSpeedKnots(),
                    ks.weatherModifier(),
                    ks.weatherCondition(),
                    ks.congestionSlowdown(),
                    ks.currentLegIdx(),
                    ks.legFraction() * 100.0,
                    ks.distanceTravelledNM(),
                    ks.distanceRemainingNM(),
                    ks.etaSeconds(),
                    ks.arrived(),
                    ks.currentNodeId(),
                    ks.destinationNodeId(),
                    routePathIds,
                    vc.name(),
                    vc.cargoType(),
                    vc.cargoValueUSD(),
                    vc.fuelTonsPerDay()
            );
        }
    }
}
