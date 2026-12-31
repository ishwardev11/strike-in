// McLeod pitch method: normalised autocorrelation, computed with an FFT.
//
// It always searches the full range of the instrument, whatever the mode.
// Searching only the mode's own range would turn a 240 Hz tenor drone into a
// "120 Hz bass drone", because a 240 Hz wave also repeats 120 times a second.

export const SEARCH_MIN_HZ = 85;
export const SEARCH_MAX_HZ = 1250;

// The shortest period whose peak reaches this share of the best peak wins.
// Lower risks low A reading as high A; higher risks the reverse.
// 0.9 was chosen on real pipes: drones behind high A pull its own peak down.
const PEAK_RATIO = 0.9;
// Drones behind the chanter add longer repeats of their own. A chanter note is believed
// when its peak reaches CHANTER_RATIO of the best one, and is read an octave up when the
// peak there is nearly as good: the drones also strengthen low A underneath high A.
const CHANTER_RATIO = 0.84;
const OCTAVE_RATIO = 0.87;
// A tenor's fifth harmonic can turn F into a very flat low G, always at half of F. That close
// to it, a weaker peak an octave up is enough. A real low G hardly has one there.
const LOW_F_RATIO = 0.55;
const LOW_F_CENTS = 20;

export class FFT {
  constructor(size) {
    this.size = size;
    this.cos = new Float64Array(size / 2);
    this.sin = new Float64Array(size / 2);
    for (let i = 0; i < size / 2; i++) {
      this.cos[i] = Math.cos(2 * Math.PI * i / size);
      this.sin[i] = Math.sin(2 * Math.PI * i / size);
    }
    this.rev = new Uint32Array(size);
    const bits = Math.log2(size);
    for (let i = 0; i < size; i++) this.rev[i] = (this.rev[i >> 1] >> 1) | ((i & 1) << (bits - 1));
  }

  run(re, im) {
    const { size, cos, sin, rev } = this;
    for (let i = 0; i < size; i++) {
      const j = rev[i];
      if (j > i) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    for (let half = 1; half < size; half *= 2) {
      const step = size / (2 * half);
      for (let start = 0; start < size; start += 2 * half) {
        for (let k = 0; k < half; k++) {
          const c = cos[k * step], s = sin[k * step];
          const a = start + k, b = a + half;
          const tr = re[b] * c + im[b] * s;
          const ti = im[b] * c - re[b] * s;
          re[b] = re[a] - tr; im[b] = im[a] - ti;
          re[a] += tr; im[a] += ti;
        }
      }
    }
  }
}

/**
 * Autocorrelation of real samples. Sound has no imaginary part, so pairs of samples share
 * one complex number and a transform of half the size does the work.
 */
class Autocorrelation {
  constructor(size) {
    this.size = size;
    this.fft = new FFT(size / 2);
    this.re = new Float64Array(size / 2);
    this.im = new Float64Array(size / 2);
    this.power = new Float64Array(size / 2 + 1);
    this.cos = Float64Array.from({ length: size / 2 + 1 }, (_, k) => Math.cos(2 * Math.PI * k / size));
    this.sin = Float64Array.from({ length: size / 2 + 1 }, (_, k) => Math.sin(2 * Math.PI * k / size));
  }

  /** `x` is followed by silence up to `size`. Writes the first `out.length` lags into `out`. */
  run(x, out) {
    const { size, fft, re, im, power, cos, sin } = this, half = size / 2, n = x.length;
    for (let i = 0; i < half; i++) {
      re[i] = 2 * i < n ? x[2 * i] : 0;
      im[i] = 2 * i + 1 < n ? x[2 * i + 1] : 0;
    }
    fft.run(re, im);
    // Separate the even and odd samples' spectra, join them, and keep the power.
    for (let k = 0; k <= half; k++) {
      const a = k % half, b = (half - k) % half;
      const er = (re[a] + re[b]) / 2, ei = (im[a] - im[b]) / 2;
      const or = (im[a] + im[b]) / 2, oi = (re[b] - re[a]) / 2;
      power[k] = (er + or * cos[k] + oi * sin[k]) ** 2 + (ei + oi * cos[k] - or * sin[k]) ** 2;
    }
    // And back the same way. The sign of `im` is turned so a forward transform goes backwards.
    for (let k = 0; k < half; k++) {
      const sum = power[k] + power[half - k], gap = power[k] - power[half - k];
      re[k] = sum - gap * sin[k];
      im[k] = -gap * cos[k];
    }
    fft.run(re, im);
    for (let lag = 0; lag < out.length; lag++) out[lag] = (lag % 2 ? -im[lag >> 1] : re[lag >> 1]) / size;
  }
}

export class PitchDetector {
  constructor(sampleRate, windowSize) {
    this.sampleRate = sampleRate;
    this.windowSize = windowSize;
    this.minLag = Math.floor(sampleRate / SEARCH_MAX_HZ);
    this.maxLag = Math.ceil(sampleRate / SEARCH_MIN_HZ);
    // Longer lags are used only to measure more periods, never to find the note.
    this.measureLag = Math.max(this.maxLag, windowSize >> 1);
    let size = 1;
    while (size < windowSize + this.measureLag + 2) size *= 2;
    this.correlation = new Autocorrelation(size);
    this.centred = new Float64Array(windowSize);
    this.matches = new Float64Array(this.measureLag + 2);
    this.nsdf = new Float64Array(this.measureLag + 2);
  }

