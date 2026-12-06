// Zero-dependency lint gate. It checks things a static bundle can get wrong:
// syntax, broken relative imports, debug leftovers, inline handlers and DOM ids
// that no markup provides. `npm run typecheck` covers the JSDoc types.
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const product = join(root, 'product');
const problems = [];

function jsFiles(directory) {
  return readdirSync(directory, { recursive: true })
    .map((entry) => join(directory, String(entry)))
    .filter((path) => path.endsWith('.js'));
}

const files = jsFiles(product);
for (const file of files) {
  const source = readFileSync(file, 'utf8');
  const label = relative(root, file);

  const checked = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (checked.status !== 0) problems.push(`${label}: syntax error: ${checked.stderr.trim()}`);

  for (const match of source.matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)) {
    const target = resolve(dirname(file), match[1]);
    try {
      readFileSync(target);
    } catch {
      problems.push(`${label}: unresolved import ${match[1]}`);
    }
  }

  if (/\bdebugger\b/.test(source)) problems.push(`${label}: debugger statement`);
  if (/\bconsole\.(log|debug)\s*\(/.test(source)) problems.push(`${label}: console output left in product code`);
  if (/\beval\s*\(/.test(source)) problems.push(`${label}: eval call`);
}

const html = readFileSync(join(product, 'index.html'), 'utf8');
if (/\son[a-z]+\s*=/i.test(html)) problems.push('product/index.html: inline event handler');

const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]));
const used = new Set();
for (const file of files) {
  const source = readFileSync(file, 'utf8');
  for (const match of source.matchAll(/\$\('([^']+)'\)/g)) used.add(match[1]);
  for (const match of source.matchAll(/getElementById\('([^']+)'\)/g)) used.add(match[1]);
}
for (const id of used) {
  if (!ids.has(id)) problems.push(`product: DOM id '${id}' has no element in index.html`);
}

if (problems.length) {
  console.error(`lint: FAIL (${problems.length})`);
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log(`lint: PASS (${files.length} JS files, ${used.size} DOM ids)`);
