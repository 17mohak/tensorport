import type { Run } from "@/lib/data";
import { dollars } from "@/lib/format";
import { SOURCES } from "@/lib/money";

/** 0 is off. The order is also the order of the captions. */
export type Step = 0 | 1 | 2 | 3;
type Props = { step: Step; run: Run | null; busy: boolean; onClose: () => void; onNext: (step: Step) => void; onEnd: () => void };

/** The first minute on the live map: it shuts Suez for you, then points at the bill. */
export function Tour({ step, run, busy, onClose, onNext, onEnd }: Props) {
  if (!step) return null;
  const shut = !!run?.closed.length;
  return (
    <section className="tour" aria-label="A short tour" aria-live="polite">
      {step === 1 && <>
        <h2>An ordinary day at sea</h2>
        <p>Each light is {run?.oneMarkIs ?? 9} ships, simulated and fitted to the last four weeks of real counts. Nothing is on fire yet.</p>
        <div><button type="button" className="solid" onClick={onClose} disabled={!run || busy}>Close the Suez Canal</button><button type="button" onClick={onEnd}>I’ll find my own way</button></div>
      </>}
      {step === 2 && <>
        <h2>{shut ? `Suez is shut for ${Math.round(run!.to - run!.from)} days` : "Shutting Suez"}</h2>
        <p>Ships now wait or go round Africa, whichever is sooner. The bright lanes are the long way round.</p>
        <div><button type="button" className="solid" onClick={() => onNext(3)} disabled={!shut || busy}>Who pays for that?</button><button type="button" onClick={onEnd}>Leave me to it</button></div>
      </>}
      {step === 3 && run && <>
        <h2>About {dollars(run.cost.fuel * SOURCES.fuel.mid)} in extra fuel</h2>
        <p>The full bill is on the right. “Show the workings” explains every figure, including the one that is a guess. To close something else, press any square on the map.</p>
        <div><button type="button" className="solid" onClick={onEnd}>Carry on</button></div>
      </>}
    </section>
  );
}
