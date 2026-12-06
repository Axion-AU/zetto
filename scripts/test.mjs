import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { curriculum, lessons } from '../product/curriculum.js';
import {
  ACTIVATION,
  dayNumber,
  priceRecord,
  responseBucket,
  visitUpdate,
} from '../product/activation.js';
import { KANA_ROMAJI, PHRASE_REFERENCE } from './content-reference.mjs';
import { analyticsFromWindow } from '../product/services/analytics.js';
import { browserRecognitionProvider, typedRecognitionProvider } from '../product/services/speech-recognition.js';
import { silentSynthesisProvider } from '../product/services/speech-synthesis.js';
import { createStorage } from '../product/services/storage.js';
import { createSessionMachine, PHASES } from '../product/domain/session.js';
import { localCoachAdapter } from '../product/adapters/adaptive-coach.js';
import {
  BOX_DAYS,
  DAY_MS,
  MAX_BOX,
  NEW_PER_SESSION,
  SESSION_CAP,
  STORAGE_KEY,
  applyHold,
  applyMiss,
  applyPractice,
  applySuccess,
  buildQueue,
  checkTranscript,
  dateKey,
  describeTime,
  dueCount,
  dueIds,
  finishSession,
  formatMs,
  lessonProgress,
  MAX_SESSIONS,
  median,
  migrateState,
  newIds,
  newState,
  pushResult,
  returnReason,
  speakableCount,
  startSession,
  touchStreak,
  validateState,
} from '../product/engine.js';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const product = join(root, 'product');
const local = (year, month, day, hour = 10) => new Date(year, month - 1, day, hour, 0, 0, 0).getTime();
const BASE = local(2026, 1, 15);

test('curriculum is thirty unique phrases, ten per lesson, with usable chunks', () => {
  assert.equal(lessons.length, 3);
  assert.equal(curriculum.phrases.length, 30);
  const ids = new Set();
  for (const lesson of lessons) {
    assert.equal(lesson.phrases.length, 10, `${lesson.id} should have ten phrases`);
    for (const phrase of lesson.phrases) {
      assert.ok(!ids.has(phrase.id), `duplicate id ${phrase.id}`);
      ids.add(phrase.id);
      assert.ok(phrase.kana && phrase.romaji && phrase.en, `${phrase.id} has all three faces`);
      assert.ok(Array.isArray(phrase.chunks) && phrase.chunks.length > 0, `${phrase.id} has chunks`);
      const joined = phrase.chunks.join('').replace(/[。、！？!?.,\s]/g, '');
      const kana = phrase.kana.replace(/[。、！？!?.,\s]/g, '');
      assert.equal(joined, kana, `${phrase.id} chunks rebuild the phrase`);
      assert.ok(phrase.tip && phrase.tip.length > 10, `${phrase.id} has a real tip`);
    }
  }
});

test('a fresh state has nothing recorded', () => {
  const state = newState(BASE);
  assert.equal(state.version, 1);
  assert.deepEqual(state.phrases, {});
  assert.equal(speakableCount(state), 0);
  assert.equal(dueCount(state, BASE), 0);
  assert.equal(state.streak.count, 0);
});

test('a first session queues six new phrases, not eight', () => {
  const state = newState(BASE);
  const queue = buildQueue(state, curriculum, BASE);
  assert.equal(queue.length, NEW_PER_SESSION);
  assert.equal(new Set(queue).size, NEW_PER_SESSION);
  assert.ok(queue.every((id) => !state.phrases[id]));
});

test('a fast correct answer promotes one box and schedules by that box', () => {
  const state = newState(BASE);
  const rec = applySuccess(state, 'ask-1', 1800, BASE);
  assert.equal(rec.box, 1);
  assert.equal(rec.correct, 1);
  assert.equal(rec.bestMs, 1800);
  assert.equal(rec.due, BASE + BOX_DAYS[1] * DAY_MS);
  assert.equal(speakableCount(state), 1);
});

test('a slow correct answer holds the box but moves the due date', () => {
  const state = newState(BASE);
  applySuccess(state, 'ask-1', 1500, BASE);
  const rec = state.phrases['ask-1'];
  rec.box = 3;
  const before = { box: rec.box, due: rec.due };
  applySuccess(state, 'ask-1', 9000, BASE + DAY_MS);
  assert.equal(rec.box, before.box, 'slow answer must not promote');
  assert.equal(rec.due, BASE + DAY_MS + BOX_DAYS[3] * DAY_MS);
  assert.equal(rec.correct, 2, 'slow but correct still counts as produced');
  assert.equal(rec.bestMs, 1500, 'best time is preserved');
});

test('success caps at the final box', () => {
  const state = newState(BASE);
  let now = BASE;
  for (let index = 0; index < 12; index += 1) {
    applySuccess(state, 'ask-1', 1000, now);
    now += DAY_MS;
  }
  assert.equal(state.phrases['ask-1'].box, MAX_BOX);
  assert.equal(state.phrases['ask-1'].due, now - DAY_MS + BOX_DAYS[MAX_BOX] * DAY_MS);
});

