import type { CSSProperties } from "react";

/** A rolling counter. Digits turn on drums; anything else is printed between them. */
export function Drums({ text, label, quick }: { text: string; label?: string; quick?: boolean }) {
  return (
    <span className={`drums${quick ? " quick" : ""}`} role="img" aria-label={label ?? text}>
      {text.split("").map((c, i) => {
        // counted from the right, so 99 to 100 adds a drum on the left and the others keep turning
        const place = text.length - i;
        return /\d/.test(c)
          ? <span key={place} className="drum"><span style={{ "--digit": c, "--place": place } as CSSProperties}>{"0123456789".split("").map((d) => <span key={d}>{d}</span>)}</span></span>
          : <span key={place} className="plate">{c}</span>;
      })}
    </span>
  );
}
