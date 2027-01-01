import test from 'node:test';
import assert from 'node:assert/strict';
import { KeptDrones } from '../js/engine/kept-drones.js';
import { playedLowA } from '../js/engine/drift.js';
import { Tuner } from '../js/engine/tuner.js';
import { tone, join, run } from './tones.js';

const sampleRate = 48000;

/** Plays `audio` on Automatic and keeps what the app would. */
function keep(audio) {
  const kept = new KeptDrones();
  for (const r of run(new Tuner({ sampleRate, mode: 'auto', lowA: 480 }), audio)) if (r.live && r.instrument !== 'pipe') kept.add(r);
  return kept;
}

test('a drone stays after the chanter is played, and a later drone does not disturb it', () => {
  const kept = keep(join(tone({ hz: 241, sampleRate, seconds: 3 }), tone({ hz: 119.5, sampleRate, seconds: 3 }), tone({ hz: 480, sampleRate, seconds: 1 })));
  assert.ok(Math.abs(kept.get('tenor') - 7.2) < 1, `tenor kept at ${kept.get('tenor')}`);
  assert.ok(Math.abs(kept.get('bass') + 7.2) < 1, `bass kept at ${kept.get('bass')}`);
});

test('a short sound is not kept', () => {
  assert.ok(keep(tone({ hz: 241, sampleRate, seconds: 1 })).empty);
});

test('the pitch dropping as a drone stops is not what is kept', () => {
  const kept = new KeptDrones();
  for (let i = 0; i < 100; i++) kept.add({ noteId: 'tenor', cents: i < 90 ? 2 : 2 - (i - 89) * 8, steady: 1, time: i * 0.02 });
  assert.equal(kept.get('tenor'), 2);
});

test('the latest hold replaces the one before, and low A moves both drones', () => {
  const kept = new KeptDrones();
  for (let i = 0; i < 50; i++) kept.add({ noteId: 'tenor', cents: -20, steady: 1, time: i * 0.02 });
  kept.add({ noteId: 'tenor', cents: 3, steady: 1, time: 9 });
  assert.equal(kept.get('tenor'), 3);
  kept.shift(-5);
  assert.equal(kept.get('tenor'), -2);
  assert.equal(kept.get('bass'), null);
});

test('the low A being played is offered only when it is settled, different and in range', () => {
  const at = { lowA: 480, limits: { min: 440, max: 500 } };
  const usual = { count: 200, spread: 3, cents: 14 };
  assert.equal(playedLowA(usual, at), 484);
  assert.equal(playedLowA(null, at), null);
  assert.equal(playedLowA({ ...usual, count: 100 }, at), null);
  assert.equal(playedLowA({ ...usual, spread: 12 }, at), null);
  assert.equal(playedLowA({ ...usual, cents: 1 }, at), null);
  assert.equal(playedLowA({ ...usual, cents: 90 }, at), null);
});
