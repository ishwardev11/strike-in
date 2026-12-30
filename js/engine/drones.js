// Hears the bass and both tenors separately while they all sound, with or without the chanter.
//
// Two seconds of sound are split into very fine pitches. The bass is an octave below the
// tenors, so its odd harmonics are its own. The tenors are looked for in theirs, after
// taking away what the bass puts there. The chanter covers some of these: low A every even
// tenor harmonic, E the third, C the fifth, and G the seventh. So a drone is believed only
// when at least two harmonics that no single chanter note can cover agree.

import { FFT } from './detector.js';
import { asLowA } from './scale.js';
import { median } from './tracker.js';

const WINDOW_SEC = 2;
const HOP_SEC = 0.2;
const WORK_HZ = 5500;       // plenty for the highest harmonic used, and quick
const REACH_CENTS = 80;     // how far out a drone can be and still be recognised
const QUIET_DB = -55;
const ABOVE_FLOOR_DB = 12;  // how far a pitch must stand clear of the noise
const BELOW_TOP_DB = 26;    // quieter than this beside the loudest nearby is ignored
const BELOW_ALL_DB = 50;    // and so is anything this far below the loudest sound of all
const APART_CENTS = 2.5;    // closer tenors can't be told apart in two seconds
// A drone wavers a little in two seconds, which puts faint pitches close beside it. So a
// pitch this close to another drone must be nearly as loud to be a drone of its own.
const CLOSE_CENTS = 7;
const BELOW_DB = { close: 6, far: 15, shown: 12 }; // `shown`: easier to stay than to appear
const SECOND_SHARE = 0.6;   // a second drone must show in this much of the harmonics fine enough to part them
// A tenor exactly on the bass can only be told by its extra strength: more to begin with
// than to stay, because tenors often arrive there while being tuned.
const ON_BASS_DB = { start: 5, stay: 1 };
const KEEP_SEC = 0.7;       // a drone may drop out this long before it disappears
const SETTLE = 3;           // looks that must agree before a drone appears
const BASS = [1, 3, 5, 7, 9];
const TENOR = [1, 2, 3, 4, 5, 6, 7];

const cents = (hz, from) => 1200 * Math.log2(hz / from);

