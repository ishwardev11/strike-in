// Tells which drone is louder when a tenor and the bass sound together.
//
// The bass is an octave below the tenors, so the two together repeat as slowly as the bass
// does, even when it is faint. The pitch alone therefore always says "bass". Only the bass has
// odd harmonics, so how strong they are beside the even ones, which both share, tells them apart.

import { median } from './tracker.js';

const HARMONICS = 12;
// In mixtures of real drones, equally loud ones measure about -3 dB, and a bass 3 dB quieter
// than the tenor about -5. A real bass up close measures about 0, dipping to -7 for moments.
const TENOR_BELOW_DB = -6;
const STICK_DB = 0.8;    // stops it flickering between two equally loud drones
const MEMORY_SEC = 1;    // single looks jump about while the drones beat

export class LouderDrone {
  constructor(sampleRate, size) {
    this.sampleRate = sampleRate;
    this.hann = Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / size));
    this.reset();
  }

  reset() { this.looks = []; this.tenor = false; }

  /** `bassHz` is the pitch heard. Returns true when it is really a tenor, with a quieter bass. */
  push(x, bassHz, time) {
    this.looks = this.looks.filter(([t]) => t > time - MEMORY_SEC);
    this.looks.push([time, this.#oddOverEven(x, bassHz)]);
    const db = median(this.looks.map(([, v]) => v));
    this.tenor = db < TENOR_BELOW_DB + (this.tenor ? STICK_DB : -STICK_DB);
    return this.tenor;
  }

  /** In dB. Some basses have one very strong second harmonic, so it is also tried without the lowest two. */
  #oddOverEven(x, hz) {
    let odd = 1e-12, even = 1e-12, first = 0, second = 0;
    for (let n = 1; n <= HARMONICS; n++) {
      const power = this.#power(x, hz * n);
      if (n === 1) first = power;
      else if (n === 2) second = power;
      else if (n % 2) odd += power;
      else even += power;
    }
    return 10 * Math.log10(Math.max(odd / even, (odd + first) / (even + second)));
  }

  /** Goertzel: the strength of one pitch. */
  #power(x, hz) {
    const { hann } = this, turn = 2 * Math.cos(2 * Math.PI * hz / this.sampleRate);
    let a = 0, b = 0;
    for (let i = 0; i < x.length; i++) { const v = x[i] * hann[i] + turn * a - b; b = a; a = v; }
    return a * a + b * b - turn * a * b;
  }
}
