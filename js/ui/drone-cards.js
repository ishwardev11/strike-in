// The all-drones screen: a card for each drone, coloured by how far out it is.

import { HEAT, blend, put, flag, signed, centWord, settle } from './screen.js';

const $ = (id) => document.getElementById(id);
const SHOWN_CENTS = 30; // the bead stops here when it is further out

export function createDroneCards() {
  const cards = [...$('drones').children].filter((el) => el.classList.contains('card'))
    .map((el) => ({ el, get: (name) => el.querySelector(`.${name}`), number: null, reads: null }));
  let latest = null; // the newest reading that heard a drone

  function show(card, name, drone, why, { tolerance, light, showCents }) {
    put(card.get('name'), name);
    flag(card.el, 'none', !drone);
    if (!drone) {
      card.number = card.reads = null;
      card.el.style.background = '';
      flag(card.el, 'tuned', false);
      put(card.get('advice'), why);
      return;
    }
    // The number needs a real move to change, so it does not flicker.
    if (card.number === null || Math.abs(drone.cents - card.number) > 0.7) card.number = Math.round(drone.cents);
    const tuned = Math.abs(card.number) <= tolerance, flat = card.number < 0;
    flag(card.el, 'tuned', tuned);
    card.el.style.background = tuned ? '' : blend(HEAT[light ? 'light' : 'dark'], Math.abs(drone.cents) - tolerance);
    put(card.get('word'), tuned ? 'IN TUNE' : flat ? 'FLAT' : 'SHARP');
    card.reads = settle(card.reads, drone.reads, 0.1);
    const reads = card.reads.toFixed(1);
    put(card.get('cents'), showCents ? signed(card.number) : reads);
    put(card.get('unit'), showCents ? ` ${centWord(card.number)}` : ' Hz');
    put(card.get('hz'), showCents ? `${reads} Hz` : '');
    put(card.get('advice'), tuned ? 'Don\u2019t move the slide' : flat ? 'Make the slide shorter' : 'Make the slide longer');
    const place = (cents) => 50 + 50 * Math.max(-1, Math.min(1, cents / SHOWN_CENTS));
    card.get('bead').style.left = `${place(drone.cents)}%`;
    card.get('mark').style.left = `${place(-tolerance)}%`;
    card.get('mark').style.right = `${100 - place(tolerance)}%`;
  }

  return {
    get heard() { return latest !== null; },
    update(reading) { if (reading.bass || reading.tenors.length) latest = reading; },
    clear() { latest = null; },
    /** Low A moved, so every drone is this much further from its place. */
    shift(by) {
      if (!latest) return;
      const move = (d) => d && { ...d, cents: d.cents + by };
      latest = { ...latest, bass: move(latest.bass), tenors: latest.tenors.map(move) };
    },
    render({ tolerance, light, showCents, held, status }) {
      if (!latest) return;
      const { bass, tenors } = latest, look = { tolerance, light, showCents };
      flag($('drones'), 'held', held);
      const [low, high] = tenors;
      show(cards[0], high ? 'Higher tenor' : 'Tenors', high ?? low, bass ? 'Not heard apart from the bass' : 'Not heard', look);
      show(cards[1], high ? 'Lower tenor' : 'Second tenor', high ? low : null, low ? `Matches the other tenor${bass ? ' or the bass' : ''}, or isn\u2019t sounding` : 'Not heard', look);
      show(cards[2], 'Bass', bass, 'Not heard', look);
      put($('beats'), held ? status : high ? `Tenors beat about ${Math.max(0.1, high.hz - low.hz).toFixed(1)} times a second` : '');
    },
  };
}
