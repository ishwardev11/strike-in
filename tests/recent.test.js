import test from 'node:test';
import assert from 'node:assert/strict';
import { HOLD_SEC, RecentNotes } from '../js/engine/recent.js';

/** Plays [id, cents, seconds] notes one after another and returns the time they end. */
function play(recent, notes, from = 0) {
  let time = from;
  for (const [id, cents, seconds] of notes) {
    for (let i = 0; i < Math.round(seconds / 0.02); i++, time += 0.02) recent.add(id, cents, time);
  }
  return time;
}
const ids = (recent) => recent.list.map((n) => n.id);

test('a tune is a list of its notes, and no note is held', () => {
  const recent = new RecentNotes();
  play(recent, [['lowA', 12, 0.3], ['e', 13, 0.5], ['f', -2, 0.2]]);
  assert.deepEqual(recent.list.map((n) => [n.id, n.cents]), [['lowA', 12], ['e', 13], ['f', -2]]);
  assert.equal(recent.held, null);
});

test('only the latest seven notes are kept', () => {
  const recent = new RecentNotes();
  play(recent, ['lowG', 'lowA', 'b', 'c', 'd', 'e', 'f', 'highG', 'highA'].map((id) => [id, 0, 0.2]));
  assert.deepEqual(ids(recent), ['b', 'c', 'd', 'e', 'f', 'highG', 'highA']);
});

test('a note becomes held with time, or at once when it is the only one', () => {
  const recent = new RecentNotes();
  const end = play(recent, [['b', 0, 0.02]]);
  assert.equal(recent.held.id, 'b');
  const later = play(recent, [['c', 0, HOLD_SEC - 0.1]], end + 10);
  assert.equal(recent.held.id, 'c');
  const last = play(recent, [['d', 0, HOLD_SEC - 0.1]], later);
  assert.equal(recent.held, null);
  play(recent, [['d', 0, 0.2]], last);
  assert.equal(recent.held.id, 'd');
});

test('a passing misread neither shows nor breaks a held note', () => {
  const recent = new RecentNotes();
  play(recent, [['b', 0, 0.3], ['e', 5, 2], ['highA', 20, 0.04]]);
  assert.equal(recent.held.id, 'e');
  play(recent, [['e', 5, 0.1]], 2.4);
  assert.deepEqual(ids(recent), ['b', 'e']);
  assert.equal(recent.held.id, 'e');
});

test('a long silence starts afresh', () => {
  const recent = new RecentNotes();
  const end = play(recent, [['b', 0, 0.3], ['c', 0, 0.3]]);
  play(recent, [['c', 0, 0.3]], end + 1);
  assert.deepEqual(ids(recent), ['b', 'c']);
  play(recent, [['e', 0, 0.3]], end + 10);
  assert.deepEqual(ids(recent), ['e']);
});

test('moving the targets moves each note by its own amount', () => {
  const recent = new RecentNotes();
  const end = play(recent, [['b', 5, 0.3], ['c', 6, 0.3]]);
  recent.shift((id) => (id === 'b' ? -8 : 0));
  assert.deepEqual(recent.list.map((n) => n.cents), [-3, 6]);
  play(recent, [['c', 6, 0.1]], end);
  assert.equal(recent.list.at(-1).cents, 6);
});
