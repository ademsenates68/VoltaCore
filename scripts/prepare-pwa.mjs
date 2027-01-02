import { readdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const files = [];

async function visit(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) await visit(path);
    else if (!path.endsWith('.map') && !path.endsWith('service-worker.js')) files.push(path);
  }
}

await visit(dist);
files.sort();
const urls = files.map(path => `/${relative(dist, path).split(sep).join('/')}`);
if (!urls.includes('/index.html')) throw new Error('Production index.html is missing from dist.');

const workerPath = join(dist, 'service-worker.js');
const worker = await readFile(workerPath, 'utf8');
const digest = createHash('sha256');
for (const path of files) {
  digest.update(relative(dist, path));
  digest.update(await readFile(path));
}
const cacheName = `volta-core-shell-${digest.digest('hex').slice(0, 12)}`;
const generatedWorker = worker
  .replace("const CACHE_NAME = 'volta-core-shell-v1';", `const CACHE_NAME = '${cacheName}';`)
  .replace('const PRECACHE_URLS = [];', `const PRECACHE_URLS = ${JSON.stringify([...new Set(['/', ...urls])])};`);
if (generatedWorker === worker) throw new Error('Service-worker template markers were not found.');
await writeFile(workerPath, generatedWorker);

const manifest = JSON.parse(await readFile(join(dist, 'manifest.webmanifest'), 'utf8'));
if (!Array.isArray(manifest.icons) || manifest.icons.length < 2) throw new Error('PWA manifest must include standard and maskable icons.');
console.log(`Prepared offline shell with ${urls.length} cached assets.`);
