import test from 'node:test';
import assert from 'node:assert/strict';
import { TunerEngine } from '../js/engine/engine.js';
import { MODES, buildTargets, centsBetween } from '../js/engine/scale.js';
import { TIMBRES, tone, run } from './tones.js';

const LOW_A = [465, 480, 490];

/** Every live reading, not only the last, must be the right note within 2 cents. */
function checkSteady({ mode, lowA, sampleRate, target, detune = 0, timbre, noise, label }) {
  const hz = target.hz * 2 ** (detune / 1200);
  const engine = new TunerEngine({ sampleRate, mode, lowA });
  const live = run(engine, tone({ hz, sampleRate, seconds: 0.8, timbre, noise })).filter((r) => r.live);
  assert.ok(live.length >= 8, `${label}: only ${live.length} live readings`);
  let worst = 0;
  for (const r of live) {
    const error = centsBetween(r.hz, hz);
    assert.equal(r.note, target.name, `${label}: read ${r.note} at ${r.hz.toFixed(1)} Hz`);
    assert.ok(Math.abs(error) <= 2, `${label}: ${error.toFixed(2)} cents out`);
    assert.ok(Math.abs(r.cents - detune) <= 2, `${label}: showed ${r.cents.toFixed(2)} cents`);
    worst = Math.max(worst, Math.abs(error));
  }
  return worst;
}

export function accuracyTests(mode, sampleRate) {
  test(`${MODES[mode].label} at ${sampleRate} Hz: right note within 2 cents`, (t) => {
    let worst = 0, count = 0;
    for (const pipeLowA of LOW_A) {
      const lowA = mode === 'practice' ? pipeLowA / 2 : pipeLowA;
      for (const target of buildTargets(mode, lowA)) {
        for (const [name, timbre] of Object.entries(TIMBRES)) {
          for (const noise of [0, 0.1, 0.2]) {
            for (const detune of [0, -20, 20]) {
              const label = `${target.name}, low A ${lowA}, ${name}, noise ${noise}, ${detune} cents`;
              worst = Math.max(worst, checkSteady({ mode, lowA, sampleRate, target, detune, timbre, noise, label }));
              count++;
            }
          }
        }
      }
    }
    t.diagnostic(`${count} tones, worst error ${worst.toFixed(2)} cents`);
  });
}
