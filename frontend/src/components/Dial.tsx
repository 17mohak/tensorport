import type { CSSProperties } from "react";
import { figure } from "@/lib/format";

const SWEEP = 250;
const shown = (v: number) => (v < 10 ? v.toFixed(1) : figure(v).digits);

type Props = { name?: string; value: number; mark: number; max?: number; says: string };

/** A round gauge. The needle starts at the mark, a triangle, and swings to the value. */
export function Dial({ name, value, mark, max = 100, says }: Props) {
  const angle = (v: number) => -SWEEP / 2 + (Math.min(max, Math.max(0, v)) / max) * SWEEP;
  return (
    <figure className="dial">
      <svg viewBox="-100 -100 200 172" role="img" aria-label={says}>
        {Array.from({ length: 21 }, (_, i) => (
          <line key={i} y1={-94} y2={i % 4 ? -86 : -78} stroke="#fff" strokeWidth={i % 4 ? 1.4 : 3} transform={`rotate(${-SWEEP / 2 + (i / 20) * SWEEP})`} />
        ))}
        {Array.from({ length: 6 }, (_, i) => {
          const v = (i / 5) * max, a = ((angle(v) - 90) * Math.PI) / 180;
          return <text key={i} x={(Math.cos(a) * 62).toFixed(2)} y={(Math.sin(a) * 62 + 5).toFixed(2)} textAnchor="middle" fontSize={14} fill="#c4c4c4">{v}</text>;
        })}
        <path d="M0-76l-7 13h14z" fill="#000" stroke="#fff" strokeWidth={1.8} transform={`rotate(${angle(mark)})`} />
        <g className="needle" data-at={angle(value).toFixed(2)} style={{ "--from": `${angle(mark)}deg`, "--to": `${angle(value)}deg` } as CSSProperties}>
          <path d="M-3.6 14L-1.4-88H1.4L3.6 14Z" fill="#fff" />
        </g>
        <circle r={8} fill="#000" stroke="#fff" strokeWidth={2.4} />
        <rect x={-33} y={34} width={66} height={32} fill="#fff" />
        <text y={58.5} textAnchor="middle" fontSize={24} fontWeight={700} fill="#000">{shown(value)}</text>
      </svg>
      {name && <figcaption>{name}</figcaption>}
    </figure>
  );
}
