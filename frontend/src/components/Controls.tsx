import type { Ask, Live, Run, Target, World } from "@/lib/data";
import { DURATIONS } from "@/lib/data";
import { date } from "@/lib/format";
import { Dial } from "./Dial";

type Props = {
  world: World | null; live: Live | null; target: Target; run: Run | null; busy: boolean; trouble: string | null;
  hover: number | null; first: Ask; can: (ask: Ask) => boolean; onTour: () => void; onToggle: (gate: number) => void; onTarget: (t: Target) => void;
};

export function Controls({ world, live, target, run, busy, trouble, hover, first, can, onTour, onToggle, onTarget }: Props) {
  const ask = target.kind === "ask" ? target.ask : null;
  const set = (part: Partial<Ask>) => ask && onTarget({ kind: "ask", ask: { ...ask, ...part } });
  const offer = (part: Partial<Ask>) => !!ask && can({ ...ask, ...part });
  // without an engine only prepared closures are offered: one chokepoint at a time, at full strength
  const both = !ask || !world || world.chokepoints.some((c) => !ask.close.includes(c.id) && can({ ...ask, close: [...ask.close, c.id] }));
  const about = hover !== null ? world?.chokepoints[hover - 1] : undefined;
  return (
    <section className="panel controls" aria-label="Scenario">
      {about && world ? <About c={about} world={world} live={live} /> : (
        <>
          <div className="row">
            <h2>{target.kind === "replay" ? "Replaying" : ask ? "Closed" : "Choose a chokepoint"}</h2>
            <span className="state" role="status">{busy ? "Simulating" : ""}</span>
          </div>
          {target.kind === "replay" ? (
            <Replay id={target.id} run={run} />
          ) : (
            <>
              {!ask && <p className="note">Close one to see what it would cost on top of today. Click it on the map, or pick from the list.</p>}
              {ask && (
                <ul className="chips">
                  {ask.close.map((g) => (
                    <li key={g}>
                      <button type="button" onClick={() => onToggle(g)} aria-label={`Reopen ${world?.chokepoints[g - 1].name}`}>
                        {world?.chokepoints[g - 1].name}<b aria-hidden>×</b>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <select aria-label="Close a chokepoint" value="" onChange={(e) => onToggle(Number(e.target.value))} disabled={!world}>
                <option value="" disabled>{!ask ? "Close a chokepoint" : both ? "Close another" : "Close a different one"}</option>
                {world?.chokepoints.filter((c) => !ask?.close.includes(c.id)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </>
          )}
          {ask && (
            <div className="knobs">
              <fieldset>
                <legend>For how many days</legend>
                <div className="steps">
                  {DURATIONS.map((d) => (
                    <label key={d}><input type="radio" name="days" checked={ask.days === d} disabled={ask.days !== d && !offer({ days: d })} onChange={() => set({ days: d })} /><span>{d}</span></label>
                  ))}
                </div>
              </fieldset>
              {[25, 50, 75].some((d) => offer({ share: d })) && <fieldset>
                <legend>Ships that stay away</legend>
                <div className="steps">
                  {[25, 50, 75, 100].map((d) => (
                    <label key={d}><input type="radio" name="share" checked={ask.share === d} onChange={() => set({ share: d })} /><span>{d}%</span></label>
                  ))}
                </div>
              </fieldset>}
              {[5, 10, 20].some((d) => offer({ speed: d })) && <fieldset>
                <legend>Extra speed on the detour</legend>
                <div className="steps">
                  {[0, 5, 10, 20].map((d) => (
                    <label key={d}><input type="radio" name="speed" checked={ask.speed === d} onChange={() => set({ speed: d })} /><span>{d ? `+${d}%` : "none"}</span></label>
                  ))}
                </div>
              </fieldset>}
            </div>
          )}
          {trouble && <p className="trouble" role="alert">{trouble}</p>}
          <div className="replays">
            {!ask && target.kind === "normal" && (
              <button type="button" className="solid" onClick={() => onTarget({ kind: "ask", ask: first })}>Close Suez for 30 days</button>
            )}
            {(["red-sea", "hormuz"] as const).filter((id) => target.kind !== "replay" || target.id !== id).map((id) => (
              <button key={id} type="button" onClick={() => onTarget({ kind: "replay", id })}>
                {id === "red-sea" ? "Replay the Red Sea, 2023–24" : "Replay Hormuz, 2026"}
              </button>
            ))}
            {target.kind === "normal" && <button type="button" onClick={onTour}>Show me round</button>}
            {target.kind !== "normal" && <button type="button" onClick={() => onTarget({ kind: "normal" })}>Back to today</button>}
          </div>
        </>
      )}
    </section>
  );
}

function Replay({ id, run }: { id: string; run: Run | null }) {
  const from = run?.day0 ? date(run.day0, run.from) : "";
  return (
    <p className="note">
      {id === "red-sea"
        ? `From ${from}, ships began leaving Bab el-Mandeb after attacks on merchant ships.`
        : `From ${from}, traffic through Hormuz collapsed.`}{" "}
      Each day the model is told only how many ships stayed away. The dotted line is what really happened elsewhere.
    </p>
  );
}

function About({ c, world, live }: { c: World["chokepoints"][number]; world: World; live: Live | null }) {
  const now = live?.traffic.find((t) => t.gate === c.id)?.perDay ?? c.latest;
  const waves = live?.sea.find((s) => s.gate === c.id)?.waves;
  const max = [10, 50, 100, 250, 500].find((m) => m >= Math.max(now, c.usual)) ?? 500;
  const top = Math.max(...c.weeks), n = c.weeks.length;
  const path = c.weeks.map((v, i) => `${i ? "L" : "M"}${((i / (n - 1)) * 240).toFixed(1)} ${(50 - (v / top) * 48).toFixed(1)}`).join("");
  return (
    <>
      <h2>{c.name}</h2>
      <Dial key={c.id} value={now} mark={c.usual} max={max} says={`${now} ships a day last week, ${c.usual} in 2023`} />
      <p className="note">Ships a day. Needle: week to {date(live?.trafficTo ?? world.historyTo)}. Triangle: 2023.</p>
      <svg className="spark" viewBox="0 0 240 52" preserveAspectRatio="none" role="img" aria-label={`Weekly traffic since 2019, peak ${Math.round(top)} a day`}>
        <path d={path} />
      </svg>
      <p className="ends"><span>2019</span><span>counted by PortWatch</span><span>{world.historyTo.slice(0, 4)}</span></p>
      <dl>
        <div><dt>Normal, 2023</dt><dd>{c.usual.toFixed(c.usual < 10 ? 1 : 0)}</dd></div>
        {waves != null && live?.seaAt && <div><dt>Waves, {date(live.seaAt)}</dt><dd>{waves.toFixed(1)} m</dd></div>}
      </dl>
    </>
  );
}
