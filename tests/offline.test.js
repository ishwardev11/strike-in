import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { current, listing } from '../tools/stamp.mjs';

test('the offline list matches the app (if not, run: npm run stamp)', () => {
  assert.equal(current(), listing());
});

test('everything the page and its scripts ask for is on the offline list', () => {
  const root = new URL('../', import.meta.url), files = Object.keys(JSON.parse(current().match(/FILES = (\{[^]*\});/)[1]));
  const read = (path) => readFileSync(new URL(path, root), 'utf8');
  const has = (path, from) => assert.ok(files.includes(path), `${path}, needed by ${from}`);
  for (const [, path] of read('index.html').matchAll(/(?:href|src)="([^"#]+)"/g)) has(path, 'index.html');
  for (const [, path] of read('app.css').matchAll(/url\(([^)]+)\)/g)) has(path, 'app.css');
  for (const { src } of JSON.parse(read('app.webmanifest')).icons) has(src, 'app.webmanifest');
  for (const file of files.filter((f) => f.endsWith('.js'))) {
    for (const [, path] of read(file).matchAll(/(?:from |new URL\()'(\.[^']+)'/g)) has(new URL(path, new URL(file, root)).href.slice(root.href.length), file);
  }
});
