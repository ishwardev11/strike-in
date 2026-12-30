// "Set from my low A": the median of the steadiest three seconds of low A.

import { centsBetween } from './scale.js';
import { median } from './tracker.js';

const LISTEN_SEC = 3;
const LONGEST_SEC = 6;     // keep listening this long for a steadier three seconds
const GOOD_SPREAD_CENTS = 6; // steady enough to stop early
const SETTLE_SEC = 0.3;    // the reed settling at the start is not counted
const GAP_SEC = 0.25;      // a longer break in the sound means start again
const WAIT_SEC = 12;
const START_FRAMES = 5;
const MAX_SPREAD_CENTS = 15; // range that holds 90% of the readings
// How far outside the limits still counts as an attempt at low A. On a 480 chanter,
// low G is 80 cents below the lowest and B is 133 above the highest.
const NEAR_BELOW_CENTS = 50;
const NEAR_ABOVE_CENTS = 100;

export class LowACalibrator {
  /** `limits` is the allowed low A as shown to the player; `divisor` is how far below it the mode sounds. */
  constructor({ limits, divisor }) {
    this.limits = limits;
    this.divisor = divisor;
    this.begun = null;
    this.since = null;
    this.broke = null; // why the last attempt ended early
    this.values = [];  // [time, low A] for the newest three seconds
    this.best = null;  // { hz, spread } of the steadiest three seconds so far
    this.run = 0;
    this.other = 0;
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
      && centsBetween(lowA, this.limits.min) > -NEAR_BELOW_CENTS
      && centsBetween(lowA, this.limits.max) < NEAR_ABOVE_CENTS;
    if (usable && !near) this.other++;

    if (this.since === null) {
      this.run = near ? this.run + 1 : 0;
      if (this.run >= START_FRAMES) { this.since = this.lastNear = time; }
      else if (time - this.begun > WAIT_SEC) {
        return this.#fail(this.broke ?? (this.other > 10 ? 'wrong-note' : 'nothing'));
      }
      return this.state;
    }

    if (near) {
      this.lastNear = time;
      if (time - this.since >= SETTLE_SEC) this.#take(time, lowA);
    } else if (time - this.lastNear > GAP_SEC) {
      if (this.best) return this.#finish();
      // A squeak or a false start: wait for a proper note.
      this.broke = 'stopped';
      this.begun = time;
      this.since = null;
      this.run = 0;
      this.values = [];
      this.state = { phase: 'waiting', progress: 0 };
      return this.state;
    }
    const heard = time - this.since - SETTLE_SEC;
    if (this.best && (this.best.spread <= GOOD_SPREAD_CENTS || heard >= LONGEST_SEC)) return this.#finish();
    // Most playing is done at three seconds; the last part of the bar is the extra time.
    const progress = Math.max(0, heard < LISTEN_SEC ? 0.8 * heard / LISTEN_SEC : Math.min(1, 0.8 + 0.2 * (heard - LISTEN_SEC) / (LONGEST_SEC - LISTEN_SEC)));
    this.state = { phase: 'listening', progress };
    return this.state;
  }

  #take(time, lowA) {
    this.values.push([time, lowA]);
    if (time - this.since - SETTLE_SEC < LISTEN_SEC) return;
    while (this.values[0][0] < time - LISTEN_SEC) this.values.shift();
    const sorted = this.values.map(([, hz]) => hz).sort((a, b) => a - b);
    const at = (share) => sorted[Math.round((sorted.length - 1) * share)];
    const spread = centsBetween(at(0.95), at(0.05));
    if (!this.best || spread < this.best.spread) this.best = { hz: median(sorted), spread };
  }

  #finish() {
    const { spread } = this.best, hz = Math.round(this.best.hz * 10) / 10;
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
