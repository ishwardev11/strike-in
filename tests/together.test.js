import test from 'node:test';
import assert from 'node:assert/strict';
import { Tuner } from '../js/engine/tuner.js';
import { tone, wobble, whiteNoise, run } from './tones.js';

const lowA = 480, seconds = 4;
const falling = Array.from({ length: 12 }, (_, i) => 1 / (i + 1) ** 1.2);
const at = (hz, cents) => hz * 2 ** (cents / 1200);
const mix = (...parts) => parts[0].map((_, i) => parts.reduce((sum, p) => sum + p[i], 0));
const drone = (hz, cents, sampleRate, seed) => tone({ hz: at(hz, cents), sampleRate, seconds, timbre: falling, rms: 0.05, noise: 0.05, seed });
const listen = (audio, sampleRate = 48000) => run(new Tuner({ sampleRate, mode: 'together', lowA }), audio).filter((r) => r.time > 2.7);

function check(audio, sampleRate, bass, tenors, label) {
  const readings = listen(audio, sampleRate);
  assert.ok(readings.length >= 5, label);
  for (const r of readings) {
    if (bass === null) assert.equal(r.bass, null, label);
    else assert.ok(r.bass && Math.abs(r.bass.cents - bass) < 1, `${label}: bass ${r.bass?.cents}`);
    assert.equal(r.tenors.length, tenors.length, `${label}: ${r.tenors.map((t) => t.cents)}`);
    tenors.forEach((t, i) => assert.ok(Math.abs(r.tenors[i].cents - t) < 1, `${label}: tenor ${r.tenors[i].cents} not ${t}`));
  }
}

for (const sampleRate of [44100, 48000]) {
  test(`three drones are each read within a cent at ${sampleRate} Hz`, () => {
    for (const [bass, low, high] of [[0, -6, 8], [-20, 3, 12], [10, -40, -5], [5, 20, 60]]) {
      const audio = mix(drone(120, bass, sampleRate, 1), drone(240, low, sampleRate, 2), drone(240, high, sampleRate, 3));
      check(audio, sampleRate, bass, [low, high], `${bass}, ${low}, ${high}`);
    }
  });
}

test('the chanter playing a steady note is never taken for a drone', () => {
  const sampleRate = 48000;
  // Low G, low A, B, C, D, E, F, high G and high A, 5 cents sharp.
  for (const ratio of [7 / 8, 1, 9 / 8, 5 / 4, 4 / 3, 3 / 2, 5 / 3, 7 / 4, 2]) {
    const chanter = tone({ hz: at(lowA * ratio, 5), sampleRate, seconds, rms: 0.1, seed: 4 });
    check(mix(chanter, drone(120, -8, sampleRate, 1), drone(240, -3, sampleRate, 2), drone(240, 12, sampleRate, 3)), sampleRate, -8, [-3, 12], `chanter ${ratio}`);
    check(chanter, sampleRate, null, [], `chanter ${ratio} alone`);
  }
});

test('one drone is never shown as two, even when it wavers', () => {
  const sampleRate = 48000;
  const waver = (hz, size) => wobble({ hz, sampleRate, seconds, timbre: falling, rms: 0.05, centsAt: (t) => size * Math.sin(2 * Math.PI * 0.4 * t) });
  for (const size of [0, 1, 2]) {
    assert.ok(listen(waver(240, size)).every((r) => !r.bass && r.tenors.length === 1), `tenor wavering ${size}`);
    assert.ok(listen(waver(120, size)).every((r) => r.bass && r.tenors.length <= 1), `bass wavering ${size}`);
  }
});

test('silence and noise give no drones', () => {
  for (const audio of [new Float32Array(48000 * seconds), whiteNoise({ sampleRate: 48000, seconds })]) {
    assert.ok(listen(audio).every((r) => !r.bass && !r.tenors.length && r.status !== 'ok'));
  }
});

test('drones read against low A, and low A can be learned while they are shown', () => {
  const engine = new Tuner({ sampleRate: 48000, mode: 'together', lowA });
  engine.startCalibration();
  const chanter = tone({ hz: 474, sampleRate: 48000, seconds: 5 });
  const states = run(engine, chanter).map((r) => r.calibration).filter(Boolean);
  assert.equal(states.at(-1).phase, 'done');
  assert.ok(Math.abs(states.at(-1).hz - 474) < 0.2);
  assert.ok(Math.abs(listen(drone(240, 12, 48000, 1)).at(-1).tenors[0].reads - at(480, 12)) < 0.2);
  engine.configure({ mode: 'auto', lowA });
  assert.ok(run(engine, tone({ hz: 720, sampleRate: 48000, seconds: 1 })).at(-1).live);
});
