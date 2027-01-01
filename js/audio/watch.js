// Notices a microphone that says it is working but is not. Phones do this after a call,
// or when another app or a privacy switch takes the microphone away.

const TICKS = 5;           // checks in a row with no reading at all: about 2.5 seconds
const NOTHING_DB = -115;   // no real microphone is this quiet: the samples are all zero
const NOTHING_SEC = 3;

export const CHECK_MS = 500;

export class MicrophoneWatch {
  constructor() { this.missed = 0; this.since = null; this.silent = false; }

  /** Takes every reading. Returns 'silent' or 'back' when that changes, otherwise null. */
  reading({ levelDb, time }) {
    this.missed = 0;
    if (levelDb > NOTHING_DB) {
      this.since = null;
      if (!this.silent) return null;
      this.silent = false;
      return 'back';
    }
    this.since ??= time;
    if (this.silent || time - this.since < NOTHING_SEC) return null;
    this.silent = true;
    return 'silent';
  }

  /** Called every CHECK_MS. Counts checks, not time, so a phone waking up is not mistaken for a fault. */
  tick() {
    this.missed++;
    return this.missed === TICKS;
  }
}
