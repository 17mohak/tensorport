import type { Facts } from "@/lib/facts";
import { Dial } from "./Dial";
import type { ComponentProps } from "react";
import { RedSwitch } from "./RedSwitch";

const ships = (v: number) => (v < 10 ? v.toFixed(1) : Math.round(v).toString());

export function Hero({ facts, onEnter, red }: { facts: Facts; onEnter: () => void; red: ComponentProps<typeof RedSwitch> }) {
  return (
    <div className="hero">
      <section className="head">
        <h1>If a chokepoint closes, what does it cost?</h1>
        <p>Close a strait and see the extra miles, days, fuel and CO₂. Ships are simulated, and fitted to real counts at 28 chokepoints.</p>
        <button type="button" className="solid big" onClick={onEnter}>Open the live map</button>
      </section>
      <section className="row" aria-label="Ships a day at four chokepoints">
        {facts.places.map((p) => (
          <Dial key={p.name} name={p.name} value={p.now} mark={p.usual} says={`${p.name}: ${ships(p.now)} ships a day last week, ${ships(p.usual)} in 2023`} />
        ))}
        <p className="key-note">Ships a day. Needle: week to {facts.week}. Triangle: 2023.</p>
        <RedSwitch key={red.visit} {...red} />
      </section>
    </div>
  );
}

export function Proof({ facts, onEnter }: { facts: Facts; onEnter: () => void }) {
  const [cape, suez, malacca] = facts.tests;
  return (
    <section className="proof">
      <div className="lead">
        <h2>Tested on two real events, misses included</h2>
        <p>
          The model learned from ordinary traffic. Then it was told how many ships had left the Red Sea in 2024, and had to say
          what happened everywhere else. Nothing was adjusted after seeing the answers.
        </p>
      </div>
      <div className="tests">
        {[
          { t: cape, max: 100, note: `Found ${facts.capeFound}% of the real rise, from ${ships(cape.before)} a day.` },
          { t: suez, max: 100, note: `Close. It was ${ships(suez.before)} a day before.` },
          { t: malacca, max: 250, note: "Wrong. It sent ships through the Sunda Strait instead." },
        ].map(({ t, max, note }) => (
          <div key={t.name}>
            <Dial value={t.model} mark={t.real} max={max} says={`${t.name}: the model said ${ships(t.model)} ships a day, really ${ships(t.real)}`} />
            <h3>{t.name}</h3>
            <p>Model {ships(t.model)}, really {ships(t.real)}. {note}</p>
          </div>
        ))}
        <p className="key-note">Ships a day in 2024. Needle: the model. Triangle: what really happened.</p>
      </div>
      <p className="hormuz">
        On Hormuz in 2026 it does worse than guessing that nothing changes. <a href="/model/">See every miss</a>
      </p>
      <dl className="works">
        <div><dt>Real lanes</dt><dd>A network of 31,686 sea lanes. Half its port-to-port distances are within 3% of US government tables.</dd></div>
        <div><dt>Fitted voyages</dt><dd>Counts say how many ships passed, not where they were going. A maximum-entropy fit finds voyages that add up to them.</dd></div>
        <div><dt>Every ship decides</dt><dd>An event simulation in Java. Each ship takes whichever is sooner, the detour or the wait. The same seed gives the same ships.</dd></div>
        <div><dt>Drawn from scratch</dt><dd>One WebGL formula is both globe and map. No 3D library, and you can drag through time freely.</dd></div>
      </dl>
      <div className="end">
        <button type="button" className="solid big" onClick={onEnter}>Open the live map</button>
        <a href="https://github.com/17mohak/tensorport">Read the code</a>
        <a href="/story/">How it was built</a>
      </div>
      <p className="credits">
        Counts: <a href="https://portwatch.imf.org">IMF PortWatch</a>. Lanes: <a href="https://github.com/eurostat/searoute">Eurostat SeaRoute</a>. Coast: <a href="https://www.naturalearthdata.com">Natural Earth</a>.
        Ships are simulated. Not for navigation. Made by <a href="https://mohak.codes">Mohak Mandwani</a>.
      </p>
    </section>
  );
}
