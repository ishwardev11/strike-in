import test from 'node:test';
import assert from 'node:assert/strict';
import { NoteHistory } from '../js/engine/history.js';

/** Plays a note for `count` readings, 20 ms apart, and returns the time it ended. */
function play(history, id, count, centsAt, from = 0) {
  for (let i = 0; i < count; i++) history.add(id, typeof centsAt === 'number' ? centsAt : centsAt(i), from + i * 0.02);
  return from + count * 0.02;
}

test('a note shows its usual value, not the last moment heard', () => {
  const history = new NoteHistory();
  const end = play(history, 'f', 100, (i) => 10 + 4 * Math.sin(i));
  play(history, 'f', 5, -20, end);
  const { cents, spread } = history.get('f');
  assert.ok(Math.abs(cents - 10) < 1, `${cents}`);
  assert.ok(spread > 3 && spread < 5, `${spread}`);
});

test('a passing misread shows nothing, and steadiness waits for a second of the note', () => {
  const history = new NoteHistory();
  assert.ok(history.empty);
  play(history, 'd', 9, 78);
  assert.equal(history.get('d'), null);
  assert.equal(history.get('e'), null);
  play(history, 'e', 30, 2);
  assert.deepEqual(history.get('e'), { count: 30, cents: 2, spread: null });
});

test('moving the tape and holding the note replaces the old readings', () => {
  for (const by of [-12, -6, 6, 12]) {
    const history = new NoteHistory();
    const end = play(history, 'e', 500, (i) => 15 + Math.sin(i));
    play(history, 'e', 60, 15 + by, end + 5);
    assert.ok(Math.abs(history.get('e').cents - 15 - by) < 0.5, `${by}: ${history.get('e').cents}`);
  }
});

test('short notes elsewhere in a tune do not throw the rest away', () => {
  const history = new NoteHistory();
  let time = play(history, 'b', 200, 0);
  for (let i = 0; i < 4; i++) time = play(history, 'c', 20, 0, play(history, 'b', 20, 12, time));
  assert.equal(history.get('b').cents, 0);
});

test('readings follow the target when low A or the scale is changed', () => {
  const history = new NoteHistory();
  play(history, 'b', 60, 5);
  history.get('b');
  history.shift('b', -8);
  history.shift('c', -8);
  assert.equal(history.get('b').cents, -3);
  assert.equal(history.get('c'), null);
});
