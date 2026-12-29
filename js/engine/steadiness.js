// How far the pitch wandered, in cents either side, while a note was held.

const WINDOW_SEC = 2;
const SETTLE_SEC = 0.5;
const MIN_SEC = 1;

export class Steadiness {
  constructor() { this.reset(); }

  reset() { this.noteId = null; this.points = []; }

  /** Returns cents, or null until the note has been held long enough. */
  push(noteId, hzCents, time) {
    if (noteId !== this.noteId) { this.reset(); this.noteId = noteId; this.since = time; }
    if (time - this.since < SETTLE_SEC) return null;
    this.points.push([time, hzCents]);
    while (this.points[0][0] < time - WINDOW_SEC) this.points.shift();
    if (time - this.since < SETTLE_SEC + MIN_SEC) return null;
    let min = Infinity, max = -Infinity;
    for (const [, c] of this.points) { if (c < min) min = c; if (c > max) max = c; }
    return (max - min) / 2;
  }
}
