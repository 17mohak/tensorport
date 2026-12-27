import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Logo } from "@/components/Logo";
import { NAME } from "@/lib/name";
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: `How wrong is it? ${NAME}`,
  description: "How the model works, what it was tested on, and every miss.",
};

type Row = { gate: number; name: string; before: number; after: number; predicted: number; low: number; high: number };
type Score = { model: number; unchanged: number; chokepoints: number };
type Report = { event: { gate: number }; shareAvoiding: number[]; rows: Row[]; all: Score; moved: Score };

const reports = JSON.parse(readFileSync(join(process.cwd(), "public/data/backtest.json"), "utf8")) as Record<"redSea" | "redSeaTotal" | "hormuz", Report>;
const row = (r: Report, gate: number) => r.rows[gate - 1];
const n = (v: number) => v.toFixed(v < 10 ? 1 : 0);

export default function ModelPage() {
  const { redSea, redSeaTotal, hormuz } = reports;
  const cape = row(redSea, 7), suez = row(redSea, 1), sunda = row(redSea, 19), malacca = row(redSea, 5), malaccaH = row(hormuz, 5);
  const found = Math.round((100 * (cape.predicted - cape.before)) / (cape.after - cape.before));
  return (
    <main className="paper">
      <Link className="back" href="/"><Logo />{NAME}</Link>
      <h1>It finds {found}% of the Cape’s real surge, and misreads Hormuz</h1>
      <p>
        The model was fitted to ordinary traffic. Then it was told one thing about each real event: how many ships stopped using the
        troubled strait. It had to say what happened everywhere else. Nothing was adjusted after seeing the answers.
      </p>

      <h2>The Red Sea, 2024</h2>
      <div className="verdict">
        <div><b>{n(cape.predicted)} / {n(cape.after)}</b><span>ships a day at the Cape, model and real. Before: {n(cape.before)}</span></div>
        <div><b>{n(suez.predicted)} / {n(suez.after)}</b><span>at Suez, model and real. Before: {n(suez.before)}</span></div>
        <div><b>{redSea.moved.model.toFixed(1)}</b><span>average miss in ships a day at the {redSea.moved.chokepoints} chokepoints that moved most. Guessing “no change” misses by {redSea.moved.unchanged.toFixed(1)}</span></div>
      </div>
      <p>
        <strong>Where it fails:</strong> it sends ships bound for the Cape through the Sunda Strait ({n(sunda.predicted)} a day, really {n(sunda.after)}) and
        drains Malacca ({n(malacca.predicted)}, really {n(malacca.after)}). Over all {redSea.all.chokepoints} other chokepoints it misses by {redSea.all.model.toFixed(1)} ships
        a day, no better than guessing that nothing changes ({redSea.all.unchanged.toFixed(1)}).
      </p>
      <p>Told instead that every ship stays away, it puts {n(row(redSeaTotal, 7).predicted)} a day at the Cape.</p>
      <Misses report={redSea} />

      <h2>Hormuz, 2026</h2>
      <p>
        <strong>The model does worse than guessing that nothing changes</strong>: it misses by {hormuz.all.model.toFixed(1)} ships a day, against {hormuz.all.unchanged.toFixed(1)}.
        It treats cargo that cannot leave the Gulf as gone. In reality ships found other work, so Malacca fell from {n(malaccaH.before)} to {n(malaccaH.after)} a day,
        not to {n(malaccaH.predicted)}.
      </p>
      <Misses report={hormuz} />

      <h2>How it works</h2>
      <ul>
        <li><strong>Lanes.</strong> 16,159 points and 31,686 lanes. Over 4,381 port pairs, half the distances are within 3% of the US government’s published tables.</li>
        <li><strong>Voyages.</strong> PortWatch counts ships at 28 chokepoints but not where they are going. The model picks the voyages closest to a simple trade pattern, busy ports trading more and distant ones less, that still add up to the counts. Other sets of voyages would fit as well.</li>
        <li><strong>Ships.</strong> Each one sails, queues at canals and, when a chokepoint shuts, takes whichever is sooner: a detour or the wait. If the detour is over three times the normal voyage and the wait over 30 days, it does not sail.</li>
        <li><strong>Fuel.</strong> Speed and daily burn come from the Fourth IMO Greenhouse Gas Study. Burn rises with the cube of speed.</li>
      </ul>

      <h2>What to keep in mind</h2>
      <ul>
        <li>The ranges cover uncertain settings, not a wrong model. For the Cape in 2024 the range was {n(cape.low)} to {n(cape.high)}, and the truth was {n(cape.after)}.</li>
        <li>Voyages that pass none of the 28 chokepoints are not modelled.</li>
        <li>Ships know when a closure you set will end. In the replays they do not.</li>
        <li>Ship sizes, weather and port congestion are left out. One typical size stands for each ship type.</li>
        <li>
          The live map is fitted to the last four weeks counted, not to 2023. Ships that already keep out of the Red Sea stay out when something
          else closes. The tests above were run without that rule, so they do not vouch for it.
        </li>
        <li>Money is an estimate built on outside figures. Each one, with its date and source, is under “Show the workings” on the map.</li>
      </ul>
    </main>
  );
}

/** The chokepoints that moved most, in reality or in the model, so its false alarms show too. */
function Misses({ report }: { report: Report }) {
  const change = (v: number, r: Row) => v - r.before;
  const size = (r: Row) => Math.max(Math.abs(change(r.after, r)), Math.abs(change(r.predicted, r)));
  const rows = report.rows.filter((r) => r.gate !== report.event.gate && r.before >= 2).sort((a, b) => size(b) - size(a)).slice(0, 12);
  const most = size(rows[0]) * 1.05;
  const x = (v: number) => `${(50 + (v / most) * 50).toFixed(2)}%`;
  const signed = (v: number) => (Math.abs(v) < 0.5 ? "0" : (v > 0 ? "+" : "−") + Math.abs(v).toFixed(0));
  return (
    <>
      <p className="key">
        <span><svg viewBox="0 0 18 12" aria-hidden><circle cx="9" cy="6" r="4" fill="#fff" /></svg>real change</span>
        <span><svg viewBox="0 0 18 12" aria-hidden><circle cx="9" cy="6" r="3.5" fill="none" stroke="#fff" /></svg>model</span>
        <span>ships a day, the 12 largest changes</span>
      </p>
      <table className="misses">
        <thead><tr><th scope="col">Chokepoint</th><th className="plot" /><th scope="col" style={{ textAlign: "right" }}>before</th><th scope="col" style={{ textAlign: "right" }}>real</th><th scope="col" style={{ textAlign: "right", paddingRight: 0 }}>model</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.gate}>
              <th scope="row">{r.name}</th>
              <td className="plot">
                <svg aria-hidden>
                  <line x1="50%" x2="50%" y1="-8" y2="30" stroke="#444" />
                  <line x1={x(change(r.after, r))} x2={x(change(r.predicted, r))} y1="11" y2="11" stroke="#777" />
                  <circle cx={x(change(r.after, r))} cy="11" r="4" fill="#fff" />
                  <circle cx={x(change(r.predicted, r))} cy="11" r="4" fill="#000" stroke="#fff" />
                </svg>
              </td>
              <td>{n(r.before)}</td><td>{signed(change(r.after, r))}</td><td>{signed(change(r.predicted, r))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
