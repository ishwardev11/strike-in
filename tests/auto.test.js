import test from 'node:test';
import assert from 'node:assert/strict';
import { Tuner } from '../js/engine/tuner.js';
import { buildTargets } from '../js/engine/scale.js';
import { TIMBRES, tone, join, run } from './tones.js';

const sampleRate = 48000;
const auto = (config) => new Tuner({ sampleRate, mode: 'auto', lowA: 480, ...config });
const targets = (lowA) => ['pipe', 'tenor', 'bass'].flatMap((mode) => buildTargets(mode, lowA).map((t) => ({ ...t, mode })));

test('recognises every chanter note and drone, in every tone and with noise', () => {
  for (const lowA of [466, 480, 490]) {
    for (const target of targets(lowA)) {
      for (const [name, timbre] of Object.entries(TIMBRES)) {
        for (const [detune, noise] of [[0, 0], [-20, 0.1], [20, 0.2]]) {
          const hz = target.hz * 2 ** (detune / 1200);
          const live = run(auto({ lowA }), tone({ hz, sampleRate, seconds: 1.4, timbre, noise })).filter((r) => r.live);
          const label = `${target.name}, ${name}, ${detune} cents, noise ${noise}`;
          assert.ok(live.length >= 8, `${label}: ${live.length} readings`);
          for (const r of live) {
            assert.equal(r.instrument, target.mode, label);
            assert.equal(r.noteId, target.id, label);
            assert.ok(Math.abs(r.cents - detune) <= 2, `${label}: ${r.cents}`);
          }
        }
      }
    }
  }
});

test('changes over within a second and shows nothing wrong on the way', (t) => {
  const slowest = { pipe: 0, tenor: 0, bass: 0 };
  for (const timbre of Object.values(TIMBRES)) {
    for (const gap of [0, 0.5]) {
      const order = [['pipe', 480], ['tenor', 240], ['bass', 120], ['pipe', 720], ['bass', 120], ['tenor', 240], ['pipe', 480]];
      const audio = join(...order.flatMap(([, hz]) => [tone({ hz, sampleRate, seconds: 1.5, timbre }), new Float32Array(gap * sampleRate)]));
      const live = run(auto(), audio).filter((r) => r.live);
      order.forEach(([mode], i) => {
        const start = i * (1.5 + gap);
        const first = live.find((r) => r.instrument === mode && r.time > start);
        slowest[mode] = Math.max(slowest[mode], first.time - start);
        for (const r of live.filter((x) => x.time > start + 0.8 && x.time < start + 1.5)) assert.equal(r.instrument, mode);
      });
      const seen = live.map((r) => r.instrument).filter((m, i, a) => m !== a[i - 1]);
      assert.deepEqual(seen, order.map(([m]) => m));
    }
  }
  assert.ok(slowest.pipe < 0.4 && slowest.tenor < 0.8 && slowest.bass < 0.8, JSON.stringify(slowest));
  t.diagnostic(`slowest change ${JSON.stringify(slowest)}`);
});

test('heavy ornaments and fast tunes are never mistaken for a drone', () => {
  const notes = buildTargets('pipe', 480).map((x) => x.hz);
  // Low A against E, high A against E, and so on share a drone's pitch between them.
  const figures = [[1, 5], [5, 8], [1, 8], [0, 1, 0, 5, 1, 6, 1, 5], [1, 4, 1, 5]];
  for (const timbre of Object.values(TIMBRES)) {
    const play = (note, seconds) => tone({ hz: notes[note], sampleRate, seconds, timbre });
    for (const length of [0.03, 0.04, 0.05, 0.06]) {
      const tune = figures.flatMap((figure) => [play(1, 0.3), ...Array.from({ length: 8 }, (_, i) => play(figure[i % figure.length], length)), play(5, 0.3)]);
      assert.ok(run(auto(), join(...tune)).every((r) => r.instrument === 'pipe'), `ornaments of ${length} s notes`);
    }
    for (const length of [0.1, 0.15, 0.25]) {
      const tune = Array.from({ length: Math.round(3 / length) }, (_, i) => play((i * 7 + Math.floor(i / 9)) % 9, length));
      assert.ok(run(auto(), join(...tune)).every((r) => r.instrument === 'pipe'), `tune of ${length} s notes`);
    }
  }
});

test('low A can be learned after tuning a drone, and a pinned note ignores drones', () => {
  const engine = auto();
  assert.equal(run(engine, tone({ hz: 240, sampleRate, seconds: 1 })).at(-1).instrument, 'tenor');
  engine.startCalibration();
  const states = run(engine, tone({ hz: 474, sampleRate, seconds: 4 })).map((r) => r.calibration).filter(Boolean);
  assert.equal(states.at(-1).phase, 'done');
  assert.ok(Math.abs(states.at(-1).hz - 474) <= 0.1);
  const pinned = auto({ pinned: 'e' });
  assert.ok(run(pinned, tone({ hz: 240, sampleRate, seconds: 1 })).every((r) => r.hz === null));
});

test('three drones without the chanter are never read as a chanter note', () => {
  for (const power of [0.5, 1, 1.5]) {
    const timbre = Array.from({ length: 12 }, (_, i) => 1 / (i + 1) ** power);
    const parts = [[240, 1], [240.4, 2], [120.1, 3]].map(([hz, seed]) => tone({ hz, sampleRate, seconds: 3, timbre, seed }));
    const live = run(auto(), parts[0].map((v, i) => v + parts[1][i] + parts[2][i])).filter((r) => r.live);
    assert.ok(live.length > 50 && live.every((r) => r.instrument !== 'pipe'), `power ${power}`);
  }
});

test('the chanter is read with all three drones sounding', () => {
  // Real drones are strongest in their low harmonics; the chanter in its high ones.
  const falling = Array.from({ length: 12 }, (_, i) => 1 / (i + 1) ** 1.5);
  const seconds = 1;
  const drones = [[240, 1], [240.3, 2], [120.1, 3]].map(([hz, seed]) => tone({ hz, sampleRate, seconds, timbre: falling, rms: 0.03, seed }));
  for (const target of buildTargets('pipe', 480)) {
    for (const detune of [-12, 0, 12]) {
      const chanter = tone({ hz: target.hz * 2 ** (detune / 1200), sampleRate, seconds, timbre: TIMBRES.strongHarmonics, noise: 0.05 });
      const live = run(auto(), chanter.map((v, i) => drones.reduce((sum, d) => sum + d[i], v))).filter((r) => r.live);
      const label = `${target.name} ${detune} cents`;
      assert.ok(live.length >= 30, `${label}: ${live.length} readings`);
      for (const r of live) {
        assert.equal(r.noteId, target.id, label);
        assert.ok(Math.abs(r.cents - detune) <= 2, `${label}: ${r.cents}`);
      }
    }
  }
});
