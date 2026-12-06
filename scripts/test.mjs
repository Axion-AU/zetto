import './progress-storage-test.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAnalytics } from '../product/analytics.js';

import {
  competencies,
  competencyById,
  curriculum as course,
  frames,
  grammar,
  lexemes,
  lessons,
  phrases,
  scenarios,
} from '../product/curriculum.js';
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
  SESSION_CAP,
  SLOW_MS,
  STATE_VERSION,
  STORAGE_KEY,
  buildSession,
  checkComprehension,
  checkProduction,
  coachStage,
  competencyProgress,
  competencyReady,
  currentTask,
  dateKey,
  describeTime,
  dueCount,
  dueSkillIds,
  finishSession,
  formatMs,
  isMastered,
  latencyBand,
  lexemeCount,
  makeTask,
  makeUtterance,
  median,
  newState,
  plural,
  progression,
  pushResult,
  recordHold,
  recordMiss,
  recordPractice,
  recordSuccess,
  returnReason,
  skillMastery,
  speakableCount,
  stageProfile,
  startSession,
  touchStreak,
  validateState,
  weeklyAudit,
} from '../product/engine.js';

const local = (year, month, day, hour = 10) => new Date(year, month - 1, day, hour, 0, 0, 0).getTime();
const BASE = local(2026, 1, 15);
const result = (task, outcome, ms, at = BASE) => ({ id: task.key, kind: task.kind, competency: task.competency, outcome, ms, at });

/* ------------------------------------------------------------- curriculum */

test('the course is a graph of skills, not a phrase list', () => {
  for (const entries of [lessons, phrases, competencies, lexemes, grammar, scenarios]) {
    assert.ok(entries.length > 0);
    assert.equal(new Set(entries.map(({ id }) => id)).size, entries.length);
  }
  for (const phrase of phrases) {
    assert.ok(competencyById.has(phrase.competency), `${phrase.id} belongs to a competency`);
    assert.ok(competencyProgress(newState(BASE), phrase.competency).total > 0);
  }
  for (const competency of competencies) {
    assert.ok(competency.prereq.every((id) => competencyById.has(id)), `${competency.id} prereqs exist`);
    assert.ok(!competency.prereq.includes(competency.id));
  }
  for (const scenario of scenarios) {
    assert.ok(scenario.beats.some((beat) => beat.by === 'learner'));
    assert.ok(scenario.beats.filter((beat) => beat.by === 'learner').every((beat) => competencyById.has(beat.competency)));
  }
});

test('a frame produces a different, meaningful utterance when its slot changes', () => {
  const frame = frames.find((item) => item.id === 'f-request');
  const water = makeUtterance(frame, { obj: 'water' });
  const tea = makeUtterance(frame, { obj: 'tea' });
  assert.equal(water.kana, 'お水をください。');
  assert.equal(tea.kana, 'お茶をください。');
  assert.equal(water.en, 'Water, please.');
  assert.equal(tea.en, 'Tea, please.');
  assert.notEqual(water.kana, tea.kana);
  assert.deepEqual(tea.chunks, ['お茶を', 'ください']);
});

test('prerequisites gate what can be learned next', () => {
  const state = newState(BASE);
  assert.equal(competencyReady(state, 'attention'), true);
  assert.equal(competencyReady(state, 'request'), false, 'request waits for attention');
  assert.equal(competencyReady(state, 'job'), false, 'job waits for greet and nationality');
  recordSuccess(state, ['comp:attention', 'lex:sumimasen'], 1200, BASE);
  assert.equal(competencyReady(state, 'request'), true);
});

/* ------------------------------------------------------------------ state */

test('a fresh state is empty and versioned', () => {
  const state = newState(BASE);
  assert.equal(state.version, STATE_VERSION);
  assert.deepEqual(state.skills, {});
  assert.equal(speakableCount(state), 0);
  assert.equal(lexemeCount(state), 0);
  assert.equal(dueCount(state, BASE), 0);
  assert.equal(coachStage(state), 'crawl');
  assert.equal(STORAGE_KEY, 'zetto.v2');
});

