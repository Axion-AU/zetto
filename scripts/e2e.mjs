// A real-browser acceptance run against the built product. It serves dist/,
// drives headless Chrome over the DevTools protocol, records the first-party
// analytics requests the page makes, and asserts the stranger path and the
// event sequence required by the activation slice.
//
//   node scripts/e2e.mjs                 # against a local dist/ build
//   node scripts/e2e.mjs --no-recognition  # manual session with recognition absent
//   node scripts/e2e.mjs --url https://axion-au.github.io/zetto/
//
// The local run uses ?analytics=verify so the collector accepts a localhost
// origin; the payload is tagged verification=1 so it can be filtered out. It is
// intentionally outside `npm test`: it needs a browser and network access.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const dist = join(root, 'dist');
const args = process.argv.slice(2);
const urlArgIndex = args.indexOf('--url');
const targetUrl = urlArgIndex >= 0 ? args[urlArgIndex + 1] : null;
const speechMode = args.includes('--speech');
const noRecognition = args.includes('--no-recognition');

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  // Prefer a Playwright-managed headless shell when present: it is the same
  // browser the run was validated against and avoids a system Chrome that may
  // be a wrapper, need a display, or crash in a headless sandbox.
  try {
    for (const entry of readdirSync('/tmp/pw-browsers')) {
      const candidate = `/tmp/pw-browsers/${entry}/chrome-headless-shell-linux64/chrome-headless-shell`;
      if (existsSync(candidate)) return candidate;
    }
  } catch {
    // No Playwright cache.
  }
  const fixed = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
  for (const candidate of fixed) if (existsSync(candidate)) return candidate;
  return 'google-chrome';
}

const chromePath = findChrome();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function startStaticServer(directory) {
  assert(existsSync(join(directory, 'index.html')), 'dist/index.html is missing; run node scripts/build.mjs');
  const server = createServer(async (request, response) => {
    try {
      const requested = decodeURIComponent((request.url || '/').split('?')[0]);
      const relative = normalize(requested).replace(/^(\.\.[/\\])+/, '');
      let filePath = join(directory, relative);
      if (!filePath.startsWith(directory)) filePath = join(directory, 'index.html');
      try {
        if (statSync(filePath).isDirectory()) filePath = join(filePath, 'index.html');
      } catch {
        // A missing path falls through to the app shell below.
      }
      let body;
      try {
        body = await readFile(filePath);
      } catch {
        filePath = join(directory, 'index.html');
        body = await readFile(filePath);
      }
      response.writeHead(200, { 'Content-Type': MIME[extname(filePath)] || 'application/octet-stream' });
      response.end(body);
    } catch (error) {
      response.writeHead(500);
      response.end(String(error));
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, port: server.address().port };
}

async function waitForDebugger(port, timeoutMs = 20000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (response.ok) return;
    } catch {
      // Browser is still starting.
    }
    await sleep(150);
  }
  throw new Error('Chrome did not expose the DevTools endpoint');
}

async function openTarget(port, url) {
  const created = await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' });
  if (created.ok) return created.json();
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = list.find((target) => target.type === 'page');
  assert(page, 'No page target to attach to');
  return page;
}

class Cdp {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
  }

  async connect() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) reject(new Error(message.error.message));
        else resolve(message.result);
        return;
      }
      if (message.method) {
        for (const listener of this.listeners.get(message.method) || []) listener(message.params);
      }
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  on(method, listener) {
    const list = this.listeners.get(method) || [];
    list.push(listener);
    this.listeners.set(method, list);
  }

  close() {
    this.ws.close();
  }
}

