// Persisted-record rules: migration, validation and session bounding.
//
// The browser supplies the raw JSON; nothing here touches localStorage or the
// DOM. A record that cannot be understood is rejected rather than guessed at,
// so a future schema change cannot silently turn into wrong progress.

import { MAX_BOX, MAX_SESSIONS, STATE_VERSION, newState } from './learning.js';

export const VALID_STEPS = Object.freeze(['meet', 'produce', 'recognition', 'feedback', 'remediate']);
export const VALID_OUTCOMES = Object.freeze(['success', 'fixed', 'miss', 'hold']);

export function isRecord(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function isCount(value) {
  return Number.isInteger(value) && value >= 0;
}

function validMs(value) {
  return value === null || (isFiniteNumber(value) && value >= 0);
}

function validResult(value, known) {
  return (
    isRecord(value) &&
    known.has(value.id) &&
    VALID_OUTCOMES.includes(value.outcome) &&
    validMs(value.ms) &&
    (value.at === undefined || isFiniteNumber(value.at))
  );
}

// Migrate a raw record to the current schema. Unknown ids are not resolved
// here; validation does that against the curriculum. A version this code does
// not understand returns null so the caller can leave the stored bytes alone.
export function migrateState(raw) {
  if (!isRecord(raw)) return null;
  const version = raw.version;
  if (version === STATE_VERSION) return { ...raw };
  if (version === undefined || version === null || version === 0 || (isFiniteNumber(version) && version < STATE_VERSION)) {
    return { ...raw, version: STATE_VERSION };
  }
  return null;
}

export function recordIsNewer(raw) {
  return isRecord(raw) && typeof raw.version === 'number' && raw.version > STATE_VERSION;
}

// Drop the oldest sessions past the cap. The newest entry is always retained.
export function boundSessions(sessions, max = MAX_SESSIONS) {
  if (!Array.isArray(sessions)) return [];
  return sessions.length > max ? sessions.slice(sessions.length - max) : sessions.slice();
}

function cleanSession(raw, known) {
  if (!isRecord(raw)) return null;
  if (!Array.isArray(raw.phraseIds) || !Array.isArray(raw.results)) return null;
  const phraseIds = raw.phraseIds.filter((id) => known.has(id));
  const results = raw.results.filter((result) => validResult(result, known));
  if (!isFiniteNumber(raw.startedAt) || !isFiniteNumber(raw.endedAt)) return null;
  const produced = results.filter((r) => r.outcome === 'success' || r.outcome === 'fixed').length;
  return {
    id: typeof raw.id === 'string' ? raw.id : 'session-' + raw.endedAt,
    date: typeof raw.date === 'string' ? raw.date : '',
    startedAt: raw.startedAt,
    endedAt: raw.endedAt,
    phraseIds,
    results,
    produced,
    medianMs: validMs(raw.medianMs) ? raw.medianMs : null,
  };
}

// Rebuild a trusted state object from an untrusted record. Malformed phrase
// rows are dropped individually; a malformed top-level shape starts fresh.
// This keeps one bad row from destroying an otherwise sound history.
export function validateState(raw, curriculum) {
  const migrated = migrateState(raw);
  if (!migrated) return newState();
  if (!isRecord(migrated.phrases)) return newState();

  const known = new Set(curriculum.phrases.map((p) => p.id));
  const state = newState(isFiniteNumber(migrated.createdAt) ? migrated.createdAt : Date.now());

  for (const [id, rec] of Object.entries(migrated.phrases)) {
    if (!known.has(id) || !isRecord(rec)) continue;
    // A fractional box is the specific corruption this guard exists for: boxes
    // are ladder indexes, not a continuous score.
    if (!Number.isInteger(rec.box) || rec.box < 0 || rec.box > MAX_BOX) continue;
    if (!isCount(rec.seen) || !isCount(rec.correct)) continue;
    if (!validMs(rec.due) || !validMs(rec.bestMs) || !validMs(rec.lastMs) || !validMs(rec.lastSeen)) continue;
    state.phrases[id] = {
      box: rec.box,
      due: rec.due,
      seen: rec.seen,
      correct: rec.correct,
      bestMs: rec.bestMs,
      lastMs: rec.lastMs,
      lastSeen: rec.lastSeen,
    };
  }

  if (isRecord(migrated.streak)) {
    const count = migrated.streak.count;
    state.streak = {
      count: isCount(count) ? count : 0,
      last: typeof migrated.streak.last === 'string' ? migrated.streak.last : null,
    };
  }

  if (Array.isArray(migrated.sessions)) {
    state.sessions = boundSessions(
      migrated.sessions.map((session) => cleanSession(session, known)).filter(Boolean)
    );
  }

  const active = migrated.active;
  if (isRecord(active) && Array.isArray(active.ids)) {
    const ids = active.ids.filter((id) => known.has(id));
    if (ids.length) {
      state.active = {
        ids,
        index: isCount(active.index) ? Math.min(active.index, ids.length - 1) : 0,
        step: VALID_STEPS.includes(active.step) ? active.step : 'meet',
        results: Array.isArray(active.results)
          ? active.results.filter((result) => validResult(result, known))
          : [],
        startedAt: isFiniteNumber(active.startedAt) ? active.startedAt : Date.now(),
        lastResult: validResult(active.lastResult, known) ? active.lastResult : null,
      };
    }
  }

  return state;
}
