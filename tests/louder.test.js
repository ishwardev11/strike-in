import test from 'node:test';
import assert from 'node:assert/strict';
import { Tuner } from '../js/engine/tuner.js';
import { TIMBRES, tone, run } from './tones.js';

const sampleRate = 48000, seconds = 3;
const falling = (power) => Array.from({ length: 12 }, (_, i) => 1 / (i + 1) ** power);
const mix = (...parts) => parts[0].map((_, i) => parts.reduce((sum, p) => sum + p[i], 0));
const drone = (hz, cents, db, timbre, seed) => tone({ hz: hz * 2 ** (cents / 1200), sampleRate, seconds, timbre, rms: 0.1 * 10 ** (db / 20), noise: 0.05, seed });
const listen = (mode, audio) => run(new Tuner({ sampleRate, mode, lowA: 480 }), audio).filter((r) => r.live);

test('a tenor is read as a tenor with a quieter bass behind it', () => {
  for (const mode of ['auto', 'tenor']) {
    for (const power of [0.5, 1, 1.5]) {
      for (const db of [-7, -10, -14, -20]) {
        for (const cents of [-15, 0, 15]) {
          const live = listen(mode, mix(drone(240, 5, 0, falling(power), 1), drone(120, cents, db, falling(power), 2)));
          const label = `${mode}, power ${power}, bass ${db} dB and ${cents} cents`;
          assert.ok(live.length > 90, `${label}: ${live.length} readings`);
          for (const r of live) {
            assert.equal(r.instrument, 'tenor', label);
            assert.ok(Math.abs(r.cents - 5) < 2.5, `${label}: ${r.cents}`);
          }
        }
      }
    }
  }
});

test('the middle tenor is read as a tenor with the other tenor and the bass sounding', () => {
  for (const power of [0.5, 1, 1.5]) {
    for (const db of [-8, -12, -18]) {
      const live = listen('auto', mix(drone(240, 0, 0, falling(power), 1), drone(240, 4, db, falling(power), 2), drone(120, -3, db, falling(power), 3)));
      assert.ok(live.length > 60 && live.every((r) => r.instrument === 'tenor'), `power ${power}, others ${db} dB`);
    }
  }
});

test('the bass is still read as the bass with quieter tenors, whatever its tone', () => {
  for (const [name, timbre] of Object.entries(TIMBRES)) {
    for (const db of [-12, -18]) {
      const live = listen('auto', mix(drone(120, 0, 0, timbre, 1), drone(240, 4, db, falling(1), 2), drone(240, -4, db, falling(1), 3)));
      assert.ok(live.length > 40 && live.every((r) => r.instrument === 'bass'), `${name}, tenors ${db} dB`);
    }
  }
});
