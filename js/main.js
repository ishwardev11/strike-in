import { MODES, SCALE, asLowA, centsBetween } from './engine/scale.js';
import { AUTO } from './engine/tuner.js';
import { Microphone } from './audio/microphone.js';
import { toWav } from './audio/wav.js';
import { createScreen, put, signed, centWord } from './ui/screen.js';
import { createSheet } from './ui/sheet.js';
import { load, save } from './settings.js';

const $ = (id) => document.getElementById(id);
const RECORD_SECONDS = 10;
const HELD_AFTER_SEC = 0.4;
const UNDO_MS = 6000;
const TOLERANCES = [2, 4, 5, 10];
const QUICK_PITCHES = [466, 470, 480, 484];
const LOW_A_HINT = 'Every note and drone is tuned to this number. 466 is concert B flat.';
const LOW_A_FAILED = {
  unsteady: 'That was too unsteady to use. Blow steadily and try again.',
  stopped: 'The sound stopped too soon. Hold low A for about 4 seconds.',
  nothing: 'No low A was heard. Move closer and try again.',
  'wrong-note': 'That didn\u2019t sound like low A. Play low A and try again.',
  overload: 'OVERLOAD: move the phone further away and try again.',
};

/* ---------- State ---------- */
const chanters = ['pipe', 'practice'];
const CHOICES = { [AUTO]: 'Automatic', ...Object.fromEntries(Object.entries(MODES).map(([id, { label }]) => [id, label])) };
let mode = load('listenFor', (v) => Object.hasOwn(CHOICES, v), AUTO);
let instrument = mode === AUTO ? 'pipe' : mode; // what is on screen; in automatic, the last one heard
let tolerance = load('tolerance', (v) => TOLERANCES.includes(v), 5);
let light = load('light', (v) => typeof v === 'boolean', false);
const lowA = {}, last = {};      // by chanter; `last` holds cents for each note
for (const id of chanters) {
  const { min, max, default: usual } = MODES[id].lowA;
  lowA[id] = load(`lowA.${id}`, (v) => v >= min && v <= max, usual);
  last[id] = SCALE.map(() => null);
}
let pinned = null, locked = false, undo = null;

let wanted = false;              // the player wants to listen
let listening = false;           // the microphone is running
let busy = false;
let message = null;              // why listening stopped
let hardware = null;             // what the phone applied
let recording = false;
let status = 'quiet', liveAt = -1, calibrating = null, wake = null;

const drone = () => Boolean(MODES[instrument].drone);
/** Drones are tuned to the pipe chanter's low A. */
const chanter = () => (drone() ? 'pipe' : instrument);
const config = () => ({ mode, lowA: lowA[chanter()], pinned });
const now = () => performance.now() / 1000;
const noteName = (id) => SCALE.find((s) => s.id === id).name;

/* ---------- Microphone ---------- */
const mic = new Microphone({
  onReading,
  onRecorded({ samples, sampleRate }) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(toWav(samples, sampleRate));
    link.download = `strike-in-test-${mode}-${lowA[chanter()]}Hz.wav`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    recording = false;
    refresh('settings');
  },
  onPaused(text) { message = text; endCalibration('Listening stopped. Try again.'); showState(); },
  onResumed() { if (listening && message) { message = null; showState(); } },
});

/** Brings the microphone in line with what is wanted. It is off while the app is out of sight. */
async function sync() {
  if (busy) return;
  busy = true;
  showState();
  while ((wanted && !document.hidden) !== listening) {
    if (listening) {
      listening = recording = false;
      endCalibration('Listening stopped. Try again.');
      await mic.stop();
    } else {
      try {
        hardware = await mic.start(config());
        listening = true;
      } catch (error) {
        wanted = false;
        message = error.message;
      }
    }
  }
  busy = false;
  if (listening) keepAwake(); else { wake?.release().catch(() => {}); wake = null; }
  showState();
  refresh('settings');
}

async function start() {
  if (message && listening) { wanted = false; await sync(); }
  message = null;
  wanted = true;
  await sync();
}

async function keepAwake() {
  if (wake && !wake.released) return;
  try { wake = await navigator.wakeLock?.request('screen') ?? null; } catch { /* battery saver can refuse */ }
}

function onReading(reading) {
  if (reading.mode !== mode || reading.lowA !== lowA[chanter()]) return; // sent before the last change
  showReading(reading);
  if (reading.calibration) onCalibration(reading.calibration); // last, because it can move low A
}

function showReading(reading) {
  screen.level(reading.levelDb, reading.status);
  status = reading.status;
  if (!reading.live || locked) return;
  instrument = reading.instrument;
  if (pinned && reading.noteId !== pinned) return;
  const t = now();
  screen.update(reading, t);
  liveAt = t;
  const i = SCALE.findIndex((s) => s.id === reading.noteId);
  if (i >= 0) last[chanter()][i] = screen.reading.cents;
}