test('a miss resets the phrase and returns it tomorrow', () => {
  const state = newState(BASE);
  applySuccess(state, 'ask-1', 1200, BASE);
  const rec = state.phrases['ask-1'];
  rec.box = 4;
  applyMiss(state, 'ask-1', 4000, BASE + DAY_MS);
  assert.equal(rec.box, 0);
  assert.equal(rec.due, BASE + 2 * DAY_MS);
  assert.equal(rec.correct, 1, 'a miss does not add a correct production');
  assert.equal(rec.bestMs, 1200, 'the honest best time stays');
});

test('the misheard escape is a true hold', () => {
  const state = newState(BASE);
  applySuccess(state, 'ask-1', 1200, BASE);
  const rec = state.phrases['ask-1'];
  rec.box = 3;
  const before = { box: rec.box, due: rec.due, correct: rec.correct };
  applyHold(state, 'ask-1', 11000, BASE + DAY_MS);
  assert.equal(rec.box, before.box);
  assert.equal(rec.due, before.due);
  assert.equal(rec.correct, before.correct);
  assert.equal(rec.lastMs, 11000);
});

test('a retry after a miss records practice without undoing the miss schedule', () => {
  const state = newState(BASE);
  applyMiss(state, 'ask-1', 5000, BASE);
  const rec = state.phrases['ask-1'];
  const due = rec.due;
  applyPractice(state, 'ask-1', 2100, BASE + 500);
  assert.equal(rec.box, 0);
  assert.equal(rec.due, due);
  assert.equal(rec.correct, 1);
  assert.equal(rec.bestMs, 2100);
});

test('due reviews come first, then new phrases, then the weakest fill', () => {
  const state = newState(BASE);
  state.phrases['ask-1'] = { box: 2, due: BASE - DAY_MS, seen: 3, correct: 3, bestMs: 1200, lastMs: 1200, lastSeen: BASE - DAY_MS };
  state.phrases['intro-1'] = { box: 1, due: BASE - 2 * DAY_MS, seen: 1, correct: 1, bestMs: 1000, lastMs: 1000, lastSeen: BASE - 2 * DAY_MS };
  const queue = buildQueue(state, curriculum, BASE);
  assert.equal(queue[0], 'intro-1', 'oldest due first');
  assert.equal(queue[1], 'ask-1');
  assert.ok(queue.length <= SESSION_CAP);
  const newInQueue = queue.filter((id) => !state.phrases[id]).length;
  assert.ok(newInQueue <= NEW_PER_SESSION, 'new phrases are capped at six');
  assert.equal(queue.length, SESSION_CAP, 'weakest phrases fill the session');
  assert.ok(!queue.includes('ask-1') || queue.indexOf('ask-1') < NEW_PER_SESSION, 'due before new');
});

test('a session with eight due reviews is full and adds no new phrase', () => {
  const state = newState(BASE);
  for (const phrase of curriculum.phrases.slice(0, 8)) {
    state.phrases[phrase.id] = { box: 2, due: BASE - DAY_MS, seen: 3, correct: 3, bestMs: 900, lastMs: 900, lastSeen: BASE - DAY_MS };
  }
  const queue = buildQueue(state, curriculum, BASE);
  assert.equal(queue.length, SESSION_CAP);
  assert.ok(queue.every((id) => state.phrases[id]));
});

test('the due list is ordered by due time', () => {
  const state = newState(BASE);
  state.phrases['ask-2'] = { box: 1, due: BASE - 1000, seen: 1, correct: 1, bestMs: 1, lastMs: 1, lastSeen: 1 };
  state.phrases['ask-1'] = { box: 1, due: BASE - 5000, seen: 1, correct: 1, bestMs: 1, lastMs: 1, lastSeen: 1 };
  assert.deepEqual(dueIds(state, curriculum, BASE), ['ask-1', 'ask-2']);
});

test('streak counts consecutive completed days once', () => {
  const state = newState(BASE);
  touchStreak(state, BASE);
  assert.equal(state.streak.count, 1);
  touchStreak(state, BASE + 3 * 60 * 60 * 1000);
  assert.equal(state.streak.count, 1, 'same day does not double count');
  touchStreak(state, BASE + DAY_MS);
  assert.equal(state.streak.count, 2);
  touchStreak(state, BASE + 2 * DAY_MS);
  assert.equal(state.streak.count, 3);
  touchStreak(state, BASE + 5 * DAY_MS);
  assert.equal(state.streak.count, 1, 'a gap resets the streak');
  assert.equal(state.streak.last, dateKey(BASE + 5 * DAY_MS));
});

