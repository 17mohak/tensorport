package com.tensorport;

import static org.junit.jupiter.api.Assertions.*;

import com.tensorport.engine.*;
import java.util.*;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

class SimulationTest {
    static Model model;
    static Study.Outcome suez;
    static final int DAYS = 63;

    @BeforeAll
    static void once() {
        model = new Model(World.load(), 4);
        suez = Study.run(model, Model.Era.BEFORE_RED_SEA, Study.closing(List.of(1), 30, 1, 0, 7), 4);
    }

    @Test
    void fittedVoyagesReproduceTheCountedTraffic() {
        Model.Era era = Model.Era.BEFORE_RED_SEA;
        double[][] seen = model.world.transits.mean(era.from(), era.to());
        double[][] got = new double[SeaNetwork.GATES][ShipType.COUNT];
        for (Calibrator.Flow f : model.demand(era).flows) {
            int m = model.book.pairs.get(f.pair()).routes()[f.route()].gates();
            for (int g = 0; g < SeaNetwork.GATES; g++) if ((m >> g & 1) != 0) got[g][f.type()] += f.perDay();
        }
        double miss = 0, all = 0;
        for (int g = 0; g < SeaNetwork.GATES; g++) {
            double a = Arrays.stream(seen[g]).sum(), b = Arrays.stream(got[g]).sum();
            miss += Math.abs(a - b);
            all += a;
            if (a > 20) assertEquals(a, b, 0.06 * a, model.world.chokepoints.get(g).name());
        }
        System.out.printf("CALIBRATION total absolute misfit %.2f%% of %.0f transits a day%n", 100 * miss / all, all);
        assertTrue(miss / all < 0.02);
    }

    @Test
    void nothingPassesAClosedChokepoint() {
        double[] d = suez.closed().daily(1);
        for (int i = Study.LEAD; i < Study.LEAD + 30; i++) assertEquals(0, d[i]);
        assertTrue(d[Study.LEAD + 31] > 50, "and the canal fills again afterwards");
    }

    @Test
    void theCanalNeverPassesMoreThanItsCapacity() {
        for (double d : suez.closed().daily(1)) assertTrue(d <= 98);
        for (double d : suez.closed().daily(2)) assertTrue(d <= 37);
    }

    @Test
    void sameSeedSameShipsAnotherSeedOtherShips() {
        Study.Outcome again = Study.run(model, Model.Era.BEFORE_RED_SEA, Study.closing(List.of(1), 30, 1, 0, 7), 2);
        assertArrayEquals(suez.closed().arrives, again.closed().arrives);
        assertArrayEquals(suez.closed().nm, again.closed().nm);
        Study.Outcome other = Study.run(model, Model.Era.BEFORE_RED_SEA, Study.closing(List.of(1), 30, 1, 0, 8), 2);
        assertNotEquals(suez.closed().orders.length, other.closed().orders.length);
    }

    /** Links are only worth sharing if every server gives the same file. */
    @Test
    void aFreshServerWritesTheSameFile() {
        Model fresh = new Model(World.load(), 3);
        Study.Outcome o = Study.run(fresh, Model.Era.BEFORE_RED_SEA, Study.closing(List.of(1), 30, 1, 0, 7), 3);
        assertArrayEquals(RunFile.write(model.world, suez, null), RunFile.write(fresh.world, o, null));
    }

    /** The old engine sent a rerouted ship back to its last waypoint and forgot how far it had come. */
    @Test
    void aShipThatTurnsKeepsItsPlaceAndItsMiles() {
        Map<Integer, List<Simulator.Leg>> byShip = new HashMap<>();
        for (Simulator.Leg l : suez.closed().legs) byShip.computeIfAbsent(l.voyage(), k -> new ArrayList<>()).add(l);
        int turned = 0;
        for (var e : byShip.entrySet()) {
            List<Simulator.Leg> legs = e.getValue();
            double miles = 0;
            for (int i = 0; i < legs.size(); i++) {
                Simulator.Leg b = legs.get(i);
                miles += b.b() - b.a();
                if (i == 0) continue;
                Simulator.Leg a = legs.get(i - 1);
                assertEquals(a.t1(), b.t0(), 0.021, "no gap in time beyond a canal wait too short to record");
                double[] p = a.track().position(a.b()), q = b.track().position(b.a());
                double jump = Geo.distance(p[0], p[1], q[0], q[1]);
                assertTrue(jump < 1.5, "ship " + e.getKey() + " jumped " + jump + " nm");
                if (a.track() != b.track()) turned++;
            }
            assertEquals(suez.closed().nm[e.getKey()], miles, 1 + miles * 1e-4);
        }
        assertTrue(turned > 100, "some ships must have turned at sea, got " + turned);
    }

