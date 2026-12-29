// The last ten seconds of pitch, drawn around the target line.

const SECONDS = 10;
const LIMIT = 24;      // the line stops here when it is further out
const LEFT = 14, RIGHT = 24;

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

    // One segment per held note
    while (points.length && points[0][0] < now - SECONDS - 0.2) points.shift();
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