/* ---------- Main screen ---------- */
const screen = createScreen();

function statusText() {
  if (status === 'overload') return 'OVERLOAD: move the phone away';
  if (status === 'quiet') return 'Too quiet to read';
  if (status === 'unclear') return 'No clear note';
  if (status === 'out-of-range') return pinned ? `Waiting for ${noteName(pinned)}` : mode === AUTO ? 'Not a chanter or drone' : `Not a ${MODES[mode].label.toLowerCase()}`;
  return '';
}

let frozenAt = 0, looping = false;
function paint() {
  const t = now(), paused = !listening || message;
  if (!locked && !paused) frozenAt = t;
  const held = screen.reading !== null && !paused && !locked && t - liveAt > HELD_AFTER_SEC;
  if (held) screen.line.lift(liveAt);
  screen.render(frozenAt, {
    drone: drone(), lowA: lowA[chanter()], tolerance, last: last[chanter()], held, status: statusText(),
  });
  showMessage();
  if (openView === 'notes') showNoteValues();
}
function loop() {
  if (!listening) { looping = false; return; }
  paint();
  requestAnimationFrame(loop);
}

let messageKey = null;
function showMessage() {
  const lines = [];
  if (message) lines.push(message);
  else if (busy && !listening) lines.push('Starting the microphone');
  else if (!listening) lines.push('Press Start, then play', 'Sound never leaves this phone.');
  else if (!screen.reading) {
    lines.push(pinned ? `Play ${noteName(pinned)}` : mode === AUTO ? 'Play the chanter or one drone' : drone() ? `Sound your ${MODES[mode].label.toLowerCase()}` : 'Play a note');
    if (status !== 'quiet' && status !== 'ok') lines.push(statusText());
    const warning = processingWarning();
    if (warning) lines.push(warning);
  }
  const key = lines.join('\n');
  if (key === messageKey) return;
  messageKey = key;
  $('message').hidden = !lines.length;
  $('message').replaceChildren(...lines.map((text) => Object.assign(document.createElement('p'), { textContent: text })));
}

/** Everything that changes only when the player or the phone does something. */
function showState() {
  const ready = listening && !message;
  $('mode').firstChild.textContent = CHOICES[mode];
  $('lowA').lastChild.textContent = lowA[chanter()].toFixed(1);
  $('main').classList.toggle('idle', !ready);
  $('main').classList.toggle('locked', locked);
  $('lock').disabled = busy;
  $('lock').lastChild.textContent = !ready ? 'Start' : locked ? 'Unlock' : 'Lock';
  if (ready) $('lock').setAttribute('aria-pressed', locked); else $('lock').removeAttribute('aria-pressed');
  if (!ready) screen.level(null);
  if (listening) startLoop(); else paint();
}
function startLoop() { if (!looping && listening) { looping = true; loop(); } }

function setLocked(on) {
  locked = on;
  if (!on) { screen.line.clear(); liveAt = now(); }
  showState();
}

function forgetReading() {
  screen.clear();
  if (locked) setLocked(false);
}

function processingWarning() {
  const on = hardware?.processing.filter((p) => p.state === 'on').map((p) => p.label.toLowerCase()) ?? [];
  return on.length ? `This phone kept ${on.join(' and ')} on, so readings may be wrong.` : '';
}

/* ---------- Changing things ---------- */
function setMode(id) {
  if (id === mode) return;
  mode = id;
  instrument = id === AUTO ? 'pipe' : id;
  pinned = null;
  save('listenFor', mode);
  forgetReading();
  mic.configure(config());
  showState();
}

function setLowA(value) {
  const id = chanter(), { min, max } = MODES[id].lowA;
  if (!(value >= min && value <= max)) {
    lowAHint = `Low A can be from ${min} to ${max}.`;
    return showLowA();
  }
  const next = Math.round(value * 10) / 10, by = centsBetween(lowA[id], next);
  lowA[id] = next;
  save(`lowA.${id}`, next);
  // Notes already played have not changed, only what they are measured against.
  last[id] = last[id].map((c) => (c === null ? null : c + by));
  screen.shift(by);
  mic.configure(config());
  lowAHint = learned = null;
  showLowA();
  showState();
}

function setTheme() {
  document.documentElement.classList.toggle('light', light);
  document.querySelector('meta[name=theme-color]').content = light ? '#ffffff' : '#0a0f16';
  screen.line.theme();
}