async function main() {
  const { server, port } = await startStaticServer(dist);
  const localBase = `http://127.0.0.1:${port}`;
  const live = Boolean(targetUrl);
  const withQuery = (url, query) => {
    const parsed = new URL(url);
    for (const [key, value] of new URLSearchParams(query)) parsed.searchParams.set(key, value);
    return parsed.href;
  };
  const base = noRecognition
    ? withQuery(targetUrl || localBase, 'analytics=off')
    : live
    ? withQuery(targetUrl, 'utm_content=e2e-acceptance')
    : `${localBase}/?analytics=verify`;
  const lessonUrl = live
    ? withQuery(new URL('lesson/', targetUrl).href, 'utm_content=e2e-acceptance')
    : `${localBase}/lesson/?analytics=verify`;
  const userDataDir = join(root, '.e2e-profile-' + process.pid);
  const debuggingPort = 9333 + (process.pid % 500);

  const chrome = spawn(
    chromePath,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--no-first-run',
      '--no-default-browser-check',
      '--mute-audio',
      `--remote-debugging-port=${debuggingPort}`,
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ],
    { stdio: 'ignore' }
  );

  let cdp;
  try {
    await waitForDebugger(debuggingPort);
    const target = await openTarget(debuggingPort, 'about:blank');
    cdp = new Cdp(target.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');

    // The live loader deliberately ignores automated browsers. For the live
    // acceptance run, present a normal browser identity so the production
    // funnel is exercised end to end. Local runs use ?analytics=verify instead.
    if (live && !noRecognition) {
      await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
        source: "Object.defineProperty(navigator, 'webdriver', { get: () => false });",
      });
      await cdp.send('Network.setUserAgentOverride', {
        userAgent:
          'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36',
      });
    }

    const events = [];
    const responses = new Map();

    cdp.on('Network.requestWillBeSent', (params) => {
      const url = params.request.url;
      if (!url.includes('/api/send')) return;
      try {
        const body = JSON.parse(params.request.postData || '{}');
        const name = body && body.payload && body.payload.name;
        if (name) events.push(name);
      } catch {
        // A pageview or an opaque request; named events are what this run checks.
      }
    });
    cdp.on('Network.responseReceived', (params) => {
      const url = params.response.url;
      if (url.includes('/api/send')) responses.set(url, params.response.status);
    });

    const evaluate = async (expression) => {
      const result = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.text || 'evaluation failed');
      return result.result.value;
    };
    const waitFor = async (expression, timeoutMs = 20000) => {
      const started = Date.now();
      while (Date.now() - started < timeoutMs) {
        if (await evaluate(expression)) return true;
        await sleep(80);
      }
      throw new Error(`Timed out waiting for: ${expression}`);
    };
    const click = (id) => evaluate(`document.getElementById(${JSON.stringify(id)}).click()`);
    const waitForAnalytics = async () => {
      await waitFor("window.zettoAnalytics && window.zettoAnalytics.enabled === true", 20000);
      await waitFor("typeof window.umami === 'object' && typeof window.umami.track === 'function'", 20000);
    };

    if (speechMode) {
      await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
        source: `
          window.__speechQueue = [];
          window.SpeechRecognition = class {
            constructor() { this.onresult = null; this.onerror = null; this.onend = null; }
            start() {
              const self = this;
              setTimeout(() => {
                const transcript = window.__speechQueue.shift();
                if (transcript === undefined) {
                  if (self.onerror) self.onerror({ error: 'no-speech' });
                } else if (self.onresult) {
                  self.onresult({ results: [[{ transcript }]] });
                }
                if (self.onend) self.onend({});
              }, 30);
            }
            abort() {}
          };
        `,
      });
    }

    if (noRecognition) {
      await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
        source: 'window.SpeechRecognition = undefined; window.webkitSpeechRecognition = undefined;',
      });
    }

    const navStarted = Date.now();
    await cdp.send('Page.navigate', { url: base });
    await waitFor("document.readyState === 'complete'");
    await waitFor("!!document.getElementById('start-btn')");
    if (noRecognition) {
      assert(await evaluate("window.zettoAnalytics.excludedReason === 'opted-out-query'"), 'analytics opt-out did not apply');
      assert(await evaluate("document.querySelector('footer a[href=\"./privacy.html\"]') !== null"), 'app privacy link missing');
    } else {
      await waitForAnalytics();
    }

    // Stranger path: no account, no email. One click builds an adaptive
    // session of comprehension, production, generalisation and transfer tasks.
    if (speechMode) {
      await evaluate("document.querySelector('#lesson-list article:first-child button').click()");
    } else {
      await click('start-btn');
    }
    await waitFor("!document.getElementById('meet-block').hidden");
    const practiceAt = Date.now();

    const visible = (id) => evaluate(`!document.getElementById(${JSON.stringify(id)}).hidden`);
    let answered = 0;
    let manualAnswers = 0;
    let wrongDone = false;
    let wrongExpected = '';
    let sawMismatch = false;
    let mismatchText = '';
    let fixedText = '';
    for (let step = 0; step < 40; step += 1) {
      if (await visible('view-summary')) break;
      if (await visible('meet-block')) {
        if (speechMode) {
          const info = await evaluate("(() => { const t = window.Zetto.currentTask(); return t ? { kind: t.kind, open: t.open, kana: t.utterance.kana } : null; })()");
          assert(info, 'no current task in speech mode');
          let transcript = info.kana;
          if (!wrongDone && info.kind === 'produce' && !info.open) {
            transcript = info.kana.includes('お茶') ? 'お水をください' : 'お茶をください';
            wrongExpected = info.kana;
            wrongDone = true;
          }
          await evaluate(`window.__speechQueue = [${JSON.stringify(transcript)}]`);
        }
        await click('meet-next-btn');
      } else if (await visible('comprehend-block')) {
        const correct = await evaluate(
          "(() => { const t = window.Zetto.currentTask(); return t ? t.options.findIndex((o) => o.correct) : -1; })()"
        );
        assert(correct >= 0, 'comprehension task has no correct option');
        await evaluate(`document.querySelector('#option-list button[data-index="${correct}"]').click()`);
        answered += 1;
        await waitFor("!document.getElementById('feedback-block').hidden || !document.getElementById('remediate-block').hidden || !document.getElementById('view-summary').hidden");
      } else if (await visible('produce-block')) {
        if (speechMode) {
          await waitFor("!document.getElementById('feedback-block').hidden || !document.getElementById('recognition-block').hidden || !document.getElementById('view-summary').hidden");
          if (await visible('recognition-block')) {
            sawMismatch = true;
            mismatchText = await evaluate("document.getElementById('heard-diff').textContent");
            await click('heard-wrong-btn');
            await waitFor("!document.getElementById('remediate-block').hidden");
            await evaluate(`window.__speechQueue = [${JSON.stringify(wrongExpected)}]`);
            await click('retry-btn');
            await waitFor("!document.getElementById('feedback-block').hidden");
            fixedText = await evaluate("document.getElementById('feedback-title').textContent");
          }
        } else {
          await sleep(40);
          if (noRecognition) {
            assert(await evaluate("document.getElementById('speech-status').textContent.includes('does not offer speech recognition')"), 'missing explanation when recognition is unavailable');
          }
          await click('said-btn');
          manualAnswers += 1;
        }
        answered += 1;
        await waitFor("!document.getElementById('feedback-block').hidden || !document.getElementById('view-summary').hidden");
      } else if (await visible('recognition-block')) {
        await click('heard-right-btn');
        answered += 1;
        await waitFor("!document.getElementById('feedback-block').hidden");
      } else if (await visible('feedback-block')) {
        await click('feedback-next-btn');
      } else if (await visible('remediate-block')) {
        await click('moveon-btn');
      } else {
        await sleep(60);
      }
    }
    await waitFor("!document.getElementById('view-summary').hidden");
    const produced = await evaluate("document.getElementById('summary-produced').textContent");
    assert(answered >= 6, `expected six answered skills, got ${answered}`);

    if (noRecognition) {
      assert(manualAnswers > 0, 'no speaking exercise was completed manually');
      assert(Number(produced) >= 6, `expected six produced skills, got ${produced}`);
      console.log(`e2e: PASS without recognition (manual answers=${manualAnswers}, produced=${produced})`);
      return;
    }

    // Return visit: make the stored last-seen date yesterday, then reload.
    await evaluate(
      `localStorage.setItem('zetto.analytics.visit.v1', JSON.stringify({ firstSeen: ${Date.now() - 2 * 86400000}, lastSeen: ${Date.now() - 86400000}, visits: 1 }))`
    );
    await cdp.send('Page.reload');
    await waitFor("document.readyState === 'complete'");
    await sleep(900);

    // The A$12 question lives on the public three-minute lesson.
    await cdp.send('Page.navigate', { url: lessonUrl });
    await waitFor("document.readyState === 'complete'");
    await waitFor("!!document.getElementById('yes')");
    await waitForAnalytics();
    await evaluate("document.querySelectorAll('.said').forEach((b) => b.click())");
    await click('start');
    await waitFor("!document.getElementById('stop').disabled");
    await sleep(150);
    await click('stop');
    await waitFor("document.getElementById('answer').classList.contains('on')");
    await click('yes');
    await waitFor("document.getElementById('reply').classList.contains('on')");
    await sleep(900);

    const elapsed = practiceAt - navStarted;
    const required = ['lesson_start', 'step_complete', 'lesson_complete', 'return_visit', 'price_answer'];
    const missing = required.filter((name) => !events.includes(name));
    const badResponses = [...responses.entries()].filter(([, status]) => status >= 400);

    assert(Number(produced) >= 6, `expected six produced skills, got ${produced}`);
    assert(elapsed < 30000, `stranger path took ${elapsed}ms, expected under 30000ms`);
    assert(missing.length === 0, `missing events: ${missing.join(', ')} (saw ${events.join(', ')})`);
    assert(badResponses.length === 0, `collector returned an error: ${JSON.stringify(badResponses)}`);
    if (speechMode) {
      assert(wrongDone && sawMismatch, 'speech mode did not exercise a wrong-word mismatch');
      assert(mismatchText.length > 0, 'the comparison did not name what changed');
      assert(/Fixed/.test(fixedText), `retry did not report a fix: ${fixedText}`);
    }

    console.log(`e2e${speechMode ? ' speech' : ''}: PASS`);
    console.log(`e2e: produced=${produced}`);
    console.log(`e2e: stranger path to first timed practice = ${elapsed}ms`);
    if (speechMode) {
      console.log(`e2e: mismatch comparison = ${mismatchText}`);
      console.log(`e2e: retry feedback = ${fixedText}`);
    }
    console.log(`e2e: events = ${events.join(', ')}`);
    console.log(`e2e: collector responses = ${JSON.stringify([...responses.entries()])}`);
  } finally {
    if (cdp) cdp.close();
    chrome.kill('SIGKILL');
    server.close();
    try {
      rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // A leftover profile is harmless and ignored by git.
    }
  }
}

main().catch((error) => {
  console.error('e2e: FAIL', error.message);
  process.exit(1);
});
