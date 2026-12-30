// Scores the pitch engine on real recordings, to see what a change to the engine did.
//   npm run score -- "C:/folder of recordings"          compare with the saved scores
//   npm run score -- "C:/folder of recordings" --save   and save these as the new ones
// Needs ffmpeg. Recordings are only read. Scores stay in .scores.json, which git ignores.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { Tuner } from '../js/engine/tuner.js';
import { median } from '../js/engine/tracker.js';

const RATE = 48000, SECONDS = 60, BLOCK = 1024;

function listen(audio, mode, lowA) {
  const tuner = new Tuner({ sampleRate: RATE, mode, lowA }), readings = [];
  const began = performance.now();
  for (let i = 0; i < audio.length; i += BLOCK) readings.push(...tuner.process(audio.subarray(i, i + BLOCK)));
  return { readings, load: (performance.now() - began) / (audio.length / RATE * 10) };
}

function score({ file, lowA }) {
  const { stdout, status, stderr } = spawnSync('ffmpeg', ['-nostdin', '-v', 'error', '-t', String(SECONDS), '-i', file, '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 2 ** 28 });
  if (status !== 0) throw new Error(`ffmpeg could not read it. ${stderr ?? 'Is ffmpeg installed?'}`);
  const audio = new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + (stdout.length >> 2 << 2)));
  const { readings, load } = listen(audio, 'auto', lowA);
  const sounding = readings.filter((r) => r.status !== 'quiet'), live = sounding.filter((r) => r.live);
  const out = { live: 100 * live.length / (sounding.length || 1), hints: readings.filter((r) => r.practice).length };
  for (const id of new Set(live.map((r) => r.noteId))) out[id] = median(live.filter((r) => r.noteId === id).map((r) => r.cents));
  const drones = listen(audio, 'together', lowA).readings.filter((r) => r.status !== 'quiet');
  const share = (test) => 100 * drones.filter(test).length / (drones.length || 1);
  out['drones: bass'] = share((r) => r.bass);
  out['drones: one tenor'] = share((r) => r.tenors.length === 1);
  out['drones: two tenors'] = share((r) => r.tenors.length === 2);
  return { scores: Object.fromEntries(Object.entries(out).map(([k, v]) => [k, Math.round(v * 10) / 10])), load };
}

async function main() {
  const args = process.argv.slice(2), folder = args.find((a) => !a.startsWith('--')), save = args.includes('--save');
  const lowA = Number(args.find((a) => a.startsWith('--low-a='))?.slice(8) ?? 484.5);
  if (!folder) { console.log('Say where the recordings are: npm run score -- "C:/folder" [--save] [--low-a=484.5]'); process.exitCode = 1; return; }
  const kept = new URL('../.scores.json', import.meta.url);
  const before = existsSync(kept) ? JSON.parse(readFileSync(kept, 'utf8')) : {};
  const files = readdirSync(folder).filter((f) => /\.(m4a|wav)$/i.test(f)), queue = [...files], results = {};
  let load = 0;
  await Promise.all(Array.from({ length: Math.min(6, Math.ceil(availableParallelism() / 2), files.length) }, () => new Promise((done) => {
    const worker = new Worker(fileURLToPath(import.meta.url));
    let name;
    const next = () => { name = queue.shift(); if (name) worker.postMessage({ file: join(folder, name), lowA }); else { worker.terminate(); done(); } };
    worker.on('message', (result) => {
      if (result.error) console.log(`${name}: ${result.error}`); else { results[name] = result.scores; load += result.load; }
      next();
    });
    next();
  })));
  let changed = 0;
  for (const name of files.filter((f) => results[f])) {
    const now = results[name], then = before[name];
    const differ = then ? [...new Set([...Object.keys(then), ...Object.keys(now)])].filter((k) => then[k] !== now[k]) : [];
    if (differ.length) changed++;
    if (!then) console.log(`${name}\n   ${Object.entries(now).map(([k, v]) => `${k} ${v}`).join(', ')}`);
    else if (differ.length) console.log(`${name}\n   ${differ.map((k) => `${k} ${then[k] ?? 'none'} -> ${now[k] ?? 'none'}`).join(', ')}`);
  }
  const count = Object.keys(results).length;
  console.log(`${count} recordings, ${changed} changed. Automatic uses ${(load / count).toFixed(1)}% of a processor core, with several running at once.`);
  if (save) { writeFileSync(kept, JSON.stringify({ ...before, ...results }, null, 1)); console.log('Saved.'); }
}

if (isMainThread) await main();
else parentPort.on('message', (job) => { try { parentPort.postMessage(score(job)); } catch (error) { parentPort.postMessage({ error: error.message }); } });
