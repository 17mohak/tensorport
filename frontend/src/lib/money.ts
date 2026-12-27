import type { Range } from "./data";

/**
 * Every outside figure behind a sum of money, with where it comes from and when it was read.
 * To update one, change it here: the page and its workings both read this file.
 */
export const SOURCES = {
  fuel: {
    low: 642, mid: 776, high: 827,
    what: "Low-sulphur ship fuel, dollars a tonne on 26 December 2026: Singapore. Range: Rotterdam to Shanghai.",
    from: "bunkerfuelprices.com, indicative delivered prices", href: "https://bunkerfuelprices.com/",
  },
  day: {
    low: 0.006, mid: 0.0135, high: 0.021,
    what: "What one day in transit is worth, as a share of the goods' value. The study gives 0.6% to 2.1%; the middle is used.",
    from: "Hummels and Schaur, Time as a Trade Barrier, American Economic Review, 2013", href: "https://econpapers.repec.org/RePEc:aea:aecrev:v:103:y:2013:i:7:p:2935-59",
  },
  box: {
    value: 54_500,
    what: "Average value of the goods in a twenty-foot container, in dollars, in 2020.",
    from: "Port Economics, Management and Policy, from UNCTAD trade figures", href: "https://porteconomicsmanagement.org/pemp/contents/part1/maritime-shipping-and-international-trade/value-containerized-trade/",
  },
  boxes: {
    low: 5_000, mid: 6_500, high: 7_999,
    what: "Containers on one ship: the size class whose fuel use the model takes from the IMO, 5,000 to 7,999.",
    from: "Fourth IMO GHG Study 2020, Table 35", href: "https://www.imo.org/en/ourwork/environment/pages/fourth-imo-greenhouse-gas-study-2020.aspx",
  },
  full: {
    low: 0.6, mid: 0.7, high: 0.85,
    what: "Share of those containers that carry goods.",
    from: "My assumption, no source", href: null,
  },
} as const;

export type Sum = { low: number; mid: number; high: number };

const times = (a: Sum, b: Sum): Sum => ({ low: a.low * b.low, mid: a.mid * b.mid, high: a.high * b.high });

/** Dollars for extra fuel. */
export function fuelBill(tonnes: Sum): Sum {
  return times(tonnes, SOURCES.fuel);
}

/** Value of the goods on one container ship, in dollars. */
export function cargoOnShip(): Sum {
  const { boxes, full, box } = SOURCES;
  const v = times(boxes, full);
  return { low: v.low * box.value, mid: v.mid * box.value, high: v.high * box.value };
}

/** What the lost days are worth to whoever is waiting for the containers. Not cash paid, and not added to the fuel. */
export function lateGoods(containerShipDays: Sum): Sum {
  return times(times(containerShipDays, cargoOnShip()), SOURCES.day);
}

/** The model's own figure when no range has come in yet. */
export const flat = (v: number): Sum => ({ low: v, mid: v, high: v });

export function sums(cost: { fuel: number; containerDays: number }, range: Range | null) {
  const fuel = range?.fuel ?? flat(cost.fuel), days = range?.containerDays ?? flat(cost.containerDays);
  return { tonnes: { ...fuel, mid: cost.fuel }, days: { ...days, mid: cost.containerDays } };
}
