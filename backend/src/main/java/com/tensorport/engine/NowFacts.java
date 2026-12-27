package com.tensorport.engine;

/** What live mode is built on: the weeks its voyages are fitted to, how well they fit, and today's running cost. */
public record NowFacts(String from, String to, double misfit, double shipsPerDay, Study.Burn burn) {

    public static NowFacts of(Model m) {
        Model.Era now = m.now();
        return new NowFacts(now.from().toString(), now.to().toString(), Study.misfit(m, now), m.demand(now).perDay, Study.burn(m));
    }
}
