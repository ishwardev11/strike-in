// The main screen: note, number, pitch panel, chanter strip and drone slide.

import { SCALE, asLowA } from '../engine/scale.js';
import { createPitchLine } from './pitch-line.js';

const $ = (id) => document.getElementById(id);
const SMOOTH_SEC = 0.1;
// Panel colour by cents outside the in-tune zone. Colour is used only for tuning.
const HEAT = {
  dark: [[0, 28, 92, 50], [3, 122, 92, 8], [6, 152, 68, 10], [10, 156, 26, 36]],
  light: [[0, 200, 238, 196], [3, 252, 228, 130], [6, 253, 196, 128], [10, 250, 164, 158]],
};

export const signed = (v) => { const r = Math.round(v); return r > 0 ? `+${r}` : r < 0 ? `\u2212${-r}` : '0'; };
export const centWord = (v) => (Math.abs(Math.round(v)) === 1 ? 'cent' : 'cents');
/** Touch the page only when something changed: cheap on a slow phone. */
export const put = (el, text) => { if (el.textContent !== text) el.textContent = text; };
const flag = (el, name, on) => { if (el.classList.contains(name) !== on) el.classList.toggle(name, on); };

export function createScreen() {
  const line = createPitchLine($('cv'));
  const bars = [...$('mic').children];
  const rows = { top: $('wt'), bottom: $('wb'), topHint: $('ht'), bottomHint: $('hb') };
  const cells = SCALE.map(({ name }) => {
    const cell = document.createElement('span');
    cell.append(name.replace('Low ', 'L').replace('High ', 'H'), document.createElement('i'), document.createElement('em'));
    cell.lastChild.className = 'num';
    $('strip').append(cell);
    return cell;
  });
  let shown = null;    // { noteId, cents, number, steady } being displayed
  let lastAt = 0, heat = 10, named = '';

  const isLight = () => document.documentElement.classList.contains('light');

  function name(noteId, drone) {
    if (named === noteId) return;
    named = noteId;
    const el = $('note');
    el.className = drone ? 'note drone' : 'note';
    const words = drone ? [noteId === 'tenor' ? 'Tenor' : 'Bass'] : SCALE.find((s) => s.id === noteId).name.split(' ');
    el.textContent = words.at(-1);
    if (words.length > 1) {
      const small = document.createElement('small');
      small.textContent = words[0];
      el.prepend(small);
    }
  }

  function colour(tolerance) {
    heat += (Math.max(0, Math.abs(shown.cents) - tolerance) - heat) * 0.22;
    const stops = HEAT[isLight() ? 'light' : 'dark'], h = Math.min(10, heat);
    let i = 1;
    while (stops[i][0] < h) i++;
    const [a, b] = [stops[i - 1], stops[i]], mix = (h - a[0]) / (b[0] - a[0]);
    const css = `rgb(${[1, 2, 3].map((k) => Math.round(a[k] + (b[k] - a[k]) * mix)).join(',')})`;
    if (css !== colour.last) $('panel').style.background = colour.last = css;
  }

  return {
    line,
    get reading() { return shown; },

    /** Take in a live reading. */
    update({ noteId, cents, steady }, now) {
      if (shown?.noteId !== noteId) {
        line.lift(now);
        shown = { noteId, cents, number: Math.round(cents) };
      } else {
        shown.cents += (cents - shown.cents) * (1 - Math.exp(-(now - lastAt) / SMOOTH_SEC));
        // The number needs a real move to change, so it does not flicker.
        if (Math.abs(shown.cents - shown.number) > 0.7) shown.number = Math.round(shown.cents);
      }
      shown.steady = steady;
      lastAt = now;
      line.add(now, shown.cents);
    },

    /** Low A moved, so everything on screen is this much further from its target. */
    shift(by) {
      line.shift(by);
      if (shown) { shown.cents += by; shown.number = Math.round(shown.cents); }
    },

    clear() {
      shown = null; named = '';
      line.clear();
      $('note').className = 'note idle';
      $('note').textContent = 'Strike In';
      $('panel').classList.remove('tuned');
      $('panel').style.background = colour.last = '';
    },

    /** `status` is said instead of the hints once the sound has stopped. */
    render(now, { drone, lowA, tolerance, held, status, last }) {
      flag($('main'), 'blank', !shown);
      flag($('main'), 'held', held);
      flag($('main'), 'isdrone', drone);
      cells.forEach((cell, i) => {
        const v = last[i] == null ? null : Math.round(last[i]);
        const cls = (shown?.noteId === SCALE[i].id ? 'now ' : '') + (v === null ? '' : Math.abs(v) > tolerance ? 'out' : 'in');
        if (cell.className !== cls) cell.className = cls;
        put(cell.lastChild, v === null ? '' : signed(v));
      });
      if (!shown) return;

      name(shown.noteId, drone);
      const tuned = Math.abs(shown.number) <= tolerance, flat = !tuned && shown.number < 0;
      flag($('panel'), 'tuned', tuned);
      colour(tolerance);
      const word = flat ? rows.bottom : rows.top, hint = flat ? rows.topHint : rows.bottomHint;
      for (const row of Object.values(rows)) flag(row, 'show', row === word || row === hint);
      put(word.children[0], tuned ? 'IN TUNE' : flat ? 'FLAT' : 'SHARP');
      put(word.children[1].firstChild, signed(shown.number));
      put($('hz'), asLowA(shown.cents, lowA).toFixed(1));

      const move = tuned ? 'Don\u2019t move the slide' : flat ? 'Make the slide shorter' : 'Make the slide longer';
      put(hint.children[0], held ? status : drone ? move : '');
      const steady = held || shown.steady == null ? null : Math.max(1, Math.round(shown.steady));
      put(hint.children[1], steady === null ? '' : `Steady to ${steady} ${centWord(steady)}`);
      if (drone) {
        $('tube').style.transform = `translateX(${Math.round(Math.max(-24, Math.min(24, -shown.cents * 1.7)))}px)`;
        flag($('shorter'), 'show', flat);
        flag($('longer'), 'show', !tuned && !flat);
      }
      line.draw(now, { cents: shown.cents, tuned, tolerance, lowA });
    },

    level(db, status) {
      const count = status === 'overload' ? 5 : status === 'quiet' || db === null ? 0 : Math.max(1, Math.min(5, Math.ceil((db + 55) / 10)));
      bars.forEach((bar, i) => flag(bar, 'on', i < count));
    },
  };
}
