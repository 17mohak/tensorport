import { OUTLINES, SHIPS } from "@/lib/ships";

/** One ship type as it is drawn on the map. */
export function Mark({ type, coloured }: { type: number; coloured: boolean }) {
  const ink = coloured ? SHIPS[type].colour : "#fff";
  return <svg className="glyph" viewBox="-11 -11 22 22" aria-hidden><path d={OUTLINES[type]} fill={ink} stroke={type ? "none" : "#000"} strokeWidth={1.6} /></svg>;
}
