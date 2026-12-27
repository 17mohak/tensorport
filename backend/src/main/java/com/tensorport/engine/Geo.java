package com.tensorport.engine;

/** Great-circle geometry on a sphere. Longitudes and latitudes are degrees, distances nautical miles. */
public final class Geo {

    public static final double EARTH_RADIUS_NM = 3440.065;

    private Geo() {}

    public static double distance(double lon1, double lat1, double lon2, double lat2) {
        double p1 = Math.toRadians(lat1), p2 = Math.toRadians(lat2);
        double s = Math.sin((p2 - p1) / 2), t = Math.sin(Math.toRadians(lon2 - lon1) / 2);
        double h = s * s + Math.cos(p1) * Math.cos(p2) * t * t;
        return 2 * EARTH_RADIUS_NM * Math.asin(Math.min(1, Math.sqrt(h)));
    }

    /** The point a fraction {@code f} of the way along the great circle; safe across the date line. */
    public static double[] between(double lon1, double lat1, double lon2, double lat2, double f) {
        double d = distance(lon1, lat1, lon2, lat2) / EARTH_RADIUS_NM;
        if (d < 1e-9) return new double[] {lon1, lat1};
        double a = Math.sin((1 - f) * d) / Math.sin(d), b = Math.sin(f * d) / Math.sin(d);
        double p1 = Math.toRadians(lat1), l1 = Math.toRadians(lon1), p2 = Math.toRadians(lat2), l2 = Math.toRadians(lon2);
        double x = a * Math.cos(p1) * Math.cos(l1) + b * Math.cos(p2) * Math.cos(l2);
        double y = a * Math.cos(p1) * Math.sin(l1) + b * Math.cos(p2) * Math.sin(l2);
        double z = a * Math.sin(p1) + b * Math.sin(p2);
        return new double[] {Math.toDegrees(Math.atan2(y, x)), Math.toDegrees(Math.atan2(z, Math.hypot(x, y)))};
    }
}
