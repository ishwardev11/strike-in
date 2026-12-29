// Picks the engine for the job. In 'auto' the chanter, tenor and bass engines
// all listen, and the one that recognises the sound is shown. Their ranges do
// not overlap. The practice chanter is never guessed: its low A is a tenor's pitch.

import { TunerEngine } from './engine.js';

export const AUTO = 'auto';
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
    // Staying on one chanter note rules the drones out.
    const ids = mode !== AUTO ? [mode] : config.pinned ? ['pipe'] : HEARD_BY;
    this.mode = mode;
    if (this.engines && ids.join() === Object.keys(this.engines).join()) {
      for (const id of ids) this.engines[id].configure({ mode: id, ...config });
    } else {
      this.engines = Object.fromEntries(ids.map((id) => [id, new TunerEngine({ sampleRate: this.sampleRate, mode: id, ...config })]));
      this.current = ids[0];
    }
    this.latest = {};
    this.liveSince = {};
    this.calibration = null;
  }

  startCalibration() { this.#chanter.startCalibration(); }
  cancelCalibration() { this.#chanter.cancelCalibration(); this.calibration = null; }
  get #chanter() { return Object.values(this.engines)[0]; }

  /** Same readings as TunerEngine, plus `instrument`: the mode that was recognised. */
  process(input) {
    const all = Object.entries(this.engines).flatMap(([id, engine]) => engine.process(input).map((r) => [id, r]));
    all.sort((a, b) => a[1].time - b[1].time);
    const out = [];
    for (const [id, reading] of all) {
      this.latest[id] = reading;
      this.liveSince[id] = reading.live ? this.liveSince[id] ?? reading.time : null;
      if (reading.calibration) this.calibration = reading.calibration;
      if (id !== this.current && !this.latest[this.current]?.live
        && reading.live && reading.time - this.liveSince[id] >= SWITCH_SEC[id]) this.current = id;
      if (id !== this.current) continue;
      out.push({ ...reading, mode: this.mode, instrument: id, status: this.#status(reading), calibration: this.calibration });
      this.calibration = null;
    }
    return out;
  }

  /** A sound is only out of range when it suits none of the instruments. */
  #status(reading) {
    if (reading.status !== 'out-of-range') return reading.status;
    return Object.values(this.latest).some((r) => r.status === 'ok') ? 'ok' : 'out-of-range';
  }
}