export class DroneSet {
  constructor({ sampleRate, lowA }) {
    this.sampleRate = sampleRate;
    this.step = Math.floor(sampleRate / WORK_HZ);
    this.rate = sampleRate / this.step;
    // Low-pass filter, so nothing above the working range folds back into it.
    const taps = 12 * this.step + 1, middle = (taps - 1) / 2, cut = 0.8 / this.step;
    this.filter = Float64Array.from({ length: taps }, (_, i) => {
      const t = i - middle, sinc = t ? Math.sin(Math.PI * cut * t) / (Math.PI * t) : cut;
      return sinc * (0.54 - 0.46 * Math.cos(2 * Math.PI * i / (taps - 1)));
    });
    this.input = new Float32Array(taps); // a ring of the newest samples
    this.at = 0;
    this.samples = 0;
    const size = Math.round(WINDOW_SEC * this.rate);
    this.work = new Float32Array(size);
    this.filled = 0;
    this.hop = Math.round(HOP_SEC * this.rate);
    this.sinceHop = 0;
    this.hann = Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / size));
    let bins = 1;
    while (bins < 2 * size) bins *= 2;
    this.fft = new FFT(bins);
    this.re = new Float64Array(bins);
    this.im = new Float64Array(bins);
    this.configure({ lowA });
  }

  /** Changing low A starts listening afresh, because every place looked at has moved. */
  configure({ lowA }) {
    this.lowA = lowA;
    this.bass = [];   // recent looks: [time, cents]
    this.tenors = []; // recent looks: [time, [cents, ...]]
    this.shown = [];  // tenors on screen now, in cents
  }

  process(input) {
    const out = [], { filter, step } = this, taps = filter.length;
    for (let i = 0; i < input.length; i++) {
      this.input[this.at] = input[i];
      this.at = (this.at + 1) % taps;
      if (++this.samples % step) continue;
      let v = 0;
      for (let k = 0, j = this.at; k < taps; k++, j = j + 1 === taps ? 0 : j + 1) v += filter[k] * this.input[j];
      this.work[this.filled++] = v;
      if (this.filled < this.work.length) continue;
      out.push(this.#look());
      this.work.copyWithin(0, this.hop);
      this.filled -= this.hop;
    }
    return out;
  }

  #look() {
    const { work, hann, re, im, fft, lowA } = this, time = this.samples / this.sampleRate;
    // Only the newest part decides whether the sound has stopped.
    let sum = 0;
    for (let i = work.length - this.hop; i < work.length; i++) sum += work[i] ** 2;
    const levelDb = 10 * Math.log10(sum / this.hop + 1e-12);
    if (levelDb < QUIET_DB) {
      this.configure({ lowA });
      return { time, levelDb, lowA, status: 'quiet', bass: null, tenors: [] };
    }
    re.fill(0); im.fill(0);
    for (let i = 0; i < work.length; i++) re[i] = work[i] * hann[i];
    fft.run(re, im);
    let most = 0;
    for (let i = 0; i < fft.size / 2; i++) most = Math.max(most, re[i] ** 2 + im[i] ** 2);
    this.loudest = 10 * Math.log10(most + 1e-20);

    const bassHz = lowA / 4, tenorHz = lowA / 2;
    const bass = gather(BASS.map((n) => this.#lines(bassHz, n)), (seen) => seen.some((n) => n === 1 || n === 3))[0] ?? null;
    if (bass) this.bass.push([time, bass.cents]);
    const heardBass = steady(this.bass, time);
    const found = this.#findTenors(TENOR.map((n) => this.#lines(tenorHz, n)), bass);
    if (found.length) this.tenors.push([time, found]);
    const tenors = this.shown = this.#tenors(time);
    const status = heardBass === null && !tenors.length ? 'unclear' : 'ok';
    const show = (c, hz) => ({ cents: c, hz: hz * 2 ** (c / 1200), reads: asLowA(c, lowA) });
    return { time, levelDb, lowA, status, bass: heardBass === null ? null : show(heardBass, bassHz), tenors: tenors.map((c) => show(c, tenorHz)) };
  }

  /** One or two tenors: two only when most of the recent looks found two. */
  #tenors(time) {
    this.tenors = this.tenors.filter(([t]) => t > time - KEEP_SEC - 1e-6);
    if (this.tenors.length < SETTLE) return [];
    const two = this.tenors.filter(([, f]) => f.length === 2);
    if (two.length > this.tenors.length / 2) return [0, 1].map((i) => median(two.map(([, f]) => f[i])));
    const one = this.tenors.filter(([, f]) => f.length === 1);
    return [median((one.length ? one : two).map(([, f]) => (f.length === 1 ? f[0] : (f[0] + f[1]) / 2)))];
  }

  /** Pitches near the `n`th harmonic of `base`: { n, lines: [{ cents, db, weight }] }. */
  #lines(base, n) {
    const { re, im, fft, rate } = this, perBin = rate / fft.size, centre = base * n;
    const from = Math.floor(centre * 2 ** (-REACH_CENTS / 1200) / perBin) - 1;
    const to = Math.ceil(centre * 2 ** (REACH_CENTS / 1200) / perBin) + 1;
    const db = [];
    for (let i = from; i <= to; i++) db.push(10 * Math.log10(re[i] ** 2 + im[i] ** 2 + 1e-20));
    const floor = median(db);
    let top = -Infinity;
    const lines = [];
    for (let i = 1; i < db.length - 1; i++) {
      const [a, b, c] = [db[i - 1], db[i], db[i + 1]];
      if (!(b > a && b >= c)) continue;
      const d = 0.5 * (a - c) / (a - 2 * b + c), height = b - 0.25 * (a - c) * d;
      top = Math.max(top, height);
      lines.push({ cents: cents((from + i + d) * perBin, centre), db: height });
    }
    const least = Math.max(floor + ABOVE_FLOOR_DB, top - BELOW_TOP_DB, this.loudest - BELOW_ALL_DB);
    return { n, lines: lines.filter((l) => l.db >= least).map((l) => ({ ...l, weight: Math.min(1, (l.db - least) / 12 + 0.25) })) };
  }

  #findTenors(harmonics, bass) {
    const near = (l, n) => bass && Math.abs(l.cents - bass.cents) < tolerance(n);
    const clear = harmonics.map(({ n, lines }) => ({ n, lines: lines.filter((l) => !near(l, n)) }));
    const bassHere = bass && { cents: bass.cents, levels: new Map() }; // where the tenors are looked for
    if (bass) for (const { n, lines } of harmonics) for (const l of lines) if (near(l, n)) bassHere.levels.set(n, Math.max(l.db, bassHere.levels.get(n) ?? -Infinity));
    const shown = (c, within = 2) => this.shown.some((t) => Math.abs(t - c) < within);
    const kept = [];
    for (const f of gather(clear, () => true)) {
      if (kept.length < 2 && [...kept, ...(bass ? [bassHere] : [])].every((k) => separate(k, f, shown(f.cents)))) kept.push(f);
    }
    if (bass) {
      // How much stronger the bass's even harmonics are than the odd ones beside them. The
      // second strongest is used, because one alone could be the chanter.
      const extra = [...bassHere.levels].flatMap(([n, db]) => {
        const beside = [2 * n - 1, 2 * n + 1].map((k) => bass.levels.get(k)).filter((v) => v !== undefined);
        return beside.length ? [db - Math.max(...beside)] : [];
      });
      const wanted = this.shown.length > kept.length && shown(bass.cents, 5) ? ON_BASS_DB.stay : ON_BASS_DB.start;
      if (kept.length < 2 && extra.length >= 2 && extra.sort((a, b) => b - a)[1] > wanted) kept.push(bass);
    }
    return kept.map((t) => t.cents).sort((a, b) => a - b);
  }
}