test('success promotes a skill and schedules by its box', () => {
  const state = newState(BASE);
  const [rec] = recordSuccess(state, ['lex:water'], 1800, BASE);
  assert.equal(rec.box, 1);
  assert.equal(rec.correct, 1);
  assert.equal(rec.bestMs, 1800);
  assert.equal(rec.due, BASE + BOX_DAYS[1] * DAY_MS);
  assert.equal(skillMastery(rec) > 0, true);
});

test('a slow correct answer holds the box, a miss resets it, a hold is neutral', () => {
  const state = newState(BASE);
  recordSuccess(state, ['lex:water'], 1500, BASE);
  state.skills['lex:water'].box = 3;
  recordSuccess(state, ['lex:water'], SLOW_MS + 1000, BASE + DAY_MS);
  assert.equal(state.skills['lex:water'].box, 3, 'slow does not promote');
  assert.equal(state.skills['lex:water'].correct, 2);
  const before = { ...state.skills['lex:water'] };
  recordHold(state, ['lex:water'], 11000, BASE + 2 * DAY_MS);
  assert.equal(state.skills['lex:water'].box, before.box);
  assert.equal(state.skills['lex:water'].due, before.due);
  assert.equal(state.skills['lex:water'].correct, before.correct);
  recordMiss(state, ['lex:water'], 4000, BASE + 3 * DAY_MS);
  assert.equal(state.skills['lex:water'].box, 0);
  assert.equal(state.skills['lex:water'].struggle, 1);
  assert.equal(state.skills['lex:water'].bestMs, 1500);
});

test('a retry improves the record without undoing a miss schedule', () => {
  const state = newState(BASE);
  recordMiss(state, ['comp:request'], 5000, BASE);
  const due = state.skills['comp:request'].due;
  recordPractice(state, ['comp:request'], 2100, BASE + 500);
  assert.equal(state.skills['comp:request'].due, due);
  assert.equal(state.skills['comp:request'].box, 0);
  assert.equal(state.skills['comp:request'].bestMs, 2100);
});

test('struggle lowers mastery and repeated success raises it', () => {
  const state = newState(BASE);
  for (let i = 0; i < 4; i += 1) recordSuccess(state, ['comp:request'], 1200, BASE + i * DAY_MS);
  const strong = skillMastery(state.skills['comp:request']);
  assert.equal(isMastered(state, 'comp:request'), true);
  recordMiss(state, ['comp:request'], 4000, BASE + 5 * DAY_MS);
  recordMiss(state, ['comp:request'], 4000, BASE + 6 * DAY_MS);
  assert.ok(skillMastery(state.skills['comp:request']) < strong);
});

/* ------------------------------------------------------------ generated tasks */

test('a first session is gated, varied and capped', () => {
  const state = newState(BASE);
  const active = startSession(state, BASE);
  assert.equal(active.tasks.length, SESSION_CAP);
  assert.equal(new Set(active.tasks.map((task) => task.competency)).size, SESSION_CAP);
  assert.ok(active.tasks.every((task) => competencyReady(state, task.competency)));
  assert.ok(active.tasks.some((task) => task.kind === 'comprehend'));
  assert.ok(active.tasks.some((task) => task.kind === 'produce'));
});

test('due skills return before new competencies', () => {
  const state = newState(BASE);
  recordSuccess(state, ['comp:attention'], 1200, BASE - 2 * DAY_MS);
  state.skills['comp:attention'].due = BASE - DAY_MS;
  assert.deepEqual(dueSkillIds(state, BASE).slice(0, 1), ['comp:attention']);
  const active = startSession(state, BASE);
  assert.equal(active.tasks[0].competency, 'attention');
});

test('a mastered competency produces generalisation and a scenario', () => {
  const state = newState(BASE);
  for (const id of ['comp:attention', 'lex:sumimasen']) {
    for (let i = 0; i < 4; i += 1) recordSuccess(state, [id], 1200, BASE + i * DAY_MS);
  }
  const tasks = buildSession(state, BASE + 40 * DAY_MS);
  assert.ok(tasks.some((task) => task.kind === 'generalise' && task.competency === 'attention' && task.open));
});

