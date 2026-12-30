// What each chanter note usually reads, from its latest playing rather than the last moment heard.

const MOST = 500;        // readings kept for a note: about 10 seconds of it sounding
const FEWEST = 10;       // fewer could be a passing misread
const SPREAD_FROM = 50;  // about a second, before saying how steady it is
const HELD = 50;         // a note held this long can show that it has been moved
const MOVED_CENTS = 3;   // how far outside its usual range counts as moved
const GAP_SEC = 0.25;    // a longer break ends a held note

const sort = (values) => Float64Array.from(values).sort();
const share = (sorted, part) => {
  const at = (sorted.length - 1) * part, low = Math.floor(at);
  return sorted[low] + (sorted[Math.ceil(at)] - sorted[low]) * (at - low);
};

export class NoteHistory {
  constructor() {
    this.notes = new Map(); // note id to { values, result }; `result` is undefined until worked out
    this.held = { id: null, count: 0, time: 0 };
  }

  get empty() { return this.notes.size === 0; }

  add(id, cents, time) {
    if (!this.notes.has(id)) this.notes.set(id, { values: [] });
    const note = this.notes.get(id), { held } = this;
    if (held.id !== id || Math.abs(time - held.time) > GAP_SEC) held.count = 0; // the clock restarts with the microphone
    held.id = id;
    held.time = time;
    held.count++;
    note.values.push(cents);
    if (note.values.length > MOST) note.values.shift();
    note.result = undefined;
    // After tape or the reed is moved, older readings no longer describe the note.
    if (held.count >= HELD && held.count % 10 === 0 && note.values.length >= HELD + FEWEST) {
      const before = sort(note.values.slice(0, -HELD)), latest = note.values.slice(-HELD);
      const usual = share(sort(latest), 0.5);
      if (usual < share(before, 0.1) - MOVED_CENTS || usual > share(before, 0.9) + MOVED_CENTS) note.values = latest;
    }
  }

  /** { count, cents, spread } or null. `spread` is cents either side holding 80% of the readings, or null at first. */
  get(id) {
    const note = this.notes.get(id);
    if (!note || note.values.length < FEWEST) return null;
    if (note.result === undefined) {
      const sorted = sort(note.values);
      note.result = {
        count: sorted.length,
        cents: share(sorted, 0.5),
        spread: sorted.length < SPREAD_FROM ? null : (share(sorted, 0.9) - share(sorted, 0.1)) / 2,
      };
    }
    return note.result;
  }

  /** The note's target moved, so every reading of it is this much further away. */
  shift(id, by) {
    const note = this.notes.get(id);
    if (!note) return;
    note.values = note.values.map((c) => c + by);
    note.result = undefined;
  }
}
