// Modes, scale ratios and note matching. No browser code in this folder.
//
// Pipers read every note against low A, so low A is always written the way it
// sounds on the pipe chanter, from 440 to 500. `refDivisor` is how many times lower
// the mode really sounds: the practice chanter and tenor are one octave down.

export const MODES = {
  // `voiceHz` turns down everything lower before the pitch is found. The chanter is rich
  // in high harmonics and the drones are not, so it is heard with all three drones going.
  pipe:     { label: 'Pipe chanter',     voiceHz: 1000, windowSec: 0.043, hopSec: 0.02, refDivisor: 1, lowA: { min: 440, max: 500, default: 480 } },
  practice: { label: 'Practice chanter', alone: true, windowSec: 0.064, hopSec: 0.02, refDivisor: 2, lowA: { min: 440, max: 500, default: 480 } },
  // Drone targets come from the pipe chanter's low A.
  tenor:    { label: 'Tenor drone',      windowSec: 0.085, hopSec: 0.02, refDivisor: 2, drone: true },
  bass:     { label: 'Bass drone',       windowSec: 0.170, hopSec: 0.04, refDivisor: 4, drone: true },
};

// The first ratio in each list is the default. Low G is 7/8 because every good piper
// measured played it there, about 27 cents below 8/9. A third number moves the note by that
// many cents: nearly all of them play high A flat of a true octave, by 12 cents or so.
export const SCALE = [
  { id: 'lowG',  name: 'Low G',  ratios: [[7, 8], [8, 9]] },
  { id: 'lowA',  name: 'Low A',  ratios: [[1, 1]] },
  { id: 'b',     name: 'B',      ratios: [[9, 8]] },
  { id: 'c',     name: 'C',      ratios: [[5, 4]] },
  { id: 'd',     name: 'D',      ratios: [[4, 3], [27, 20]] },
  { id: 'e',     name: 'E',      ratios: [[3, 2]] },
  { id: 'f',     name: 'F',      ratios: [[5, 3]] },
  { id: 'highG', name: 'High G', ratios: [[7, 4], [16, 9], [9, 5]] },
  { id: 'highA', name: 'High A', ratios: [[2, 1, -12], [2, 1]] },
];

const CHANTER_MARGIN_CENTS = 100;
const DRONE_MARGIN_CENTS = 400; // a drone slide can start a long way out
const PIN_MARGIN_CENTS = 150;

export const centsBetween = (hz, target) => 1200 * Math.log2(hz / target);
const shift = (hz, cents) => hz * 2 ** (cents / 1200);
/** How many times low A's pitch one of a note's `ratios` is. */
export const timesLowA = ([n, d, cents = 0]) => shift(n / d, cents);

/**
 * True frequencies to aim for. `lowA` is the reference as the player sees it
 * (for drones, the pipe chanter's). `ratioChoice` maps note id to an index
 * into its ratios; `offsets` maps note id to cents.
 */
export function buildTargets(modeId, lowA, { ratioChoice = {}, offsets = {} } = {}) {
  const mode = MODES[modeId];
  if (!mode) throw new Error(`Unknown mode: ${modeId}`);
  if (mode.drone) return [{ id: modeId, name: mode.label, hz: lowA / mode.refDivisor }];
  return SCALE.map(({ id, name, ratios }) => {
    const times = timesLowA(ratios[ratioChoice[id] ?? 0] ?? ratios[0]);
    return { id, name, hz: shift(lowA / mode.refDivisor * times, offsets[id] ?? 0) };
  });
}

/** Frequencies outside this range do not belong to the selected mode. */
export function acceptedRange(modeId, targets) {
  const margin = MODES[modeId].drone ? DRONE_MARGIN_CENTS : CHANTER_MARGIN_CENTS;
  const hz = targets.map((t) => t.hz);
  const f = targets.find((t) => t.id === 'f');
  // Drones behind F can make it look an octave lower, which is just within reach of low G.
  return { min: shift(Math.min(...hz), -margin), max: shift(Math.max(...hz), margin), lowF: f ? f.hz / 2 : null };
}

/** What a note reads against low A: exactly low A when it is in tune. */
export const asLowA = (cents, lowA) => shift(lowA, cents);

/** Staying on one note: everything too far from it is ignored. */
export const pinnedRange = (target) => ({ min: shift(target.hz, -PIN_MARGIN_CENTS), max: shift(target.hz, PIN_MARGIN_CENTS) });

export function nearestNote(hz, targets) {
  let best = null;
  for (const target of targets) {
    const cents = centsBetween(hz, target.hz);
    if (!best || Math.abs(cents) < Math.abs(best.cents)) best = { target, cents };
  }
  return best;
}

/** "High A" as "HA", for tight places. */
export const shortName = (name) => name.replace('Low ', 'L').replace('High ', 'H');
