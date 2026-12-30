// Lists every file the app needs, with its fingerprint, in sw.js.
// Run `npm run stamp` after changing the app. A test fails if this is forgotten.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = new URL('../', import.meta.url);
const TEXT = /\.(js|css|html|svg|webmanifest)$/;

function appFiles() {
  const inside = (folder) => readdirSync(new URL(folder, root), { withFileTypes: true, recursive: true })
    .filter((f) => f.isFile())
    .map((f) => pathToFileURL(join(f.parentPath, f.name)).href.slice(root.href.length));
  return ['index.html', 'app.css', 'app.webmanifest', 'icon.svg', ...inside('icons/'), ...inside('js/'), ...inside('fonts/').filter((f) => f.endsWith('.woff2'))].sort();
}

export function listing() {
  const files = {};
  for (const path of appFiles()) {
    let body = readFileSync(new URL(path, root));
    if (TEXT.test(path)) body = Buffer.from(body.toString('utf8').replaceAll('\r\n', '\n')); // as it is published
    files[path === 'index.html' ? './' : path] = `sha256-${createHash('sha256').update(body).digest('base64')}`;
  }
  const version = createHash('sha256').update(JSON.stringify(files)).digest('hex').slice(0, 7);
  return `/* files */\nconst VERSION = '${version}';\nconst FILES = ${JSON.stringify(files, null, 2)};\n/* end */`;
}

export const current = () => readFileSync(new URL('sw.js', root), 'utf8').replaceAll('\r\n', '\n').match(/\/\* files \*\/[^]*\/\* end \*\//)[0];

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = new URL('sw.js', root);
  writeFileSync(file, readFileSync(file, 'utf8').replace(current(), () => listing()));
  console.log(listing().match(/VERSION = '(\w+)'/)[1]);
}
