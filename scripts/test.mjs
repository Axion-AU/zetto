import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { curriculum, lessons } from '../product/curriculum.js';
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
  dateKey,
  describeTime,
  dueCount,
  dueIds,
  finishSession,
  formatMs,
  lessonProgress,
  median,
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

test('the page wires every element it asks for', () => {
  const html = readFileSync(join(product, 'index.html'), 'utf8');
  const app = readFileSync(join(product, 'app.js'), 'utf8');
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]));
  const used = new Set([
    ...[...app.matchAll(/\$\('([^']+)'\)/g)].map((match) => match[1]),
    ...[...app.matchAll(/getElementById\('([^']+)'\)/g)].map((match) => match[1]),
  ]);
  const missing = [...used].filter((id) => !ids.has(id));
  assert.deepEqual(missing, [], `missing ids: ${missing.join(', ')}`);
  const unused = ['summary-return'];
  for (const id of unused) assert.ok(ids.has(id), `${id} should exist`);
});

test('the product makes no third-party requests except the analytics endpoint', () => {
  for (const file of ['index.html', 'app.js', 'engine.js', 'curriculum.js', 'styles.css', 'analytics.js']) {
    const text = readFileSync(join(product, file), 'utf8');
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
    'price_interest_yes',
    'price_interest_no',
    'outbound_click',
  ]) {
    assert.ok(lesson.includes(name), `lesson page is missing ${name}`);
  }
  assert.ok(lesson.includes('analytics.js'), 'lesson page does not load analytics.js');

  const kana = readFileSync(join(root, 'public', 'hiragana', 'index.html'), 'utf8');
  assert.ok(kana.includes('hiragana_view'), 'hiragana page is missing hiragana_view');
  assert.ok(kana.includes('cta_click'), 'hiragana page is missing cta_click');
  assert.ok(kana.includes('analytics.js'), 'hiragana page does not load analytics.js');
});

test('storage key and box ladder are stable', () => {
  assert.equal(STORAGE_KEY, 'zetto.v1');
  assert.deepEqual([...BOX_DAYS], [0, 1, 3, 7, 16, 35]);
});
