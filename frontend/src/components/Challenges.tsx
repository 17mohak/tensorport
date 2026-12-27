"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { type Challenge, CHALLENGES, lessIsBetter, type Result } from "@/lib/chaos/challenges";
import { dollars, short } from "@/lib/format";

/** A measured amount in words. */
export const amount = (c: Challenge, v: number) => (c.unit === "dollars" ? dollars(v) : `${short(v)} ${c.unit}`);

export function Stars({ n, of = 3 }: { n: number; of?: number }) {
  return (
    <span className="stars" role="img" aria-label={`${n} of ${of} stars`}>
      {Array.from({ length: of }, (_, i) => <svg key={i} viewBox="0 0 20 20" data-lit={i < n || undefined}><path d="M10 1.8L12.5 7.2L18.4 7.9L14 11.9L15.2 17.7L10 14.8L4.8 17.7L6 11.9L1.6 7.9L7.5 7.2Z" /></svg>)}
    </span>
  );
}

function Box({ label, close, children }: { label: string; close: () => void; children: ReactNode }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = box.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog ref={box} className="workings trials" aria-label={label} onClose={close} onClick={(e) => e.target === box.current && box.current?.close()}>
      <div>
        <button type="button" className="shut-it" onClick={() => box.current?.close()} aria-label="Close">×</button>
        {children}
      </div>
    </dialog>
  );
}

/** All the challenges, with the best result kept for each. */
export function ChallengeList({ kept, onPick, close }: { kept: Record<string, Result>; onPick: (c: Challenge) => void; close: () => void }) {
  const total = CHALLENGES.reduce((n, c) => n + (kept[c.id]?.stars ?? 0), 0);
  return (
    <Box label="Challenges" close={close}>
      <h2>Challenges</h2>
      <p>{total} of {CHALLENGES.length * 3} stars. Each starts on a fresh planet, and the clock waits for your first move.</p>
      <ul className="list">
        {CHALLENGES.map((c) => (
          <li key={c.id}>
            <button type="button" onClick={() => onPick(c)}>
              <b>{c.name}</b><Stars n={kept[c.id]?.stars ?? 0} />
              <span>{c.brief}</span>
              <small>{kept[c.id] ? `Best: ${amount(c, kept[c.id].best)}` : "Not tried yet"}</small>
            </button>
          </li>
        ))}
      </ul>
    </Box>
  );
}

type OverProps = { challenge: Challenge; result: Result; best: Result; onAgain: () => void; onNext: (c: Challenge) => void; onList: () => void; close: () => void };

/** How one ended. Closing it goes back to doing as you please. */
export function ChallengeOver({ challenge: c, result, best, onAgain, onNext, onList, close }: OverProps) {
  const next = CHALLENGES[(CHALLENGES.indexOf(c) + 1) % CHALLENGES.length], goal = c.goals[result.stars];
  return (
    <Box label={`${c.name}: result`} close={close}>
      <h2>{c.name}</h2>
      <Stars n={result.stars} />
      <p className="score">{amount(c, result.best)}</p>
      <p>
        {result.stars === 3 ? "Nothing left to prove here." : `${lessIsBetter(c) ? `${amount(c, goal)} or less` : amount(c, goal)} gets ${["one star", "two stars", "three stars"][result.stars]}.`}
        {best.best !== result.best && ` Your best is ${amount(c, best.best)}.`}
      </p>
      <p className="choices">
        <button type="button" className="solid" onClick={onAgain}>Try again</button>
        <button type="button" onClick={() => onNext(next)}>Next: {next.name}</button>
        <button type="button" onClick={onList}>All challenges</button>
      </p>
    </Box>
  );
}