test('finishing a session records it, clears the active card, and updates the streak', () => {
  const state = newState(BASE);
  startSession(state, curriculum, BASE);
  assert.equal(state.active.ids.length, 6);
  applySuccess(state, state.active.ids[0], 1400, BASE);
  state.active.lastResult = { id: state.active.ids[0], outcome: 'success', ms: 1400, at: BASE };
  pushResult(state, state.active.lastResult);
  const session = finishSession(state, BASE + 60_000, { completed: true });
  assert.equal(session.produced, 1);
  assert.equal(session.medianMs, 1400);
  assert.equal(state.active, null);
  assert.equal(state.sessions.length, 1);
  assert.equal(state.streak.count, 1);
});

test('ending early records the session but does not claim the streak', () => {
  const state = newState(BASE);
  startSession(state, curriculum, BASE);
  const session = finishSession(state, BASE + 60_000, { completed: false });
  assert.equal(session.produced, 0);
  assert.equal(state.sessions.length, 1);
  assert.equal(state.streak.count, 0);
});

test('lesson progress counts produced phrases, not just exposure', () => {
  const state = newState(BASE);
  applySuccess(state, 'ask-1', 1500, BASE);
  applyMiss(state, 'ask-2', 4000, BASE);
  const progress = lessonProgress(state, lessons[0]);
  assert.equal(progress.said, 1, 'a miss is not yet something you can say');
  assert.equal(progress.total, 10);
  assert.ok(progress.ratio > 0 && progress.ratio < 1);
});

test('return reason is concrete at every stage', () => {
  const state = newState(BASE);
  assert.match(returnReason(state, curriculum, BASE), /new phrase/i);
  applyMiss(state, 'ask-1', 2000, BASE);
  assert.match(returnReason(state, curriculum, BASE + DAY_MS), /due now/i);
});

test('median and formatting behave', () => {
  assert.equal(median([]), null);
  assert.equal(median([500, 2000, 1500]), 1500);
  assert.equal(median([4000, 1000]), 2500);
  assert.equal(formatMs(1234), '1.2s');
  assert.match(describeTime(1000), /Automatic/);
  assert.match(describeTime(5000), /not yet automatic/);
  assert.match(describeTime(9000), /assembled/);
});

test('a wrong content word is a mismatch and names the chunk that changed', () => {
  const phrase = curriculum.phrases.find((item) => item.id === 'ask-5');
  const result = checkTranscript('お茶をください', phrase);
  assert.equal(result.status, 'mismatch');
  assert.ok(result.missing.includes('お水を'), 'water was the word that changed');
  assert.ok(!result.missing.includes('ください'), 'the shared tail is not the error');
});

test('a correct phrase is accepted across scripts, romaji and a dropped particle', () => {
  const phrase = curriculum.phrases.find((item) => item.id === 'ask-5');
  for (const heard of ['お水をください', 'おみずをください', 'お水ください', 'お水をください。', 'omizu o kudasai']) {
    assert.equal(checkTranscript(heard, phrase).status, 'match', `${heard} should match`);
  }
});

test('a neighbouring phrase and an unrelated phrase are both mismatches', () => {
  const water = curriculum.phrases.find((item) => item.id === 'ask-5');
  const thisOne = curriculum.phrases.find((item) => item.id === 'ask-2');
  const neighbour = checkTranscript('それをください', thisOne);
  assert.equal(neighbour.status, 'mismatch');
  assert.ok(neighbour.missing.includes('これを'));
  assert.equal(checkTranscript('駅はどこですか', water).status, 'mismatch');
});

test('no transcript is unavailable, never a match or a miss', () => {
  const phrase = curriculum.phrases.find((item) => item.id === 'ask-5');
  assert.equal(checkTranscript('', phrase).status, 'unavailable');
  assert.equal(checkTranscript(null, phrase).status, 'unavailable');
});

test('the manual voice-check button is gone and the comparison surface exists', () => {
  const html = readFileSync(join(product, 'index.html'), 'utf8');
  const app = readFileSync(join(product, 'app.js'), 'utf8');
  assert.doesNotMatch(html, /id="mic-btn"/);
  assert.doesNotMatch(app, /mic-btn|roughMatch/);
  assert.match(html, /id="speech-status"/);
  assert.match(html, /id="heard-diff"/);
});

test('stored state is validated against the curriculum', () => {
  const state = newState(BASE);
  applySuccess(state, 'ask-1', 1500, BASE);
  const raw = JSON.parse(JSON.stringify(state));
  raw.phrases['not-a-real-id'] = { box: 5, due: BASE };
  raw.version = 1;
  const clean = validateState(raw, curriculum);
  assert.ok(clean.phrases['ask-1']);
  assert.equal(clean.phrases['not-a-real-id'], undefined);
  assert.equal(validateState({ version: 99, phrases: {} }, curriculum).version, 1);
  assert.deepEqual(validateState({ version: 99, phrases: {} }, curriculum).phrases, {});
});

