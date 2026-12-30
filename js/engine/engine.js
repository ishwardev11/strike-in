// The whole pitch engine: raw samples in, readings out.

import { MODES, buildTargets, acceptedRange, pinnedRange, nearestNote, asLowA, centsBetween } from './scale.js';
import { PitchDetector } from './detector.js';
import { NoteTracker } from './tracker.js';
import { Steadiness } from './steadiness.js';
import { LowACalibrator } from './calibrator.js';

const QUIET_DB = -55;
const MIN_CLARITY = 0.85;
const CLIP_LEVEL = 0.99;
// Share of samples at full scale that is refused. Less than this does not move the
// pitch: checked on real pipes and on tones clipped on purpose.
const CLIP_SHARE = 0.02;
const HIGHPASS_HZ = 60;   // removes handling rumble
const SWITCH_CENTS = 8;   // stops the name flickering halfway between two notes

/** Second-order Butterworth high-pass, fed in pieces. */
class HighPass {
  constructor(hz, sampleRate) {
    const w = Math.tan(Math.PI * hz / sampleRate);
    const norm = 1 / (1 + Math.SQRT2 * w + w * w);
    this.coef = [norm, 2 * (w * w - 1) * norm, (1 - Math.SQRT2 * w + w * w) * norm];
    this.past = [0, 0, 0, 0];
  }

  /** Filters the last `count` samples of `from` into the end of `to`. */
  run(from, to, count) {
    const [b, a1, a2] = this.coef;
    let [x1, x2, y1, y2] = this.past;
    for (let at = to.length - count; at < to.length; at++) {
      const x = from[at];
      const y = b * (x - 2 * x1 + x2) - a1 * y1 - a2 * y2;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      to[at] = y;
    }
    this.past = [x1, x2, y1, y2];
  }
}

export class TunerEngine {
  constructor({ sampleRate, mode = 'pipe', lowA = MODES.pipe.lowA.default, scale = {}, pinned = null }) {
    if (!(sampleRate > 0)) throw new Error('A real sample rate is required');
    this.sampleRate = sampleRate;
    this.configure({ mode, lowA, scale, pinned });
  }

  /** `pinned` is a note id to stay on, or null. Changing only low A or the pin keeps listening without a break. */
  configure({ mode, lowA, scale = {}, pinned = null }) {
    const targets = buildTargets(mode, lowA, scale);
    const only = targets.find((t) => t.id === pinned);
    this.lowA = lowA;
    this.targets = only ? [only] : targets;
    this.range = only ? pinnedRange(only) : acceptedRange(mode, targets);
    this.noteId = null;
    this.steadiness = new Steadiness();
    if (mode === this.mode) {
      this.tracker.clear();
      return;
    }
    this.mode = mode;
    this.calibrator = null;
    const size = Math.round(MODES[mode].windowSec * this.sampleRate);
    this.hop = Math.round(MODES[mode].hopSec * this.sampleRate);
    this.detector = new PitchDetector(this.sampleRate, size);
    this.tracker = new NoteTracker(MODES[mode].windowSec);
    this.raw = new Float32Array(size);
    this.filtered = new Float32Array(size);
    this.filled = 0;
    this.sinceHop = 0;
    this.samples = 0;
    this.rumble = new HighPass(HIGHPASS_HZ, this.sampleRate);
    const { voiceHz } = MODES[mode];
    this.voice = voiceHz ? new HighPass(voiceHz, this.sampleRate) : null;
    this.voiced = voiceHz ? new Float32Array(size) : this.filtered;
  }

  /** Listen for low A. Progress and the result arrive in each reading's `calibration`. */
  startCalibration() {
    const mode = MODES[this.mode];
    const chanter = mode.drone ? MODES.pipe : mode;
    this.calibrator = new LowACalibrator({ limits: chanter.lowA, divisor: chanter.refDivisor });
  }

  cancelCalibration() { this.calibrator = null; }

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
    const { raw, filtered, voiced } = this;
    raw.copyWithin(0, count);
    raw.set(input.subarray(offset, offset + count), raw.length - count);
    filtered.copyWithin(0, count);
    this.rumble.run(raw, filtered, count);
    if (!this.voice) return;
    voiced.copyWithin(0, count);
    this.voice.run(filtered, voiced, count);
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
      heard = this.detector.detect(this.voiced);
      if (!heard || heard.clarity < MIN_CLARITY) status = 'unclear';
      else if (heard.hz < this.range.min || heard.hz > this.range.max) status = 'out-of-range';
    }

    const time = this.samples / this.sampleRate;
    let live = false;
    if (status === 'ok') live = this.tracker.push(heard, time);
    else this.tracker.interrupt();
    const hz = this.tracker.hz;
    const match = hz === null ? null : this.#match(hz, live);
    const steady = live ? this.steadiness.push(match.target.id, match.cents, time) : null;
    if (!live) this.steadiness.reset();

    let calibration = null;
    if (this.calibrator) {
      calibration = this.calibrator.push({ hz: heard?.hz ?? null, status, time });
      if (this.calibrator.finished) this.calibrator = null;
    }
    return {
      time, status, live, levelDb, steady, calibration,
      mode: this.mode, lowA: this.lowA,
      clarity: heard?.clarity ?? 0,
      heardHz: heard?.hz ?? null, // this frame alone, before any checks
      hz,                         // smoothed; held when live is false
      noteId: match?.target.id ?? null,
      note: match?.target.name ?? null,
      targetHz: match?.target.hz ?? null,
      cents: match?.cents ?? null,
      reads: match ? asLowA(match.cents, this.lowA) : null, // the number a piper expects
    };
  }

  #match(hz, live) {
    const nearest = nearestNote(hz, this.targets);
    const current = this.targets.find((t) => t.id === this.noteId);
    if (current && nearest.target !== current) {
      const cents = centsBetween(hz, current.hz);
      if (Math.abs(cents) < Math.abs(nearest.cents) + SWITCH_CENTS) return { target: current, cents };
    }
    if (live) this.noteId = nearest.target.id;
    return nearest;
  }
}
