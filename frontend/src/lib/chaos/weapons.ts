/** The arsenal. Every figure here is a rule of the game, not a fact. */

export type Weapon = "missile" | "nuke" | "cluster" | "asteroid" | "meteors" | "laser" | "mines" | "submarine" | "warships" | "hurricane" | "volcano" | "tsunami";
export type Tool = Weapon | "clean";

export const ARSENAL: { id: Tool; name: string; set: string; key: string; does: string }[] = [
  { id: "missile", name: "Missile", set: "Missiles", key: "1", does: "Shuts 150 miles of water for 15 days." },
  { id: "nuke", name: "Nuke", set: "Missiles", key: "2", does: "Shuts 300 miles of water for 30 days." },
  { id: "cluster", name: "Cluster", set: "Missiles", key: "3", does: "Seven small warheads, spread wide." },
  { id: "asteroid", name: "Asteroid", set: "Space", key: "4", does: "Shuts 800 miles of water for 90 days. At sea it raises a tsunami." },
  { id: "meteors", name: "Meteors", set: "Space", key: "5", does: "Ten strikes, scattered. No telling where." },
  { id: "laser", name: "Laser", set: "Space", key: "6", does: "Hold and drag to burn a line." },
  { id: "mines", name: "Mines", set: "Sea", key: "7", does: "Nobody knows they are there until a ship finds one." },
  { id: "submarine", name: "Submarine", set: "Sea", key: "8", does: "Hunts the nearest ship for 30 days." },
  { id: "warships", name: "Warships", set: "Sea", key: "9", does: "Sail from the nearest port and blockade. They also hunt submarines and clear mines." },
  { id: "hurricane", name: "Hurricane", set: "Nature", key: "0", does: "Wanders west, then turns for the pole. Land kills it." },
  { id: "volcano", name: "Volcano", set: "Nature", key: "-", does: "Erupts for 40 days. The ash drifts on the wind." },
  { id: "tsunami", name: "Tsunami", set: "Nature", key: "=", does: "Harmless in deep water. Ports it reaches shut for 14 days." },
  { id: "clean", name: "Clean up", set: "Help", key: "c", does: "Click near oil to send a crew." },
];

/** What a blast does: water shut in nautical miles and days, and its size to look at, a nuke being 1. Below 0 there is no cloud. */
export const BLASTS = {
  missile: { nm: 150, days: 15, size: 0.55 },
  nuke: { nm: 300, days: 30, size: 1 },
  warhead: { nm: 110, days: 12, size: 0.42 },
  asteroid: { nm: 800, days: 90, size: 2.5 },
  meteor: { nm: 90, days: 10, size: 0.34 },
  burn: { nm: 110, days: 20, size: -0.4 },
  eruption: { nm: 120, days: 40, size: 0.85 },
  torpedo: { nm: 0, days: 0, size: 0.2 },
} as const;
export type Blast = keyof typeof BLASTS;

export const RULES = {
  hurricane: { nm: 300, days: 12, wrecks: 100, chance: 0.05 }, // reach at full strength, days at sea, and a ship's chance of going down each day near the eye
  volcano: { ash: 420, days: 40 },
  mines: { nm: 90, days: 75, chance: 0.35 },
  submarine: { nm: 160, days: 30, knots: 18, sees: 900, fires: 60, reload: 0.8 },
  warships: { nm: 200, days: 45, knots: 25, groups: 3, hunts: 350, sweep: 4 },
  tsunami: { knots: 250, floods: 3500, shut: 1500, days: 14, far: 11_000 }, // it shuts all the ports it will reach once it has gone `shut` miles
};
