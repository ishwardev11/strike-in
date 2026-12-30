import test from 'node:test';
import assert from 'node:assert/strict';
import { TunerEngine } from '../js/engine/engine.js';
import { MODES, buildTargets, centsBetween } from '../js/engine/scale.js';
import { TIMBRES, tone, whiteNoise, wobble, join, run } from './tones.js';

const sampleRate = 48000;

test('every note and drone reads exactly low A when in tune', () => {
  for (const lowA of [440, 466, 470, 480, 484, 500]) {
    for (const mode of Object.keys(MODES)) {
      for (const target of buildTargets(mode, lowA)) {
        const last = run(new TunerEngine({ sampleRate, mode, lowA }), tone({ hz: target.hz, sampleRate, seconds: 0.6 })).at(-1);
        assert.equal(last.note, target.name);
        assert.ok(Math.abs(last.reads - lowA) < 0.3, `${mode} ${target.name} read ${last.reads}, not ${lowA}`);
      }
    }
  }
});

test('a sharp D reads above low A by the same number of cents', () => {
  const last = run(new TunerEngine({ sampleRate, lowA: 484 }), tone({ hz: 650, sampleRate, seconds: 0.6 })).at(-1);
  assert.equal(last.note, 'D');
  assert.ok(Math.abs(last.reads - 487.5) < 0.2);
  assert.ok(Math.abs(last.cents - 12.5) < 0.5);
});

test('a pinned note keeps its name when it is far out, and ignores other notes', () => {
  const f = buildTargets('pipe', 480).find((t) => t.id === 'f').hz;
  const sharpF = tone({ hz: f * 2 ** (50 / 1200), sampleRate, seconds: 0.6 });
  assert.equal(run(new TunerEngine({ sampleRate }), sharpF).at(-1).note, 'High G');
  const pinned = run(new TunerEngine({ sampleRate, pinned: 'f' }), sharpF).at(-1);
  assert.equal(pinned.note, 'F');
  assert.ok(Math.abs(pinned.cents - 50) < 2);
  assert.ok(run(new TunerEngine({ sampleRate, pinned: 'f' }), tone({ hz: 480, sampleRate, seconds: 0.6 })).every((r) => r.hz === null));
});

test('the name does not flicker between F and high G', () => {
  const f = buildTargets('pipe', 480).find((t) => t.id === 'f').hz;
  const audio = wobble({ hz: f * 2 ** (42 / 1200), sampleRate, seconds: 4, centsAt: (t) => 3 * Math.sin(2 * Math.PI * t) });
  const names = run(new TunerEngine({ sampleRate }), audio).filter((r) => r.live).map((r) => r.note);
  assert.ok(names.filter((n, i) => i && n !== names[i - 1]).length <= 1);
});

test('changing low A while playing carries on without a gap', () => {
  const engine = new TunerEngine({ sampleRate, lowA: 480 });
  run(engine, tone({ hz: 484, sampleRate, seconds: 0.6 }));
  engine.configure({ mode: 'pipe', lowA: 484 });
  const after = run(engine, tone({ hz: 484, sampleRate, seconds: 0.4 }));
  assert.ok(Math.abs(after.at(-1).cents) < 1);
  assert.ok(after.findIndex((r) => r.live) * 0.02 < 0.25);
});

test('steadiness measures how far the pitch wandered', () => {
  const steadyAt = (depth) => run(new TunerEngine({ sampleRate }), wobble({ hz: 480, sampleRate, seconds: 3, centsAt: (t) => depth * Math.sin(2 * Math.PI * t) })).at(-1).steady;
  assert.ok(steadyAt(0) < 0.5);
  assert.ok(Math.abs(steadyAt(6) - 6) < 1.5, `measured ${steadyAt(6)}`);
});

function calibrate(audio, config = {}) {
  const engine = new TunerEngine({ sampleRate, ...config });
  engine.startCalibration();
  const states = run(engine, audio).map((r) => r.calibration).filter(Boolean);
  return states.at(-1);
}

test('low A is learned from three seconds of steady sound', () => {
  for (const hz of [466.2, 470, 481.3, 489.5]) {
    for (const timbre of Object.values(TIMBRES)) {
      const result = calibrate(join(new Float32Array(sampleRate), tone({ hz, sampleRate, seconds: 4, timbre, noise: 0.1 })));
      assert.equal(result.phase, 'done');
      assert.ok(Math.abs(result.hz - hz) <= 0.1, `${hz} learned as ${result.hz}`);
    }
  }
});

