import { SHIPS } from "@/lib/ships";

/** One ship as it is drawn on the map: a light with a trail, in its type's colour. */
export function Mark({ type }: { type: number }) {
  const ink = SHIPS[type].colour;
  return (
    <svg className="glyph" viewBox="0 0 20 16" aria-hidden>
      <path d="M1 8L14 6.4V9.6Z" fill={ink} opacity={0.6} />
      <circle cx={15.5} cy={8} r={3} fill={ink} />
    </svg>
  );
}
