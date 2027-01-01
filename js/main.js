import { MODES, SCALE, asLowA, buildTargets, centsBetween, timesLowA } from './engine/scale.js';
import { AUTO, TOGETHER } from './engine/tuner.js';
import { NoteHistory } from './engine/history.js';
import { LowADrift, playedLowA } from './engine/drift.js';
import { KeptDrones } from './engine/kept-drones.js';
import { Microphone } from './audio/microphone.js';
import { toWav } from './audio/wav.js';
import { createScreen, put, signed, centWord, isSteady, steadyText, wholeReading } from './ui/screen.js';
import { createDroneCards } from './ui/drone-cards.js';
import { createKeptRow } from './ui/kept-row.js';
import { createSheet } from './ui/sheet.js';
import { createOffline } from './offline.js';
import { isApple } from './platform.js';
import { load, save } from './settings.js';

const $ = (id) => document.getElementById(id);
const RECORD_SECONDS = 10;
const HELD_AFTER_SEC = 0.4;
const UNDO_MS = 6000;
const RESTART_AGAIN_MS = 30000;  // a microphone that fails again sooner than this needs the player
const TOLERANCES = { 2: 'Strict', 4: 'Close', 5: 'Normal', 10: 'Relaxed' }; // cents
const MOST_OFFSET = 40;          // cents a note can be moved by hand
const LOW_A_JUMP = 5;            // hertz, while + or - is held
const QUICK_PITCHES = [466, 470, 480, 484];
const LOW_A_HINT = 'Every note and drone is tuned to this number. 466 is concert B flat. Hold + or \u2212 to jump by 5.';
const LOW_A_FAILED = {
  unsteady: 'That was too unsteady to use. Blow steadily and try again.',
  stopped: 'The sound stopped too soon. Hold low A for about 4 seconds.',
  nothing: 'No low A was heard. Move closer and try again.',
  'wrong-note': 'That didn\u2019t sound like low A. Play low A and try again.',
};

/* ---------- State ---------- */
const chanters = ['pipe', 'practice'];
const CHOICES = { [AUTO]: 'Automatic', ...Object.fromEntries(Object.entries(MODES).map(([id, { label }]) => [id, label])), [TOGETHER]: 'All drones' };
const CHOICE_NOTES = { [AUTO]: 'Chanter and drones', [TOGETHER]: 'Sounding together' };
const firstInstrument = () => (Object.hasOwn(MODES, mode) ? mode : 'pipe');
let mode = load('listenFor', (v) => Object.hasOwn(CHOICES, v), AUTO);
let instrument = firstInstrument(); // what is on screen; in automatic, the last one heard
let tolerance = load('tolerance', (v) => Object.hasOwn(TOLERANCES, v), 5);
let showCents = load('showCents', (v) => typeof v === 'boolean', false);
let light = load('light', (v) => typeof v === 'boolean', false);
const usualScale = () => ({ ratioChoice: {}, offsets: {} });
const scaleAllowed = (v) => Boolean(v?.ratioChoice && v.offsets)
  && Object.entries(v.ratioChoice).every(([id, i]) => SCALE.find((s) => s.id === id)?.ratios[i])
  && Object.entries(v.offsets).every(([id, c]) => id !== 'lowA' && SCALE.some((s) => s.id === id) && Number.isInteger(c) && Math.abs(c) <= MOST_OFFSET);
/** Until high A's usual place was lowered, an adjustment to it was made from the true octave: keep it there. */
const keepHighA = (v) => (v.offsets.highA && v.ratioChoice.highA === undefined ? { ...v, ratioChoice: { ...v.ratioChoice, highA: 1 } } : v);
const lowA = {}, scale = {}, played = {}, drift = {}; // by chanter; `played` is what each note has read
for (const id of chanters) {
  const { min, max, default: usual } = MODES[id].lowA;
  lowA[id] = Math.round(load(`lowA.${id}`, (v) => v >= min && v <= max, usual)); // once kept to a tenth
  scale[id] = keepHighA(load(`scale.${id}`, scaleAllowed, usualScale()));
  played[id] = new NoteHistory();
  drift[id] = new LowADrift();
}
let kept = new KeptDrones();
let pinned = null, locked = false, undo = null;

