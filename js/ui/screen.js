// The main screen: note, number, dial, pitch panel, chanter and drone slide.

import { SCALE, asLowA, shortName } from '../engine/scale.js';
import { createPitchLine } from './pitch-line.js';

const $ = (id) => document.getElementById(id);
const SMOOTH_SEC = 0.1;
// Panel colour by cents outside the in-tune zone. Colour is used only for tuning.
export const HEAT = {
  dark: [[0, 28, 92, 50], [1.5, 122, 92, 8], [3, 168, 84, 10], [7, 156, 26, 36], [10, 156, 26, 36]],
  light: [[0, 200, 238, 196], [1.5, 252, 228, 130], [3, 253, 196, 128], [7, 250, 164, 158], [10, 250, 164, 158]],
  bead: [[0, 160, 200, 80], [1.5, 226, 180, 50], [3, 232, 138, 42], [7, 229, 72, 77], [10, 229, 72, 77]],
};

/** The colour of `stops` at `heat`, which is cents outside the in-tune zone. */
export function blend(stops, heat) {
  const h = Math.max(0, Math.min(10, heat));
  let i = 1;
  while (stops[i][0] < h) i++;
  const [a, b] = [stops[i - 1], stops[i]], share = (h - a[0]) / (b[0] - a[0]);
  return `rgb(${[1, 2, 3].map((k) => Math.round(a[k] + (b[k] - a[k]) * share)).join(',')})`;
}

// Dial: straight up is in tune, and each end is this many cents out.
const DIAL = { x: 113.5, y: 196, r: 106, cents: 30, degrees: 82 };
const angle = (cents) => Math.max(-1, Math.min(1, cents / DIAL.cents)) * DIAL.degrees;
function arc(from, to) {
  const at = (c) => { const a = (angle(c) - 90) * Math.PI / 180; return `${DIAL.x + DIAL.r * Math.cos(a)} ${DIAL.y + DIAL.r * Math.sin(a)}`; };
  return `M${at(from)}A${DIAL.r} ${DIAL.r} 0 0 1 ${at(to)}`;
}

// Holes lifted for each note in standard fingering, written as the note level with each
// hole. The low A hole is the bottom little finger and the high A hole is the thumb.
const LIFTED = {
  'Low G': [], 'Low A': ['Low A'], B: ['Low A', 'B'], C: ['B', 'C'], D: ['B', 'C', 'D'],
  E: ['Low A', 'E'], F: ['Low A', 'E', 'F'], 'High G': ['Low A', 'E', 'F', 'High G'],
  'High A': ['Low A', 'F', 'High G', 'High A'],
};

export const signed = (v) => { const r = Math.round(v); return r > 0 ? `+${r}` : r < 0 ? `\u2212${-r}` : '0'; };
export const centWord = (v) => (Math.abs(Math.round(v)) === 1 ? 'cent' : 'cents');
const STEADY_CENTS = 5; // wandering less than this either way is called steady
export const isSteady = (spread) => Math.round(spread) <= STEADY_CENTS;
export const steadyText = (spread, showCents) => {
  if (!showCents) return isSteady(spread) ? 'Steady' : 'Unsteady';
  const v = Math.max(1, Math.round(spread));
  return `Steady to ${v} ${centWord(v)}`;
};
/** What a chanter note reads. From whole cents, which also choose the word, so 481 is never both in tune and sharp. */
export const wholeReading = (cents, lowA) => asLowA(Math.round(cents), lowA).toFixed(0);
/** Rounds to `step`, but keeps the number on screen until it has really moved, so it does not flicker. */
export const settle = (was, value, step) => (was !== null && Math.abs(value - was) <= 0.7 * step ? was : Math.round(value / step) * step);
/** Touch the page only when something changed: cheap on a slow phone. */
export const put = (el, text) => { if (el.textContent !== text) el.textContent = text; };
export const flag = (el, name, on) => { if (el.classList.contains(name) !== on) el.classList.toggle(name, on); };

