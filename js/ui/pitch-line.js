// Pitch around the target line: a held note as its last ten seconds, a tune as one bar for each note.

import { RecentNotes } from '../engine/recent.js';
import { SCALE, shortName } from '../engine/scale.js';

const SECONDS = 10;
const LIMIT = 24;      // the line stops here when it is further out
const LEFT = 14, RIGHT = 24;
const COLUMNS = 7;     // notes of a tune on screen

const LABELS = Object.fromEntries(SCALE.map(({ id, name }) => [id, shortName(name)]));

export function createPitchLine(canvas) {
  const g = canvas.getContext('2d');
  let points = [];     // [seconds, cents], or [seconds, null] for a break
  const recent = new RecentNotes();
  let css = {};

  function theme() {
    const style = getComputedStyle(document.documentElement);
    css = Object.fromEntries(['fg', 'on', 'zone'].map((k) => [k, style.getPropertyValue('--' + k).trim()]));
  }
  theme();
  new ResizeObserver(() => {
    const scale = Math.min(2, devicePixelRatio || 1);
    canvas.width = canvas.clientWidth * scale;
    canvas.height = canvas.clientHeight * scale;
    g.setTransform(scale, 0, 0, scale, 0, 0);
    if (last) draw(...last);
  }).observe(canvas);

  let last = null;
  function draw(now, { cents, tuned, tolerance }) {
    last = [now, { cents, tuned, tolerance }];
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const middle = h / 2, right = w - RIGHT, ink = tuned ? css.on : css.fg;
    const unit = h / (2 * LIMIT + 2);
    const Y = (c) => middle - Math.max(-LIMIT, Math.min(LIMIT, c)) * unit;
    const X = (t) => right - (now - t) / SECONDS * (right - LEFT);
    g.clearRect(0, 0, w, h);

    // In-tune zone
    g.fillStyle = tuned ? css.on : css.zone;
    g.globalAlpha = tuned ? 0.2 : 0.28;
    g.fillRect(0, middle - tolerance * unit, w, 2 * tolerance * unit);
    g.globalAlpha = 1;
    g.fillStyle = g.strokeStyle = ink;

    while (points.length && points[0][0] < now - SECONDS - 0.2) points.shift();
    const { list, held } = recent;
    if (list.length && !held) { drawNotes(list, { w, h, unit, middle }); return; }

    // The held note alone; what came before it was a tune
    g.save();
    g.beginPath();
    g.rect(LEFT, 0, w, h);
    g.clip();
    g.lineWidth = 3.5;
    g.lineJoin = 'round';
    let run = [];
    const finish = () => {
      if (run.length > 1) {
        g.beginPath();
        run.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
        g.stroke();
      }
      run = [];
    };
    for (const [t, c] of points) {
      if (held && t < held.start) continue;
      if (c === null) finish(); else run.push([X(t), Y(c)]);
    }
    const live = run.length > 0;
    if (live) run.push([right, run.at(-1)[1]]);
    finish();
    g.globalAlpha = live ? 1 : 0.5;
    g.beginPath();
    g.arc(right, Y(cents), 9, 0, 7);
    g.fill();
    g.restore();
    g.globalAlpha = 1;
  }

  /** One level bar for each note, evenly spaced, with the newest on the right. */
  function drawNotes(list, { w, h, unit, middle }) {
    const step = (w - 12) / COLUMNS, half = step * 0.34, size = Math.min(19, step * 0.62);
    g.save();
    g.lineCap = g.lineJoin = 'round';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    list.forEach(({ id, cents }, i) => {
      const newest = i === list.length - 1, x = w - 6 - step * (list.length - i - 0.5);
      const off = Math.abs(cents) > LIMIT, side = cents < 0 ? -1 : 1; // side: 1 is above the target
      // An arrow outside the bar says the note is further out than the graph goes.
      const edge = middle - (LIMIT * unit - 10) * side;
      const y = off ? edge : middle - cents * unit;
      const weight = newest ? 8 : 5;
      g.lineWidth = weight;
      g.beginPath();
      g.moveTo(x - half + weight / 2, y);
      g.lineTo(x + half - weight / 2, y);
      g.stroke();
      if (off) {
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(x - 5, y - 6 * side);
        g.lineTo(x, y - 11 * side);
        g.lineTo(x + 5, y - 6 * side);
        g.stroke();
      }
      // The name goes on the far side from the target, unless there is no room for it there.
      const away = weight / 2 + size * 0.65, out = y - away * side;
      const fits = !off && out > size / 2 && out < h - size / 2;
      g.font = `${newest ? 700 : 600} ${size}px "Barlow Condensed", "Roboto Condensed", sans-serif`;
      g.fillText(LABELS[id], x, fits ? out : y + away * side);
    });
    g.restore();
  }

  return {
    draw, theme,
    add(time, cents) { points.push([time, cents]); },
    /** A reading of a chanter note, before smoothing. Drones are never a tune. */
    note(id, time, cents) { if (LABELS[id]) recent.add(id, cents, time); else recent.clear(); },
    /** Start a new segment. */
    lift(time) { if (points.length && points.at(-1)[1] !== null) points.push([time, null]); },
    clear() { points = []; recent.clear(); },
    /** Targets moved: the line is `by` further from its own, and each note `byNote(id)`. */
    shift(by, byNote) {
      points = points.map(([t, c]) => [t, c === null ? null : c + by]);
      recent.shift(byNote);
    },
  };
}
