// Notices low A moving away from the number everything is tuned to, as pipes warm up.
// It speaks only after low A has matched that number, so it stays quiet while tuning up.

import { asLowA, centsBetween } from './scale.js';

const ENOUGH = 150;         // readings of low A: about three seconds of it
const STEADY_CENTS = 8;
const LEAST_CENTS = 4;      // smaller changes are not worth asking about

/** Whether low A has been played for long enough, and steadily enough, to tune to. */
const settled = (usual) => Boolean(usual) && usual.count >= ENOUGH && usual.spread <= STEADY_CENTS;

/** The low A being played, if it can be tuned to and is not the number already chosen. Otherwise null. */
export function playedLowA(usual, { lowA, limits }) {
  if (!settled(usual)) return null;
  const hz = Math.round(asLowA(usual.cents, lowA));
  return hz === lowA || hz < limits.min || hz > limits.max ? null : hz;
}

export class LowADrift {
  constructor() { this.reset(); }

  /** Low A was changed: wait for it to match again. */
  reset() { this.matched = false; this.declined = null; }

  /** The player wants to stay. Ask again only if low A moves on from here. */
  decline(hz) { this.declined = hz; }

  /** `usual` comes from NoteHistory. Returns the new low A to offer, or null. */
  check(usual, { lowA, tolerance, limits }) {
    if (!settled(usual)) return null;
    const out = Math.max(LEAST_CENTS, tolerance);
    if (Math.abs(usual.cents) <= tolerance) this.matched = true;
    if (!this.matched || Math.abs(usual.cents) <= out) return null;
    const hz = playedLowA(usual, { lowA, limits });
    if (hz === null) return null;
    return this.declined !== null && Math.abs(centsBetween(hz, this.declined)) < LEAST_CENTS ? null : hz;
  }
}
