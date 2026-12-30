// Bottom sheet. Follows the finger 1:1, can be caught mid-flight, and keeps
// its speed when let go.

const RESPONSE_SEC = 0.35;

export function createSheet({ sheet, scrim, grab, done, behind, title, onHidden }) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let shown = false, opener = null, frame = 0, drag = null;
  let y = 0, velocity = 0, height = 0;
  let back = null; // the phone's Back button closes the sheet, not the app

  function place() {
    const share = Math.max(0, Math.min(1, 1 - y / height));
    const still = calm.matches && !drag;
    sheet.style.transform = still ? 'none' : `translateY(${y}px)`;
    sheet.style.opacity = still ? share : 1;
    scrim.style.opacity = share * 0.5;
  }

  // Critically damped spring, solved exactly so slow frames stay stable.
  function spring(to, from = velocity) {
    cancelAnimationFrame(frame);
    velocity = from;
    let then = performance.now();
    const w = 2 * Math.PI / RESPONSE_SEC;
    frame = requestAnimationFrame(function step(now) {
      const dt = Math.max(0, Math.min(0.05, (now - then) / 1000)); // a late frame can carry an earlier time
      then = now;
      const d = y - to, c = velocity + w * d, e = Math.exp(-w * dt);
      y = to + (d + c * dt) * e;
      velocity = (velocity - w * c * dt) * e;
      if (Math.abs(y - to) < 0.4 && Math.abs(velocity) < 8) {
        y = to; velocity = 0; place();
        if (to) { sheet.style.visibility = 'hidden'; shown = false; onHidden(); }
        return;
      }
      place();
      frame = requestAnimationFrame(step);
    });
  }

  function open(from) {
    opener = from;
    height = sheet.offsetHeight;
    if (shown) y = Math.min(y, height);
    else { y = height; velocity = 0; place(); }
    shown = true;
    if (!back && window.CloseWatcher) {
      back = new CloseWatcher();
      back.onclose = () => { back = null; close(); };
    }
    sheet.style.visibility = 'visible';
    scrim.style.pointerEvents = 'auto';
    behind.inert = true;
    title.focus({ preventScroll: true });
    spring(0);
  }

  function close(from = velocity) {
    back?.destroy();
    back = null;
    scrim.style.pointerEvents = 'none';
    behind.inert = false;
    opener?.focus({ preventScroll: true });
    spring(height, from);
  }

  grab.addEventListener('pointerdown', (e) => {
    if (e.target === done || !e.isPrimary) return;
    cancelAnimationFrame(frame);
    grab.setPointerCapture(e.pointerId);
    drag = { offset: e.clientY - y, history: [[e.timeStamp, e.clientY]] };
    velocity = 0;
  });
  grab.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const to = e.clientY - drag.offset;
    y = to < 0 ? to * height * 0.55 / (height + 0.55 * -to) : to;
    drag.history.push([e.timeStamp, e.clientY]);
    if (drag.history.length > 6) drag.history.shift();
    place();
  });
  function drop(e) {
    if (!drag) return;
    const first = drag.history[0], last = drag.history.at(-1), dt = last[0] - first[0];
    drag = null;
    const speed = dt > 0 && e.timeStamp - last[0] < 80 ? (last[1] - first[1]) / dt * 1000 : 0;
    // Aim for where the flick is heading, not where the finger left.
    if (y + speed / 1000 * 0.998 / 0.002 > height / 2) close(speed);
    else spring(0, speed);
  }
  grab.addEventListener('pointerup', drop);
  grab.addEventListener('pointercancel', drop);
  done.addEventListener('click', () => close());
  scrim.addEventListener('click', () => close());
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && shown && !window.CloseWatcher) close(); });
  addEventListener('resize', () => { if (shown) height = sheet.offsetHeight; });

  return { open, close };
}
