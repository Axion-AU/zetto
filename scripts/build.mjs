// Build the static product into dist/ for GitHub Pages. The app has no
// dependencies and no bundling step, so this is a copy with a guard rail.
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const source = join(root, 'product');
const debug = process.env.ZETTO_DEBUG === '1';
const distName = debug ? 'dist-debug' : 'dist';
const dist = join(root, distName);

const required = ['index.html', 'privacy.html', 'app.js', 'activation.js', 'engine.js', 'curriculum.js', 'styles.css', 'analytics.js', 'session.js', 'progress-storage.js', 'services/speech-recognition.js', 'services/speech-synthesis.js', 'build-flags.js'];
for (const file of required) {
  if (!existsSync(join(source, file))) {
    console.error(`build: missing product/${file}`);
    process.exit(1);
  }
}

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

// The app uses relative asset paths, so the same files work at / and /lesson/.
cpSync(source, dist, { recursive: true });
cpSync(source, join(dist, 'lesson'), { recursive: true });

// Pages under public/ are deployed verbatim and may replace a generated copy
// (for example, the focused three-minute lesson at /lesson/). The product app
// stays at /; the standalone landing pages win at their own paths.
const publicDir = join(root, 'public');
if (existsSync(publicDir)) {
  for (const entry of readdirSync(publicDir, { withFileTypes: true })) {
    cpSync(join(publicDir, entry.name), join(dist, entry.name), {
      recursive: entry.isDirectory(),
      force: true
    });
  }
}

if (debug) {
  for (const target of [dist, join(dist, 'lesson')]) {
    writeFileSync(join(target, 'build-flags.js'), 'export const DEBUG = true;\n');
  }
}

writeFileSync(join(dist, '.nojekyll'), '');
writeFileSync(
  join(dist, 'build.json'),
  JSON.stringify({ product: 'zetto', builtAt: new Date().toISOString(), files: required }, null, 2) + '\n'
);

const listing = readdirSync(dist, { withFileTypes: true })
  .map((entry) => (entry.isDirectory() ? entry.name + '/' : entry.name))
  .sort();
console.log(`build: wrote ${distName}/ (${listing.join(', ')})`);
console.log(`build: open http://localhost:8000/ after serving ${distName}/`);
