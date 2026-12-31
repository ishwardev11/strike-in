import test from 'node:test';
import assert from 'node:assert/strict';
import { settle, steadyText, wholeReading } from '../js/ui/screen.js';
import { LowADrift } from '../js/engine/drift.js';

test('at 480 and the normal range, 479 to 481 are in tune and nothing else is', () => {
  for (let cents = -30; cents <= 30; cents += 0.1) {
    const reads = Number(wholeReading(cents, 480)), tuned = Math.abs(Math.round(cents)) <= 5;
    assert.equal(tuned, reads >= 479 && reads <= 481, `${cents.toFixed(1)} cents reads ${reads}`);
  }
});

test('an out-of-tune note never reads the same as low A', () => {
  for (let lowA = 440; lowA <= 500; lowA++) for (const within of [2, 4, 5, 10]) {
    for (const cents of [within + 1, -within - 1]) assert.notEqual(Number(wholeReading(cents, lowA)), lowA, `${lowA}, ${cents} cents`);
  }
});

test('a drone\u2019s number holds still until it has really moved', () => {
  assert.equal(settle(null, 480.04, 0.1).toFixed(1), '480.0');
  assert.equal(settle(480, 480.06, 0.1).toFixed(1), '480.0');
  assert.equal(settle(480, 480.08, 0.1).toFixed(1), '480.1');
});

test('steadiness is in words unless cents are shown', () => {
  assert.deepEqual([steadyText(2, false), steadyText(9, false), steadyText(3, true)], ['Steady', 'Unsteady', 'Steady to 3 cents']);
});

test('a new low A is offered as a whole number', () => {
  const drift = new LowADrift(), at = { lowA: 480, tolerance: 5, limits: { min: 440, max: 500 } };
  const usual = (cents) => ({ count: 200, spread: 3, cents });
  drift.check(usual(0), at);
  assert.equal(drift.check(usual(9), at), 483);
});