test('the page wires every element any module asks for', () => {
  const html = readFileSync(join(product, 'index.html'), 'utf8');
  const modules = readdirSync(product, { recursive: true })
    .filter((name) => String(name).endsWith('.js'))
    .map((name) => readFileSync(join(product, String(name)), 'utf8'));
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]));
  const used = new Set();
  for (const source of modules) {
    for (const match of source.matchAll(/\$\('([^']+)'\)/g)) used.add(match[1]);
    for (const match of source.matchAll(/getElementById\('([^']+)'\)/g)) used.add(match[1]);
  }
  const missing = [...used].filter((id) => !ids.has(id));
  assert.deepEqual(missing, [], `missing ids: ${missing.join(', ')}`);
  const unused = ['summary-return'];
  for (const id of unused) assert.ok(ids.has(id), `${id} should exist`);
});

test('the product makes no third-party requests except the analytics endpoint', () => {
  const files = [
    join(product, 'index.html'),
    join(product, 'app.js'),
    join(product, 'activation.js'),
    join(product, 'engine.js'),
    join(product, 'curriculum.js'),
    join(product, 'styles.css'),
    join(product, 'analytics.js'),
    join(root, 'public', 'lesson', 'index.html'),
    join(root, 'public', 'hiragana', 'index.html'),
  ];
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    const urls = [...text.matchAll(/https?:\/\/[^\s"'<>)]+/g)].map((match) => match[0]);
    const external = urls.filter(
      (url) =>
        !url.startsWith('http://www.w3.org/') &&
        !url.startsWith('https://analytics.axionventures.com.au')
    );
    assert.deepEqual(external, [], `${file} has external URLs: ${external.join(', ')}`);
  }
});

test('the analytics loader excludes named automated and opted-out traffic', () => {
  const loader = readFileSync(join(product, 'analytics.js'), 'utf8');
  for (const token of [
    'navigator.webdriver',
    'doNotTrack',
    'globalPrivacyControl',
    'opted-out',
    'analytics.axionventures.com.au',
    '5f55bc46-5f1f-4703-9dac-a647cbe44134',
    'markVisit',
    'return_visit',
    'verification',
  ]) {
    assert.ok(loader.includes(token), `analytics.js is missing ${token}`);
  }
});

test('the public landing pages carry their funnel events', () => {
  const lesson = readFileSync(join(root, 'public', 'lesson', 'index.html'), 'utf8');
  for (const name of [
    'lesson_view',
    'lesson_start',
    'lesson_complete',
    'step_complete',
    'price_interest_yes',
    'price_interest_no',
    'price_answer',
    'outbound_click',
  ]) {
    assert.ok(lesson.includes(name), `lesson page is missing ${name}`);
  }
  assert.ok(lesson.includes('analytics.js'), 'lesson page does not load analytics.js');
  assert.ok(lesson.includes('markVisit'), 'lesson page does not infer a return visit');

  const kana = readFileSync(join(root, 'public', 'hiragana', 'index.html'), 'utf8');
  assert.ok(kana.includes('hiragana_view'), 'hiragana page is missing hiragana_view');
  assert.ok(kana.includes('cta_click'), 'hiragana page is missing cta_click');
  assert.ok(kana.includes('analytics.js'), 'hiragana page does not load analytics.js');
});

test('storage key and box ladder are stable', () => {
  assert.equal(STORAGE_KEY, 'zetto.v1');
  assert.deepEqual([...BOX_DAYS], [0, 1, 3, 7, 16, 35]);
});

/* ------------------------------------------------------------- activation */

test('a return visit is inferred from local calendar days, not a server id', () => {
  assert.equal(visitUpdate(null, BASE).isReturn, false);
  const first = visitUpdate(null, BASE);
  assert.equal(first.next.visits, 1);
  assert.equal(first.next.firstSeen, BASE);

  const sameDay = visitUpdate(first.next, BASE + 60 * 60 * 1000);
  assert.equal(sameDay.isReturn, false, 'same day is not a return');
  assert.equal(sameDay.next.visits, 2);

  const nextDay = visitUpdate(first.next, BASE + DAY_MS);
  assert.equal(nextDay.isReturn, true);
  assert.equal(nextDay.dayGap, 1);
  assert.equal(nextDay.next.firstSeen, BASE, 'first seen is preserved');
});

test('day numbers are local calendar days', () => {
  assert.equal(dayNumber(BASE) + 1, dayNumber(BASE + DAY_MS));
});

test('response time is reported in stable buckets', () => {
  assert.equal(responseBucket(1200), 'fast');
  assert.equal(responseBucket(3000), 'fast');
  assert.equal(responseBucket(3001), 'ok');
  assert.equal(responseBucket(8000), 'ok');
  assert.equal(responseBucket(8001), 'slow');
  assert.equal(responseBucket(null), 'unknown');
  assert.equal(responseBucket(Number.NaN), 'unknown');
});

test('the price answer is recorded with a fixed price and no free text', () => {
  assert.deepEqual(priceRecord('yes', BASE), { answer: 'yes', price_aud: ACTIVATION.priceAud, at: BASE });
  assert.equal(priceRecord('maybe', BASE).answer, 'maybe');
  assert.equal(priceRecord('free-text answer', BASE), null);
});

/* --------------------------------------------------------- content truth */

const stripPunct = (value) => value.replace(/[。、！？!?.,\s]/g, '');
const stripRomaji = (value) => value.normalize('NFC').toLowerCase().replace(/[。、！？!?.,\s-]/g, '');

test('every shipped phrase matches the reviewed content truth', () => {
  assert.equal(PHRASE_REFERENCE.length, curriculum.phrases.length);
  const truthById = new Map(PHRASE_REFERENCE.map((phrase) => [phrase.id, phrase]));
  for (const phrase of curriculum.phrases) {
    const truth = truthById.get(phrase.id);
    assert.ok(truth, `${phrase.id} has no reviewed reference entry`);
    assert.equal(phrase.kana, truth.kana, `${phrase.id} kana drifted from the reviewed truth`);
    assert.equal(phrase.romaji, truth.romaji, `${phrase.id} romaji drifted from the reviewed truth`);
    assert.equal(phrase.en, truth.en, `${phrase.id} English drifted from the reviewed truth`);
    assert.deepEqual(phrase.chunks, truth.chunks, `${phrase.id} chunks drifted from the reviewed truth`);
  }
});

test('reference segments rebuild the kana and the romaji exactly', () => {
  for (const truth of PHRASE_REFERENCE) {
    assert.ok(truth.segments.length > 0, `${truth.id} has no segments`);
    const kana = truth.segments.map((segment) => segment.kana).join('');
    assert.equal(stripPunct(kana), stripPunct(truth.kana), `${truth.id} segments do not rebuild the kana`);
    const romaji = truth.segments.map((segment) => segment.romaji).join(' ');
    assert.equal(stripRomaji(romaji), stripRomaji(truth.romaji), `${truth.id} segments do not rebuild the romaji`);
  }
});

test('every kana glyph in the course has a reviewed reading', () => {
  for (const truth of PHRASE_REFERENCE) {
    for (const segment of truth.segments) {
      for (const character of segment.kana) {
        if (/[\u3040-\u309f\u30a0-\u30ff]/.test(character)) {
          assert.ok(character in KANA_ROMAJI, `${truth.id} uses an unreviewed kana glyph: ${character}`);
        }
      }
    }
  }
});

/* ----------------------------- AXI-112 regression coverage ----------------------------- */

test('speech matching accepts whole answers but not a bare shared tail', () => {
  const phrase = curriculum.phrases.find((item) => item.kana === 'これをください。');
  assert.equal(checkTranscript('これをください', phrase).status, 'match', 'full kana');
  assert.equal(checkTranscript('kore o kudasai', phrase).status, 'match', 'full romaji');
  assert.equal(checkTranscript('ください', phrase).status, 'mismatch', 'tail-only must not match');
  assert.equal(checkTranscript('お茶をください', phrase).status, 'mismatch', 'wrong noun with same tail');
  assert.equal(checkTranscript('', phrase).status, 'unavailable', 'empty');
  assert.equal(checkTranscript('を', phrase).status, 'mismatch', 'single particle');
});

test('a neutral hold keeps an unseen phrase new and keeps a seen phrase due', () => {
  const state = newState(BASE);
  const unseen = curriculum.phrases[0];
  applyHold(state, unseen.id, null, BASE);
  assert.equal(state.phrases[unseen.id].seen, 0, 'a hold is not an attempt at recall');
  assert.ok(newIds(state, curriculum).includes(unseen.id), 'phrase is still new');
  assert.ok(!dueIds(state, curriculum, BASE).includes(unseen.id), 'phrase is not due');

  const seen = curriculum.phrases[1];
  applySuccess(state, seen.id, 1500, BASE);
  const due = state.phrases[seen.id].due;
  applyHold(state, seen.id, null, BASE + DAY_MS);
  assert.equal(state.phrases[seen.id].due, due, 'hold keeps the existing due date');
  assert.equal(state.phrases[seen.id].box, 1, 'hold does not change the box');
});

test('a streak survives both Australian daylight-saving transitions', () => {
  const originalZone = process.env.TZ;
  process.env.TZ = 'Australia/Melbourne';
  try {
    const cases = [
      { label: 'into spring forward', previous: local(2026, 10, 3), now: local(2026, 10, 4) },
      { label: 'out of spring forward', previous: local(2026, 10, 4), now: local(2026, 10, 5) },
      { label: 'into fall back', previous: local(2026, 4, 4), now: local(2026, 4, 5) },
      { label: 'out of fall back', previous: local(2026, 4, 5), now: local(2026, 4, 6) },
    ];
    for (const item of cases) {
      const state = newState(item.now);
      state.streak = { count: 2, last: dateKey(item.previous) };
      touchStreak(state, item.now);
      assert.equal(state.streak.count, 3, `${item.label} must continue the streak`);
      assert.equal(state.streak.last, dateKey(item.now));
    }
  } finally {
    if (originalZone === undefined) delete process.env.TZ;
    else process.env.TZ = originalZone;
  }
});

test('a success with no measurement does not promote or invent a best time', () => {
  const state = newState(BASE);
  const rec = applySuccess(state, 'ask-1', null, BASE);
  assert.equal(rec.lastMs, null);
  assert.equal(rec.bestMs, null);
  assert.equal(rec.box, 0, 'unknown speed is not evidence of automatic recall');
  assert.equal(rec.due, BASE, 'unmeasured phrase returns immediately');
  const practice = applyPractice(state, 'ask-1', null, BASE);
  assert.equal(practice.lastMs, null);
  assert.equal(practice.bestMs, null);
});

// A tiny DOM stand-in lets the browser module run under node --test without a
// dependency. Only the surface app.js touches is modelled.
class FakeElement {
  constructor(id = '') {
    this.id = id;
    this.hidden = false;
    this.textContent = '';
    this.className = '';
    this.type = '';
    this.style = {};
    this.listeners = new Map();
    this.children = [];
  }
  addEventListener(name, fn) {
    if (!this.listeners.has(name)) this.listeners.set(name, []);
    this.listeners.get(name).push(fn);
  }
  click() {
    for (const fn of this.listeners.get('click') || []) fn({});
  }
  replaceChildren(...children) { this.children = children; }
  append(...children) { this.children.push(...children); }
  setAttribute() {}
}

function browserStub(options = {}) {
  const elements = new Map();
  const element = (id) => {
    if (!elements.has(id)) elements.set(id, new FakeElement(id));
    return elements.get(id);
  };
  const views = ['home', 'session', 'summary', 'progress'].map((name) => element(`view-${name}`));
  const storage = new Map();
  const recognitions = [];
  class FakeRecognition {
    constructor() {
      this.onresult = null;
      this.onerror = null;
      this.onend = null;
      this.started = false;
      this.aborted = false;
      recognitions.push(this);
    }
    start() { this.started = true; }
    abort() { this.aborted = true; }
  }
  globalThis.window = {
    SpeechRecognition: FakeRecognition,
    webkitSpeechRecognition: FakeRecognition,
    scrollTo() {},
    confirm: () => true,
    setTimeout: () => 0,
  };
  if (options.location) globalThis.window.location = options.location;
  globalThis.document = {
    readyState: 'complete',
    getElementById: element,
    querySelectorAll: (selector) => (selector === '.view' ? views : []),
    createElement: () => new FakeElement(),
    createElementNS: () => new FakeElement(),
    addEventListener: () => {},
  };
  globalThis.localStorage = {
    getItem: (key) => (storage.has(key) ? storage.get(key) : null),
    setItem: (key, value) => storage.set(key, value),
  };
  return { element, recognitions };
}

test('a failed recognition attempt never becomes a response-time measurement', async () => {
  const dom = browserStub();
  await import('../product/app.js?axi112-failed-attempt');
  dom.element('start-btn').click();
  const firstId = window.Zetto.getState().active.ids[0];
  dom.element('say-btn').click();
  const recognition = dom.recognitions[dom.recognitions.length - 1];
  assert.ok(recognition && typeof recognition.onresult === 'function');
  recognition.onerror({});
  dom.element('said-btn').click();
  const record = window.Zetto.getState().phrases[firstId];
  assert.equal(record.lastMs, null, 'mic failure must not produce a measurement');
  assert.equal(record.bestMs, null);
  assert.equal(record.box, 0, 'no promotion from an attempt that produced no audio');
});

test('a delayed callback for a changed card is discarded without state mutation', async () => {
  const dom = browserStub();
  await import('../product/app.js?axi112-stale-callback');
  dom.element('start-btn').click();
  const firstId = window.Zetto.getState().active.ids[0];
  dom.element('say-btn').click();
  const recognition = dom.recognitions[dom.recognitions.length - 1];
  const delayedResult = recognition.onresult;
  const phrase = curriculum.phrases.find((item) => item.id === firstId);

  dom.element('reveal-btn').click();
  dom.element('feedback-next-btn').click();
  const secondId = window.Zetto.getState().active.ids[window.Zetto.getState().active.index];
  assert.notEqual(secondId, firstId, 'the active card actually changed');
  const before = window.Zetto.getState();

  delayedResult({ results: [[{ transcript: phrase.kana }]] });
  const after = window.Zetto.getState();
  assert.deepEqual(after.phrases, before.phrases, 'stale callback must not record anything');
});

/* ----------------------------- AXI-115 persisted-record coverage ----------------------------- */

test('a fractional box is rejected on load instead of being coerced', () => {
  const raw = {
    version: 1,
    createdAt: BASE,
    phrases: {
      'ask-1': { box: 1.5, due: null, seen: 1, correct: 1, bestMs: null, lastMs: null, lastSeen: BASE },
      'ask-2': { box: 2, due: null, seen: 2, correct: 2, bestMs: 1200, lastMs: 1200, lastSeen: BASE },
    },
    sessions: [],
    streak: { count: 0, last: null },
    active: null,
  };
  const clean = validateState(raw, curriculum);
  assert.equal(clean.phrases['ask-1'], undefined, 'fractional box row is dropped');
  assert.equal(clean.phrases['ask-2'].box, 2, 'a sound row survives');
});

test('a versionless record migrates and an unknown version is not guessed at', () => {
  const legacy = { phrases: {}, sessions: [], streak: { count: 0, last: null } };
  assert.equal(migrateState(legacy).version, 1);
  assert.equal(validateState(legacy, curriculum).version, 1);
  assert.equal(migrateState({ version: 99, phrases: {} }), null);
});

test('session history is bounded and the newest sessions survive', () => {
  const state = newState(BASE);
  for (let index = 0; index < MAX_SESSIONS + 10; index += 1) {
    state.sessions.push({ id: 'session-' + index, startedAt: BASE + index, endedAt: BASE + index, phraseIds: [], results: [], produced: 0, medianMs: null });
  }
  const clean = validateState(JSON.parse(JSON.stringify(state)), curriculum);
  assert.equal(clean.sessions.length, MAX_SESSIONS);
  assert.equal(clean.sessions[0].id, 'session-10', 'oldest sessions are dropped');
  assert.equal(clean.sessions[clean.sessions.length - 1].id, 'session-' + (MAX_SESSIONS + 9));
});

test('a malformed top-level record starts fresh rather than half-loading', () => {
  assert.deepEqual(validateState({ version: 1, phrases: [] }, curriculum).phrases, {});
  assert.deepEqual(validateState('not an object', curriculum).phrases, {});
});

/* -------------------------------- AXI-115 service seams -------------------------------- */

test('the browser recognition provider adapts the webkit API and aborts cleanly', () => {
  const made = [];
  class FakeRecognition {
    constructor() { made.push(this); }
    start() { this.started = true; }
    abort() { this.aborted = true; }
  }
  const provider = browserRecognitionProvider({ SpeechRecognition: FakeRecognition });
  assert.equal(provider.available(), true);
  let heard = null;
  const handle = provider.start({
    onResult: (result) => { heard = result; },
    onError: () => {},
    onEnd: () => {},
  });
  assert.ok(handle);
  const recogniser = made[0];
  assert.ok(recogniser.started);
  recogniser.onresult({ results: [[{ transcript: 'お水をください' }]] });
  assert.equal(heard.transcript, 'お水をください');
  handle.abort();
  assert.ok(recogniser.aborted);
  assert.equal(recogniser.onresult, null, 'abort removes handlers');
});

test('the typed provider carries text through the same result interface', () => {
  const provider = typedRecognitionProvider();
  assert.equal(provider.available(), true);
  let received = null;
  provider.start({ onResult: (result) => { received = result; }, onError: () => {}, onEnd: () => {} });
  assert.equal(provider.submit('これをください'), true);
  assert.equal(received.transcript, 'これをください');
  assert.equal(received.typed, true);
  assert.equal(provider.submit('again'), false, 'one start yields one result');
});

test('a device without speech uses silent providers without throwing', () => {
  const synth = silentSynthesisProvider();
  assert.equal(synth.available(), false);
  assert.equal(synth.speak('こんにちは'), false);
  assert.deepEqual(synth.voices(), []);
  const recognition = browserRecognitionProvider({});
  assert.equal(recognition.available(), false);
  assert.equal(recognition.start({ onResult: () => {}, onError: () => {}, onEnd: () => {} }), null);
});

test('storage refuses a stale write and never overwrites a newer record', () => {
  const map = new Map();
  const target = {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, value),
  };
  const conflicts = [];
  const storage = createStorage({ storage: target, key: 'test.zetto', onConflict: (info) => conflicts.push(info) });
  const state = newState(BASE);
  assert.equal(storage.save(state).written, true);
  assert.equal(storage.save(state, 0).conflict, true, 'a stale revision is refused');
  assert.equal(conflicts.length, 1);

  map.set('test.zetto', JSON.stringify({ version: 99, revision: 2 }));
  const loaded = storage.load(curriculum);
  assert.equal(loaded.newer, true);
  assert.equal(loaded.state, null);
  assert.equal(storage.save(state).written, false, 'a newer schema is left alone');
});

test('analytics reads the loader through a facade instead of a bare global', () => {
  const disabled = analyticsFromWindow({});
  assert.equal(disabled.enabled, false);
  const seen = [];
  const enabled = analyticsFromWindow({
    zettoAnalytics: { enabled: true, utm: { utm_source: 'test' }, track: (name, props) => seen.push([name, props]) },
  });
  enabled.track('lesson_start', { mode: 'typed' });
  assert.deepEqual(seen, [['lesson_start', { utm_source: 'test', mode: 'typed' }]]);
});

test('a typed answer reaches the same scheduling path as speech', async () => {
  const dom = browserStub();
  await import('../product/app.js?axi115-typed');
  dom.element('start-btn').click();
  dom.element('say-btn').click();
  const firstId = window.Zetto.getState().active.ids[0];
  const phrase = curriculum.phrases.find((item) => item.id === firstId);
  assert.equal(window.Zetto.type(phrase.kana), true);
  const record = window.Zetto.getState().phrases[firstId];
  assert.equal(record.correct, 1, 'a typed match is recorded as a production');
  assert.equal(record.box, 0, 'no audio means no automatic promotion');
  assert.equal(record.lastMs, null, 'typed input has no audio measurement');
});

/* ------------------------------ AXI-115 session machine ------------------------------ */

test('the session machine walks idle to summary with retrying inside the machine', () => {
  const state = newState(BASE);
  let captured = null;
  const machine = createSessionMachine({
    state,
    curriculum,
    lessons,
    now: () => BASE,
    hooks: {
      listen: (attempt, cb) => { captured = { attempt, cb }; return { abort() {} }; },
      startTimer: () => {},
      stopTimer: () => 1200,
    },
  });
  assert.equal(machine.snapshot().phase, 'idle');
  assert.ok(PHASES.includes('listening'));
  machine.begin();
  assert.equal(machine.snapshot().phase, 'presenting');
  machine.say();
  assert.equal(machine.snapshot().phase, 'listening');
  assert.equal(machine.snapshot().retrying, false);

  const card = machine.activeCard();
  captured.cb.onResult({ transcript: card.kana });
  assert.equal(machine.snapshot().phase, 'feedback');
  assert.equal(state.phrases[card.id].box, 1);

  machine.next();
  assert.equal(machine.snapshot().phase, 'presenting');
  machine.retry();
  assert.equal(machine.snapshot().retrying, true, 'retrying is machine state');
  machine.said();
  assert.equal(machine.snapshot().lastResult.outcome, 'fixed');
  assert.equal(machine.snapshot().retrying, false);
  machine.finish(true);
  assert.equal(machine.snapshot().phase, 'summary');
  assert.equal(state.sessions.length, 1);
});

test('the local coach adapter selects and records behind the contract', () => {
  const adapter = localCoachAdapter();
  const state = newState(BASE);
  const selection = adapter.select({
    candidateIds: curriculum.phrases.map((phrase) => phrase.id),
    dueIds: [],
    now: BASE,
    limit: SESSION_CAP,
    state,
  });
  assert.equal(selection.ids.length, NEW_PER_SESSION);
  assert.equal(selection.reason, 'local-box-scheduler');
  const decision = adapter.record({ itemId: selection.ids[0], outcome: 'success', ms: 1500, at: BASE, state });
  assert.equal(decision.accepted, true);
  assert.equal(decision.box, 1);
  assert.equal(decision.due, BASE + DAY_MS);
});

test('a custom coach replaces local scheduling without touching the machine code', () => {
  const state = newState(BASE);
  const calls = [];
  let captured = null;
  const fakeCoach = {
    id: 'fake-coach',
    select: () => { calls.push('select'); return { ids: ['ask-1'], reason: 'fake' }; },
    record: (request) => {
      calls.push('record:' + request.outcome);
      return { due: null, box: 0, accepted: true };
    },
  };
  const machine = createSessionMachine({
    state,
    curriculum,
    lessons,
    coach: fakeCoach,
    hooks: {
      listen: (attempt, cb) => { captured = cb; return { abort() {} }; },
      startTimer: () => {},
      stopTimer: () => 1500,
    },
  });
  machine.begin();
  assert.deepEqual(state.active.ids, ['ask-1']);
  machine.say();
  captured.onResult({ transcript: curriculum.phrases.find((item) => item.id === 'ask-1').kana });
  assert.deepEqual(calls, ['select', 'record:success']);
});

test('window.Zetto is absent on a live origin and present behind the debug flag', async () => {
  browserStub({ location: { hostname: 'axion-au.github.io', search: '' } });
  await import('../product/app.js?axi115-live-gate');
  assert.equal(window.Zetto, undefined, 'live visitors get no debug surface');

  browserStub({ location: { hostname: 'axion-au.github.io', search: '?zetto_debug=1' } });
  await import('../product/app.js?axi115-debug-flag');
  assert.ok(window.Zetto, 'the acceptance browser can opt in');
});
