// The whole pitch engine: raw samples in, readings out.

import { MODES, buildTargets, acceptedRange, nearestNote } from './scale.js';
import { PitchDetector } from './detector.js';
import { NoteTracker } from './tracker.js';

const QUIET_DB = -55;
const MIN_CLARITY = 0.85;
const CLIP_LEVEL = 0.99;
const CLIP_SHARE = 0.002; // share of samples at full scale that spoils a frame
const HIGHPASS_HZ = 60;   // removes handling rumble

export class TunerEngine {
  constructor({ sampleRate, mode = 'pipe', lowA = MODES.pipe.lowA.default, scale = {} }) {
    if (!(sampleRate > 0)) throw new Error('A real sample rate is required');
    this.sampleRate = sampleRate;
    this.configure({ mode, lowA, scale });
  }

  configure({ mode, lowA, scale = {} }) {
    this.mode = mode;
    this.targets = buildTargets(mode, lowA, scale);
    this.range = acceptedRange(mode, this.targets);
    const size = Math.round(MODES[mode].windowSec * this.sampleRate);
    this.hop = Math.round(MODES[mode].hopSec * this.sampleRate);
    this.detector = new PitchDetector(this.sampleRate, size);
    this.tracker = new NoteTracker(MODES[mode].windowSec);
    this.raw = new Float32Array(size);
    this.filtered = new Float32Array(size);
    this.filled = 0;
    this.sinceHop = 0;
    this.samples = 0;
    this.hp = [0, 0, 0, 0];
    // Second-order Butterworth high-pass.
    const w = Math.tan(Math.PI * HIGHPASS_HZ / this.sampleRate);
    const norm = 1 / (1 + Math.SQRT2 * w + w * w);
    this.coef = [norm, 2 * (w * w - 1) * norm, (1 - Math.SQRT2 * w + w * w) * norm];
  }

  /** Feed any number of samples. Returns one reading per completed hop. */
  process(input) {
    const readings = [];
    const size = this.raw.length;
    let offset = 0;
    while (offset < input.length) {
      const take = Math.min(this.hop - this.sinceHop, input.length - offset);
      this.#append(input, offset, take);
      offset += take;
      this.sinceHop += take;
      this.samples += take;
      this.filled = Math.min(size, this.filled + take);
      if (this.sinceHop === this.hop) {
        this.sinceHop = 0;
        if (this.filled === size) readings.push(this.#analyse());
      }
    }
    return readings;
  }

  #append(input, offset, count) {
    const { raw, filtered, hp } = this;
    const [b, a1, a2] = this.coef;
    raw.copyWithin(0, count);
    filtered.copyWithin(0, count);
    let [x1, x2, y1, y2] = hp;
    for (let i = 0, at = raw.length - count; i < count; i++, at++) {
      const x = input[offset + i];
      const y = b * (x - 2 * x1 + x2) - a1 * y1 - a2 * y2;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      raw[at] = x;
      filtered[at] = y;
    }
    this.hp = [x1, x2, y1, y2];
  }

  #analyse() {
    const n = this.raw.length;
    let sum = 0, clipped = 0;
    for (let i = 0; i < n; i++) {
      sum += this.filtered[i] ** 2;
      if (Math.abs(this.raw[i]) >= CLIP_LEVEL) clipped++;
    }
    const levelDb = 10 * Math.log10(sum / n + 1e-12);

    let status = 'ok', heard = null;
    if (clipped > n * CLIP_SHARE) status = 'overload';
    else if (levelDb < QUIET_DB) status = 'quiet';
    else {
      heard = this.detector.detect(this.filtered);
      if (!heard || heard.clarity < MIN_CLARITY) status = 'unclear';
      else if (heard.hz < this.range.min || heard.hz > this.range.max) status = 'out-of-range';
    }

    const time = this.samples / this.sampleRate;
    let live = false;
    if (status === 'ok') live = this.tracker.push(heard, time);
    else this.tracker.interrupt();
    const hz = this.tracker.hz;
    const match = hz === null ? null : nearestNote(hz, this.targets);
    return {
      time, status, live, levelDb,
      clarity: heard?.clarity ?? 0,
      heardHz: heard?.hz ?? null, // this frame alone, before any checks
      hz,                         // smoothed; held when live is false
      noteId: match?.target.id ?? null,
      note: match?.target.name ?? null,
      targetHz: match?.target.hz ?? null,
      cents: match?.cents ?? null,
    };
  }
}