/** Whether `second` is a drone of its own, not a side effect of `first` wavering. */
function separate(first, second, shown) {
  const apart = Math.abs(first.cents - second.cents);
  if (apart < APART_CENTS) return false;
  const fine = [...first.levels.keys()].filter((n) => n * apart > 9);
  const both = fine.filter((n) => second.levels.has(n));
  if (!fine.length) return apart >= CLOSE_CENTS;
  if (both.length < Math.min(2, fine.length) || both.length < SECOND_SHARE * fine.length) return false;
  return median(both.map((n) => first.levels.get(n) - second.levels.get(n))) <= (apart >= CLOSE_CENTS ? BELOW_DB.far : shown ? BELOW_DB.shown : BELOW_DB.close);
}

const tolerance = (n) => 1 + 1.5 / n; // low harmonics are read less finely

/** The middle of the newest looks, or null when the drone has gone or only just appeared. */
function steady(looks, time) {
  while (looks.length && looks[0][0] <= time - KEEP_SEC - 1e-6) looks.shift();
  return looks.length < SETTLE ? null : median(looks.map(([, c]) => c));
}

/** Finds the pitches that several harmonics agree on, strongest first. */
function gather(harmonics, believable) {
  const found = [];
  const candidates = harmonics.flatMap(({ n, lines }) => lines.map((l) => ({ ...l, n })));
  for (const start of candidates) {
    let sum = 0, weights = 0, score = 0;
    const seen = [], levels = new Map();
    for (const { n, lines } of harmonics) {
      const l = lines.reduce((best, x) => (Math.abs(x.cents - start.cents) <= tolerance(n) && (!best || x.db > best.db) ? x : best), null);
      if (!l) continue;
      seen.push(n);
      levels.set(n, l.db);
      const fine = l.weight * n;
      sum += l.cents * fine; weights += fine;
      score += l.weight;
    }
    if (seen.filter((n) => n % 2).length >= 2 && believable(seen)) found.push({ cents: sum / weights, score, levels });
  }
  found.sort((a, b) => b.score - a.score);
  return found.filter((f, i) => !found.slice(0, i).some((k) => Math.abs(k.cents - f.cents) < 1));
}
