import type { Run } from "@/lib/data";
import { date, week } from "@/lib/format";
import { Drums } from "./Drums";

type Props = {
  run: Run | null; day: number; pace: number; name: string; gate: number;
  onSeek: (day: number) => void; onPace: (pace: number) => void; onPlay: () => void;
};

const W = 1000, H = 84;

export function Timeline({ run, day, pace, name, gate, onSeek, onPace, onPlay }: Props) {
  const days = run?.days ?? 60, seen = run?.observed?.[gate - 1];
  const smooth = (v: number[]) => (seen ? week(v) : v); // real counts are noisy, so replays use a 7-day mean
  const normal = run ? smooth(run.normal[gate - 1]) : [], model = run ? smooth(run.model[gate - 1]) : [], real = seen ? smooth(seen) : null;
  const waiting = run?.closed.length ? run.closed.map((g) => run.waiting[g - 1]).reduce((a, b) => a.map((v, i) => v + b[i])) : [];
  const top = Math.max(1, ...normal, ...model, ...(real ?? [])) * 1.08, most = Math.max(...waiting, 0);
  const line = (v: number[]) => v.map((y, i) => `${i ? "L" : "M"}${(((i + 0.5) / days) * W).toFixed(1)} ${(H - (y / top) * H).toFixed(1)}`).join("");
  const now = Math.min(days - 1, Math.floor(day));
  const when = run?.day0 ? date(run.day0, day) : `Day ${Math.floor(day) + 1}`;
  const pct = (d: number) => `${(Math.min(d, days) / days) * 100}%`;
  return (
    <section className="timeline" aria-label="Timeline">
      <div className="transport">
        <button type="button" className="play" onClick={onPlay} aria-label={pace ? "Pause" : "Play"} disabled={!run}>
          <svg viewBox="0 0 12 12" aria-hidden>{pace ? <path d="M2 1h3v10H2zM7 1h3v10H7z" /> : <path d="M2 1l9 5-9 5z" />}</svg>
        </button>
        <output>{run?.day0 ? when : <>Day <Drums quick text={String(Math.floor(day) + 1).padStart(3, "0")} label={when} /></>}</output>
        <div className="steps" role="radiogroup" aria-label="Days per second">
          {[1, 2, 5].map((p) => (
            <label key={p}><input type="radio" name="pace" checked={pace === p} onChange={() => onPace(p)} /><span>{p}×</span></label>
          ))}
        </div>
        <p className="legend">
          <b>{name}</b>
          {!!run?.closed.length && <span><i className="line" />model {Math.round(model[now])}</span>}
          <span><i className="dashed" />{seen ? "normal" : run?.closed.length ? "as now" : "simulated"} {normal.length ? Math.round(normal[now]) : ""}</span>
          {real && <span><i className="dotted" />real {Math.round(real[now])}</span>}
          {most > 0 && <span><i className="bar" />{waiting[now].toLocaleString("en-GB")} in the queue</span>}
        </p>
      </div>
      <div className="chart">
        {run && run.closed.length > 0 && (
          <div className="shut" style={{ left: pct(run.from), width: `calc(${pct(run.to)} - ${pct(run.from)})` }}><span>{run.observed ? "ships staying away" : "closed"}</span></div>
        )}
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
          {most > 0 && waiting.map((v, i) => <rect key={i} x={(i / days) * W} width={W / days - 1} y={H - (v / most) * H * 0.55} height={(v / most) * H * 0.55} />)}
          <path className="normal" d={line(normal)} />
          {run && run.closed.length > 0 && <path className="model" d={line(model)} />}
          {real && <path className="real" d={line(real)} />}
        </svg>
        <div className="now" style={{ left: pct(day) }} />
        <input type="range" min={0} max={days - 0.01} step={0.05} value={Math.min(day, days - 0.01)} disabled={!run}
          aria-label="Day" aria-valuetext={when} onChange={(e) => onSeek(Number(e.target.value))} />
      </div>
      <footer>
        <span>Ships are simulated. Not for navigation.</span>
        <span>Counts: <a href="https://portwatch.imf.org">IMF PortWatch</a>. Lanes: <a href="https://github.com/eurostat/searoute">Eurostat SeaRoute</a>. Coast: <a href="https://www.naturalearthdata.com">Natural Earth</a>. Storms: <a href="https://www.gdacs.org">GDACS</a>. Waves: <a href="https://open-meteo.com">Open-Meteo</a></span>
        <span className="keys">Space plays, ← → step a day, M unrolls</span>
      </footer>
    </section>
  );
}
