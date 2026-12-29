import { MODES } from './engine/scale.js';
import { Microphone } from './audio/microphone.js';
import { toWav } from './audio/wav.js';

const RECORD_SECONDS = 10;
const STATUS = {
  ok: 'Listening',
  quiet: 'Too quiet',
  unclear: 'No clear note',
  overload: 'OVERLOAD: move the phone further away',
};

const $ = (id) => document.getElementById(id);
const store = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage is off */ } },
};

let running = false;
let latest = null;
let mode = store.get('mode', 'pipe');
if (!MODES[mode]) mode = 'pipe';

// Drones share the pipe chanter's low A.
const calibrationMode = () => (MODES[mode].drone ? 'pipe' : mode);
const limits = () => MODES[calibrationMode()].lowA;
function readLowA() {
  const { min, max, default: fallback } = limits();
  const saved = store.get(`lowA.${calibrationMode()}`, fallback);
  return saved >= min && saved <= max ? saved : fallback;
}

const mic = new Microphone({
  onReading(reading) { latest = reading; },
  onRecorded({ samples, sampleRate }) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(toWav(samples, sampleRate));
    link.download = `strike-in-test-${mode}-${readLowA()}Hz.wav`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    $('record').disabled = !running;
    $('record').textContent = `Save a ${RECORD_SECONDS}-second test recording`;
  },
  onInterrupted: showMessage,
  onResumed() { showMessage(''); },
});

function showMessage(text) {
  $('message').textContent = text;
  $('message').hidden = !text;
}

function showConfig() {
  const { min, max } = limits();
  $('mode').value = mode;
  $('lowA').value = readLowA().toFixed(1);
  $('lowALabel').textContent = `${MODES[calibrationMode()].label} low A in Hz (${min} to ${max})`;
}

function applyConfig() {
  latest = null;
  showConfig();
  mic.configure({ mode, lowA: readLowA() });
}

function setLowA(value) {
  const { min, max } = limits();
  if (Number.isFinite(value)) {
    const rounded = Math.round(Math.min(max, Math.max(min, value)) * 10) / 10;
    store.set(`lowA.${calibrationMode()}`, rounded);
  }
  applyConfig();
}

function draw() {
  if (!running) return;
  const r = latest;
  const has = r?.hz != null;
  $('note').textContent = has ? r.note : '--';
  $('hz').textContent = has ? r.hz.toFixed(1) : '--';
  $('cents').textContent = has ? (r.cents >= 0 ? '+' : '\u2212') + Math.abs(r.cents).toFixed(1) : '--';
  $('held').textContent = has ? (r.live ? 'Live' : 'Held') : '';
  if (r) {
    $('status').textContent = r.status === 'out-of-range'
      ? `Heard ${r.heardHz.toFixed(1)} Hz, outside this mode`
      : STATUS[r.status];
    $('level').textContent = `${r.levelDb.toFixed(0)} dB`;
    $('clarity').textContent = `${Math.round(r.clarity * 100)}%`;
  }
  requestAnimationFrame(draw);
}

function showMicrophone({ sampleRate, processing }) {
  $('sampleRate').textContent = `${sampleRate} Hz`;
  $('processing').textContent = processing.map((p) => `${p.label}: ${p.state}`).join('. ');
  const on = processing.filter((p) => p.state === 'on').map((p) => p.label.toLowerCase());
  const unknown = processing.some((p) => p.state === 'unknown');
  $('warning').hidden = !on.length && !unknown;
  $('warning').textContent = on.length
    ? `Warning: the phone kept ${on.join(' and ')} on. Readings may be wrong.`
    : 'The phone does not say whether sound processing is off.';
}

$('toggle').onclick = async () => {
  $('toggle').disabled = true;
  if (running) {
    running = false;
    await mic.stop();
    $('status').textContent = 'Stopped';
  } else {
    showMessage('');
    latest = null;
    $('status').textContent = 'Starting';
    try {
      showMicrophone(await mic.start({ mode, lowA: readLowA() }));
      running = true;
      requestAnimationFrame(draw);
    } catch (error) {
      showMessage(error.message);
      $('status').textContent = 'Stopped';
    }
  }
  $('toggle').textContent = running ? 'Stop' : 'Start';
  $('toggle').disabled = false;
  $('record').disabled = !running;
  $('record').textContent = `Save a ${RECORD_SECONDS}-second test recording`;
};

$('record').onclick = () => {
  $('record').disabled = true;
  $('record').textContent = 'Recording. Keep playing';
  mic.record(RECORD_SECONDS);
};
$('mode').onchange = () => { mode = $('mode').value; store.set('mode', mode); applyConfig(); };
$('lowA').onchange = () => setLowA($('lowA').valueAsNumber);
$('down').onclick = () => setLowA(readLowA() - 0.1);
$('up').onclick = () => setLowA(readLowA() + 0.1);
$('message').onclick = () => mic.resume();
document.addEventListener('visibilitychange', () => { if (!document.hidden && running) mic.resume(); });

for (const [id, { label }] of Object.entries(MODES)) $('mode').append(new Option(label, id));
showConfig();
