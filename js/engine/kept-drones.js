// The last tenor and bass readings, kept in view while the chanter is played.

import { median } from './tracker.js';

const LATEST_SEC = 0.6; // the middle of this much, so the pitch dropping as a drone stops is not what is kept
const GAP_SEC = 0.25;   // a longer break starts afresh

export class KeptDrones {
  constructor() { this.drones = { tenor: null, bass: null }; }

  get empty() { return !this.drones.tenor && !this.drones.bass; }

  /** Takes live readings. `steady` is null until a drone has been held for 1.5 seconds: anything
   *  shorter could be an ornament on the chanter, which can pass for a tenor. */
  add({ noteId, cents, steady, time }) {
    if (steady === null || !Object.hasOwn(this.drones, noteId)) return;
    const was = this.drones[noteId]?.points ?? [];
    const points = was.length && Math.abs(time - was.at(-1)[0]) <= GAP_SEC ? was.filter(([t]) => t > time - LATEST_SEC) : [];
    points.push([time, cents]);
    this.drones[noteId] = { points, cents: median(points.map(([, c]) => c)) };
  }

  /** Cents from its place, or null if it has not been heard. */
  get(id) { return this.drones[id]?.cents ?? null; }

  /** Low A moved, so each drone is this much further from its place. */
  shift(by) {
    for (const drone of Object.values(this.drones)) {
      if (!drone) continue;
      drone.cents += by;
      drone.points = drone.points.map(([t, c]) => [t, c + by]);
    }
  }
}
