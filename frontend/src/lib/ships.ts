/**
 * The five ship types, each with its own shape and colour. Order and keys follow ShipType.java.
 * Colours were chosen by search so that every pair stays apart for colour-blind readers (OKLab distance 14 or more),
 * and red is left free for the switch. Shapes carry the type on their own when the ships are drawn in white.
 */
export const SHIPS = [
  { key: "container", name: "Container ship", plural: "Container ships", colour: "#427ae7" },
  { key: "dry_bulk", name: "Bulk carrier", plural: "Bulk carriers", colour: "#48d394" },
  { key: "general_cargo", name: "General cargo ship", plural: "General cargo", colour: "#fdf720" },
  { key: "roro", name: "Car carrier", plural: "Car carriers", colour: "#dd9afb" },
  { key: "tanker", name: "Tanker", plural: "Tankers", colour: "#d27908" },
] as const;

export const ALL_TYPES = 0b11111;

/** The same outlines the shader draws, bow up, for legends and cards. Units run from -10 to 10. */
export const OUTLINES = [
  "M-4 10V-5L0-10L4-5V10Z M-4 0H4 M-4 5H4", // blunt bow and stacked rows
  "M0-10L5 0L0 10L-5 0Z", // a lozenge
  "M0-9L6 8H-6Z", // a wedge
  "M-6-6H6V6H-6Z", // a box
  "M-4-6A4 4 0 0 1 4-6V6A4 4 0 0 1-4 6Z", // a capsule
];

export const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
