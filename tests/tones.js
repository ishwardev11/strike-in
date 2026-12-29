// Test-tone generator with repeatable noise.

export function random(seed = 1) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Relative strength of harmonics 1, 2, 3...
export const TIMBRES = {
  strongHarmonics: [1, 0.9, 0.8, 0.9, 0.6, 0.5, 0.4, 0.3, 0.25, 0.2],
  weakFundamental: [0.1, 1, 0.7, 0.9, 0.5, 0.6, 0.3, 0.3, 0.2, 0.2],
  veryStrongSecond: [0.15, 1, 0.3, 0.5, 0.2, 0.3, 0.1, 0.1],
  missingFundamental: [0, 0.8, 1, 0.7, 0.6, 0.4, 0.3],
};

/** `noise` is the noise RMS relative to the tone's RMS. Output RMS is `rms`. */
export function tone({ hz, sampleRate, seconds, timbre = TIMBRES.strongHarmonics, noise = 0, rms = 0.12, seed = 1 }) {
  const rand = random(seed);
  const parts = timbre
    .map((amp, i) => ({ amp, w: 2 * Math.PI * hz * (i + 1) / sampleRate, phase: rand() * 2 * Math.PI }))
    .filter((p) => p.w < Math.PI * 0.95)
    // Rotating a point is far quicker than calling Math.sin for every sample.
    .map((p) => ({ ...p, s: p.amp * Math.sin(p.phase), c: p.amp * Math.cos(p.phase), ds: Math.sin(p.w), dc: Math.cos(p.w) }));
  const toneRms = Math.sqrt(parts.reduce((s, p) => s + p.amp ** 2 / 2, 0));
  const out = new Float32Array(Math.round(seconds * sampleRate));
  for (let i = 0; i < out.length; i++) {
    let v = 0;
    for (const p of parts) {
      v += p.s;
      const s = p.s * p.dc + p.c * p.ds;
      p.c = p.c * p.dc - p.s * p.ds;
      p.s = s;
    }
    // Uniform noise of width 2 has an RMS of 1/sqrt(3).
    out[i] = rms * (v / toneRms + noise * Math.sqrt(3) * (2 * rand() - 1));
  }
  return out;
}

export function whiteNoise({ sampleRate, seconds, rms = 0.12, seed = 1 }) {
  const rand = random(seed);
  return Float32Array.from({ length: Math.round(seconds * sampleRate) }, () => rms * Math.sqrt(3) * (2 * rand() - 1));
}

export function join(...parts) {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

// Feed audio in the block size the phone uses.
export function run(engine, audio, block = 1024) {
  const out = [];
  for (let i = 0; i < audio.length; i += block) out.push(...engine.process(audio.subarray(i, i + block)));
  return out;
}

/** A tone whose pitch wanders: `centsAt(t)` gives the offset at each moment. */
export function wobble({ hz, sampleRate, seconds, centsAt, rms = 0.12, timbre = TIMBRES.strongHarmonics }) {
  const norm = rms / Math.sqrt(timbre.reduce((s, a) => s + a * a / 2, 0));
  const out = new Float32Array(Math.round(seconds * sampleRate));
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    phase += 2 * Math.PI * hz * 2 ** (centsAt(i / sampleRate) / 1200) / sampleRate;
    for (let h = 0; h < timbre.length; h++) out[i] += norm * timbre[h] * Math.sin(phase * (h + 1));
  }
  return out;
}
