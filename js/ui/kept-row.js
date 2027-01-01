// The row of kept drone readings under the tuning panel.

import { asLowA } from '../engine/scale.js';
import { put, flag, signed, settle } from './screen.js';

export function createKeptRow(row) {
  const cells = ['tenor', 'bass'].map((id, i) => {
    const el = row.children[i];
    return { id, el, word: el.querySelector('small'), value: el.querySelector('em'), number: null, reads: null };
  });
  return {
    /** `now` is the drone being tuned, if any. */
    render(kept, { lowA, tolerance, showCents, now }) {
      for (const cell of cells) {
        const cents = kept.get(cell.id), heard = cents !== null;
        // The numbers need a real move to change, so they do not flicker.
        cell.number = heard ? settle(cell.number, cents, 1) : null;
        cell.reads = heard ? settle(cell.reads, asLowA(cents, lowA), 0.1) : null;
        const tuned = heard && Math.abs(cell.number) <= tolerance;
        flag(cell.el, 'now', now === cell.id);
        flag(cell.el, 'in', tuned);
        flag(cell.el, 'out', heard && !tuned);
        put(cell.word, !heard || tuned ? '' : cell.number < 0 ? 'Flat' : 'Sharp');
        put(cell.value, !heard ? '\u2013' : showCents ? signed(cell.number) : cell.reads.toFixed(1));
      }
    },
  };
}
