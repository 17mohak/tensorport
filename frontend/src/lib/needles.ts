/**
 * Lets the pointer act as a magnet on the landing page's gauges: needles lean towards it, and lose their heads when it
 * is right above them. Only the needles move. The printed numbers are the data and are never touched.
 */
type Needle = { el: SVGGElement; svg: SVGSVGElement; rest: number; at: number; speed: number; kick: number; until: number; loose: boolean };

const RAD = Math.PI / 180;
const REACH = 2.3; // how far the pull is felt, in dial radii
const turnTo = (from: number, to: number) => ((((to - from) % 360) + 540) % 360) - 180;

export function magnetise(root: HTMLElement, onFuss: (on: boolean) => void): () => void {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return () => {};
  const needles = [...root.querySelectorAll<SVGGElement>(".needle")].map((el): Needle => {
    const rest = Number(el.dataset.at);
    return { el, svg: el.ownerSVGElement!, rest, at: rest, speed: 0, kick: 0, until: 0, loose: false };
  });
  let x = -1e5, y = -1e5, frame = 0, last = 0, fuss = 0, told = false;

  /** Takes a needle over from its CSS animation, from wherever it has got to. */
  const free = (n: Needle) => {
    if (n.loose) return;
    const m = new DOMMatrix(getComputedStyle(n.el).transform);
    n.at = Math.atan2(m.b, m.a) / RAD;
    n.speed = 0;
    n.loose = true;
    n.el.style.animation = "none";
  };

  const step = (now: number) => {
    const dt = Math.min(0.032, Math.max(0.001, (now - last) / 1000));
    last = now;
    let busy = false;
    for (const n of needles) {
      const b = n.svg.getBoundingClientRect(), r = b.width / 2, dx = x - b.left - r, dy = y - b.top - r, far = Math.hypot(dx, dy) / r;
      if (far < 0.95) {
        free(n);
        if (now > n.until) { // changes its mind a few times a second
          n.kick = (Math.random() < 0.5 ? -1 : 1) * (350 + Math.random() * 1100);
          n.until = now + 120 + Math.random() * 380;
        }
        n.speed += (n.kick - n.speed) * Math.min(1, dt * 7);
        n.at += n.speed * dt;
        fuss = now + 700;
        busy = true;
      } else if (far < REACH || n.loose) {
        free(n);
        const pull = Math.max(0, 1 - (far - 0.95) / (REACH - 0.95)) ** 1.5;
        const goal = n.rest + turnTo(n.rest, Math.atan2(dx, -dy) / RAD) * pull;
        if (Math.abs(n.at - goal) > 180) n.at += 360 * Math.round((goal - n.at) / 360);
        n.speed += ((goal - n.at) * 95 - n.speed * 6.5) * dt; // light damping, so it wobbles home
        n.at += n.speed * dt;
        if (far >= REACH && Math.abs(n.at - n.rest) < 0.1 && Math.abs(n.speed) < 1.5) {
          n.loose = false;
          n.at = n.rest;
        } else busy = true;
      }
      if (n.loose) n.el.style.transform = `rotate(${n.at.toFixed(2)}deg)`;
      else if (n.el.style.transform) n.el.style.transform = "";
    }
    if (told !== now < fuss) onFuss((told = now < fuss));
    frame = busy || told ? requestAnimationFrame(step) : 0;
  };
  const wake = () => {
    if (frame) return;
    last = performance.now();
    frame = requestAnimationFrame(step);
  };
  const move = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    x = e.clientX;
    y = e.clientY;
    root.style.setProperty("--light", (x / innerWidth - 0.5).toFixed(3)); // the shine on the glass follows
    wake();
  };
  const gone = () => {
    x = y = -1e5;
    wake();
  };
  /** Rapping the glass makes a needle jump, as it does on a real gauge. */
  const rap = (e: PointerEvent) => {
    const n = needles.find((o) => o.svg.parentElement?.contains(e.target as Node));
    if (!n) return;
    free(n);
    n.speed += (Math.random() < 0.5 ? -1 : 1) * 620;
    wake();
  };
  addEventListener("pointermove", move, { passive: true });
  document.documentElement.addEventListener("pointerleave", gone);
  root.addEventListener("pointerdown", rap);
  return () => {
    cancelAnimationFrame(frame);
    removeEventListener("pointermove", move);
    document.documentElement.removeEventListener("pointerleave", gone);
    root.removeEventListener("pointerdown", rap);
  };
}
