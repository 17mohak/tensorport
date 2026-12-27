import { Logo } from "@/components/Logo";
import { NAME } from "@/lib/name";
import type { Metadata } from "next";
import Link from "next/link";
import { Shore } from "@/components/Shore";
import { facts } from "@/lib/facts";

export const metadata: Metadata = {
  title: `How it was built. ${NAME}`,
  description: "Counting ships without knowing where they are going, testing against two real events, and what is still wrong.",
};

const n = (v: number) => Math.round(v);

export default function StoryPage() {
  const { tests: [cape, suez], capeFound } = facts();
  return (
    <main className="paper">
      <Link className="back" href="/"><Logo />{NAME}</Link>
      <h1>Nobody will tell you where the ships are going</h1>
      <p>
        When a strait closes, the headlines say trade is disrupted. I wanted the sum: how many ships, which way, how much further, and who pays.
        The trouble is that the free data says how many ships passed 28 chokepoints each day. It does not say where any of them came from or were going.
      </p>

      <h2>Working out the voyages</h2>
      <p>
        So the voyages have to be inferred. Busy ports trade more and distant ones trade less, which gives a rough first guess. Then the
        guess is bent, as little as possible, until the ships passing every chokepoint add up to the real counts. That is a maximum-entropy fit, with 28
        unknowns for each kind of ship. It lands within about 1% of the counts. It is one answer that fits, not the only one, and the page says so.
      </p>

      <h2>Letting every ship decide</h2>
      <p>
        Closing a strait does not move traffic by a percentage. Each simulated ship is asked the same question a captain would be: wait, or go
        round? It takes whichever is sooner. Queues form at canals, because canals pass only so many ships a day. Ships that set off the wrong way turn back.
        Everything on the page, from fuel to money, is added up from what those ships did.
      </p>

      <h2>Then finding out it was wrong</h2>
      <p>
        The model was tested on two real events it had never seen, and nothing was adjusted afterwards. In the Red Sea crisis of 2024 it put {n(suez.model)} ships
        a day through Suez, and really there were {n(suez.real)}. At the Cape of Good Hope it found {capeFound}% of the surge: {n(cape.model)} a day, against {n(cape.real)}.
      </p>
      <p>
        On Hormuz in 2026 it did worse than a guess that nothing would change. It assumed that cargo which could not leave the Gulf was gone. In reality the
        ships went and found other work. That is a flaw in the idea, not in a setting, so it is <a href="/model/">published with the rest</a> instead of
        tuned away.
      </p>

      <h2>One sheet for globe and map</h2>
      <p>
        The globe does not cut to a map. It unrolls into one. The world is drawn as a sheet with a curvature, and the curvature goes from one to zero. The
        same formula runs on the graphics card for coasts, lanes, ships and the ring of longitudes, so they bend together. There is no 3D library. Each ship is a few
        numbers on a shared track, and its position at any moment is a formula, which is why you can drag through time in either direction.
      </p>

      <h2>Ships that reversed out of port</h2>
      <p>
        A port is joined to the nearest point on the lane network, which is sometimes behind the ship. On paper this costs a few miles. On screen, ships left port,
        changed their minds and doubled back. Now the last stretch is redrawn as a shortcut wherever no land is in the way, and corners are
        rounded. Each point keeps its original mile, so no figure moved.
      </p>
      <Shore port="Singapore" miles={90} />

      <h2>What it still gets wrong</h2>
      <ul>
        <li>It drains Malacca and overfills the Sunda Strait whenever ships are sent round Africa.</li>
        <li>Its ranges cover uncertain settings, not a wrong idea. For the Cape in 2024 the truth fell outside them.</li>
        <li>Ships come in one size per type, never meet weather, and never find a port full.</li>
        <li>Voyages that pass none of the 28 chokepoints are missing altogether.</li>
      </ul>

      <h2>Next</h2>
      <p>
        Let ships that lose their cargo look for other work, which is the Hormuz mistake. Fix how Malacca and Sunda share traffic. Neither can be tuned on the two
        test events, or they stop being tests.
      </p>
      <p>There is also a red switch on the front page. Please leave the cover down.</p>
      <p className="by">Made by <a href="https://mohak.codes">Mohak Mandwani</a>. <a href="https://github.com/17mohak/tensorport">Read the code</a>.</p>
    </main>
  );
}
