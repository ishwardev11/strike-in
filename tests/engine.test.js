import test from 'node:test';
import assert from 'node:assert/strict';
import { TunerEngine } from '../js/engine/engine.js';
import { MODES, SCALE, buildTargets, centsBetween, nearestNote } from '../js/engine/scale.js';
import { TIMBRES, tone, whiteNoise, join, run } from './tones.js';

for (const sampleRate of [44100, 48000]) {
  test(`silence and noise give no note at ${sampleRate} Hz`, () => {
    for (const mode of Object.keys(MODES)) {
      const lowA = mode === 'practice' ? 240 : 480;
      const none = (audio, what) => {
        const readings = run(new TunerEngine({ sampleRate, mode, lowA }), audio);
        assert.ok(readings.length > 10);
        assert.ok(readings.every((r) => r.hz === null && !r.live), `${mode}: ${what} gave a note`);
      };
      none(new Float32Array(sampleRate * 2), 'silence');
      for (let seed = 1; seed <= 5; seed++) none(whiteNoise({ sampleRate, seconds: 2, seed }), 'noise');
      none(tone({ hz: buildTargets(mode, lowA)[0].hz, sampleRate, seconds: 1, rms: 0.0005 }), 'very quiet tone');
    }
  });
}

test('a real note change is followed', () => {
  const sampleRate = 48000;
  const audio = join(tone({ hz: 480, sampleRate, seconds: 0.5 }), tone({ hz: 960, sampleRate, seconds: 0.5 }), tone({ hz: 480, sampleRate, seconds: 0.5 }));
  const notes = run(new TunerEngine({ sampleRate }), audio).filter((r) => r.live).map((r) => r.note);
  assert.deepEqual(notes.filter((n, i) => n !== notes[i - 1]), ['Low A', 'High A', 'Low A']);
});

test('the last reading is held when sound stops', () => {
  const sampleRate = 48000;
  const readings = run(new TunerEngine({ sampleRate }), join(tone({ hz: 722, sampleRate, seconds: 0.5 }), new Float32Array(sampleRate)));
  const last = readings.at(-1);
  assert.equal(last.note, 'E');
  assert.equal(last.live, false);
  assert.equal(last.status, 'quiet');
  assert.ok(Math.abs(centsBetween(last.hz, 722)) < 2);
});

test('a drone in the wrong mode is refused, not misread by an octave', () => {
  const sampleRate = 48000;
  for (const [hz, mode] of [[240, 'bass'], [120, 'tenor'], [240, 'pipe'], [120, 'pipe']]) {
    for (const timbre of Object.values(TIMBRES)) {
      const readings = run(new TunerEngine({ sampleRate, mode }), tone({ hz, sampleRate, seconds: 0.6, timbre }));
      assert.ok(readings.every((r) => r.hz === null), `${hz} Hz gave a note in ${mode} mode`);
      assert.equal(readings.at(-1).status, 'out-of-range');
    }
  }
});

test('clipped sound is ignored and the last reading is held', () => {
  const sampleRate = 48000;
  const clipped = tone({ hz: 600, sampleRate, seconds: 0.5, rms: 0.9 }).map((v) => Math.max(-1, Math.min(1, v)));
  const alone = run(new TunerEngine({ sampleRate }), clipped);
  assert.ok(alone.every((r) => r.hz === null && r.status === 'overload'));
  const after = run(new TunerEngine({ sampleRate }), join(tone({ hz: 480, sampleRate, seconds: 0.5 }), clipped)).at(-1);
  assert.equal(after.note, 'Low A');
  assert.equal(after.live, false);
});

test('scale matches the specified table, options and offsets', () => {
  const table = [426.7, 480, 540, 600, 640, 720, 800, 840, 960];
  buildTargets('pipe', 480).forEach((t, i) => assert.ok(Math.abs(t.hz - table[i]) < 0.05, t.name));
  assert.equal(SCALE.length, 9);
  const custom = buildTargets('pipe', 480, { ratioChoice: { lowG: 1, d: 1, highG: 2 }, offsets: { b: 10 } });
  const hz = Object.fromEntries(custom.map((t) => [t.id, t.hz]));
  assert.equal(hz.lowG, 420);
  assert.equal(hz.d, 648);
  assert.equal(hz.highG, 864);
  assert.ok(Math.abs(centsBetween(hz.b, 540) - 10) < 1e-9);
  assert.equal(nearestNote(725, buildTargets('pipe', 480)).target.name, 'E');
});