test('comprehension options carry exactly one right answer', () => {
  const state = newState(BASE);
  const task = makeTask(state, { kind: 'comprehend', frameId: 'f-request', assignment: { obj: 'water' } }, 3);
  assert.equal(task.options.length, 3);
  assert.equal(task.options.filter((option) => option.correct).length, 1);
  assert.equal(checkComprehension(task.options.findIndex((option) => option.correct), task).correct, true);
  const wrong = task.options.findIndex((option) => !option.correct);
  assert.equal(checkComprehension(wrong, task).correct, false);
});

/* ---------------------------------------------------------- speech checking */

test('every curriculum frame accepts canonical kana and romaji in production and generalisation', () => {
  const state = newState(BASE);
  for (const frame of frames) {
    for (const kind of ['produce', 'generalise']) {
      const task = makeTask(state, { kind, frameId: frame.id, open: kind === 'generalise' });
      for (const script of ['kana', 'romaji']) {
        const checked = checkProduction(task.utterance[script], task);
        assert.equal(checked.status, 'match', `${frame.id} ${kind} ${script}: ${checked.missing.join(', ')}`);
      }
    }
  }
});

test('a soft topic marker remains taught without becoming a required speech group', () => {
  const state = newState(BASE);
  const task = makeTask(state, { kind: 'comprehend', frameId: 'f-location' });
  assert.ok(task.utterance.grammar.includes('topic-wa'));
  assert.ok(task.groups.every((group) => group.surfaces.length > 0));
  const correct = task.options.findIndex((option) => option.correct);
  assert.equal(checkComprehension(correct, task).correct, true);
  assert.equal(checkComprehension((correct + 1) % task.options.length, task).correct, false);
  assert.equal(checkProduction('どこですか', task).status, 'mismatch');
});

test('a correct utterance is accepted across kana, kanji, romaji and a dropped particle', () => {
  const state = newState(BASE);
  const task = makeTask(state, { kind: 'produce', frameId: 'f-request', assignment: { obj: 'water' } }, 1);
  for (const heard of ['お水をください', 'おみずをください', 'お水ください', 'お水をください。', 'omizu o kudasai']) {
    assert.equal(checkProduction(heard, task).status, 'match', `${heard} should match`);
  }
});

test('a different content word is a mismatch and names the conflict', () => {
  const state = newState(BASE);
  const task = makeTask(state, { kind: 'produce', frameId: 'f-request', assignment: { obj: 'water' } }, 1);
  const checked = checkProduction('お茶をください', task);
  assert.equal(checked.status, 'mismatch');
  assert.ok(checked.missing.includes('Water'));
  assert.deepEqual(checked.conflicts.map((item) => item.id), ['tea']);
});

test('a missing grammar marker is a mismatch, not a match', () => {
  const state = newState(BASE);
  const task = makeTask(state, { kind: 'produce', frameId: 'f-request', assignment: { obj: 'water' } }, 1);
  assert.equal(checkProduction('お水', task).status, 'mismatch');
  assert.ok(checkProduction('お水', task).missing.includes('ください'));
});

test('an open free-speech task accepts several valid answers', () => {
  const state = newState(BASE);
  const task = makeTask(state, { kind: 'transfer', frameId: 'f-request', assignment: { obj: 'water' }, open: true }, 1);
  for (const heard of ['お水をください', 'お茶をください', 'メニューをください']) {
    assert.equal(checkProduction(heard, task).status, 'match', `${heard} is valid in free speech`);
  }
  assert.equal(checkProduction('駅はどこですか', task).status, 'mismatch');
});

test('no transcript is unavailable, never a match or a miss', () => {
  const state = newState(BASE);
  const task = makeTask(state, { kind: 'produce', frameId: 'f-request', assignment: { obj: 'water' } }, 1);
  assert.equal(checkProduction('', task).status, 'unavailable');
  assert.equal(checkProduction(null, task).status, 'unavailable');
});

/* ------------------------------------------------------------ coach + state */

