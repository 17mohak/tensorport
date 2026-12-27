package com.example.demo.engine.model;

/**
 * Classification of vessel by commercial type.
 * Each class has distinct kinematic and financial profiles
 * used for economic impact modelling.
 */
public enum VesselClass {

    ULCV(22.0, 150.0, 500_000_000.0, "Consumer Goods"),
    VLCC(14.0, 85.0, 320_000_000.0, "Crude Oil"),
    DRY_BULK(13.5, 45.0, 80_000_000.0, "Raw Materials"),
    FEEDER(16.0, 25.0, 40_000_000.0, "Regional Cargo");

    private final double typicalSpeedKnots;
    private final double fuelTonsPerDay;
    private final double cargoValueUSD;
    private final String cargoType;

    VesselClass(double typicalSpeedKnots, double fuelTonsPerDay,
                double cargoValueUSD, String cargoType) {
        this.typicalSpeedKnots = typicalSpeedKnots;
        this.fuelTonsPerDay = fuelTonsPerDay;
        this.cargoValueUSD = cargoValueUSD;
        this.cargoType = cargoType;
    }

    public double typicalSpeedKnots() { return typicalSpeedKnots; }
    public double fuelTonsPerDay()    { return fuelTonsPerDay; }
    public double cargoValueUSD()     { return cargoValueUSD; }
    public String cargoType()         { return cargoType; }
}