export function createScreen() {
  const line = createPitchLine($('cv'));
  const bars = [...$('mic').children];
  const cells = SCALE.map(({ name }) => {
    const cell = document.createElement('span');
    const label = document.createElement('b');
    label.textContent = shortName(name);
    cell.append(label, document.createElement('i'), document.createElement('em'));
    cell.lastChild.className = 'num';
    cell.dataset.note = name;
    return cell;
  });
  $('strip').append(...cells.toReversed()); // high A at the top, as the chanter is held
  $('track').setAttribute('d', arc(-DIAL.cents, DIAL.cents));
  let shown = null;    // { noteId, cents, number, steady } being displayed
  let lastAt = 0, heat = 10, named = '', zoned = null;

  const isLight = () => document.documentElement.classList.contains('light');

  function text(words, className, x, y, size) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'tspan');
    el.textContent = words;
    for (const [k, v] of Object.entries({ class: className, x, y, 'font-size': size })) el.setAttribute(k, v);
    return el;
  }

  function name(noteId, drone) {
    if (named === noteId) return;
    named = noteId;
    if (!noteId) $('note').replaceChildren(text('Strike In', '', DIAL.x, 212, 54));
    else if (drone) $('note').replaceChildren(text(noteId === 'tenor' ? 'Tenor' : 'Bass', '', DIAL.x, 206, 82));
    else {
      const words = SCALE.find((n) => n.id === noteId).name.split(' ');
      const letter = text(words.at(-1), '', DIAL.x + (words.length > 1 ? 22 : 0), 213, 134);
      $('note').replaceChildren(...(words.length > 1 ? [text(words[0], 'pre', DIAL.x - 20, 148, 30)] : []), letter);
    }
  }

  function colour(tolerance, tuned) {
    heat += (Math.max(0, Math.abs(shown.cents) - tolerance) - heat) * 0.22;
    const css = blend(HEAT[isLight() ? 'light' : 'dark'], heat);
    if (css !== colour.last) $('panel').style.background = colour.last = css;
    $('bead').style.fill = tuned ? 'var(--tuned)' : blend(HEAT.bead, heat);
  }

  name(null);

  return {
    line,
    get reading() { return shown; },

    /** Take in a live reading. */
    update({ noteId, cents, steady }, now) {
      if (shown?.noteId !== noteId) {
        line.lift(now);
        shown = { noteId, cents, number: Math.round(cents), reads: null };
      } else {
        shown.cents += (cents - shown.cents) * (1 - Math.exp(-(now - lastAt) / SMOOTH_SEC));
        // The number needs a real move to change, so it does not flicker.
        if (Math.abs(shown.cents - shown.number) > 0.7) shown.number = Math.round(shown.cents);
      }
      shown.steady = steady;
      lastAt = now;
      line.add(now, shown.cents);
      line.note(noteId, now, cents);
    },

    /** Targets moved: `byNote(id)` is how much further each note now is from its own. */
    shift(byNote) {
      const by = shown ? byNote(shown.noteId) : 0;
      line.shift(by, byNote);
      if (shown) { shown.cents += by; shown.number = Math.round(shown.cents); shown.reads = null; }
    },

    clear() {
      shown = null; line.clear();
      name(null);
      $('panel').classList.remove('tuned');
      $('panel').style.background = colour.last = '';
    },

    /** `status` is said instead of the hints once the sound has stopped. */
    render(now, { drone, lowA, tolerance, showCents, held, status, played }) {
      flag($('main'), 'showcents', showCents);
      flag($('main'), 'blank', !shown);
      flag($('main'), 'held', held);
      flag($('main'), 'isdrone', drone);
      const lifted = shown && !drone ? LIFTED[SCALE.find((n) => n.id === shown.noteId)?.name] : null;
      cells.forEach((cell, i) => {
        const hole = !lifted ? '' : lifted.includes(SCALE[i].name) ? 'open' : 'covered';
        if (cell.children[1].className !== hole) cell.children[1].className = hole;
        const usual = played.get(SCALE[i].id), v = usual && Math.round(usual.cents);
        const cls = (shown?.noteId === SCALE[i].id ? 'now ' : '') + (v === null ? '' : Math.abs(v) > tolerance ? 'out' : 'in');
        if (cell.className !== cls) cell.className = cls;
        put(cell.lastChild, v === null ? '' : showCents ? signed(v) : wholeReading(v, lowA));
      });
      if (zoned !== tolerance) $('zone').setAttribute('d', arc(-(zoned = tolerance), tolerance));
      if (!shown) return;

      $('bead').setAttribute('transform', `rotate(${angle(shown.cents).toFixed(2)} ${DIAL.x} ${DIAL.y})`);
      name(shown.noteId, drone);
      const tuned = Math.abs(shown.number) <= tolerance, flat = !tuned && shown.number < 0;
      flag($('panel'), 'tuned', tuned);
      colour(tolerance, tuned);
      put($('word'), tuned ? 'IN TUNE' : flat ? 'FLAT' : 'SHARP');
      put($('cents'), signed(shown.number));
      put($('cents').nextElementSibling, ` ${centWord(shown.number)}`);
      // Blowing moves a chanter note by more than a tenth. Drones hold still, and a tenth can be heard.
      if (drone) shown.reads = settle(shown.reads, asLowA(shown.cents, lowA), 0.1);
      put($('hz'), drone ? shown.reads.toFixed(1) : wholeReading(shown.number, lowA));

      const move = tuned ? 'Don\u2019t move the slide' : flat ? 'Make the slide shorter' : 'Make the slide longer';
      put($('advice'), held ? status : drone ? move : '');
      put($('steady'), held || shown.steady == null ? '' : steadyText(shown.steady, showCents));
      if (drone) {
        $('tube').style.transform = `translateY(${Math.round(Math.max(-16, Math.min(24, shown.cents * 1.2)))}px)`;
        flag($('shorter'), 'show', flat);
        flag($('longer'), 'show', !tuned && !flat);
      }
      line.draw(now, { cents: shown.cents, tuned, tolerance });
    },

    level(db, status) {
      const count = status === 'quiet' || db === null ? 0 : Math.max(1, Math.min(5, Math.ceil((db + 55) / 10)));
      bars.forEach((bar, i) => flag(bar, 'on', i < count));
    },
  };
}