/* ---------- Learning low A ---------- */
let lowAHint = null, learned = null; // learned: a low A waiting for the player's yes
async function toggleCalibration() {
  if (calibrating) { endCalibration(null); return; }
  lowAHint = learned = null;
  calibrating = { phase: 'waiting', progress: 0 };
  showLowA();
  if (!listening || message) await start();
  if (!listening) { endCalibration(message); return; }
  if (calibrating) mic.calibrate(true);
}
function endCalibration(hint) {
  if (!calibrating) return;
  calibrating = null;
  mic.calibrate(false);
  lowAHint = hint;
  showLowA();
}
function onCalibration(state) {
  if (!calibrating) return;
  if (state.phase === 'done') {
    calibrating = null;
    learned = state.hz;
    const within = Math.max(1, Math.round(state.spread / 2));
    lowAHint = `Your low A is ${state.hz.toFixed(1)}, steady to ${within} ${centWord(within)}.`;
    navigator.vibrate?.(12);
  } else if (state.phase === 'failed') {
    const { min, max } = MODES[chanter()].lowA;
    calibrating = null;
    lowAHint = LOW_A_FAILED[state.reason] ?? `That low A was ${state.hz.toFixed(1)}. It must be from ${min} to ${max}.`;
  } else calibrating = state;
  showLowA();
}

function showLowA() {
  if (openView !== 'lowA') return;
  const value = lowA[chanter()], button = $('listen');
  if (document.activeElement !== $('aOut')) $('aOut').value = value.toFixed(1);
  put($('aHint'), lowAHint ?? LOW_A_HINT);
  $('aHint').classList.toggle('strong', lowAHint !== null);
  for (const b of $('body').querySelectorAll('[data-hz]')) b.setAttribute('aria-checked', Number(b.dataset.hz) === value);
  $('again').hidden = learned === null;
  put(button.lastChild, learned !== null ? `Use ${learned.toFixed(1)}`
    : !calibrating ? 'Set from my low A'
    : !listening ? 'Starting the microphone'
    : calibrating.phase === 'waiting' ? 'Play low A now. Tap to cancel' : 'Hold it steady');
  button.firstChild.style.transform = `scaleX(${calibrating?.progress ?? 0})`;
}

/* ---------- Sheets ---------- */
let openView = null;
const sheet = createSheet({
  sheet: $('sheet'), scrim: $('scrim'), grab: $('grab'), done: $('done'), behind: $('main'), title: $('title'),
  onHidden() { endCalibration(null); openView = null; lowAHint = learned = null; },
});
const choices = (name, items, chosen) => `<div class="seg" role="radiogroup" aria-label="${name}">${
  items.map(([value, text]) => `<button role="radio" aria-checked="${value === chosen}" data-${name === 'Screen' ? 'light' : 'tolerance'}="${value}">${text}</button>`).join('')}</div>`;

const VIEWS = {
  mode: ['What are you tuning?', () => Object.entries(CHOICES).map(([id, label]) =>
    `<button class="item" role="radio" aria-checked="${id === mode}" data-mode="${id}">${label}<small>${id === AUTO ? 'Chanter and drones' : ''}${id === mode ? `${id === AUTO ? ', selected' : 'Selected'}` : ''}</small></button>`).join('')
    + '<p class="p" id="modeHint">Automatic can\u2019t include the practice chanter, because its low A is the same pitch as a tenor drone.</p>'],

  lowA: ['Low A', () => `<p class="p">${drone() ? 'Drones are tuned to the pipe chanter\u2019s low A.' : MODES[instrument].label}</p>
    <div class="step"><button data-step="-0.1" aria-label="Lower by 0.1 hertz">\u2212</button><input class="num" id="aOut" inputmode="decimal" enterkeyhint="done" autocomplete="off" aria-label="Low A in hertz"><button data-step="0.1" aria-label="Raise by 0.1 hertz">+</button></div>
    <div class="seg quick" role="radiogroup" aria-label="Quick pitches">${QUICK_PITCHES.map((x) => `<button data-hz="${x}" role="radio">${x}</button>`).join('')}</div>
    <p class="p" id="aHint" role="status"></p><button class="wide listen" id="listen" data-listen><i></i><span></span></button><button class="wide quiet" id="again" data-again hidden>Try again</button>`, showLowA],

  notes: ['All notes', () => `<p class="p">${pinned ? `Staying on ${noteName(pinned)}. Tap it again for all notes.` : 'Tap a note to stay on it.'}</p>${
    SCALE.toReversed().map(({ id, name }) => `<button class="item" data-pin="${id}" aria-pressed="${pinned === id}"><span>${name} <small>${pinned === id ? 'Pinned' : ''}</small></span><span class="num" id="v-${id}"></span></button>`).join('')
    }<button class="wide quiet" data-reset>${undo ? 'Undo reset' : 'Reset readings'}</button>`, showNoteValues],

  settings: ['Settings', () => `<fieldset><legend>In tune within (cents)</legend>${choices('In tune within, in cents', TOLERANCES.map((x) => [x, x]), tolerance)}</fieldset>
    <fieldset><legend>Screen</legend>${choices('Screen', [[false, 'Dark'], [true, 'Outdoor']], light)}</fieldset>
    <fieldset><legend>Microphone</legend><p class="p">${microphoneText()}</p>${listening
      ? `<button class="wide quiet" data-record ${recording ? 'disabled' : ''}>${recording ? 'Recording. Keep playing' : `Save a ${RECORD_SECONDS}-second test recording`}</button><button class="wide quiet" data-stop>Stop listening</button>` : ''}</fieldset>
    <p class="p num">${screenText()}</p>`],
};