test('latency bands and the stage profile are stable', () => {
  assert.equal(latencyBand(1200), 'fast');
  assert.equal(latencyBand(2000), 'steady');
  assert.equal(latencyBand(4000), 'hesitant');
  assert.equal(latencyBand(9000), 'scaffold');
  assert.equal(latencyBand(null), 'unknown');
  assert.equal(stageProfile('walk').inputOutput, '40:60');
  assert.equal(formatMs(1234), '1.2s');
  assert.match(describeTime(1000), /Automatic/);
  assert.match(describeTime(9000), /scaffold/);
  assert.equal(median([]), null);
  assert.equal(median([500, 2000, 1500]), 1500);
  assert.equal(plural(2, 'skill'), '2 skills');
});

test('stage advances with demonstrated competency mastery', () => {
  const state = newState(BASE);
  assert.equal(coachStage(state), 'crawl');
  competencies.slice(0, 5).forEach((item) => recordSuccess(state, [`comp:${item.id}`], 1000, BASE));
  assert.equal(coachStage(state), 'walk');
  competencies.slice(5, 12).forEach((item) => recordSuccess(state, [`comp:${item.id}`], 1000, BASE));
  assert.equal(coachStage(state), 'run');
  competencies.slice(12, 20).forEach((item) => recordSuccess(state, [`comp:${item.id}`], 1000, BASE));
  assert.equal(coachStage(state), 'fly');
});

test('finishing records results by task kind and updates the streak', () => {
  const state = newState(BASE);
  const active = startSession(state, BASE);
  const first = currentTask(state);
  pushResult(state, result(first, 'success', 1400));
  const session = finishSession(state, BASE + 60_000, { completed: true });
  assert.equal(session.produced, 1);
  assert.equal(session.medianMs, 1400);
  assert.equal(session.byKind[first.kind], 1);
  assert.equal(state.active, null);
  assert.equal(state.sessions.length, 1);
  assert.equal(state.streak.count, 1);
});

test('ending early records the session without claiming the streak', () => {
  const state = newState(BASE);
  startSession(state, BASE);
  finishSession(state, BASE + 60_000, { completed: false });
  assert.equal(state.sessions.length, 1);
  assert.equal(state.streak.count, 0);
});

test('the weekly audit reports a trend and a concrete focus', () => {
  const state = newState(BASE);
  for (let i = 0; i < 3; i += 1) {
    startSession(state, BASE + i * DAY_MS);
    finishSession(state, BASE + i * DAY_MS + 60_000, { completed: true });
  }
  const audit = weeklyAudit(state, BASE + 3 * DAY_MS);
  assert.equal(audit.stage, 'crawl');
  assert.ok(audit.sessions >= 1);
  assert.ok(audit.focus);
  assert.equal(typeof audit.produced, 'number');
});

test('return reasons are concrete at every stage', () => {
  const state = newState(BASE);
  assert.match(returnReason(state, BASE), /new thing/i);
  recordSuccess(state, ['comp:attention'], 2000, BASE);
  state.skills['comp:attention'].due = BASE - DAY_MS;
  assert.match(returnReason(state, BASE), /due now/i);
});

test('streak counts local days once', () => {
  const state = newState(BASE);
  touchStreak(state, BASE);
  touchStreak(state, BASE + 3 * 60 * 60 * 1000);
  assert.equal(state.streak.count, 1);
  touchStreak(state, BASE + DAY_MS);
  assert.equal(state.streak.count, 2);
  touchStreak(state, BASE + 5 * DAY_MS);
  assert.equal(state.streak.count, 1);
});

test('stored state validates and a v1 record migrates into skill records', () => {
  const state = newState(BASE);
  recordSuccess(state, ['comp:attention'], 1500, BASE);
  const raw = JSON.parse(JSON.stringify(state));
  raw.skills['nonsense'] = { box: 5 };
  const clean = validateState(raw, BASE);
  assert.ok(clean.skills['comp:attention']);
  assert.equal(clean.skills['nonsense'], undefined);
  assert.equal(validateState({ version: 99, skills: {} }, BASE).version, STATE_VERSION);

  const old = {
    version: 1,
    phrases: { 'ask-1': { box: 3, due: BASE, seen: 3, correct: 3, bestMs: 1200, lastMs: 1200, lastSeen: BASE } },
    sessions: [], streak: { count: 2, last: null },
  };
  const migrated = validateState(old, BASE);
  assert.equal(migrated.version, STATE_VERSION);
  assert.ok(migrated.skills['comp:attention']);
  assert.equal(migrated.skills['comp:attention'].box, 3);
  assert.equal(migrated.streak.count, 2);
});

