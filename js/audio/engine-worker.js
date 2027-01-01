// Runs the pitch engine away from the screen. Audio stays in this worker,
// except for a test recording the user asks to save on the phone.
import { Tuner } from '../engine/tuner.js';

let engine = null;
let recording = null;
let port = null; // kept here because Safari can discard a port nothing refers to

function onAudio({ data: samples }) {
  for (const reading of engine.process(samples)) postMessage({ type: 'reading', reading });
  if (!recording) return;
  const count = Math.min(samples.length, recording.samples.length - recording.at);
  recording.samples.set(samples.subarray(0, count), recording.at);
  recording.at += count;
  if (recording.at === recording.samples.length) {
    postMessage({ type: 'recorded', samples: recording.samples, sampleRate: engine.sampleRate }, [recording.samples.buffer]);
    recording = null;
  }
}

onmessage = ({ data }) => {
  if (data.type === 'start') {
    engine = new Tuner(data.config);
    port = data.port;
    port.onmessage = onAudio;
  } else if (data.type === 'audio') {
    if (engine) onAudio({ data: data.samples });
  } else if (data.type === 'configure') {
    engine?.configure(data.config);
  } else if (data.type === 'calibrate') {
    if (data.on) engine?.startCalibration(); else engine?.cancelCalibration();
  } else if (data.type === 'record' && engine) {
    recording = { samples: new Float32Array(Math.round(data.seconds * engine.sampleRate)), at: 0 };
  }
};
