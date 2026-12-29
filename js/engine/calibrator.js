// "Set from my low A": three seconds of steady low A, then the median.

import { centsBetween } from './scale.js';
import { median } from './tracker.js';

const LISTEN_SEC = 3;
const SETTLE_SEC = 0.3;    // the reed settling at the start is not counted
const GAP_SEC = 0.25;      // a longer break in the sound means start again
const WAIT_SEC = 12;
const START_FRAMES = 5;
const MAX_SPREAD_CENTS = 15; // range that holds 90% of the readings
const NEAR_CENTS = 150;

export class LowACalibrator {
  /** `limits` is the allowed low A as shown to the player; `divisor` is how far below it the mode sounds. */
  constructor({ limits, divisor }) {
    this.limits = limits;
    this.divisor = divisor;
    this.begun = null;
    this.since = null;
    this.values = [];
    this.run = 0;
    this.other = 0;
    this.overload = 0;
    this.state = { phase: 'waiting', progress: 0 };
  }

  get finished() { return this.state.phase === 'done' || this.state.phase === 'failed'; }

  /** Feed every analysed frame. Returns the current state. */
  push({ hz, status, time }) {
    if (this.finished) return this.state;
    this.begun ??= time;
    const lowA = hz === null ? null : hz * this.divisor;
    const usable = lowA !== null && (status === 'ok' || status === 'out-of-range');
    const near = usable
      && centsBetween(lowA, this.limits.min) > -NEAR_CENTS
      && centsBetween(lowA, this.limits.max) < NEAR_CENTS;
    if (usable && !near) this.other++;
    if (status === 'overload') this.overload++;

    if (this.since === null) {
      this.run = near ? this.run + 1 : 0;
      if (this.run >= START_FRAMES) { this.since = this.lastNear = time; }
      else if (time - this.begun > WAIT_SEC) {
        return this.#fail(this.overload > 10 ? 'overload' : this.other > 10 ? 'wrong-note' : 'nothing');
      }
      return this.state;
    }

    if (near) {
      this.lastNear = time;
      if (time - this.since >= SETTLE_SEC) this.values.push(lowA);
    } else if (time - this.lastNear > GAP_SEC) {
      return this.#fail(status === 'overload' ? 'overload' : 'stopped');
    }
    const progress = Math.min(1, (time - this.since) / (LISTEN_SEC + SETTLE_SEC));
    this.state = { phase: 'listening', progress };
    return progress < 1 ? this.state : this.#finish();
  }

  #finish() {
    const sorted = this.values.sort((a, b) => a - b);
    const at = (share) => sorted[Math.round((sorted.length - 1) * share)];
    const spread = centsBetween(at(0.95), at(0.05));
    const hz = Math.round(median(sorted) * 10) / 10;
    if (spread > MAX_SPREAD_CENTS) return this.#fail('unsteady', { spread });
    if (hz < this.limits.min || hz > this.limits.max) return this.#fail('outside', { hz });
    this.state = { phase: 'done', progress: 1, hz, spread };
    return this.state;
  }

  #fail(reason, more = {}) {
    this.state = { phase: 'failed', reason, ...more };
    return this.state;
  }
}
