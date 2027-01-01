import test from 'node:test';
import assert from 'node:assert/strict';
import { MicrophoneWatch } from '../js/audio/watch.js';
import { blockedAdvice, isApple, isHeadset } from '../js/platform.js';

test('a dead microphone is noticed, a quiet room is not', () => {
  const play = (levelDb) => { const w = new MicrophoneWatch(); return Array.from({ length: 200 }, (_, i) => w.reading({ levelDb, time: i * 0.02 })).filter(Boolean); };
  assert.deepEqual(play(-120), ['silent']);
  assert.deepEqual(play(-85), []);
});

test('sound coming back is noticed', () => {
  const watch = new MicrophoneWatch();
  for (let t = 0; t < 4; t += 0.02) watch.reading({ levelDb: -120, time: t });
  assert.equal(watch.reading({ levelDb: -40, time: 4 }), 'back');
  assert.equal(watch.reading({ levelDb: -40, time: 4.02 }), null);
});

test('missing readings are reported once, and any reading starts the count again', () => {
  const watch = new MicrophoneWatch();
  for (let i = 0; i < 4; i++) assert.equal(watch.tick(), false);
  watch.reading({ levelDb: -40, time: 1 });
  assert.deepEqual(Array.from({ length: 7 }, () => watch.tick()), [false, false, false, false, true, false, false]);
});

test('iPhones, iPads and headsets are recognised', () => {
  const iPad = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15';
  assert.ok(isApple({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', maxTouchPoints: 5 }));
  assert.ok(isApple({ userAgent: iPad, maxTouchPoints: 5 }));
  assert.ok(!isApple({ userAgent: iPad, maxTouchPoints: 0 }));
  assert.ok(!isApple({ userAgent: 'Mozilla/5.0 (Linux; Android 15)', maxTouchPoints: 5 }));
  assert.ok(isHeadset({ label: 'Bluetooth headset', sampleRate: 48000 }));
  assert.ok(isHeadset({ label: '', sampleRate: 16000 }));
  assert.ok(!isHeadset({ label: 'iPhone Microphone', sampleRate: 48000 }));
  assert.match(blockedAdvice({ apple: true, installed: false }), /website settings/);
});
