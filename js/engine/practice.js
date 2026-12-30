// Notices a practice chanter being played while Automatic is listening for pipes.
//
// Its lower notes fall where a tenor drone is looked for. A drone stays on one pitch, or
// moves a little as its slide is moved; a chanter steps between several notes, each held.

const HELD_SEC = 0.25;      // shorter could be a passing misread
const WITHIN_SEC = 12;      // the notes must come this close together
const NOTES = 3;            // different notes needed
const APART_CENTS = 130;    // the smallest step between a practice chanter's notes is about 180
const STILL_CENTS = 12;     // a held note stays this close to where it began

const cents = (hz, from) => 1200 * Math.log2(hz / from);

export class PracticeSpotter {
  constructor() { this.held = []; this.start = null; }

  /** Feed the tenor engine's readings. `pipes` is true while a pipe chanter is heard. */
  push({ live, hz, time }, pipes) {
    this.held = this.held.filter((n) => n.time > time - WITHIN_SEC);
    if (!live || pipes) this.start = null;
    else if (!this.start || Math.abs(cents(hz, this.start.hz)) > STILL_CENTS) this.start = { hz, time };
    else if (time - this.start.time >= HELD_SEC) {
      const same = this.held.find((n) => Math.abs(cents(hz, n.hz)) < APART_CENTS);
      if (same) same.time = time; else this.held.push({ hz, time });
    }
    return this.held.length >= NOTES;
  }
}
