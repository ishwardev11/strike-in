// The whole pitch engine: raw samples in, readings out.

import { MODES, buildTargets, acceptedRange, pinnedRange, nearestNote, asLowA, centsBetween } from './scale.js';
import { PitchDetector } from './detector.js';
import { NoteTracker } from './tracker.js';
import { Steadiness } from './steadiness.js';
import { LowACalibrator } from './calibrator.js';
import { LouderDrone } from './louder.js';

const QUIET_DB = -55;
const MIN_CLARITY = 0.85;
const MIN_CLARITY_DRONES = 0.75; // the pipe chanter, which may have drones behind it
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
    this.louder?.reset();
    if (mode === this.mode) {
      this.tracker.clear();
      return;
    }
    this.mode = mode;
    this.calibrator = null;
    const size = Math.round(MODES[mode].windowSec * this.sampleRate);
    this.hop = Math.round(MODES[mode].hopSec * this.sampleRate);
    this.detector = new PitchDetector(this.sampleRate, size);
    this.tracker = new NoteTracker(MODES[mode].windowSec, MODES[mode].alone);
    this.raw = new Float32Array(size);
    this.filtered = new Float32Array(size);
    this.filled = 0;
    this.sinceHop = 0;
    this.samples = 0;
    this.rumble = new HighPass(HIGHPASS_HZ, this.sampleRate);
    const { voiceHz } = MODES[mode];
    this.voice = voiceHz ? new HighPass(voiceHz, this.sampleRate) : null;
    this.louder = MODES[mode].drone ? new LouderDrone(this.sampleRate, size) : null;
    this.voiced = voiceHz ? new Float32Array(size) : this.filtered;
  }

  /** Let another engine decide which drone is louder, so the two never disagree. */
  followLouder(engine) { this.follows = engine.louder; }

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
    let sum = 0;
    for (let i = 0; i < n; i++) sum += this.filtered[i] ** 2;
    const levelDb = 10 * Math.log10(sum / n + 1e-12);

    const time = this.samples / this.sampleRate;
    let status = 'ok', heard = null, tenorLouder = false;
    // Loud, distorted sound is read like any other: pipers hold the phone right against
    // the pipe, and distortion does not move the pitch.
    if (levelDb < QUIET_DB) status = 'quiet';
    else {
      heard = this.detector.detect(this.voiced, this.voice ? this.range : null);
      // A bass behind a tenor makes it look unclear, although the two together are not.
      if (heard && this.mode === 'tenor') heard.clarity = heard.whole;
      // A tenor with a quieter bass behind it is heard an octave low.
      if (this.louder && heard) {
        const inRange = this.mode === 'bass' ? heard.hz : heard.hz * 2;
        if (inRange >= this.range.min && inRange <= this.range.max) {
          tenorLouder = this.follows ? this.follows.tenor : this.louder.push(this.filtered, heard.hz, time);
          if (tenorLouder && this.mode === 'tenor') heard = { ...heard, hz: heard.hz * 2 };
        }
      }
      if (!heard || heard.clarity < (this.voice ? MIN_CLARITY_DRONES : MIN_CLARITY)) status = 'unclear';
      else if (heard.hz < this.range.min || heard.hz > this.range.max) status = 'out-of-range';
    }

    if (status === 'quiet') this.louder?.reset();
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
      time, status, live, levelDb, steady, calibration, tenorLouder,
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
