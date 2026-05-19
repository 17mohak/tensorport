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

    @Override
    public String toString() {
        return String.format("(%.4f°, %.4f°)", latitude, longitude);
    }
}