let wanted = false;              // the player wants to listen
let listening = false;           // the microphone is running
let busy = false;
let restart = false, restartedAt = -Infinity; // the microphone failed and is being started again
let message = null;              // why listening stopped
let hardware = null;             // what the phone applied
let recording = false;
let status = 'quiet', liveAt = -1, calibrating = null, wake = null;

const together = () => mode === TOGETHER;
const drone = () => together() || Boolean(MODES[instrument].drone);
/** Drones are tuned to the pipe chanter's low A. */
const chanter = () => (drone() ? 'pipe' : instrument);
const config = () => ({ mode, lowA: lowA[chanter()], scale: scale[chanter()], pinned });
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
  onFault(text) {
    const again = performance.now() - restartedAt > RESTART_AGAIN_MS;
    if (!again) { message = text; endCalibration('Listening stopped. Try again.'); showState(); return; }
    restartedAt = performance.now();
    restart = true;
    sync();
  },
  onResumed() { if (listening && message) { message = null; showState(); } },
});

/** Brings the microphone in line with what is wanted. It is off while the app is out of sight. */
async function sync() {
  if (busy) return;
  busy = true;
  showState();
  while ((wanted && !document.hidden) !== listening || (restart && listening)) {
    if (listening) {
      restart = false;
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
  restart = false;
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
  if (reading.practice && !locked) suggest(PRACTICE);
  else if (!reading.practice && reading.live && offer === PRACTICE) withdraw();
  if (together()) {
    if (locked || status !== 'ok') return;
    cards.update(reading);
    liveAt = now();
    return;
  }
  if (!reading.live || locked) return;
  instrument = reading.instrument;
  if (pinned && reading.noteId !== pinned) return;
  const t = now();
  screen.update(reading, t);
  liveAt = t;
  if (drone()) kept.add(reading);
  else played[chanter()].add(reading.noteId, reading.cents, reading.time);
  if (reading.noteId === 'lowA') noticeDrift();
}

/* ---------- Suggestions ---------- */
let offer = null; // { text, yes, no, accept, decline } on screen now
const PRACTICE = {
  text: 'This sounds like a practice chanter.', yes: 'Switch', no: 'No',
  accept() { setMode('practice'); },
  decline() { PRACTICE.over = true; }, // not asked again until the app is next opened
};
function suggest(next) {
  if (offer || next.over) return;
  offer = next;
  const [yes, no] = $('offer').querySelectorAll('button');
  $('offer').firstChild.textContent = next.text;
  yes.textContent = next.yes;
  no.textContent = next.no;
  $('offer').hidden = false;
}
function withdraw() { offer = null; $('offer').hidden = true; }
$('offer').onclick = (e) => {
  const { yes, no } = e.target.dataset, was = offer;
  if (!was || (yes ?? no) === undefined) return;
  withdraw();
  if (yes !== undefined) was.accept(); else was.decline();
};

/** Offers the new low A when the pipes have moved away from the old one. */
function noticeDrift() {
  const id = chanter(), was = lowA[id];
  const hz = drift[id].check(played[id].get('lowA'), { lowA: was, tolerance, limits: MODES[id].lowA });
  if (hz === null) { if (offer?.drift) withdraw(); return; }
  if (openView) return;
  suggest({
    drift: true, text: `Your low A is now ${hz}. Tune to it?`, yes: `Use ${hz}`, no: `Keep ${was}`,
    accept() { setLowA(hz); },
    decline() { drift[id].decline(hz); },
  });
}

/* ---------- Main screen ---------- */
const screen = createScreen();
const cards = createDroneCards();
const keptRow = createKeptRow($('kept'));
const heard = () => (together() ? cards.heard : screen.reading !== null);

function statusText() {
  if (status === 'quiet') return 'Too quiet to read';
  if (status === 'unclear') return 'No clear note';
  if (status === 'out-of-range') return pinned ? `Waiting for ${noteName(pinned)}` : mode === AUTO ? 'Not a chanter or drone' : `Not a ${MODES[mode].label.toLowerCase()}`;
  return '';
}

let frozenAt = 0, looping = false, painted = 0;
function paint() {
  const t = now(), paused = !listening || message;
  if (!locked && !paused) frozenAt = t;
  const held = heard() && !paused && !locked && t - liveAt > HELD_AFTER_SEC;
  if (held) screen.line.lift(liveAt);
  if (together()) cards.render({ tolerance, light, showCents, held, status: statusText() });
  else screen.render(frozenAt, {
    drone: drone(), lowA: lowA[chanter()], tolerance, showCents, played: played[chanter()], held, status: statusText(),
  });
  if (mode === AUTO) keptRow.render(kept, { lowA: lowA.pipe, tolerance, showCents, now: drone() && !held ? screen.reading?.noteId : null });
  showMessage();
  if (openView === 'notes') showNoteValues();
}
function loop() {
  if (!listening) { looping = false; return; }
  // 120 Hz screens would draw twice as often as anyone can see, and use the battery.
  if (performance.now() - painted > 10) { painted = performance.now(); paint(); }
  requestAnimationFrame(loop);
}

let messageKey = null;
function showMessage() {
  const lines = [];
  if (message) lines.push(message);
  else if (busy && !listening) lines.push('Starting the microphone');
  else if (!listening) lines.push('Press Start, then play', 'Sound never leaves this phone.');
  else if (!heard()) {
    lines.push(together() ? 'Sound all your drones' : pinned ? `Play ${noteName(pinned)}` : mode === AUTO ? 'Play the chanter or one drone' : drone() ? `Sound your ${MODES[mode].label.toLowerCase()}` : 'Play a note');
    if (together()) lines.push('You can play low A as well.');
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
  $('lowA').lastChild.textContent = lowA[chanter()];
  $('main').classList.toggle('together', together());
  $('main').classList.toggle('auto', mode === AUTO);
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
  cards.clear();
  if (locked) setLocked(false);
}

function processingWarning() {
  if (hardware?.headset) return 'This is a headset\u2019s microphone. Disconnect it so the phone\u2019s own microphone is used.';
  const on = hardware?.processing.filter((p) => p.state === 'on').map((p) => p.label.toLowerCase()) ?? [];
  return on.length ? `This phone kept ${on.join(' and ')} on, so readings may be wrong.` : '';
}

/* ---------- Changing things ---------- */
function setMode(id) {
  if (id === mode) return;
  mode = id;
  instrument = firstInstrument();
  pinned = null;
  withdraw();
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
  const next = Math.round(value), by = centsBetween(lowA[id], next);
  lowA[id] = next;
  save(`lowA.${id}`, next);
  drift[id].reset();
  if (offer?.drift) withdraw();
  // Notes already played have not changed, only what they are measured against.
  for (const note of SCALE) played[id].shift(note.id, by);
  screen.shift(() => by);
  cards.shift(by);
  if (id === 'pipe') kept.shift(by);
  mic.configure(config());
  lowAHint = learned = null;
  showLowA();
  showState();
}

/** Moves where notes should sit. Notes already played are measured again against the new places. */
function setScale(next) {
  const id = chanter();
  const before = buildTargets(id, lowA[id], scale[id]), after = buildTargets(id, lowA[id], next);
  const by = before.map((t, i) => centsBetween(t.hz, after[i].hz));
  scale[id] = next;
  save(`scale.${id}`, next);
  SCALE.forEach((note, i) => played[id].shift(note.id, by[i]));
  screen.shift((id) => by[SCALE.findIndex((s) => s.id === id)] ?? 0);
  mic.configure(config());
  showScale();
  paint();
}
function moveNote(note, by) {
  const { ratioChoice, offsets } = scale[chanter()];
  const to = Math.max(-MOST_OFFSET, Math.min(MOST_OFFSET, (offsets[note] ?? 0) + by));
  if (to !== (offsets[note] ?? 0)) setScale({ ratioChoice: { ...ratioChoice, [note]: ratioChoice[note] ?? 0 }, offsets: { ...offsets, [note]: to } });
}
const scaleChanged = () => { const s = scale[chanter()]; return [...Object.values(s.ratioChoice), ...Object.values(s.offsets)].some((v) => v !== 0); };

const ratioName = ([n, d, cents]) => (d === 1 ? 'Octave' : `${n}/${d}`) + (cents ? ` ${signed(cents)}` : '');

function showScale() {
  if (openView !== 'scale') return;
  const { ratioChoice, offsets } = scale[chanter()];
  for (const b of $('body').querySelectorAll('[data-ratio]')) b.setAttribute('aria-checked', (ratioChoice[b.dataset.for] ?? 0) === Number(b.dataset.ratio));
  for (const { id } of SCALE) if (id !== 'lowA') put($(`o-${id}`), signed(offsets[id] ?? 0));
  $('usual').disabled = !scaleChanged();
}

function setTheme() {
  document.documentElement.classList.toggle('light', light);
  document.querySelector('meta[name=theme-color]').content = light ? '#ffffff' : '#0a0f16';
  screen.line.theme();
}

/* ---------- Learning low A ---------- */
let lowAHint = null, learned = null; // learned: a low A waiting for the player's yes
let fromPlaying = null; // the low A being played, worked out as the sheet opens so the button does not move under a finger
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
    learned = Math.round(state.hz);
    const within = Math.max(1, Math.round(state.spread / 2));
    lowAHint = `Your low A is ${learned}, ${showCents ? `steady to ${within} ${centWord(within)}` : isSteady(within) ? 'and it was steady' : 'but it was a little unsteady'}.`;
    navigator.vibrate?.(12);
  } else if (state.phase === 'failed') {
    const { min, max } = MODES[chanter()].lowA;
    calibrating = null;
    lowAHint = LOW_A_FAILED[state.reason] ?? `That low A was ${state.hz.toFixed(1)}. It must be from ${min} to ${max}.`;
  } else calibrating = state;
  showLowA();
}

/** Moves low A by `step`, staying in range. */
function stepLowA(step) {
  const { min, max } = MODES[chanter()].lowA;
  endCalibration(null);
  setLowA(Math.min(max, Math.max(min, lowA[chanter()] + step)));
}
/** Moves low A to the next multiple of LOW_A_JUMP. */
function jumpLowA(up) {
  const at = lowA[chanter()] / LOW_A_JUMP;
  stepLowA((up ? Math.floor(at) + 1 : Math.ceil(at) - 1) * LOW_A_JUMP - lowA[chanter()]);
}
function showLowA() {
  if (openView !== 'lowA') return;
  const value = lowA[chanter()], button = $('listen');
  if (document.activeElement !== $('aOut')) $('aOut').value = value;
  put($('aHint'), lowAHint ?? LOW_A_HINT);
  $('aHint').classList.toggle('strong', lowAHint !== null);
  for (const b of $('body').querySelectorAll('[data-hz]')) b.setAttribute('aria-checked', Number(b.dataset.hz) === value);
  $('again').hidden = learned === null;
  const offered = fromPlaying !== null && fromPlaying !== value && !calibrating && learned === null;
  $('use').hidden = !offered;
  put($('use'), `Use ${fromPlaying}, from your playing`);
  button.classList.toggle('quiet', offered);
  put(button.lastChild, learned !== null ? `Use ${learned}`
    : !calibrating ? 'Set from my low A'
    : !listening ? 'Starting the microphone'
    : calibrating.phase === 'waiting' ? 'Play low A now. Tap to cancel' : 'Hold it steady');
  button.firstChild.style.transform = `scaleX(${calibrating?.progress ?? 0})`;
}

/* ---------- Sheets ---------- */
let openView = null;
const sheet = createSheet({
  sheet: $('sheet'), scrim: $('scrim'), grab: $('grab'), done: $('done'), behind: $('main'), title: $('title'),
  onHidden() { endCalibration(null); openView = null; lowAHint = learned = null; offline.updateIfIdle(); },
});
const offline = createOffline({
  // Never while the player is tuning, choosing something, or has readings to look at.
  idle: () => !wanted && !busy && !openView && kept.empty && Object.values(played).every((notes) => notes.empty),
  onChange: () => refresh('settings'),
});
async function showVersion() {
  const version = await offline.version().catch(() => '');
  if (version && $('version')) put($('version'), `Version ${version}`);
}
const choices = (name, key, items, chosen) => `<div class="seg" role="radiogroup" aria-label="${name}">${
  items.map(([value, text]) => `<button role="radio" aria-checked="${value === chosen}" data-${key}="${value}">${text}</button>`).join('')}</div>`;

const VIEWS = {
  mode: ['What are you tuning?', () => Object.entries(CHOICES).map(([id, label]) =>
    `<button class="item" role="radio" aria-checked="${id === mode}" data-mode="${id}">${label}<small>${[CHOICE_NOTES[id], id === mode && (CHOICE_NOTES[id] ? 'selected' : 'Selected')].filter(Boolean).join(', ')}</small></button>`).join('')
    + '<p class="p" id="modeHint">Automatic can\u2019t include the practice chanter, because its low A is the same pitch as a tenor drone.</p>'],

  lowA: ['Low A', () => `<p class="p">${drone() ? 'Drones are tuned to the pipe chanter\u2019s low A.' : MODES[instrument].label}</p>
    <div class="step"><button data-step="-1" aria-label="Lower by 1 hertz">\u2212</button><input class="num" id="aOut" inputmode="numeric" enterkeyhint="done" autocomplete="off" aria-label="Low A in hertz"><button data-step="1" aria-label="Raise by 1 hertz">+</button></div>
    <div class="seg quick" role="radiogroup" aria-label="Quick pitches">${QUICK_PITCHES.map((x) => `<button data-hz="${x}" role="radio">${x}</button>`).join('')}</div>
    <p class="p" id="aHint" role="status"></p><button class="wide" id="use" data-use hidden></button><button class="wide listen" id="listen" data-listen><i></i><span></span></button><button class="wide quiet" id="again" data-again hidden>Try again</button>`, showLowA],

  notes: ['All notes', () => `<p class="p">${pinned ? `Staying on ${noteName(pinned)}. Tap it again for all notes.` : 'Tap a note to stay on it.'} Each one shows its usual reading from your latest playing.</p>${
    SCALE.toReversed().map(({ id, name }) => `<button class="item" data-pin="${id}" aria-pressed="${pinned === id}"><span>${name} <small>${pinned === id ? 'Pinned' : ''}</small></span><span class="num"><span id="v-${id}"></span><small id="s-${id}"></small></span></button>`).join('')
    }<button class="wide quiet" data-reset>${undo ? 'Undo reset' : 'Reset readings'}</button>`, showNoteValues],

  scale: ['Scale', () => `<p class="p">${MODES[chanter()].label}, measured from low A.</p>${
    SCALE.filter((s) => s.ratios.length > 1).map(({ id, name, ratios }) => `<fieldset><legend>${name}</legend><div class="seg" role="radiogroup" aria-label="${name}">${
      ratios.map((ratio, i) => { const by = Math.round(centsBetween(timesLowA(ratio), timesLowA(ratios[0]))); return `<button role="radio" data-for="${id}" data-ratio="${i}">${ratioName(ratio)}<small>${i ? `${signed(by)} cents` : 'Usual'}</small></button>`; }).join('')}</div></fieldset>`).join('')
    }<h3>Your own adjustments</h3><p class="p">In cents. At \u221216, the note is in tune when it\u2019s 16 cents flatter than usual. Hold a button to move faster.</p>${
    SCALE.toReversed().filter((s) => s.id !== 'lowA').map(({ id, name }) => `<div class="adjust"><span>${name}</span><button data-move="-1" data-for="${id}" aria-label="${name}, 1 cent flatter">\u2212</button><output class="num" id="o-${id}"></output><button data-move="1" data-for="${id}" aria-label="${name}, 1 cent sharper">+</button></div>`).join('')
    }<button class="wide quiet" id="usual" data-usual>Use the usual scale</button>`, showScale],

  settings: ['Settings', () => `<button class="item" data-view="scale"><span>Scale</span><small>${scaleChanged() ? 'Changed' : 'Usual'}</small></button><fieldset><legend>In tune within</legend>${choices('In tune within', 'tolerance', Object.entries(TOLERANCES).map(([x, name]) => [Number(x), `${name}<small>\u00b1${showCents ? `${x} cents` : `${(asLowA(Number(x), lowA[chanter()]) - lowA[chanter()]).toFixed(1)} Hz`}</small>`]), tolerance)}</fieldset>
    <fieldset><legend>Show cents</legend>${choices('Show cents', 'cents', [[false, 'Off'], [true, 'On']], showCents)}</fieldset>
    <fieldset><legend>Screen</legend>${choices('Screen', 'light', [[false, 'Dark'], [true, 'Outdoor']], light)}</fieldset>
    <fieldset><legend>Microphone</legend><p class="p">${microphoneText()}</p>${listening
      ? `<button class="wide quiet" data-record ${recording ? 'disabled' : ''}>${recording ? 'Recording. Keep playing' : `Save a ${RECORD_SECONDS}-second test recording`}</button><button class="wide quiet" data-stop>Stop listening</button>` : ''}</fieldset>
    <fieldset><legend>App</legend><p class="p">${appText()}</p>${
      offline.updateReady ? '<button class="wide" data-update>Update to the new version</button>' : ''}${
      offline.canInstall ? '<button class="wide" data-install>Install on this phone</button>' : ''}${
      offline.needsChrome ? '<button class="wide" data-copy>Copy the link</button>' : ''}<p class="p" id="version"></p></fieldset>`, showVersion],
};

/** For working out layout faults from a screenshot. */
function appText() {
  // Being saved for offline use is not being installed, and the browser saves it on the first visit.
  const where = offline.installed ? 'Installed on this phone.' : 'You\u2019re using it in the browser, not as an installed app.';
  const kept = offline.saved ? ' It works without internet.'
    : offline.failed ? ' This browser couldn\u2019t save it for offline use, so it needs internet to open.' : ' Getting it ready to work without internet.';
  const how = offline.installed || offline.canInstall ? ''
    : isApple(navigator) ? ' To put it on your home screen, tap Share, then Add to Home Screen.'
    : offline.needsChrome ? ' To install it, open this page in Chrome, tap \u22ee, then Add to Home screen, then Install. Other browsers may only add a shortcut.'
    : ' To put it on your home screen, open the browser\u2019s menu and choose Install app or Add to Home screen.';
  return where + kept + how;
}

async function copyLink(button) {
  const link = location.origin + location.pathname;
  try { await navigator.clipboard.writeText(link); button.textContent = 'Copied. Paste it into Chrome'; }
  catch { button.textContent = link; } // not allowed to copy, so show it to type in
}

function microphoneText() {
  if (!listening) return 'Not listening. Recordings are saved on this phone only.';
  const unknown = hardware.processing.some((p) => p.state === 'unknown');
  return `${processingWarning() || (unknown ? 'This phone doesn\u2019t say whether its sound processing is off.' : 'The phone\u2019s sound processing is off, as it should be.')} Recordings are saved on this phone only.`;
}

function showNoteValues() {
  if (openView !== 'notes') return;
  for (const { id } of SCALE) {
    const usual = played[chanter()].get(id), cents = usual?.cents;
    put($(`v-${id}`), usual ? `${wholeReading(cents, lowA[chanter()])} Hz${showCents ? `, ${signed(cents)} ${centWord(cents)}` : ''}` : 'Not played');
    put($(`s-${id}`), usual && usual.spread !== null ? steadyText(usual.spread, showCents) : '');
  }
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
    if (view === 'lowA') fromPlaying = playedLowA(played[chanter()].get('lowA'), { lowA: lowA[chanter()], limits: MODES[chanter()].lowA });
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
  else if (d.view) { openView = d.view; render(); $('body').scrollTop = 0; sheet.open($('settings')); }
  else if (d.ratio) {
    const { ratioChoice, offsets } = scale[chanter()];
    setScale({ ratioChoice: { ...ratioChoice, [d.for]: Number(d.ratio) }, offsets });
  } else if (d.move) { if (!repeated) moveNote(d.for, Number(d.move)); }
  else if ('usual' in d) setScale(usualScale());
  else if (d.step) { if (!repeated) stepLowA(Number(d.step)); }
  else if (d.hz) { endCalibration(null); setLowA(Number(d.hz)); }
  else if ('use' in d) {
    setLowA(fromPlaying);
    lowAHint = `Low A is now ${fromPlaying}.`;
    showLowA();
    $('listen').focus({ preventScroll: true });
  } else if ('listen' in d && learned !== null) {
    const hz = learned;
    setLowA(hz);
    lowAHint = `Low A is now ${hz}.`;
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
    if (undo) { played[undo.id] = undo.list; kept = undo.kept; clearTimeout(undo.timer); undo = null; }
    else {
      undo = { id, list: played[id], kept, timer: setTimeout(() => { undo = null; refresh('notes'); }, UNDO_MS) };
      played[id] = new NoteHistory();
      if (id === 'pipe') kept = new KeptDrones();
    }
    render('[data-reset]');
    paint();
  } else if (d.tolerance) {
    tolerance = Number(d.tolerance);
    save('tolerance', tolerance);
    render(`[data-tolerance="${tolerance}"]`);
    paint();
  } else if (d.cents) {
    showCents = d.cents === 'true';
    save('showCents', showCents);
    render(`[data-cents="${showCents}"]`);
    paint();
  } else if (d.light) {
    light = d.light === 'true';
    save('light', light);
    setTheme();
    render(`[data-light="${light}"]`);
    paint();
  } else if ('record' in d) { recording = true; mic.record(RECORD_SECONDS); render(); }
  else if ('update' in d) offline.update();
  else if ('install' in d) offline.install();
  else if ('copy' in d) copyLink(e.target.closest('[data-copy]'));
  else if ('stop' in d) { wanted = false; if (locked) setLocked(false); sync(); sheet.close(); }
};

// Holding + or - keeps going: a note's adjustment runs quickly, low A jumps slowly enough to stop on.
let repeatTimer = 0, repeated = false;
$('body').addEventListener('pointerdown', (e) => {
  const d = e.target.closest('[data-move],[data-step]')?.dataset;
  repeated = false;
  if (!d) return;
  const again = () => {
    repeated = true;
    if (d.step) jumpLowA(Number(d.step) > 0); else moveNote(d.for, Number(d.move));
    repeatTimer = setTimeout(again, d.step ? 600 : 90);
  };
  clearTimeout(repeatTimer);
  repeatTimer = setTimeout(again, 450);
});
for (const type of ['pointerup', 'pointercancel']) addEventListener(type, () => clearTimeout(repeatTimer));
$('body').addEventListener('contextmenu', (e) => { if (e.target.closest('[data-move],[data-step]')) e.preventDefault(); });
$('body').addEventListener('keydown', () => { repeated = false; });

$('body').addEventListener('change', (e) => {
  if (e.target.id !== 'aOut') return;
  endCalibration(null);
  setLowA(parseFloat(e.target.value.replace(',', '.')));
  $('aOut').value = lowA[chanter()];
});
$('body').addEventListener('keydown', (e) => { if (e.target.id === 'aOut' && e.key === 'Enter') e.target.blur(); });

$('lock').onclick = () => {
  if (!listening || message) { start(); return; }
  if (!locked && !heard()) return;
  setLocked(!locked);
  navigator.vibrate?.(12);
};
document.addEventListener('visibilitychange', sync);

setTheme();
showState();
