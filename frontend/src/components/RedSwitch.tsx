"use client";

import { useEffect, useRef, useState } from "react";
import { sound } from "@/lib/chaos/sound";

const NOTES = ["Please leave the cover down.", "Put it back.", "Hold the button down.", "Keep holding."];
/** What the label says each time the pointer comes back to the cover. */
const ASKED = ["Please leave the cover down.", "Please.", "It is only a cover.", "You were asked nicely."];
const HOLD = 1300; // milliseconds, as long as the ring takes to fill
/** Phones and tablets cannot draw it fast enough. */
export const tooSmall = () => matchMedia("(max-width: 899px) and (pointer: coarse)").matches;

type Props = { visit: number; onArm: () => void; onFire: () => void; trouble: string | null };

/** The way into chaos mode, and the only red thing on the page: lift the cover, turn the key, hold the button. */
export function RedSwitch({ onArm, onFire, trouble }: Props) {
  const [step, setStep] = useState(0); // 0 covered, 1 open, 2 key turned, 3 held down
  const [asked, setAsked] = useState(0);
  const [small, setSmall] = useState(false);
  const wait = useRef(0), hum = useRef(() => {});
  useEffect(() => () => clearTimeout(wait.current), []);

  const turn = () => {
    if (tooSmall()) return setSmall(true);
    sound.wake();
    sound.play("key");
    if (step > 1) return setStep(1);
    setStep(2);
    onArm();
  };
  const fire = () => {
    wait.current = 0;
    sound.wake();
    sound.play("dark");
    onFire();
  };
  const press = () => {
    if (step !== 2 || trouble) return;
    setStep(3);
    hum.current = sound.play("charge");
    wait.current = window.setTimeout(fire, HOLD);
  };
  const release = () => {
    if (!wait.current) return;
    clearTimeout(wait.current);
    wait.current = 0;
    hum.current();
    setStep(2);
  };
  const key = (e: React.KeyboardEvent) => e.key === " " || e.key === "Enter";
  return (
    <div className="switch">
      <div className="unit" data-open={step > 0 || undefined} data-armed={step > 1 || undefined} data-held={step > 2 || undefined}>
        <button type="button" className="key" disabled={!step} aria-label={step > 1 ? "Turn the key back" : "Turn the key"} onClick={turn} />
        <button type="button" className="push" disabled={step < 2} aria-label="Hold the red button"
          onPointerDown={(e) => e.button === 0 && press()} onPointerUp={release} onPointerLeave={release} onPointerCancel={release} onBlur={release}
          onKeyDown={(e) => { if (key(e)) { e.preventDefault(); if (!e.repeat) press(); } }} onKeyUp={(e) => key(e) && release()}
          onContextMenu={(e) => e.preventDefault()}
          onClick={(e) => e.detail === 0 && step === 2 && !trouble && fire() /* a screen reader can press but not hold */}>
          <svg viewBox="0 0 44 44" aria-hidden><circle cx="22" cy="22" r="20" pathLength={1} /></svg>
        </button>
        <button type="button" className="cover" onPointerEnter={(e) => {
            void sound.ready().catch(() => {}); // a hand is on it
            if (e.pointerType === "mouse" && !step) setAsked((n) => n + 1);
          }} onFocus={() => void sound.ready().catch(() => {})}
          aria-expanded={step > 0} aria-label={step ? "Close the red cover" : "Lift the red cover"} onClick={() => { sound.wake(); sound.play(step ? "shut" : "cover"); setStep(step ? 0 : 1); }}>
          <span className="front" /><span className="lip" />
        </button>
      </div>
      <p aria-live="polite">{small ? "This part needs a laptop." : trouble ?? (step ? NOTES[step] : ASKED[Math.min(ASKED.length, Math.max(1, asked)) - 1])}</p>
    </div>
  );
}
