// Turns frame-by-frame pitches into a steady reading. A new sound must hold
// before it is accepted, so grace notes never show.

import { centsBetween } from './scale.js';

const MIN_HOLD_SEC = 0.1;
const GRACE_SEC = 0.05;
const STEADY_CENTS = 35;
// A sudden jump in clarity means two sounds are blended in one frame. High G on
// low G is nearly an octave, so the pitch alone moves only a few cents.
const STEADY_CLARITY = 0.08;
// A high A that is not a true octave blends into low A more gently: the pitch and the
// clarity both slip a little, together. Only looked for without drones, which do the same.
const BLEND_CENTS = 4;
const BLEND_CLARITY = 0.05;
const MEDIAN_FRAMES = 7;
const SETTLED_FRAMES = 3; // the newest frames, clear of whatever sounded before

export function median(values) {
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function sameSound(frame, frames, alone) {
  const moved = Math.abs(centsBetween(frame.hz, median(frames.map((f) => f.hz))));
  const drop = median(frames.map((f) => f.clarity)) - frame.clarity;
  return moved <= STEADY_CENTS && Math.abs(drop) <= STEADY_CLARITY && !(alone && moved > BLEND_CENTS && drop > BLEND_CLARITY);
}

export class NoteTracker {
  /** A short note colours every frame that overlaps it: its length plus one window. `alone`: a chanter with no drones. */
  constructor(windowSec, alone = false) {
    this.alone = alone;
    this.holdSec = Math.max(MIN_HOLD_SEC, GRACE_SEC + windowSec);
    this.clear();
  }

  /** Forget everything, including the held reading. */
  clear() {
    this.hz = null; // last accepted reading; kept through silence
    this.interrupt();
  }

  /** A rejected frame, or any break in the sound: the note must hold again. */
  interrupt() {
    this.locked = false;
    this.frames = [];
    this.since = 0;
  }

  /** Returns true when the reading is live. */
  push(frame, time) {
    if (this.frames.length && !sameSound(frame, this.frames, this.alone)) this.interrupt();
    if (!this.frames.length) this.since = time;
    this.frames.push(frame);
    if (this.frames.length > MEDIAN_FRAMES) this.frames.shift();
    if (!this.locked) {
      if (time - this.since < this.holdSec - 1e-6) return false;
      this.locked = true;
      this.frames = this.frames.slice(-SETTLED_FRAMES);
    }
    this.hz = median(this.frames.map((f) => f.hz));
    return true;
  }
}
