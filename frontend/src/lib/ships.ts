/**
 * The five ship types and their colours. Order and keys follow ShipType.java.
 * Colours were chosen by search so that every pair stays apart for colour-blind readers (OKLab distance 14 or more),
 * and red is left free for the switch. On the map every ship is a white trail until its type is picked.
 */
export const SHIPS = [
  { key: "container", name: "Container ship", plural: "Container ships", colour: "#427ae7" },
  { key: "dry_bulk", name: "Bulk carrier", plural: "Bulk carriers", colour: "#48d394" },
  { key: "general_cargo", name: "General cargo ship", plural: "General cargo", colour: "#fdf720" },
  { key: "roro", name: "Car carrier", plural: "Car carriers", colour: "#dd9afb" },
  { key: "tanker", name: "Tanker", plural: "Tankers", colour: "#d27908" },
] as const;

/** One bit for each type. */
export const ALL_TYPES = 0b11111;

export const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
