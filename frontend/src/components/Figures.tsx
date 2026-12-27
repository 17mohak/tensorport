import type { Range, Run, Span } from "@/lib/data";
import { dollars, figure, short } from "@/lib/format";
import { fuelBill, lateGoods, sums } from "@/lib/money";
import { Drums } from "./Drums";

export type Move = { gate: number; name: string; before: number; after: number; seen: number | null };

type Props = { run: Run; range: Range | null; moves: Move[]; watch: number; onWatch: (gate: number) => void; onWorkings: () => void };

export function Figures({ run, range, moves, watch, onWatch, onWorkings }: Props) {
  const c = run.cost, { tonnes, days } = sums(c, range), bill = fuelBill(tonnes), late = lateGoods(days);
  return (
    <section className="panel figures" aria-label="Results">
      <h2>{run.observed ? "Extra cost, modelled" : "What it costs"}</h2>
      <div className="money">
        <Money key={run.key + "bill"} label="extra fuel" sum={bill} />
        <Money key={run.key + "late"} label="what the delay is worth" sum={late} />
        <button type="button" className="work" onClick={onWorkings}>Show the workings</button>
      </div>
      <div className="grid">
        <Big label="extra nautical miles" value={c.nm} span={range?.nm} />
        <Big label="extra ship-days" value={c.shipDays} span={range?.shipDays} />
        <Big label="tonnes of fuel" value={c.fuel} span={range?.fuel} />
        <Big label="tonnes of CO₂" value={c.co2} span={range?.co2} />
      </div>
      <p className="fates">
        <span><b>{c.diverted.toLocaleString("en-GB")}</b> took another way</span>
        <span><b>{c.waited.toLocaleString("en-GB")}</b> waited</span>
        <span><b>{c.cancelled.toLocaleString("en-GB")}</b> never sailed</span>
      </p>
      <table>
        <caption>{run.observed ? "Ships a day, last 60 days" : "Ships a day while closed"}</caption>
        <thead><tr><th scope="col">Elsewhere</th><th scope="col">{run.observed ? "before" : "now"}</th><th scope="col">model</th>{run.observed && <th scope="col">real</th>}</tr></thead>
        <tbody>
          {moves.map((m) => (
            <tr key={m.gate} className={m.gate === watch ? "on" : ""}>
              <th scope="row"><button type="button" aria-pressed={m.gate === watch} onClick={() => onWatch(m.gate)}>{m.name}</button></th>
              <td>{Math.round(m.before)}</td><td><b>{Math.round(m.after)}</b></td>{run.observed && <td><b>{Math.round(m.seen ?? 0)}</b></td>}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="note">
        {range ? "Ranges cover uncertain settings, not a wrong model. " : ""}{run.observed && run.closed[0] === 6
          ? "For Hormuz this model does worse than guessing that nothing changes."
          : "In the 2024 Red Sea test this model found about two thirds of the real rise at the Cape."} <a href="/model/">Every miss</a>
      </p>
    </section>
  );
}

function Money({ label, sum }: { label: string; sum: { low: number; mid: number; high: number } }) {
  const [digits, unit] = dollars(sum.mid).slice(1).split(" ");
  return (
    <div className="figure">
      <p><span aria-hidden>$</span><Drums text={digits} label={`${dollars(sum.mid)}, ${label}, estimated`} /><small aria-hidden>{unit}</small></p>
      <span className="label" aria-hidden>{label}, estimated</span>
      <span className="span">{dollars(sum.low)} to {dollars(sum.high)}</span>
    </div>
  );
}

function Big({ label, value, span }: { label: string; value: number; span?: Span }) {
  const f = figure(value);
  return (
    <div className="figure small">
      <p aria-label={`${f.digits} ${f.unit} ${label}`}><b>{f.digits}</b> {f.unit}</p>
      <span className="label" aria-hidden>{label}</span>
      <span className="span">{span ? `${short(span.low)} to ${short(span.high)}` : " "}</span>
    </div>
  );
}