test('practice chanter and drone modes learn from the right chanter', () => {
  const practice = calibrate(tone({ hz: 238.5, sampleRate, seconds: 4 }), { mode: 'practice' });
  assert.ok(Math.abs(practice.hz - 477) <= 0.1);
  for (const mode of ['tenor', 'bass']) assert.ok(Math.abs(calibrate(tone({ hz: 482, sampleRate, seconds: 4 }), { mode }).hz - 482) <= 0.1);
});

test('low A can be learned from 440 to 500, and not beyond', () => {
  assert.equal(calibrate(tone({ hz: 441, sampleRate, seconds: 4 })).phase, 'done');
  assert.equal(calibrate(tone({ hz: 499, sampleRate, seconds: 4 })).phase, 'done');
  const beyond = calibrate(tone({ hz: 503, sampleRate, seconds: 4 }));
  assert.equal(beyond.phase, 'failed');
  assert.equal(beyond.reason, 'outside');
});

test('a flat practice chanter can be learned and names its notes correctly', () => {
  assert.equal(calibrate(tone({ hz: 228.1, sampleRate, seconds: 4 }), { mode: 'practice' }).phase, 'done');
  for (const target of buildTargets('practice', 456.2)) {
    const last = run(new TunerEngine({ sampleRate, mode: 'practice', lowA: 456.2 }), tone({ hz: target.hz, sampleRate, seconds: 0.6 })).at(-1);
    assert.equal(last.note, target.name);
  }
});

test('normal blowing is accepted and its middle value used', () => {
  const result = calibrate(wobble({ hz: 480, sampleRate, seconds: 7, centsAt: (t) => 4 * Math.sin(2 * Math.PI * 0.8 * t) }));
  assert.equal(result.phase, 'done');
  assert.ok(Math.abs(result.hz - 480) < 0.6);
});

test('the steadiest three seconds are used when the start is unsteady', () => {
  const audio = wobble({ hz: 480, sampleRate, seconds: 7, centsAt: (t) => (t < 2.5 ? -30 + 12 * t : 0) });
  const result = calibrate(audio);
  assert.equal(result.phase, 'done');
  assert.ok(Math.abs(result.hz - 480) <= 0.1, `learned ${result.hz}`);
  assert.ok(result.spread <= 6);
});

test('low A is learned with the phone right against the chanter', () => {
  const result = calibrate(tone({ hz: 484, sampleRate, seconds: 4, rms: 2 }).map((v) => Math.max(-1, Math.min(1, v))));
  assert.equal(result.phase, 'done');
  assert.ok(Math.abs(result.hz - 484) <= 0.1);
});

test('a squeak before the note does not end the listening', () => {
  const gap = new Float32Array(sampleRate);
  const result = calibrate(join(tone({ hz: 471, sampleRate, seconds: 0.4 }), gap, tone({ hz: 480, sampleRate, seconds: 4 })));
  assert.equal(result.phase, 'done');
  assert.ok(Math.abs(result.hz - 480) <= 0.1);
});

test('low A is refused when it should be', () => {
  const quiet = new Float32Array(sampleRate * 13);
  const reason = (audio, config) => { const r = calibrate(audio, config); assert.equal(r.phase, 'failed'); return r.reason; };
  assert.equal(reason(wobble({ hz: 480, sampleRate, seconds: 7, centsAt: (t) => 15 * Math.sin(2 * Math.PI * t) })), 'unsteady');
  assert.equal(reason(wobble({ hz: 480, sampleRate, seconds: 7, centsAt: (t) => 10 * t - 35 })), 'unsteady');
  assert.equal(reason(join(tone({ hz: 480, sampleRate, seconds: 1.5 }), quiet)), 'stopped');
  assert.equal(reason(quiet), 'nothing');
  assert.equal(reason(whiteNoise({ sampleRate, seconds: 13 })), 'nothing');
  assert.equal(reason(tone({ hz: 960, sampleRate, seconds: 13 })), 'wrong-note');
  assert.equal(reason(tone({ hz: 540, sampleRate, seconds: 13 })), 'wrong-note');
  assert.equal(reason(tone({ hz: 420, sampleRate, seconds: 13 })), 'wrong-note');
  assert.equal(reason(tone({ hz: 435, sampleRate, seconds: 4 })), 'outside');
});
