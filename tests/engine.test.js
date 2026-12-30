import test from 'node:test';
import assert from 'node:assert/strict';
import { TunerEngine } from '../js/engine/engine.js';
import { MODES, SCALE, buildTargets, centsBetween, nearestNote } from '../js/engine/scale.js';
import { TIMBRES, tone, whiteNoise, join, run } from './tones.js';

for (const sampleRate of [44100, 48000]) {
  test(`silence and noise give no note at ${sampleRate} Hz`, () => {
    for (const mode of Object.keys(MODES)) {
      const lowA = 480;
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

test('very loud, distorted sound is still read correctly', () => {
  const sampleRate = 48000;
  const cases = [['pipe', 480, 'Low A'], ['pipe', 720, 'E'], ['pipe', 960 * 2 ** (-12 / 1200), 'High A'], ['tenor', 240, 'Tenor drone'], ['bass', 120, 'Bass drone']];
  for (const [mode, hz, name] of cases) {
    for (const timbre of Object.values(TIMBRES)) {
      for (const rms of [0.9, 5]) { // about half, then nearly all of the sound cut off
        const loud = tone({ hz, sampleRate, seconds: 0.8, rms, timbre }).map((v) => Math.max(-1, Math.min(1, v)));
        const last = run(new TunerEngine({ sampleRate, mode }), loud).at(-1);
        assert.ok(last.live, `${name} at ${rms}`);
        assert.equal(last.note, name);
        assert.ok(Math.abs(last.cents) < 1, `${name} at ${rms}: ${last.cents}`);
      }
    }
  }
});

test('scale matches the specified table, options and offsets', () => {
  const table = [420, 480, 540, 600, 640, 720, 800, 840, 960 * 2 ** (-12 / 1200)];
  buildTargets('pipe', 480).forEach((t, i) => assert.ok(Math.abs(t.hz - table[i]) < 0.05, t.name));
  assert.equal(SCALE.length, 9);
  const custom = buildTargets('pipe', 480, { ratioChoice: { lowG: 1, d: 1, highG: 2, highA: 1 }, offsets: { b: 10 } });
  const hz = Object.fromEntries(custom.map((t) => [t.id, t.hz]));
  assert.ok(Math.abs(hz.lowG - 426.667) < 0.01);
  assert.equal(hz.d, 648);
  assert.equal(hz.highG, 864);
  assert.equal(hz.highA, 960);
  assert.ok(Math.abs(centsBetween(hz.b, 540) - 10) < 1e-9);
  assert.equal(nearestNote(725, buildTargets('pipe', 480)).target.name, 'E');
});

test('F with a drone harmonic behind it is not read as a flat low G', () => {
  const sampleRate = 48000, seconds = 0.6;
  for (const loud of [0.2, 0.3, 0.5]) {
    const f = tone({ hz: 800, sampleRate, seconds }), drone = tone({ hz: 1200, sampleRate, seconds, timbre: [1], rms: 0.12 * loud, seed: 3 });
    const live = run(new TunerEngine({ sampleRate }), f.map((v, i) => v + drone[i])).filter((r) => r.live);
    assert.ok(live.length >= 8, `drone at ${loud}: only ${live.length} live readings`);
    for (const r of live) assert.ok(r.note === 'F' && Math.abs(r.cents) < 3, `drone at ${loud}: ${r.note}, ${r.cents.toFixed(1)} cents`);
  }
  // A low G well flat, with nothing behind it, is still low G.
  const flat = run(new TunerEngine({ sampleRate }), tone({ hz: 420 * 2 ** (-80 / 1200), sampleRate, seconds })).filter((r) => r.live);
  assert.ok(flat.length >= 8 && flat.every((r) => r.note === 'Low G'));
});
