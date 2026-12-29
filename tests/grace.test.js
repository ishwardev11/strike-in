import test from 'node:test';
import assert from 'node:assert/strict';
import { TunerEngine } from '../js/engine/engine.js';
import { buildTargets } from '../js/engine/scale.js';
import { tone, join, run } from './tones.js';

for (const sampleRate of [44100, 48000]) {
  test(`50 ms grace notes never change the reading at ${sampleRate} Hz`, () => {
    for (const mode of ['pipe', 'practice']) {
      const lowA = mode === 'practice' ? 240 : 480;
      const targets = buildTargets(mode, lowA);
      for (const main of targets) {
        for (const grace of targets) {
          if (grace === main) continue;
          const long = tone({ hz: main.hz, sampleRate, seconds: 0.4 });
          const short = tone({ hz: grace.hz, sampleRate, seconds: 0.05, seed: 2 });
          const audio = join(long, short, long, short, long);
          const readings = run(new TunerEngine({ sampleRate, mode, lowA }), audio).filter((r) => r.hz !== null);
          const label = `${mode}: ${grace.name} grace on ${main.name}`;
          for (const r of readings) {
            assert.equal(r.note, main.name, `${label} read ${r.note}`);
            assert.ok(Math.abs(r.cents) <= 2, `${label} moved the reading ${r.cents.toFixed(2)} cents`);
          }
          assert.ok(readings.at(-1).live, `${label}: reading did not come back`);
        }
      }
    }
  });
}
