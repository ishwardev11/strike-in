// Microphone, audio graph and engine worker. Knows nothing about the page.

const PROCESSING = {
  echoCancellation: 'Echo cancellation',
  noiseSuppression: 'Noise suppression',
  autoGainControl: 'Automatic gain',
};

const ERRORS = {
  NotAllowedError: 'Microphone access is blocked. Tap the icon beside the web address, allow the microphone, then press Start again.',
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
  /** Callbacks: onReading, onRecorded, onInterrupted(message), onResumed. */
  constructor(callbacks) { this.callbacks = callbacks; }

  /** Must be called from a tap. Throws an Error with a message fit to show. */
  async start(config) {
    if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) {
      throw new Error(window.isSecureContext
        ? 'This browser is too old. Please update Chrome, Brave or Samsung Internet.'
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
        if (data.type === 'reading') this.callbacks.onReading(data.reading);
        else this.callbacks.onRecorded(data);
      };
      this.worker.onerror = () => this.callbacks.onInterrupted('The pitch engine stopped. Press Stop, then Start.');

      const { port1, port2 } = new MessageChannel();
      this.worker.postMessage({ type: 'start', port: port1, config: { ...config, sampleRate: this.context.sampleRate } }, [port1]);
      this.node = new AudioWorkletNode(this.context, 'capture', { channelCount: 1, channelCountMode: 'explicit' });
      this.node.port.postMessage(port2, [port2]);
      // Connected so the browser keeps it running. Its output is silent.
      this.context.createMediaStreamSource(this.stream).connect(this.node).connect(this.context.destination);

      const track = this.stream.getAudioTracks()[0];
      track.onended = () => this.callbacks.onInterrupted('The microphone was disconnected. Press Stop, then Start.');
      track.onmute = () => this.callbacks.onInterrupted('Another app or a call is using the microphone.');
      track.onunmute = () => this.callbacks.onResumed();
      this.context.onstatechange = () => {
        if (this.context.state === 'running') this.callbacks.onResumed();
        else if (this.context.state !== 'closed') this.callbacks.onInterrupted('Listening is paused. Tap here to continue.');
      };
      await this.resume();
      return { sampleRate: this.context.sampleRate, processing: processingState(track.getSettings()) };
    } catch (error) {
      await this.stop();
      throw new Error(ERRORS[error.name] ?? `The microphone could not start (${error.name}: ${error.message}).`);
    }
  }

  async resume() {
    if (this.context && this.context.state !== 'running') await this.context.resume();
  }

  configure(config) { this.worker?.postMessage({ type: 'configure', config }); }
  record(seconds) { this.worker?.postMessage({ type: 'record', seconds }); }

  async stop() {
    const { context, stream, worker } = this;
    this.context = this.stream = this.worker = this.node = null;
    if (context) context.onstatechange = null;
    stream?.getTracks().forEach((t) => { t.onended = t.onmute = t.onunmute = null; t.stop(); });
    worker?.terminate();
    if (context && context.state !== 'closed') await context.close();
  }
}
