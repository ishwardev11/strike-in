// Runs on the audio thread. Only collects samples and passes them to the worker.
const BLOCK = 1024;

class Capture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.block = new Float32Array(BLOCK);
    this.at = 0;
    this.port.onmessage = (e) => { this.out = e.data; };
  }

  process([input]) {
    const samples = input[0];
    if (!samples || !this.out) return true;
    for (let i = 0; i < samples.length; i++) {
      this.block[this.at++] = samples[i];
      if (this.at === BLOCK) {
        this.out.postMessage(this.block, [this.block.buffer]);
        this.block = new Float32Array(BLOCK);
        this.at = 0;
      }
    }
    return true;
  }
}

registerProcessor('capture', Capture);
