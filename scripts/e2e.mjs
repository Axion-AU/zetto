// A real-browser acceptance run against the built product. It serves dist/,
// drives headless Chrome over the DevTools protocol, records the first-party
// analytics requests the page makes, and asserts the stranger path and the
// event sequence required by the activation slice.
//
//   node scripts/e2e.mjs                 # against a local dist/ build
//   node scripts/e2e.mjs --no-recognition  # manual session with recognition absent
//   node scripts/e2e.mjs --url https://axion-au.github.io/zetto/
//
// Local runs intercept the collector in Chrome without sending traffic to it.
// Speech mode uses the opt-in debug bundle and a scripted recogniser.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
const urlArgIndex = args.indexOf('--url');
const targetUrl = urlArgIndex >= 0 ? args[urlArgIndex + 1] : null;
const speechMode = args.includes('--speech');
const noRecognition = args.includes('--no-recognition');
const dist = join(root, speechMode ? 'dist-debug' : 'dist');
const collector = 'https://analytics.axionventures.com.au';
assert(!speechMode || (!noRecognition && !targetUrl), '--speech requires a local debug build and recognition');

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
  const entry = targetUrl || `${localBase}/`;
  const analyticsQuery = live ? 'utm_content=e2e-acceptance' : 'analytics=verify';
  const base = withQuery(entry, analyticsQuery);
  const lessonUrl = withQuery(new URL('lesson/', entry).href, analyticsQuery);
  const hiraganaUrl = withQuery(new URL('hiragana/', entry).href, analyticsQuery);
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
    if (live) {
      await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
        source: "Object.defineProperty(navigator, 'webdriver', { get: () => false });",
      });
      await cdp.send('Network.setUserAgentOverride', {
        userAgent:
          'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36',
      });
    }

    const events = [];
    let collectorRequests = 0;
    const responses = new Map();
    const unexpectedExternal = new Set();
    if (!live) {
      // Exercise the shipped track queue and network payload in a real browser
      // without contacting the collector or counting test traffic in Umami.
      await cdp.send('Fetch.enable', { patterns: [{ urlPattern: `${collector}/*` }] });
      cdp.on('Fetch.requestPaused', async ({ requestId, request }) => {
        const { pathname } = new URL(request.url);
        const script = pathname === '/script.js';
        const scriptBody = `window.umami = { track(name, data) {
          fetch('${collector}/api/send', {
            method: 'POST',
            body: JSON.stringify({ type: 'event', payload: { name, data } })
          });
        }, identify() {} };`;
        await cdp.send('Fetch.fulfillRequest', {
          requestId,
          responseCode: script || pathname === '/api/send' ? 200 : 404,
          responseHeaders: [
            { name: 'Access-Control-Allow-Origin', value: '*' },
            { name: 'Content-Type', value: script ? 'application/javascript' : 'application/json' },
          ],
          body: Buffer.from(script ? scriptBody : '{}').toString('base64'),
        });
      });
    }

    cdp.on('Network.requestWillBeSent', (params) => {
      const url = new URL(params.request.url);
      const isCollector = url.origin === collector && ['/script.js', '/api/send'].includes(url.pathname);
      if (!live && ['http:', 'https:'].includes(url.protocol) && url.origin !== localBase && !isCollector) {
        unexpectedExternal.add(url.href);
      }
      if (!isCollector) return;
      collectorRequests += 1;
      if (url.pathname !== '/api/send') return;
      try {
        const body = JSON.parse(params.request.postData || '{}');
        if (body?.payload?.name) events.push(body.payload);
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
          window.SpeechRecognition = undefined;
          window.webkitSpeechRecognition = class {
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

    const observed = (name) => events.filter((event) => event.name === name);
    const navStarted = Date.now();
    await cdp.send('Page.navigate', { url: base });
    await waitFor("document.readyState === 'complete'");
    await waitFor("!!document.getElementById('start-btn')");
    assert(await evaluate("document.querySelector('footer a[href=\"./privacy.html\"]') !== null"), 'app privacy link missing');
    if (!live) {
      const hasDebug = await evaluate("typeof window.Zetto !== 'undefined'");
      assert(hasDebug === speechMode, 'debug API did not match the selected build');
    }
    await waitForAnalytics();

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
        // Use the correct choice when the debug API is present. On the
        // production build, follow the correction shown to a learner.
        const choice = await evaluate(`(() => {
          const task = window.Zetto?.currentTask();
          const index = task?.options.findIndex((option) => option.correct) ?? 0;
          return document.querySelectorAll('#option-list button')[index].textContent;
        })()`);
        const select = (text) => evaluate(`Array.from(document.querySelectorAll('#option-list button'))
          .find((button) => button.textContent === ${JSON.stringify(text)}).click()`);
        await select(choice);
        await waitFor("!document.getElementById('feedback-block').hidden || !document.getElementById('remediate-block').hidden");
        if (await visible('remediate-block')) {
          const explanation = await evaluate("document.getElementById('remediate-answer').textContent");
          const answer = /The meaning was “(.+)”\.$/.exec(explanation)?.[1];
          assert(answer, 'comprehension recovery did not explain the correct meaning');
          await click('retry-btn');
          await waitFor("!document.getElementById('comprehend-block').hidden");
          await select(answer);
          await waitFor("!document.getElementById('feedback-block').hidden");
        }
        answered += 1;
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

    if (noRecognition) assert(manualAnswers > 0, 'no speaking exercise was completed manually');

    const visitKey = 'zetto.analytics.visit.v1';
    const dateAgo = (days) => {
      const date = new Date();
      date.setDate(date.getDate() - days);
      return +date;
    };
    const seedYesterday = () => evaluate(
      `localStorage.setItem('${visitKey}', ${JSON.stringify(JSON.stringify({
        firstSeen: dateAgo(2), lastSeen: dateAgo(1), visits: 1,
      }))})`
    );
    const readVisits = () => evaluate(`JSON.parse(localStorage.getItem('${visitKey}')).visits`);
    const navigate = async (url, indicator) => {
      await cdp.send('Page.navigate', { url });
      await waitFor(`document.readyState === 'complete' && Boolean(document.querySelector(${JSON.stringify(indicator)}))`);
      await waitForAnalytics();
    };
    const waitForEvent = async (condition, description) => {
      const deadline = Date.now() + 5000;
      while (!condition() && Date.now() < deadline) await sleep(40);
      assert(condition(), `missing recorded event: ${description}`);
    };

    // Both entry points produce the same daily return event. Navigation
    // through the landing pages on that day shares the counter.
    await seedYesterday();
    await navigate(base, '#start-btn');
    await waitForEvent(() => observed('return_visit').length === 1, 'app return');
    assert(await readVisits() === 2, 'app entry must count one visit');
    await navigate(hiraganaUrl, '[data-cta="lesson"]');
    await waitForEvent(() => observed('hiragana_view').length === 1, 'hiragana view');
    assert(await readVisits() === 3, 'hiragana entry must count one visit');
    await seedYesterday();
    await evaluate(`(() => {
      const cta = document.querySelector('[data-cta="lesson"]');
      cta.href = ${JSON.stringify(lessonUrl)};
      cta.click();
    })()`);
    await waitFor("document.readyState === 'complete' && Boolean(document.getElementById('yes'))");
    await waitForAnalytics();
    await waitForEvent(() => observed('return_visit').length === 2, 'lesson return');
    await waitForEvent(() => observed('cta_click').some(({ data }) =>
      data.page === 'zetto_hiragana' && data.target === 'lesson'), 'hiragana lesson CTA');
    assert(await readVisits() === 2, 'lesson entry must count one visit');
    const [appReturn, lessonReturn] = observed('return_visit').map(({ data }) => data);
    assert(appReturn.days_since_last_visit === 1 && appReturn.visit_number === 2,
      'return event did not report the expected day gap and visit number');
    assert(JSON.stringify(appReturn) === JSON.stringify(lessonReturn), 'return payload differs between entry points');
    await evaluate("document.querySelectorAll('.said').forEach((b) => b.click())");
    await click('start');
    await waitFor("!document.getElementById('stop').disabled");
    await sleep(150);
    await click('stop');
    await waitFor("document.getElementById('answer').classList.contains('on')");
    await click('yes');
    await waitFor("document.getElementById('reply').classList.contains('on')");
    await waitForEvent(() => observed('price_answer').some(({ data }) =>
      data.page === 'zetto_lesson' && data.answer === 'yes' && data.price_aud === 12), 'lesson price answer');
    await waitForEvent(() => observed('lesson_complete').some(({ data }) =>
      data.page === 'zetto_lesson' && data.drill === 'recommendation'), 'standalone lesson completion');
    await navigate(base, '#start-btn');
    assert(await readVisits() === 3, 'same-day app re-entry must count one visit');

    if (!live) {
      const total = collectorRequests;
      await cdp.send('Page.navigate', { url: withQuery(entry, 'analytics=off') });
      await waitFor("document.readyState === 'complete' && window.zettoAnalytics?.excludedReason === 'opted-out-query'");
      await click('start-btn');
      await waitFor("!document.getElementById('meet-block').hidden");
      assert(collectorRequests === total, 'analytics opt-out still made collector requests');
      assert(await readVisits() === 3, 'analytics opt-out changed the visit count');
    }

    const elapsed = practiceAt - navStarted;
    const required = ['lesson_start', 'step_complete', 'lesson_complete', 'return_visit', 'price_answer'];
    const missing = required.filter((name) => !observed(name).length);
    const badResponses = [...responses.entries()].filter(([, status]) => status >= 400);

    assert(Number(produced) >= 6, `expected six produced skills, got ${produced}`);
    assert(elapsed < 30000, `stranger path took ${elapsed}ms, expected under 30000ms`);
    assert(missing.length === 0, `missing events: ${missing.join(', ')}`);
    const appSteps = observed('step_complete').filter(({ data }) => data.page !== 'zetto_lesson');
    assert(appSteps.length >= answered, 'app did not emit a step event for each answered skill');
    for (const { data } of appSteps) {
      assert(typeof data.lesson === 'string' && typeof data.frame === 'string' &&
        ['comprehend', 'produce', 'generalise', 'transfer'].includes(data.kind) &&
        ['success', 'fixed', 'hold', 'miss'].includes(data.outcome) &&
        typeof data.ms_bucket === 'string', 'app step event is missing its curriculum or timing fields');
      assert(Object.keys(data).every((key) =>
        ['lesson', 'frame', 'kind', 'outcome', 'ms_bucket', 'verification', 'utm_content'].includes(key)),
      'app step event contains unexpected data');
    }
    assert(observed('return_visit').length === 2, 'a same-day visit emitted a duplicate return');
    assert(unexpectedExternal.size === 0, `unexpected external requests: ${[...unexpectedExternal].join(', ')}`);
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
    console.log(`e2e: events = ${events.map(({ name }) => name).join(', ')}`);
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
