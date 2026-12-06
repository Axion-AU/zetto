import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  MAX_SESSIONS,
  STATE_VERSION,
  STORAGE_KEY,
  finishSession,
  newState,
  progression,
  recordSuccess,
  startSession,
  validateState,
} from '../product/engine.js';
import { createProgressStorage } from '../product/progress-storage.js';

const now = 1_700_000_000_000;

function fakeStorage(initial = null) {
  let stored = initial;
  return {
    getItem(key) {
      assert.equal(key, STORAGE_KEY);
      return stored;
    },
    setItem(key, value) {
      assert.equal(key, STORAGE_KEY);
      stored = value;
    },
  };
}

test('v2 progress migrates without losing skills, the total count, or the active card', () => {
  const old = newState(now);
  old.version = 2;
  delete old.sessionCount;
  recordSuccess(old, ['comp:attention'], 1200, now);
  for (let i = 0; i <= MAX_SESSIONS; i += 1) {
    startSession(old, now + i);
    const session = finishSession(old, now + i);
    // v2 retained all its session records.
    if (i === MAX_SESSIONS) old.sessions.unshift({ ...session, id: 'older' });
  }
  startSession(old, now + 100);
  const migrated = validateState(old, now);
  assert.equal(migrated.version, STATE_VERSION);
  assert.deepEqual(migrated.skills, old.skills);
  assert.deepEqual(migrated.active, old.active);
  assert.equal(progression(migrated).sessions, MAX_SESSIONS + 1);
  assert.equal(migrated.sessions.length, MAX_SESSIONS);
  assert.equal(migrated.sessions.at(-1).id, old.sessions.at(-1).id);
  assert.equal(old.version, 2);
});

test('session history keeps the newest entries and preserves the lifetime count', () => {
  const state = newState(now);
  for (let i = 0; i <= MAX_SESSIONS; i += 1) {
    startSession(state, now + i);
    finishSession(state, now + i);
  }
  assert.equal(state.sessions.length, MAX_SESSIONS);
  assert.equal(state.sessions[0].endedAt, now + 1);
  assert.equal(progression(state).sessions, MAX_SESSIONS + 1);
  assert.equal(progression(validateState(state, now)).sessions, MAX_SESSIONS + 1);
});

test('damaged history entries cannot enter summaries or skew the chart', () => {
  const state = newState(now);
  state.sessions = [
    null,
    { endedAt: now, tasks: null, results: [] },
    { endedAt: now, medianMs: Infinity, produced: 'unknown', tasks: [null], results: [null] },
  ];
  const clean = validateState(state, now);
  assert.equal(clean.sessions.length, 1);
  assert.equal(clean.sessions[0].medianMs, null);
  assert.equal(clean.sessions[0].produced, 0);
  assert.deepEqual(clean.sessions[0].tasks, []);
  assert.deepEqual(clean.sessions[0].results, []);
});

test('concurrent tab saves preserve the first write and notify the stale tab', async () => {
  const storage = fakeStorage();
  const changes = [];
  let queue = Promise.resolve();
  const locks = {
    request(name, write) {
      assert.equal(name, STORAGE_KEY);
      queue = queue.then(write);
      return queue;
    },
  };
  const first = createProgressStorage({ storage: () => storage, locks, onChange: () => {} });
  const second = createProgressStorage({ storage: () => storage, locks, onChange: (state, reason) => changes.push({ state, reason }) });
  const firstState = first.load().state;
  const secondState = second.load().state;
  recordSuccess(firstState, ['comp:attention'], 1200, now);
  recordSuccess(secondState, ['comp:request'], 1200, now);
  first.save(firstState);
  second.save(secondState);
  await queue;
  assert.deepEqual(JSON.parse(storage.getItem(STORAGE_KEY)).skills, firstState.skills);
  assert.equal(changes[0].reason, 'conflict');
  assert.deepEqual(changes[0].state.skills, firstState.skills);
});

test('future-schema bytes survive a write or reset from an older page', () => {
  const bytes = JSON.stringify({ version: STATE_VERSION + 1, progress: 'future' });
  const storage = fakeStorage(bytes);
  const changes = [];
  const tab = createProgressStorage({ storage: () => storage, onChange: (_state, reason) => changes.push(reason) });
  assert.equal(tab.load().newer, true);
  tab.save(newState(now));
  assert.equal(storage.getItem(STORAGE_KEY), bytes);
  assert.deepEqual(changes, []);
});

test('a storage notification invalidates queued stale work and allows new progress', async () => {
  const storage = fakeStorage();
  const changes = [];
  let queue = Promise.resolve();
  const locks = {
    request(_name, write) {
      queue = queue.then(write);
      return queue;
    },
  };
  const tab = createProgressStorage({ storage: () => storage, locks, onChange: (state, reason) => changes.push({ state, reason }) });
  const local = tab.load().state;
  recordSuccess(local, ['comp:attention'], 1200, now);
  tab.save(local);
  const other = newState(now);
  recordSuccess(other, ['comp:request'], 1200, now);
  storage.setItem(STORAGE_KEY, JSON.stringify(other));
  tab.refresh();
  await queue;
  assert.equal(changes[0].reason, 'conflict');
  assert.deepEqual(JSON.parse(storage.getItem(STORAGE_KEY)).skills, other.skills);

  const current = changes[0].state;
  recordSuccess(current, ['comp:attention'], 1200, now);
  tab.save(current);
  await queue;
  assert.deepEqual(JSON.parse(storage.getItem(STORAGE_KEY)).skills, current.skills);
});
