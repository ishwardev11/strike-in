import test from 'node:test';
import assert from 'node:assert/strict';
import { Tuner } from '../js/engine/tuner.js';
import { LowADrift } from '../js/engine/drift.js';
import { buildTargets } from '../js/engine/scale.js';
import { tone, wobble, join, run } from './tones.js';

const sampleRate = 48000;
const heard = (audio, config) => run(new Tuner({ sampleRate, mode: 'auto', lowA: 480, ...config }), audio).some((r) => r.practice);
const scale = (mode, lowA, seconds) => join(...buildTargets(mode, lowA).map(({ hz }) => tone({ hz, sampleRate, seconds })));

test('a practice chanter is noticed on Automatic, even a flat one', () => {
  for (const lowA of [456, 480]) assert.ok(heard(scale('practice', lowA, 0.8)), `low A ${lowA}`);
});

test('pipes and drones are never taken for a practice chanter', () => {
  assert.ok(!heard(scale('pipe', 480, 0.8)), 'pipe scale');
  assert.ok(!heard(join(...[240, 120, 480, 240, 120].map((hz) => tone({ hz, sampleRate, seconds: 1.5 })))), 'drones in turn');
  // A tenor slide moved in steps, and one moved smoothly, over 150 cents.
  assert.ok(!heard(join(...[-150, -90, -40, -10, 0].map((c) => tone({ hz: 240 * 2 ** (c / 1200), sampleRate, seconds: 1.2 })))), 'slide in steps');
  assert.ok(!heard(wobble({ hz: 240, sampleRate, seconds: 6, centsAt: (t) => -150 + 25 * t })), 'smooth slide');
  assert.ok(!heard(scale('practice', 480, 0.8), { mode: 'practice' }), 'already chosen');
});

const usual = (cents, more) => ({ count: 300, cents, spread: 3, ...more });
const at = { lowA: 480, tolerance: 5, limits: { min: 440, max: 500 } };

test('a new low A is offered only after it matched and then moved', () => {
  const drift = new LowADrift();
  assert.equal(drift.check(usual(20), at), null, 'still tuning up');
  assert.equal(drift.check(usual(2), at), null, 'in tune');
  assert.equal(drift.check(usual(14.4), at), 484);
  drift.reset();
  assert.equal(drift.check(usual(14.4), at), null, 'low A was changed by hand');
});

test('the offer needs enough steady playing, stays in range, and takes no for an answer', () => {
  const drift = new LowADrift();
  drift.check(usual(0), at);
  assert.equal(drift.check(null, at), null);
  assert.equal(drift.check(usual(14.4, { count: 60 }), at), null);
  assert.equal(drift.check(usual(14.4, { spread: 12 }), at), null);
  assert.equal(drift.check(usual(80), at), null);
  drift.decline(484);
  assert.equal(drift.check(usual(16), at), null);
  assert.ok(drift.check(usual(20), at) > 485);
});
