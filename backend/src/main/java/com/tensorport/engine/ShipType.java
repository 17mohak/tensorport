package com.tensorport.engine;

/**
 * The five ship types PortWatch counts, with sea speed and fuel burn.
 *
 * <p>Speed, days at sea and yearly fuel come from Table 35 of the Fourth IMO GHG Study (2020), for the size
 * class named beside each entry. Main-engine fuel is spread over days at sea; auxiliary engines and boilers over
 * the whole year. The size class is a judgement: PortWatch does not publish ship sizes per transit.
 *
 * <p>{@code hirePerDay} is an assumption, not a cited figure. It only decides whether a ship waits or detours and is
 * never shown as a result.
 */
public enum ShipType {
    CONTAINER("container", 15.7, 20_300 / 258.0, 2_900 / 365.0, 40_000),       // 5,000-7,999 TEU
    DRY_BULK("dry_bulk", 11.4, 4_900 / 214.0, 1_000 / 365.0, 15_000),          // 60,000-99,999 dwt
    GENERAL_CARGO("general_cargo", 11.4, 2_800 / 192.0, 1_000 / 365.0, 10_000), // 10,000-19,999 dwt
    RORO("roro", 15.5, 10_400 / 281.0, 1_100 / 365.0, 45_000),                 // vehicle carrier, 50,000+ gt
    TANKER("tanker", 11.2, 5_400 / 195.0, 4_300 / 365.0, 35_000);              // 80,000-119,999 dwt

    /** Tonnes of CO2 per tonne of heavy fuel oil, as used by the IMO. */
    public static final double CO2_PER_TONNE_FUEL = 3.114;
    public static final double FUEL_PRICE = 600;
    public static final int COUNT = values().length;

    public final String key;
    public final double knots;
    public final double mainFuelPerDay;
    public final double otherFuelPerDay;
    public final double hirePerDay;

    ShipType(String key, double knots, double mainFuelPerDay, double otherFuelPerDay, double hirePerDay) {
        this.key = key;
        this.knots = knots;
        this.mainFuelPerDay = mainFuelPerDay;
        this.otherFuelPerDay = otherFuelPerDay;
        this.hirePerDay = hirePerDay;
    }

    /** Main-engine burn rises with the cube of speed; the other engines do not care how fast the ship goes. */
    public double fuelPerDay(double atKnots) {
        double r = atKnots / knots;
        return mainFuelPerDay * r * r * r + otherFuelPerDay;
    }

    public double sailingCostPerDay(double atKnots) {
        return hirePerDay + FUEL_PRICE * fuelPerDay(atKnots);
    }

    public double waitingCostPerDay() {
        return hirePerDay + FUEL_PRICE * otherFuelPerDay;
    }
}
