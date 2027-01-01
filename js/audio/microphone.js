// Microphone, audio graph and engine worker. Knows nothing about the page.

import { blockedAdvice, isApple, isHeadset } from '../platform.js';
import { CHECK_MS, MicrophoneWatch } from './watch.js';

const PROCESSING = {
  echoCancellation: 'Echo cancellation',
  noiseSuppression: 'Noise suppression',
  autoGainControl: 'Automatic gain',
};

const ERRORS = {
  NotAllowedError: blockedAdvice({ apple: isApple(navigator), installed: navigator.standalone === true || matchMedia('(display-mode: standalone)').matches }),
  NotFoundError: 'No microphone was found on this device.',
  NotReadableError: 'The microphone is in use by another app or a call. Close it, then press Start again.',
};

/** What the phone really applied: 'off', 'on', or 'unknown' if it will not say. */
export function processingState(settings) {
  return Object.entries(PROCESSING).map(([key, label]) => {
    const value = settings[key];
    const state = value === undefined ? 'unknown' : value === false ? 'off' : 'on';
    return { label, state };
  });
}

export class Microphone {
  /** Callbacks: onReading, onRecorded, onPaused(message), onResumed, and onFault(message) when
   *  the microphone seems to be running but no sound comes. Starting again often cures that. */
  constructor(callbacks) { this.callbacks = callbacks; this.byPage = false; }

  /** Must be called from a tap. Throws an Error with a message fit to show. */
  async start(config) {
    if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) {
      throw new Error(window.isSecureContext
        ? isApple(navigator) ? 'This iPhone or iPad needs a newer iOS. Update it in Settings, General, Software Update.'
          : 'This browser is too old. Please update Chrome, Brave or Samsung Internet.'
        : 'The microphone only works on a secure (https) address.');
    }
    try {
      // Created first, while the tap still counts as permission to use audio.
      this.context = new AudioContext({ latencyHint: 'interactive' });
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 1 } },
      });
      await this.context.audioWorklet.addModule(new URL('./capture-worklet.js', import.meta.url));

      this.worker = new Worker(new URL('./engine-worker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = ({ data }) => {
        if (data.type === 'reading') this.#reading(data.reading);
        else this.callbacks.onRecorded(data);
      };
      this.worker.onerror = () => this.callbacks.onPaused('The pitch engine stopped. Press Start to go on.');

      const { port1, port2 } = new MessageChannel();
      this.worker.postMessage({ type: 'start', port: port1, config: { ...config, sampleRate: this.context.sampleRate } }, [port1]);
      this.node = new AudioWorkletNode(this.context, 'capture', { channelCount: 1, channelCountMode: 'explicit' });
      if (this.byPage) {
        const { worker } = this;
        this.node.port.onmessage = ({ data }) => worker.postMessage({ type: 'audio', samples: data }, [data.buffer]);
        this.node.port.postMessage('page');
      } else this.node.port.postMessage(port2, [port2]);
      // Connected so the browser keeps it running. Its output is silent.
      this.context.createMediaStreamSource(this.stream).connect(this.node).connect(this.context.destination);

      const track = this.stream.getAudioTracks()[0];
      track.onended = () => this.callbacks.onPaused('The microphone was disconnected. Press Start to go on.');
      track.onmute = () => this.callbacks.onPaused('Another app or a call is using the microphone.');
      track.onunmute = () => this.callbacks.onResumed();
      this.context.onstatechange = () => {
        if (this.context.state === 'running') this.callbacks.onResumed();
        else if (this.context.state !== 'closed') {
          this.callbacks.onPaused('Listening is paused. Press Start to go on.');
          this.context.resume().catch(() => {}); // works if the interruption is over
        }
      };
      await this.resume();
      if (this.context.state !== 'running') throw new Error('The phone needs a tap before it can listen. Press Start.');
      this.watch = new MicrophoneWatch();
      this.timer = setInterval(() => this.#check(), CHECK_MS);
      const settings = track.getSettings();
      return {
        sampleRate: this.context.sampleRate, processing: processingState(settings),
        headset: isHeadset({ label: track.label, sampleRate: Math.min(settings.sampleRate ?? Infinity, this.context.sampleRate) }),
      };
    } catch (error) {
      await this.stop();
      if (error.constructor === Error) throw error;
      throw new Error(ERRORS[error.name] ?? `The microphone could not start (${error.name}: ${error.message}).`);
    }
  }

  /** Some browsers never answer when a tap is needed first, so do not wait for ever. */
  async resume() {
    if (!this.context || this.context.state === 'running') return;
    await Promise.race([this.context.resume(), new Promise((done) => setTimeout(done, 1500))]);
  }

  #reading(reading) {
    const change = this.watch?.reading(reading);
    if (change === 'silent') this.callbacks.onFault('No sound is reaching the app. Close other apps that use the microphone, check that the phone isn\u2019t blocking it, then press Start.');
    else if (change === 'back') this.callbacks.onResumed();
    this.callbacks.onReading(reading);
  }

  #check() {
    if (document.hidden || this.context?.state !== 'running' || this.stream.getAudioTracks()[0].muted) { this.watch.missed = 0; return; }
    if (!this.watch.tick()) return;
    this.byPage = true; // in case the sound is being lost on its way to the worker
    this.callbacks.onFault('The microphone stopped sending sound. Press Start to go on.');
  }

  configure(config) { this.worker?.postMessage({ type: 'configure', config }); }
  calibrate(on) { this.worker?.postMessage({ type: 'calibrate', on }); }
  record(seconds) { this.worker?.postMessage({ type: 'record', seconds }); }

  async stop() {
    const { context, stream, worker } = this;
    clearInterval(this.timer);
    this.watch = null;
    this.context = this.stream = this.worker = this.node = null;
    if (context) context.onstatechange = null;
    stream?.getTracks().forEach((t) => { t.onended = t.onmute = t.onunmute = null; t.stop(); });
    worker?.terminate();
    // An interrupted iPhone may never answer.
    if (context && context.state !== 'closed') await Promise.race([context.close().catch(() => {}), new Promise((done) => setTimeout(done, 1000))]);
  }
}
