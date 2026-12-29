// The last ten seconds of pitch, drawn around the target line.

import { asLowA } from '../engine/scale.js';

const SECONDS = 10;
const RANGE = 20;      // cents marked above and below
const LIMIT = 24;      // the line stops here when it is further out
const LEFT = 54, RIGHT = 26;

export function createPitchLine(canvas) {
  const g = canvas.getContext('2d');
  let points = [];     // [seconds, cents], or [seconds, null] for a break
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
  function draw(now, { cents, tuned, tolerance, lowA }) {
    last = [now, { cents, tuned, tolerance, lowA }];
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const middle = h / 2, right = w - RIGHT, ink = tuned ? css.on : css.fg;
    const unit = h / (2 * LIMIT + 2);
    const Y = (c) => middle - Math.max(-LIMIT, Math.min(LIMIT, c)) * unit;
    const X = (t) => right - (now - t) / SECONDS * (right - LEFT);
    const marks = [RANGE, 0, -RANGE];
    const lines = (from, heights) => {
      g.beginPath();
      for (const at of heights) { g.moveTo(from, at); g.lineTo(w, at); }
      g.stroke();
    };
    g.clearRect(0, 0, w, h);

    // In-tune zone
    g.fillStyle = tuned ? css.on : css.zone;
    g.strokeStyle = ink;
    g.globalAlpha = tuned ? 0.1 : 0.35;
    g.fillRect(0, middle - tolerance * unit, w, 2 * tolerance * unit);
    g.globalAlpha = tuned ? 0.5 : 1;
    g.lineWidth = 2;
    lines(0, [middle - tolerance * unit, middle + tolerance * unit]);

    // Scale, as numbers read against low A
    g.globalAlpha = 0.5;
    g.lineWidth = 1.5;
    g.beginPath();
    for (let c = -RANGE; c <= RANGE; c += 2.5) {
      const length = c % 10 ? 6 : c % 20 ? 10 : 0;
      if (length) { g.moveTo(LEFT - length, Y(c)); g.lineTo(LEFT, Y(c)); }
    }
    g.stroke();
    g.globalAlpha = 1;
    g.fillStyle = ink;
    g.font = '600 16px "Barlow Condensed", "Roboto Condensed", sans-serif';
    g.textBaseline = 'middle';
    for (const c of marks) g.fillText(asLowA(c, lowA).toFixed(1), 8, Y(c));
    g.globalAlpha = 0.35;
    g.lineWidth = 1;
    lines(LEFT, marks.map(Y));

    // One segment per held note, shaded back to the target
    while (points.length && points[0][0] < now - SECONDS - 0.2) points.shift();
    g.save();
    g.beginPath();
    g.rect(LEFT, 0, w, h);
    g.clip();
    g.lineWidth = 4;
    g.lineJoin = 'round';
    let run = [];
    const finish = () => {
      if (run.length > 1) {
        g.globalAlpha = 0.16;
        g.beginPath();
        g.moveTo(run[0][0], middle);
        for (const [x, y] of run) g.lineTo(x, y);
        g.lineTo(run.at(-1)[0], middle);
        g.fill();
        g.globalAlpha = 1;
        g.beginPath();
        run.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
        g.stroke();
      }
      run = [];
    };
    for (const [t, c] of points) { if (c === null) finish(); else run.push([X(t), Y(c)]); }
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

  return {
    draw, theme,
    add(time, cents) { points.push([time, cents]); },
    /** Start a new segment. */
    lift(time) { if (points.length && points.at(-1)[1] !== null) points.push([time, null]); },
    clear() { points = []; },
    /** Low A moved: every point is now this much further from its target. */
    shift(by) { points = points.map(([t, c]) => [t, c === null ? null : c + by]); },
  };
}
