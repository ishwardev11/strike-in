// Picks the engine for the job. In 'auto' the chanter, tenor and bass engines
// all listen, and the one that recognises the sound is shown. Their ranges do
// not overlap. The practice chanter is never guessed: its low A is a tenor's pitch.

import { TunerEngine } from './engine.js';
import { DroneSet } from './drones.js';
import { PracticeSpotter } from './practice.js';

export const AUTO = 'auto';
export const TOGETHER = 'together'; // all the drones at once, each heard separately
const HEARD_BY = ['pipe', 'tenor', 'bass'];
// How long a sound must last to take over. Quick ornaments between low A and E
// blend into a tenor's pitch, so a drone has to outlast the longest of them.
const SWITCH_SEC = { pipe: 0.1, tenor: 0.4, bass: 0.2 };

export class Tuner {
  constructor({ sampleRate, ...config }) {
    this.sampleRate = sampleRate;
    this.configure(config);
  }

  configure({ mode, ...config }) {
    if (mode === TOGETHER) {
      if (this.drones) this.drones.configure(config);
      else this.drones = new DroneSet({ sampleRate: this.sampleRate, ...config });
      this.mode = mode;
      this.engines = this.learner = this.calibration = null;
      return;
    }
    this.drones = null;
    // Staying on one chanter note rules the drones out.
    const ids = mode !== AUTO ? [mode] : config.pinned ? ['pipe'] : HEARD_BY;
    this.mode = mode;
    if (this.engines && ids.join() === Object.keys(this.engines).join()) {
      for (const id of ids) this.engines[id].configure({ mode: id, ...config });
    } else {
      this.engines = Object.fromEntries(ids.map((id) => [id, new TunerEngine({ sampleRate: this.sampleRate, mode: id, ...config })]));
      if (mode === AUTO && this.engines.bass) this.engines.tenor.followLouder(this.engines.bass);
      this.current = ids[0];
    }
    this.practice = mode === AUTO && !config.pinned ? new PracticeSpotter() : null;
    this.heardPractice = false;
    this.latest = {};
    this.liveSince = {};
    this.calibration = null;
  }

  startCalibration() {
    // The drones are listened to in another way, so low A needs an engine of its own.
    if (this.drones) this.learner = new TunerEngine({ sampleRate: this.sampleRate });
    (this.learner ?? this.#chanter).startCalibration();
  }
  cancelCalibration() {
    if (this.drones) this.learner = null; else this.#chanter.cancelCalibration();
    this.calibration = null;
  }
  get #chanter() { return Object.values(this.engines)[0]; }

  /** Same readings as TunerEngine, plus `instrument`: the mode that was recognised,
   *  and `practice`: true when the notes sound like a practice chanter's. */
  process(input) {
    if (this.drones) return this.#together(input);
    const all = Object.entries(this.engines).flatMap(([id, engine]) => engine.process(input).map((r) => [id, r]));
    all.sort((a, b) => a[1].time - b[1].time);
    const out = [];
    for (const [id, found] of all) {
      // The bass gives way when a tenor is louder, but stays on screen until the tenor can be shown.
      const giveWay = id === 'bass' && this.mode === AUTO && found.tenorLouder
        && (this.current !== 'bass' || this.#ready('tenor', found.time));
      const reading = giveWay ? { ...found, live: false } : found;
      this.latest[id] = reading;
      if (id === 'tenor' && this.practice) this.heardPractice = this.practice.push(reading, Boolean(this.latest.pipe?.live));
      this.liveSince[id] = reading.live ? this.liveSince[id] ?? reading.time : null;
      if (reading.calibration) this.calibration = reading.calibration;
      if (id !== this.current && !this.latest[this.current]?.live
        && this.#ready(id, reading.time)) this.current = id;
      if (id !== this.current) continue;
      out.push({ ...reading, mode: this.mode, instrument: id, status: this.#status(reading), practice: this.heardPractice, calibration: this.calibration });
      this.calibration = null;
    }
    return out;
  }

  /** Whether a sound has lasted long enough to take over. */
  #ready(id, time) {
    return Boolean(this.latest[id]?.live) && time - this.liveSince[id] >= SWITCH_SEC[id];
  }

  #together(input) {
    for (const { calibration } of this.learner?.process(input) ?? []) if (calibration) this.calibration = calibration;
    return this.drones.process(input).map((reading) => {
      const { calibration } = this;
      this.calibration = null;
      return { ...reading, mode: this.mode, calibration };
    });
  }

  /** A sound is only out of range when it suits none of the instruments. */
  #status(reading) {
    if (reading.status !== 'out-of-range') return reading.status;
    return Object.values(this.latest).some((r) => r.status === 'ok') ? 'ok' : 'out-of-range';
  }
}
