import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
import {
  BOX_DAYS,
  DAY_MS,
  FAST_MS,
  MAX_BOX,
  SLOW_MS,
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

test('curriculum has unique, stable ids and complete phrases that reference real lessons', () => {
  const lessonIds = new Set();
  for (const lesson of lessons) {
    assert.ok(lesson.id, 'every lesson has an id');
    assert.ok(!lessonIds.has(lesson.id), `duplicate lesson id ${lesson.id}`);
    lessonIds.add(lesson.id);
    assert.ok(lesson.phrases.length > 0, `${lesson.id} should have at least one phrase`);
  }

  const referenceIds = new Set(PHRASE_REFERENCE.map((phrase) => phrase.id));
  const ids = new Set();
  for (const phrase of curriculum.phrases) {
    assert.ok(phrase.id, 'every phrase has an id');
    assert.ok(!ids.has(phrase.id), `duplicate id ${phrase.id}`);
    ids.add(phrase.id);
    assert.ok(referenceIds.has(phrase.id), `${phrase.id} is not a stable reviewed id`);
    assert.ok(phrase.kana && phrase.romaji && phrase.en, `${phrase.id} has all three faces`);
    assert.ok(phrase.lesson, `${phrase.id} has a lesson`);
    assert.ok(lessonIds.has(phrase.lesson), `${phrase.id} references a real lesson: ${phrase.lesson}`);
    assert.ok(Array.isArray(phrase.chunks) && phrase.chunks.length > 0, `${phrase.id} has chunks`);
    const joined = phrase.chunks.join('').replace(/[。、！？!?.,\s]/g, '');
    const kana = phrase.kana.replace(/[。、！？!?.,\s]/g, '');
    assert.equal(joined, kana, `${phrase.id} chunks rebuild the phrase`);
    assert.ok(phrase.tip && phrase.tip.length > 10, `${phrase.id} has a real tip`);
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

function analyticsEnv({ hostname = 'axion-au.github.io', search = '', ua = 'Mozilla/5.0', navigatorFlags = {}, stored = null } = {}) {
  const tracked = [];
  const writes = [];
  const memory = stored === null ? new Map() : new Map([[ACTIVATION.visitKey, stored]]);
  return {
    window: {
      location: { hostname, search },
      umami: { track: (name, data) => tracked.push({ name, data }) },
    },
    navigator: Object.assign({ userAgent: ua, appVersion: '' }, navigatorFlags),
    localStorage: {
      getItem: (key) => (memory.has(key) ? memory.get(key) : null),
      setItem: (key, value) => {
        memory.set(key, value);
        writes.push({ key, value });
      },
      removeItem: (key) => memory.delete(key),
    },
    tracked,
    writes,
    memory,
  };
}

test('the analytics loader excludes named traffic before any track call or visit counter', async () => {
  const { createAnalytics } = await import('../product/analytics.js');
  const env = analyticsEnv({ navigatorFlags: { doNotTrack: '1' } });
  const api = createAnalytics(env);
  assert.equal(api.enabled, false);
  assert.equal(api.excludedReason, 'do-not-track');
  api.track('lesson_view');
  api.markVisit();
  assert.deepEqual(env.tracked, [], 'an excluded visitor must produce zero track calls');
  assert.deepEqual(env.writes, [], 'an excluded visitor must not write a visit counter');
});

test('the analytics loader emits one return_visit per calendar day from the shared rules', async () => {
  const { createAnalytics } = await import('../product/analytics.js');
  const now = local(2026, 1, 15);
  const prior = JSON.stringify({ firstSeen: now - 2 * DAY_MS, lastSeen: now - DAY_MS, visits: 1 });
  const env = analyticsEnv({ stored: prior });
  const api = createAnalytics({ ...env, now: () => now });

  api.markVisit();
  assert.deepEqual(env.tracked.map((event) => event.name), ['return_visit']);
  assert.equal(env.tracked[0].data.days_since_last_visit, 1);
  assert.equal(env.tracked[0].data.visit_number, 2);
  assert.deepEqual([...env.memory.keys()], [ACTIVATION.visitKey], 'there is one visit counter');

  api.markVisit();
  assert.equal(env.tracked.length, 1, 'a second load on the same day is not a return');

  const fresh = analyticsEnv();
  createAnalytics({ ...fresh, now: () => now }).markVisit();
  assert.deepEqual(fresh.tracked, [], 'a first visit is not a return');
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
  const kana = readFileSync(join(root, 'public', 'hiragana', 'index.html'), 'utf8');
  assert.ok(kana.includes('hiragana_view'), 'hiragana page is missing hiragana_view');
  assert.ok(kana.includes('cta_click'), 'hiragana page is missing cta_click');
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

test('a promotion is visible in the step_complete event payload', async () => {
  const { snapshotRecord, stepCompleteEvent } = await import('../product/activation.js');
  const state = newState(BASE);
  applySuccess(state, 'ask-1', 1200, BASE);
  const before = snapshotRecord(state.phrases['ask-1']);
  assert.equal(before.box, 1);

  applySuccess(state, 'ask-1', 1200, BASE + DAY_MS);
  const after = state.phrases['ask-1'];
  assert.equal(after.box, 2);
  assert.equal(before.box, 1, 'the snapshot does not follow the live record');

  const event = stepCompleteEvent(
    { id: 'ask-1', lesson: 'ask' },
    { outcome: 'success', ms: 1200 },
    before,
    after,
    FAST_MS,
    SLOW_MS
  );
  assert.equal(event.box_before, 1, 'box_before must be the box before the promotion');
  assert.equal(event.box_after, 2, 'box_after must be the promoted box');
  assert.equal(event.due_before, before.due, 'due_before must be the due date before the promotion');
  assert.equal(event.outcome, 'success');
  assert.equal(event.phase, 'review', 'a phrase already seen once is a review');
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