/** For working out layout faults from a screenshot. */
function screenText() {
  const main = $('main').offsetHeight, seen = Math.round(visualViewport?.height ?? 0);
  return `Screen ${innerWidth} x ${innerHeight}, layout ${main}, visible ${seen}`;
}

function microphoneText() {
  if (!listening) return 'Not listening. Recordings are saved on this phone only.';
  const unknown = hardware.processing.some((p) => p.state === 'unknown');
  return `${processingWarning() || (unknown ? 'This phone doesn\u2019t say whether its sound processing is off.' : 'The phone\u2019s sound processing is off, as it should be.')} Recordings are saved on this phone only.`;
}

function showNoteValues() {
  if (openView !== 'notes') return;
  SCALE.forEach(({ id }, i) => {
    const c = last[chanter()][i];
    put($(`v-${id}`), c === null ? 'Not played' : `${asLowA(c, lowA[chanter()]).toFixed(1)} Hz, ${signed(c)} ${centWord(c)}`);
  });
}

function render(focus) {
  const [title, html, after] = VIEWS[openView];
  const body = $('body'), top = body.scrollTop;
  $('title').textContent = title;
  body.innerHTML = html();
  body.scrollTop = top;
  after?.();
  if (focus) body.querySelector(focus)?.focus({ preventScroll: true });
}
const refresh = (view) => { if (openView === view) render(); };

for (const [id, view] of [['mode', 'mode'], ['lowA', 'lowA'], ['strip', 'notes'], ['settings', 'settings']]) {
  $(id).onclick = () => {
    if (openView === 'lowA' && view !== 'lowA') endCalibration(null);
    openView = view;
    render();
    $('body').scrollTop = 0;
    sheet.open($(id));
  };
}

$('body').onclick = (e) => {
  const button = e.target.closest('button');
  if (!button) return;
  const d = button.dataset;
  if (d.mode) { setMode(d.mode); render(); sheet.close(); }
  else if (d.step) {
    const { min, max } = MODES[chanter()].lowA;
    endCalibration(null);
    setLowA(Math.min(max, Math.max(min, lowA[chanter()] + Number(d.step))));
  } else if (d.hz) { endCalibration(null); setLowA(Number(d.hz)); }
  else if ('listen' in d && learned !== null) {
    const hz = learned;
    setLowA(hz);
    lowAHint = `Low A is now ${hz.toFixed(1)}.`;
    showLowA();
  } else if ('listen' in d || 'again' in d) toggleCalibration();
  else if (d.pin) {
    pinned = pinned === d.pin ? null : d.pin;
    if (pinned && mode === AUTO) instrument = 'pipe';
    forgetReading();
    mic.configure(config());
    render(`[data-pin="${d.pin}"]`);
    paint();
  } else if ('reset' in d) {
    const id = chanter();
    if (undo) { last[undo.id] = undo.list; clearTimeout(undo.timer); undo = null; }
    else {
      undo = { id, list: last[id], timer: setTimeout(() => { undo = null; refresh('notes'); }, UNDO_MS) };
      last[id] = SCALE.map(() => null);
    }
    render('[data-reset]');
    paint();
  } else if (d.tolerance) {
    tolerance = Number(d.tolerance);
    save('tolerance', tolerance);
    render(`[data-tolerance="${tolerance}"]`);
    paint();
  } else if (d.light) {
    light = d.light === 'true';
    save('light', light);
    setTheme();
    render(`[data-light="${light}"]`);
    paint();
  } else if ('record' in d) { recording = true; mic.record(RECORD_SECONDS); render(); }
  else if ('stop' in d) { wanted = false; if (locked) setLocked(false); sync(); sheet.close(); }
};
$('body').addEventListener('change', (e) => {
  if (e.target.id !== 'aOut') return;
  endCalibration(null);
  setLowA(parseFloat(e.target.value.replace(',', '.')));
  $('aOut').value = lowA[chanter()].toFixed(1);
});
$('body').addEventListener('keydown', (e) => { if (e.target.id === 'aOut' && e.key === 'Enter') e.target.blur(); });

$('lock').onclick = () => {
  if (!listening || message) { start(); return; }
  if (!locked && !screen.reading) return;
  setLocked(!locked);
  navigator.vibrate?.(12);
};
document.addEventListener('visibilitychange', sync);

setTheme();
showState();