  /**
   * Returns { hz, clarity, whole } or null. Clarity is 1 for a perfectly repeating wave.
   * `whole` is the clarity of everything heard together, such as a tenor and the bass.
   * `chanter` is the range { min, max, lowF } to look for a chanter in behind drones, or null.
   * `lowF` is half of F, if F is one of the notes.
   */
  detect(x, chanter = null) {
    const { centred, matches, nsdf, windowSize: n, minLag, maxLag } = this;
    let mean = 0;
    for (let i = 0; i < n; i++) mean += x[i];
    mean /= n;
    let energy = 0;
    for (let i = 0; i < n; i++) { const v = x[i] - mean; centred[i] = v; energy += v * v; }
    if (energy < 1e-12) return null;

    let norm = 2 * energy;
    nsdf[0] = norm;
    for (let lag = 1; lag < nsdf.length; lag++) {
      norm -= centred[lag - 1] ** 2 + centred[n - lag] ** 2;
      nsdf[lag] = norm;
    }
    this.correlation.run(centred, matches);
    for (let lag = 0; lag < nsdf.length; lag++) nsdf[lag] = 2 * matches[lag] / nsdf[lag];

    // Skip the peak around lag 0, then collect the local peaks.
    let lag = 1;
    while (lag < maxLag && nsdf[lag] > 0) lag++;
    const peaks = [];
    let best = 0;
    for (lag = Math.max(lag, minLag); lag <= maxLag; lag++) {
      if (nsdf[lag] > 0 && nsdf[lag] > nsdf[lag - 1] && nsdf[lag] >= nsdf[lag + 1]) {
        const peak = this.#interpolate(lag);
        peaks.push(peak);
        if (peak.value > best) best = peak.value;
      }
    }
    const first = (chanter && this.#behindDrones(peaks, best, chanter)) ?? peaks.find((p) => p.value >= PEAK_RATIO * best);
    if (!first) return null;

    // Measure across as many whole periods as fit: any error is divided by
    // the count. Step up gradually so the predicted lag stays on the right peak.
    let period = first.lag;
    for (let count = 2; count * period < this.measureLag - 1; count++) {
      const near = this.#climb(Math.round(count * period), Math.max(2, Math.floor(period / 20)));
      if (near === null) break;
      const peak = this.#interpolate(near);
      if (peak.value < 0.9 * first.value) break;
      period = peak.lag / count;
    }
    return { hz: this.sampleRate / period, clarity: Math.min(1, first.clarity ?? first.value), whole: Math.min(1, best) };
  }

  #behindDrones(peaks, best, { min, max, lowF }) {
    const inside = peaks.filter((p) => p.lag >= this.sampleRate / max && p.lag <= this.sampleRate / min);
    const top = inside.reduce((a, b) => (a && a.value >= b.value ? a : b), null);
    if (!top || top.value < CHANTER_RATIO * best) return null;
    const doubtful = lowF && Math.abs(1200 * Math.log2(this.sampleRate / top.lag / lowF)) <= LOW_F_CENTS;
    const enough = (doubtful ? LOW_F_RATIO : OCTAVE_RATIO) * top.value;
    const octaveUp = inside.find((p) => p.value >= enough && Math.abs(top.lag / p.lag - 2) < 0.06);
    if (!octaveUp) return top;
    return doubtful ? { ...octaveUp, clarity: top.value } : octaveUp; // the drone hides how clear the F is
  }

  #climb(centre, reach) {
    const { nsdf, measureLag } = this;
    let at = centre;
    const hi = Math.min(measureLag, centre + reach);
    for (let i = centre - reach; i <= hi; i++) if (nsdf[i] > nsdf[at]) at = i;
    return nsdf[at] >= nsdf[at - 1] && nsdf[at] >= nsdf[at + 1] ? at : null;
  }

  #interpolate(lag) {
    const a = this.nsdf[lag - 1], b = this.nsdf[lag], c = this.nsdf[lag + 1];
    const curve = a - 2 * b + c;
    const d = curve === 0 ? 0 : 0.5 * (a - c) / curve;
    return { lag: lag + d, value: b - 0.25 * (a - c) * d };
  }
}
