import { ARSENAL, type Tool } from "@/lib/chaos/weapons";

/** Line drawings, 24 units square, in the hand of the ship marks. */
const DRAWN: Record<Tool, string> = {
  missile: "M5 19L16 8M16 8C17 5 19 4 21 3C20 5 19 7 16 8M8 13L5 13L3 16L8 16M11 16L11 19L8 21L8 16",
  nuke: "M12 21V13M9 21H15M5 10C5 5 8 3 12 3S19 5 19 10C19 13 15 13 12 13S5 13 5 10M8 16H16",
  cluster: "M12 3V8M12 8L9 6M12 8L15 6M5 12V17M5 17L3 15M5 17L7 15M19 12V17M19 17L17 15M19 17L21 15M12 15V20M12 20L10 18M12 20L14 18",
  asteroid: "M4 15A5 5 0 1 0 14 15A5 5 0 1 0 4 15M12 10L20 3M14 13L21 8M9 9L14 3M7 14H8M10 17H11",
  meteors: "M4 10L10 4M3 17L11 9M9 20L17 12M16 20L21 15M4 10H4.1M3 17H3.1M9 20H9.1M16 20H16.1",
  laser: "M12 2V17M8 5L12 2L16 5M12 17L7 21M12 17L17 21M12 17V22M9 17H15",
  mines: "M7 13A5 5 0 1 0 17 13A5 5 0 1 0 7 13M12 8V4M12 18V22M7 13H3M17 13H21M8.5 9.5L6 7M15.5 9.5L18 7M8.5 16.5L6 19M15.5 16.5L18 19",
  submarine: "M3 14C3 11 6 10 9 10H17C20 10 21 12 21 14S20 18 17 18H9C6 18 3 17 3 14M10 10V6H14V10M14 6H17M7 14H7.1M11 14H11.1M15 14H15.1",
  warships: "M2 15H22L19 20H6ZM7 15V11H15V15M10 11V6M10 7L14 9M17 15V13H20",
  hurricane: "M9 12A3 3 0 1 0 15 12A3 3 0 1 0 9 12M15 11C16 6 12 3 6 4M9 13C8 18 12 21 18 20",
  volcano: "M3 21L9 11H15L21 21ZM12 11V7M9 8C6 8 6 4 9 4C10 2 14 2 15 4C18 4 18 8 15 8M9 11L10 14L12 12L14 15L15 11",
  tsunami: "M2 19C6 19 8 15 8 11C8 6 12 4 16 5C13 6 13 10 16 11C14 13 14 19 22 19M2 22H22",
  clean: "M3 12A9 5 0 1 0 21 12A9 5 0 1 0 3 12M12 8C14 11 15 12 15 13.5A3 3 0 0 1 9 13.5C9 12 10 11 12 8",
};

type Props = { tool: Tool; onTool: (t: Tool) => void; /** How many of each are left in a challenge. Null when there is no limit. */ left: Partial<Record<Tool, number>> | null };

/** One of thirteen things a click can do, in sets. Radio buttons underneath, so arrow keys and screen readers work. */
export function Arsenal({ tool, onTool, left }: Props) {
  const sets = [...new Set(ARSENAL.map((w) => w.set))];
  return (
    <div className="arsenal" role="radiogroup" aria-label="What a click does">
      {sets.map((set) => (
        <div key={set} role="group" aria-label={set}>
          {ARSENAL.filter((w) => w.set === set).map((w) => (
            <label key={w.id} title={`${w.name} (${w.key.toUpperCase()}). ${w.does}`}>
              <input type="radio" name="chaos-tool" checked={tool === w.id} disabled={!!left && !left[w.id]} onChange={() => onTool(w.id)} />
              <span><svg viewBox="0 0 24 24" aria-hidden><path d={DRAWN[w.id]} /></svg>{w.name}{!!left?.[w.id] && left[w.id]! < Infinity && <b aria-label={`${left[w.id]} left`}>{left[w.id]}</b>}</span>
            </label>
          ))}
        </div>
      ))}
    </div>
  );
}
