// The notes just played, one entry each, for showing a tune. A held note is told apart from
// a passing one, because someone holding a note is tuning it and wants to see it move.

import { median } from './tracker.js';

export const HOLD_SEC = 1.5;
const REST_SEC = 3;      // a longer silence starts afresh
const FEWEST = 3;        // fewer readings could be a passing misread
const MOST = 7;          // notes kept
const READINGS = 100;    // kept for a note: about its last two seconds

export class RecentNotes {
  constructor() { this.clear(); }

  clear() { this.notes = []; this.last = -Infinity; }

  add(id, cents, time) {
    if (time - this.last > REST_SEC) this.notes = [];
    this.last = time;
    if (this.notes.at(-1)?.id !== id) {
      if (this.notes.length && !counts(this.notes.at(-1))) this.notes.pop();
      // After a misread, the note before it carries on.
      if (this.notes.at(-1)?.id !== id) this.notes.push({ id, start: time, values: [] });
      if (this.notes.length > MOST + 1) this.notes.shift();
    }
    const note = this.notes.at(-1);
    note.end = time;
    note.values.push(cents);
    if (note.values.length > READINGS) note.values.shift();
    note.cents = median(note.values);
  }

  /** Oldest first: { id, cents, start, end }. */
  get list() { return this.notes.filter(counts).slice(-MOST); }

  /** The latest note, if it is being held or is the only one; otherwise null. */
  get held() {
    const { list } = this, note = list.at(-1) ?? this.notes.at(-1);
    return note && (list.length < 2 || note.end - note.start >= HOLD_SEC) ? note : null;
  }

  /** Targets moved: `by(id)` is how much further each note now is from its own. */
  shift(by) {
    for (const note of this.notes) {
      note.values = note.values.map((c) => c + by(note.id));
      note.cents += by(note.id);
    }
  }
}

function counts(note) { return note.values.length >= FEWEST; }
