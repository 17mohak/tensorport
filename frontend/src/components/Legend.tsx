import { ALL_TYPES, SHIPS } from "@/lib/ships";
import { Mark } from "./Mark";

type Props = { lit: number; marks: number | null; onLit: (mask: number) => void; onTry: (mask: number) => void };

/** Names the ship types. All are white until one is picked; pointing at one shows it for as long as you point. */
export function Legend({ lit, marks, onLit, onTry }: Props) {
  return (
    <section className="ships" aria-label="Ship types">
      <div className="types">
        {SHIPS.map((s, i) => {
          const on = !!(lit >> i & 1);
          return (
            <button key={s.key} type="button" aria-pressed={on} title={on ? `Stop colouring ${s.plural.toLowerCase()}` : `Colour ${s.plural.toLowerCase()}`}
              onClick={() => onLit(lit ^ (1 << i))}
              onPointerEnter={(e) => e.pointerType === "mouse" && onTry(1 << i)} onPointerLeave={() => onTry(0)}
              onFocus={(e) => e.target.matches(":focus-visible") && onTry(1 << i)} onBlur={() => onTry(0)}>
              <Mark type={i} />{s.plural}
            </button>
          );
        })}
      </div>
      <div className="steps" role="radiogroup" aria-label="How ships are drawn">
        <label><input type="radio" name="ink" checked={lit === 0} onChange={() => onLit(0)} /><span>White</span></label>
        <label><input type="radio" name="ink" checked={lit === ALL_TYPES} onChange={() => onLit(ALL_TYPES)} /><span>Colour</span></label>
      </div>
      {marks && <span className="one">1 light = {marks} ships</span>}
    </section>
  );
}