    /** The old engine averaged longitudes, so an event off Suez closed a lane in the Pacific. */
    @Test
    void closingSuezLeavesPacificLanesAlone() {
        Demand d = model.demand(Model.Era.BEFORE_RED_SEA);
        Simulator.Result n = suez.normal(), c = suez.closed();
        for (int i = 0; i < c.orders.length; i++) {
            Calibrator.Flow f = d.flows.get(c.orders[i].flow());
            int gates = model.book.pairs.get(f.pair()).routes()[f.route()].gates();
            if ((gates & 0b11) == 0) assertEquals(n.nm[i], c.nm[i], 1e-9, "a ship that uses neither canal changed course");
        }
    }

    @Test
    void ordinaryTrafficIsUntouchedBeforeTheClosure() {
        for (int g = 1; g <= SeaNetwork.GATES; g++)
            for (int d = 0; d < Study.LEAD; d++) assertEquals(suez.normal().daily(g)[d], suez.closed().daily(g)[d]);
    }

    @Test
    void sailingFasterRoundTheCapeSavesDaysAndBurnsMore() {
        Study.Cost fast = Study.run(model, Model.Era.BEFORE_RED_SEA, Study.closing(List.of(4), 90, 1, 0.1, 7), 4).cost();
        Study.Cost slow = Study.run(model, Model.Era.BEFORE_RED_SEA, Study.closing(List.of(4), 90, 1, 0, 7), 4).cost();
        assertTrue(fast.shipDays() < slow.shipDays());
        assertTrue(fast.fuel() > slow.fuel());
    }

    @Test
    void fuelRisesWithTheCubeOfSpeed() {
        ShipType c = ShipType.CONTAINER;
        double main = c.fuelPerDay(c.knots) - c.otherFuelPerDay;
        assertEquals(8 * main, c.fuelPerDay(2 * c.knots) - c.otherFuelPerDay, 1e-9);
    }

    @Test
    void liveModeIsFittedToTheLastFourWeeks() {
        Model.Era now = model.now();
        assertEquals(model.world.transits.end(), now.to());
        assertEquals(27, java.time.temporal.ChronoUnit.DAYS.between(now.from(), now.to()));
        double miss = Study.misfit(model, now);
        System.out.printf("NOW %s to %s misfit %.2f%%%n", now.from(), now.to(), 100 * miss);
        assertTrue(miss < 0.02);
    }

    /** Closing the Cape must not send ships that avoid the Red Sea straight into it. */
    @Test
    void shipsThatKeepOutOfTheRedSeaStayOut() {
        Study.Outcome cape = Study.run(model, model.now(), Study.closing(List.of(7), 30, 1, 0, 7), 4);
        double before = Arrays.stream(cape.normal().daily(4), 13, 33).average().orElseThrow();
        double during = Arrays.stream(cape.closed().daily(4), 13, 33).average().orElseThrow();
        assertTrue(during < before + 20, "Bab el-Mandeb went from " + before + " to " + during);
    }

    @Test
    void todaysDetourCostSitsBetweenTheTwoRealCounts() {
        Study.Burn b = Study.burn(model);
        assertTrue(b.least() > 5 && b.least() <= b.ships() && b.ships() <= b.most(), b.toString());
        assertTrue(b.fuel() > 0 && b.nm() / b.ships() > 1500, "a detour round Africa is thousands of miles: " + b);
    }

    @Test
    void newCountsMoveTheWindowAndOldOnesDoNot() {
        World.Transits t = model.world.transits;
        int[][][] day = new int[1][SeaNetwork.GATES][ShipType.COUNT];
        for (int g = 0; g < SeaNetwork.GATES; g++) for (int k = 0; k < ShipType.COUNT; k++) day[0][g][k] = t.count(t.days() - 1, g + 1, k);
        assertTrue(t.with(t.end(), day).sameAs(t));
        World.Transits next = t.with(t.end().plusDays(1), day);
        assertEquals(t.end().plusDays(1), model.with(next).now().to());
        assertThrows(IllegalArgumentException.class, () -> t.with(t.end().plusDays(3), day));
    }
}
