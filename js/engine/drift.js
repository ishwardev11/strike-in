// Notices low A moving away from the number everything is tuned to, as pipes warm up.
// It speaks only after low A has matched that number, so it stays quiet while tuning up.

import { asLowA, centsBetween } from './scale.js';

const ENOUGH = 150;         // readings of low A: about three seconds of it
const STEADY_CENTS = 8;
const LEAST_CENTS = 4;      // smaller changes are not worth asking about

export class LowADrift {
  constructor() { this.reset(); }

  /** Low A was changed: wait for it to match again. */
  reset() { this.matched = false; this.declined = null; }

  /** The player wants to stay. Ask again only if low A moves on from here. */
  decline(hz) { this.declined = hz; }

  /** `usual` comes from NoteHistory. Returns the new low A to offer, or null. */
  check(usual, { lowA, tolerance, limits }) {
    if (!usual || usual.count < ENOUGH || usual.spread > STEADY_CENTS) return null;
    const out = Math.max(LEAST_CENTS, tolerance);
    if (Math.abs(usual.cents) <= tolerance) this.matched = true;
    if (!this.matched || Math.abs(usual.cents) <= out) return null;
    const hz = Math.round(asLowA(usual.cents, lowA) * 10) / 10;
    if (hz < limits.min || hz > limits.max) return null;
    return this.declined !== null && Math.abs(centsBetween(hz, this.declined)) < LEAST_CENTS ? null : hz;
  }
}
