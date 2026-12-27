package com.example.demo.engine.model;

/**
 * Immutable geodesic coordinate on the WGS-84 ellipsoid.
 * All distance calculations use the Haversine formula which is
 * accurate to ~0.3% for distances up to several thousand km —
 * more than sufficient for maritime routing where edge granularity
 * rarely drops below 10 NM.
 *
 * @param latitude  degrees north (−90 to +90)
 * @param longitude degrees east (−180 to +180)
 */
public record GeoCoordinate(double latitude, double longitude) {

    /** Mean radius of Earth in nautical miles (1852 m per NM). */
    private static final double EARTH_RADIUS_NM = 3_440.065;

    public GeoCoordinate {
        if (latitude < -90 || latitude > 90)
            throw new IllegalArgumentException("Latitude out of range: " + latitude);
        if (longitude < -180 || longitude > 180)
            throw new IllegalArgumentException("Longitude out of range: " + longitude);
    }

    /**
     * Haversine great-circle distance to another coordinate.
     *
     * @return distance in nautical miles
     */
    public double distanceNM(GeoCoordinate other) {
        double dLat = Math.toRadians(other.latitude - this.latitude);
        double dLon = Math.toRadians(other.longitude - this.longitude);
        double lat1 = Math.toRadians(this.latitude);
        double lat2 = Math.toRadians(other.latitude);

        double a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
                 + Math.cos(lat1) * Math.cos(lat2)
                 * Math.sin(dLon / 2) * Math.sin(dLon / 2);
        double c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        return EARTH_RADIUS_NM * c;
    }

    /**
     * Initial bearing (forward azimuth) in degrees [0, 360).
     */
    public double bearingTo(GeoCoordinate other) {
        double dLon = Math.toRadians(other.longitude - this.longitude);
        double lat1 = Math.toRadians(this.latitude);
        double lat2 = Math.toRadians(other.latitude);

        double y = Math.sin(dLon) * Math.cos(lat2);
        double x = Math.cos(lat1) * Math.sin(lat2)
                 - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
        return (Math.toDegrees(Math.atan2(y, x)) + 360) % 360;
    }

    // ── Great-Circle Forward Projection ──────────────────────────────

    /**
     * Computes the destination point given an initial bearing and distance
     * along the great-circle arc (the "direct" geodesic problem).
     * <p>
     * Uses the spherical forward-projection formula:
     * <pre>
     *   φ₂ = asin(sin φ₁ · cos δ + cos φ₁ · sin δ · cos θ)
     *   λ₂ = λ₁ + atan2(sin θ · sin δ · cos φ₁, cos δ − sin φ₁ · sin φ₂)
     * </pre>
     * where δ = d/R (angular distance), θ = bearing.
     *
     * @param bearingDeg  initial bearing in degrees [0, 360)
     * @param distanceNM  distance to travel in nautical miles
     * @return the new coordinate after advancing
     */
    public GeoCoordinate advanceBy(double bearingDeg, double distanceNM) {
        if (distanceNM <= 0) return this;

        double δ = distanceNM / EARTH_RADIUS_NM;          // angular distance
        double θ = Math.toRadians(bearingDeg);
        double φ1 = Math.toRadians(this.latitude);
        double λ1 = Math.toRadians(this.longitude);

        double sinφ1 = Math.sin(φ1), cosφ1 = Math.cos(φ1);
        double sinδ  = Math.sin(δ),  cosδ  = Math.cos(δ);

        double φ2 = Math.asin(sinφ1 * cosδ + cosφ1 * sinδ * Math.cos(θ));
        double λ2 = λ1 + Math.atan2(
                Math.sin(θ) * sinδ * cosφ1,
                cosδ - sinφ1 * Math.sin(φ2));

        // Normalise longitude to [−180, +180]
        double lonDeg = Math.toDegrees(λ2);
        lonDeg = ((lonDeg + 540) % 360) - 180;

        return new GeoCoordinate(Math.toDegrees(φ2), lonDeg);
    }

    /**
     * Spherical linear interpolation between this point and {@code other}.
     * <p>
     * {@code fraction = 0.0} returns {@code this};
     * {@code fraction = 1.0} returns {@code other}.
     * Uses bearing + distance rather than quaternion slerp for accuracy.
     *
     * @param other    the target coordinate
     * @param fraction interpolation factor in [0.0, 1.0]
     * @return the interpolated coordinate on the great-circle arc
     */
    public GeoCoordinate interpolateTo(GeoCoordinate other, double fraction) {
        if (fraction <= 0.0) return this;
        if (fraction >= 1.0) return other;
        double totalDist = this.distanceNM(other);
        if (totalDist < 1e-9) return this;
        double bearing = this.bearingTo(other);
        return this.advanceBy(bearing, totalDist * fraction);
    }

    @Override
    public String toString() {
        return String.format("(%.4f°, %.4f°)", latitude, longitude);
    }
}