test('progress reports the graph, not a phrase count', () => {
  const state = newState(BASE);
  const p = progression(state);
  assert.equal(p.competenciesTotal, competencies.length);
  assert.equal(p.lexemesTotal, lexemes.length);
  assert.equal(p.competenciesMastered, 0);
  assert.equal(typeof p.scenariosReady, 'number');
  assert.deepEqual(Object.keys(stageProfile(p.stage)), ['label', 'inputOutput', 'scaffold', 'hintAfterMs']);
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

test('analytics excludes automated traffic and honors visitor privacy before tracking visits', async () => {
  for (const [options, reason] of [
    [{ navigatorFlags: { doNotTrack: '1' } }, 'do-not-track'],
    [{ navigatorFlags: { globalPrivacyControl: true } }, 'global-privacy-control'],
    [{ navigatorFlags: { webdriver: true } }, 'automation-webdriver'],
    [{ ua: 'HeadlessChrome' }, 'automation-user-agent'],
    [{ hostname: 'example.test', search: '?analytics=verify' }, 'host-not-allowed'],
    [{ search: '?analytics=off' }, 'opted-out-query'],
  ]) {
    const env = analyticsEnv(options);
    const api = createAnalytics(env);
    assert.equal(api.excludedReason, reason);
    api.track('lesson_view');
    await api.markVisit();
    assert.deepEqual(env.tracked, []);
    assert.equal(env.memory.has(ACTIVATION.visitKey), false);
  }
});

test('app and lesson share the visit counter and emit a single return event around midnight', async () => {
  let now = local(2026, 1, 15, 23);
  let queued = Promise.resolve();
  const locks = { request: (_name, callback) => (queued = queued.then(callback)) };
  const env = analyticsEnv({ navigatorFlags: { locks } });
  const page = (pathname) => createAnalytics({
    ...env,
    window: { ...env.window, location: { ...env.window.location, pathname } },
    now: () => now,
  });
  const app = page('/');
  await app.markVisit();
  await app.markVisit();
  assert.deepEqual(env.tracked, []);
  assert.equal(JSON.parse(env.memory.get(ACTIVATION.visitKey)).visits, 1);

  now = local(2026, 1, 16, 0);
  await Promise.all([page('/lesson/').markVisit(), page('/').markVisit()]);
  assert.deepEqual(env.tracked, [
    { name: 'return_visit', data: { days_since_last_visit: 1, visit_number: 2 } },
  ]);
  assert.equal(JSON.parse(env.memory.get(ACTIVATION.visitKey)).visits, 3);
  assert.deepEqual([...env.memory.keys()], [ACTIVATION.visitKey]);
});

/* ------------------------------------------------------------ activation */

test('a return visit is inferred from local calendar days', () => {
  assert.equal(visitUpdate(null, BASE).isReturn, false);
  const first = visitUpdate(null, BASE);
  assert.equal(first.next.visits, 1);
  assert.equal(visitUpdate(first.next, BASE + 60 * 60 * 1000).isReturn, false);
  const nextDay = visitUpdate(first.next, BASE + DAY_MS);
  assert.equal(nextDay.isReturn, true);
  assert.equal(nextDay.dayGap, 1);
  assert.equal(dayNumber(BASE) + 1, dayNumber(BASE + DAY_MS));
});

test('response time buckets and the fixed price are stable', () => {
  assert.equal(responseBucket(1200), 'fast');
  assert.equal(responseBucket(3000), 'fast');
  assert.equal(responseBucket(3001), 'ok');
  assert.equal(responseBucket(8000), 'ok');
  assert.equal(responseBucket(8001), 'slow');
  assert.equal(responseBucket(null), 'unknown');
  assert.deepEqual(priceRecord('yes', BASE), { answer: 'yes', price_aud: ACTIVATION.priceAud, at: BASE });
  assert.equal(priceRecord('free text', BASE), null);
});

/* --------------------------------------------------------- content truth */

const stripPunct = (value) => value.replace(/[。、！？!?.,\s]/g, '');
const stripRomaji = (value) => value.normalize('NFC').toLowerCase().replace(/[。、！？!?.,\s-]/g, '');

test('every shipped phrase matches the reviewed content truth', () => {
  assert.equal(PHRASE_REFERENCE.length, phrases.length);
  const truthById = new Map(PHRASE_REFERENCE.map((phrase) => [phrase.id, phrase]));
  for (const phrase of phrases) {
    const truth = truthById.get(phrase.id);
    assert.ok(truth, `${phrase.id} has no reviewed reference entry`);
    assert.equal(phrase.kana, truth.kana, `${phrase.id} kana drifted`);
    assert.equal(phrase.romaji, truth.romaji, `${phrase.id} romaji drifted`);
    assert.equal(phrase.en, truth.en, `${phrase.id} English drifted`);
    assert.deepEqual(phrase.chunks, truth.chunks, `${phrase.id} chunks drifted`);
  }
});

test('reference segments rebuild the kana and the romaji exactly', () => {
  for (const truth of PHRASE_REFERENCE) {
    assert.ok(truth.segments.length > 0);
    assert.equal(stripPunct(truth.segments.map((s) => s.kana).join('')), stripPunct(truth.kana));
    assert.equal(stripRomaji(truth.segments.map((s) => s.romaji).join(' ')), stripRomaji(truth.romaji));
  }
});

test('every kana glyph in the course has a reviewed reading', () => {
  for (const truth of PHRASE_REFERENCE) {
    for (const segment of truth.segments) {
      for (const character of segment.kana) {
        if (/[\u3040-\u309f\u30a0-\u30ff]/.test(character)) {
          assert.ok(character in KANA_ROMAJI, `${truth.id} uses an unreviewed glyph: ${character}`);
        }
      }
    }
  }
});

/* ----------------------------- AXI-112 regression coverage ----------------------------- */

test('speech matching accepts whole answers but not a bare shared tail', () => {
  const state = newState(BASE);
  const task = makeTask(state, { frameId: 'f-request', assignment: { obj: 'water' }, kind: 'produce' }, 0);
  const status = (heard) => checkProduction(heard, task).status;
  assert.equal(status('お水をください'), 'match', 'full kana');
  assert.equal(status('omizu o kudasai'), 'match', 'full romaji');
  assert.equal(status('ください'), 'mismatch', 'tail-only');
  assert.equal(status('お茶をください'), 'mismatch', 'wrong noun with same tail');
  assert.equal(status(''), 'unavailable', 'empty');
  assert.equal(status('を'), 'mismatch', 'single particle');
});

test('a neutral hold keeps an unseen skill new and keeps a seen skill due', () => {
  const state = newState(BASE);
  const held = recordHold(state, ['comp:request'], null, BASE)[0];
  assert.equal(held.seen, 0, 'a hold is not an attempt at recall');
  assert.equal(held.due, null);
  assert.ok(!dueSkillIds(state, BASE).includes('comp:request'));

  recordSuccess(state, ['comp:order'], 1500, BASE);
  const due = state.skills['comp:order'].due;
  recordHold(state, ['comp:order'], null, BASE + DAY_MS);
  assert.equal(state.skills['comp:order'].due, due, 'hold keeps the existing due date');
  assert.equal(state.skills['comp:order'].box, 1);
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
  const rec = recordSuccess(state, ['comp:request'], null, BASE)[0];
  assert.equal(rec.lastMs, null);
  assert.equal(rec.bestMs, null);
  assert.equal(rec.box, 0, 'unknown speed is not evidence of automatic recall');
  assert.equal(rec.due, BASE, 'unmeasured skill returns immediately');
  const practice = recordPractice(state, ['comp:request'], null, BASE)[0];
  assert.equal(practice.lastMs, null);
  assert.equal(practice.bestMs, null);
});

// A small DOM stand-in so the browser module can run under node --test without
// adding a dependency. It models only the surface app.js touches.
class FakeElement {
  constructor(id = '') {
    this.id = id;
    this.hidden = false;
    this.textContent = '';
    this.className = '';
    this.type = '';
    this.style = {};
    this.dataset = {};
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

function browserStub() {
  const elements = new Map();
  const element = (id) => {
    if (!elements.has(id)) elements.set(id, new FakeElement(id));
    return elements.get(id);
  };
  const views = ['home', 'session', 'summary', 'progress'].map((name) => element(`view-${name}`));
  const storage = new Map();
  const recognitions = [];
  const events = [];
  class FakeRecognition {
    constructor() {
      this.onresult = null;
      this.onerror = null;
      this.onend = null;
      recognitions.push(this);
    }
    start() {}
    abort() {}
  }
  globalThis.window = {
    SpeechRecognition: FakeRecognition,
    webkitSpeechRecognition: FakeRecognition,
    zettoAnalytics: { enabled: true, utm: {}, track: (name, data) => events.push({ name, data }) },
    scrollTo() {},
    confirm: () => true,
    setTimeout: () => 0,
  };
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
  return { element, recognitions, events };
}

function seedProduceSession() {
  const seeded = newState(BASE);
  const taskA = makeTask(seeded, { frameId: 'f-request', assignment: { obj: 'water' }, kind: 'produce' }, 0);
  const taskB = makeTask(seeded, { frameId: 'f-request', assignment: { obj: 'tea' }, kind: 'produce' }, 1);
  seeded.active = { tasks: [taskA, taskB], index: 0, results: [], startedAt: BASE, lastResult: null, seed: 0 };
  globalThis.localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded));
  return { taskA, taskB };
}

test('a failed recognition attempt never becomes a response-time measurement', async () => {
  const dom = browserStub();
  const { taskA } = seedProduceSession();
  await import('../product/app.js?axi112-main-failed');
  assert.equal(window.Zetto, undefined, 'source defaults to the production debug setting');
  dom.element('start-btn').click();
  dom.element('meet-next-btn').click();
  const recognition = dom.recognitions[dom.recognitions.length - 1];
  assert.ok(recognition && typeof recognition.onresult === 'function');
  recognition.onerror({});
  dom.element('said-btn').click();
  const record = JSON.parse(localStorage.getItem(STORAGE_KEY)).skills['comp:request'];
  assert.equal(record.lastMs, null, 'mic failure must not produce a measurement');
  assert.equal(record.bestMs, null);
  assert.equal(record.box, 0, 'no promotion from an attempt that produced no audio');
  const [event] = dom.events.filter(({ name }) => name === 'step_complete');
  assert.deepEqual(event?.data, {
    lesson: taskA.competency,
    kind: taskA.kind,
    frame: taskA.frame,
    outcome: 'success',
    ms_bucket: 'unknown',
  });
});

test('a delayed callback for a changed task is discarded without state mutation', async () => {
  const dom = browserStub();
  const { taskA } = seedProduceSession();
  await import('../product/app.js?axi112-main-stale');
  assert.equal(window.Zetto, undefined, 'source defaults to the production debug setting');
  dom.element('start-btn').click();
  dom.element('meet-next-btn').click();
  const recognition = dom.recognitions[dom.recognitions.length - 1];
  const delayedResult = recognition.onresult;

  dom.element('reveal-btn').click();
  dom.element('moveon-btn').click();
  const active = JSON.parse(localStorage.getItem(STORAGE_KEY)).active;
  assert.notEqual(active.tasks[active.index].key, taskA.key, 'the active task actually changed');
  const before = JSON.parse(localStorage.getItem(STORAGE_KEY));

  delayedResult({ results: [[{ transcript: taskA.utterance.kana }]] });
  const after = JSON.parse(localStorage.getItem(STORAGE_KEY));
  assert.deepEqual(after.skills, before.skills, 'stale callback must not record anything');
});
