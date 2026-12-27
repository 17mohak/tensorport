"use client";

import { useState } from "react";

const NOTES = ["Please leave the cover down.", "Put it back.", "Now you have turned the key.", "Not connected. Yet."];

/** Where chaos mode will live, and the only red thing in TensorPort. For now the button does nothing and says so. */
export function RedSwitch() {
  const [step, setStep] = useState(0); // 0 covered, 1 open, 2 key turned, 3 pressed
  return (
    <div className="switch">
      <div className="unit" data-open={step > 0 || undefined} data-armed={step > 1 || undefined}>
        <button type="button" className="key" disabled={!step} aria-label={step > 1 ? "Turn the key back" : "Turn the key"} onClick={() => setStep(step > 1 ? 1 : 2)} />
        <button type="button" className="push" disabled={step < 2} aria-label="Press the red button" onClick={() => setStep(3)} />
        <button type="button" className="cover" aria-expanded={step > 0} aria-label={step ? "Close the red cover" : "Lift the red cover"} onClick={() => setStep(step ? 0 : 1)}>
          <span className="front" /><span className="lip" />
        </button>
      </div>
      <p aria-live="polite">{NOTES[step]}</p>
    </div>
  );
}
