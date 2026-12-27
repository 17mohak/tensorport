/** Splits a number into figures and a unit word, to three figures at most: 4,085 / 6.2 + million. */
export function figure(v: number): { digits: string; unit: string } {
  const a = Math.abs(v), sign = v < 0 ? "−" : "";
  if (a >= 1e6) return { digits: sign + trim(a / 1e6), unit: "million" };
  if (a >= 1e4) return { digits: sign + trim(a / 1e3), unit: "thousand" };
  return { digits: sign + Math.round(a).toLocaleString("en-GB"), unit: "" };
}

function trim(v: number): string {
  return v >= 100 ? Math.round(v).toString() : v >= 10 ? v.toFixed(1) : v.toFixed(2);
}

export function short(v: number): string {
  const f = figure(v);
  return f.digits + (f.unit === "million" ? "m" : f.unit === "thousand" ? "k" : "");
}

export function date(iso: string, plusDays = 0): string {
  const d = new Date(iso.slice(0, 10) + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + Math.floor(plusDays));
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** Mean of the seven days ending at each day. */
export function week(v: number[]): number[] {
  return v.map((_, i) => {
    const w = v.slice(Math.max(0, i - 6), i + 1);
    return w.reduce((a, b) => a + b, 0) / w.length;
  });
}

export function mean(v: number[], from: number, to: number): number {
  const w = v.slice(Math.max(0, Math.floor(from)), Math.floor(to));
  return w.length ? w.reduce((a, b) => a + b, 0) / w.length : 0;
}

/** Dollars in words: $840 million, $1.24 billion. */
export function dollars(v: number): string {
  if (v >= 999.5e6) return `$${trim(v / 1e9)} billion`;
  if (v >= 999.5e3) return `$${trim(v / 1e6)} million`;
  return `$${(v >= 1e4 ? Math.round(v / 1e3) * 1e3 : Math.round(v / 10) * 10).toLocaleString("en-GB")}`;
}
