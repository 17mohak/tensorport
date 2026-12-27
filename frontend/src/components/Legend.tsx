import { SHIPS } from "@/lib/ships";
import { Mark } from "./Mark";

type Props = { shown: number; coloured: boolean; marks: number | null; onShown: (mask: number) => void; onColoured: (on: boolean) => void };

/** Names each shape, hides or shows a type, and swaps between coloured and white ships. */
export function Legend({ shown, coloured, marks, onShown, onColoured }: Props) {
  return (
    <section className="ships" aria-label="Ship types">
      <div className="types">
        {SHIPS.map((s, i) => (
          <button key={s.key} type="button" aria-pressed={!!(shown >> i & 1)} title={shown >> i & 1 ? `Hide ${s.plural.toLowerCase()}` : `Show ${s.plural.toLowerCase()}`} onClick={() => onShown(shown ^ (1 << i))}>
            <Mark type={i} coloured={coloured} />{s.plural}
          </button>
        ))}
      </div>
      <div className="steps" role="radiogroup" aria-label="How ships are drawn">
        <label><input type="radio" name="ink" checked={coloured} onChange={() => onColoured(true)} /><span>Colour</span></label>
        <label><input type="radio" name="ink" checked={!coloured} onChange={() => onColoured(false)} /><span>White</span></label>
      </div>
      {marks && <span className="one">1 mark = {marks} ships</span>}
    </section>
  );
}
