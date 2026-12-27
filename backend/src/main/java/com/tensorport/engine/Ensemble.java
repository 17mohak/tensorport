package com.tensorport.engine;

import java.util.SplittableRandom;

/** Draws the uncertain settings, so results come with a range and not just a number. */
public final class Ensemble {

    private Ensemble() {}

    /** Draw 0 is the best guess; the others vary every setting at once. */
    public static Simulator.Params vary(int draw) {
        Simulator.Params c = Simulator.Params.central();
        if (draw == 0) return c;
        SplittableRandom r = new SplittableRandom(77L * draw);
        return new Simulator.Params(r.nextDouble(20, 60), r.nextDouble(500, 2500), r.nextDouble(2, 4),
                r.nextDouble(15, 45), r.nextDouble(0.93, 1.07));
    }

    /** Multiplier on fuel burn: ship sizes are guessed, so this range is wide. */
    public static double fuelFactor(int draw) {
        return draw == 0 ? 1 : new SplittableRandom(991L * draw).nextDouble(0.7, 1.35);
    }
}
