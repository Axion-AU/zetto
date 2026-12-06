// Zetto's learning engine. No DOM, no storage, no network. Everything here is
// pure enough to run under `node --test`, which is where the scheduling rules
// are checked.

import { dayNumber } from './activation.js';

export const STORAGE_KEY = 'zetto.v1';
export const STATE_VERSION = 1;

// Box 0 is "seen but not yet secure". A correct answer moves the phrase along
// this ladder; a miss sends it back to the start and returns it tomorrow.
export const BOX_DAYS = Object.freeze([0, 1, 3, 7, 16, 35]);
export const MAX_BOX = BOX_DAYS.length - 1;
export const DAY_MS = 24 * 60 * 60 * 1000;

export const FAST_MS = 3000;
export const SLOW_MS = 8000;
export const NEW_PER_SESSION = 6;
export const SESSION_CAP = 8;
export const MIN_SESSION = 4;

export function newState(now = Date.now()) {
  return {
    version: STATE_VERSION,
    createdAt: now,
    phrases: {},
    sessions: [],
    streak: { count: 0, last: null },
    active: null,
  };
}

export function ensurePhrase(state, id) {
  if (!state.phrases[id]) {
    state.phrases[id] = {
      box: 0,
      due: null,
      seen: 0,
      correct: 0,
      bestMs: null,
      lastMs: null,
      lastSeen: null,
    };
  }
  return state.phrases[id];
}

export function getPhrase(state, id) {
  return state.phrases[id] || null;
}

function clampBox(box) {
  return Math.max(0, Math.min(MAX_BOX, box));
}

function daysForBox(box) {
  return BOX_DAYS[clampBox(box)];
}

// A correct answer under the slow threshold promotes the phrase. A slow but
// correct answer holds its position: the learner produced it, but not yet
// automatically. Either way it is scheduled forward from now.
export function applySuccess(state, id, ms, now = Date.now()) {
  const rec = ensurePhrase(state, id);
  const rounded = ms == null ? null : Math.round(ms);
  rec.seen += 1;
  rec.correct += 1;
  rec.lastMs = rounded;
  rec.lastSeen = now;
  if (rounded != null && (rec.bestMs == null || rounded < rec.bestMs)) rec.bestMs = rounded;
  // No measurement is not evidence of automatic recall, so the box holds.
  if (rounded != null && rounded <= SLOW_MS) rec.box = clampBox(rec.box + 1);
  rec.due = now + daysForBox(rec.box) * DAY_MS;
  return rec;
}

// A miss is a miss even if the learner fixes it on the retry. The phrase is
// reset and comes back tomorrow; the retry is recorded as practice only.
export function applyMiss(state, id, ms, now = Date.now()) {
  const rec = ensurePhrase(state, id);
  const rounded = ms == null ? null : Math.round(ms);
  rec.seen += 1;
  rec.box = 0;
  rec.due = now + DAY_MS;
  rec.lastMs = rounded;
  rec.lastSeen = now;
  return rec;
}

// "The mic misheard me" is a neutral hold. It records the attempt but does not
// move the box or the due date, so an imperfect recogniser cannot demote a
// phrase the learner actually knows.
export function applyHold(state, id, ms, now = Date.now()) {
  const rec = ensurePhrase(state, id);
  const rounded = ms == null ? null : Math.round(ms);
  // A hold is not an attempt at recall: it must not turn an unseen phrase into
  // a seen-but-unscheduled one, nor disturb the schedule of a seen phrase.
  rec.lastMs = rounded;
  rec.lastSeen = now;
  return rec;
}

// A successful retry after a miss. It improves the record (best time) without
// undoing the miss's schedule, which already returns the phrase tomorrow.
export function applyPractice(state, id, ms, now = Date.now()) {
  const rec = ensurePhrase(state, id);
  const rounded = ms == null ? null : Math.round(ms);
  rec.seen += 1;
  rec.correct += 1;
  rec.lastMs = rounded;
  rec.lastSeen = now;
  if (rounded != null && (rec.bestMs == null || rounded < rec.bestMs)) rec.bestMs = rounded;
  return rec;
}

export function dateKey(ms) {
  const d = new Date(ms);
  return (
    d.getFullYear() +
    '-' +
    String(d.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(d.getDate()).padStart(2, '0')
  );
}

function keyToMs(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
}

// Calendar-day arithmetic, not a fixed 24-hour step. `dayNumber` counts local
// calendar days; turning the previous count back into a local midnight keeps
// the streak intact when an offset changes between those two days.
function previousLocalDayKey(now) {
  const previous = dayNumber(now) - 1;
  const utc = new Date(previous * DAY_MS);
  return dateKey(new Date(utc.getUTCFullYear(), utc.getUTCMonth(), utc.getUTCDate()).getTime());
}

export function touchStreak(state, now = Date.now()) {
  if (!state.streak) state.streak = { count: 0, last: null };
  const today = dateKey(now);
  const streak = state.streak;
  if (streak.last === today) return streak;
  const yesterday = previousLocalDayKey(now);
  streak.count = streak.last === yesterday ? (streak.count || 0) + 1 : 1;
  streak.last = today;
  return streak;
}

export function dueIds(state, curriculum, now = Date.now()) {
  return curriculum.phrases
    .filter((phrase) => {
      const rec = state.phrases[phrase.id];
      return rec && rec.due != null && rec.due <= now;
    })
    .sort((a, b) => {
      const ra = state.phrases[a.id];
      const rb = state.phrases[b.id];
      return ra.due - rb.due || ra.box - rb.box;
    })
    .map((phrase) => phrase.id);
}

export function newIds(state, curriculum) {
  return curriculum.phrases
    .filter((phrase) => !state.phrases[phrase.id] || state.phrases[phrase.id].seen === 0)
    .map((phrase) => phrase.id);
}

export function weakestIds(state, curriculum, exclude = [], now = Date.now()) {
  const seen = new Set(exclude);
  return curriculum.phrases
    .filter((phrase) => {
      const rec = state.phrases[phrase.id];
      return rec && rec.seen > 0 && !seen.has(phrase.id);
    })
    .sort((a, b) => {
      const ra = state.phrases[a.id];
      const rb = state.phrases[b.id];
      const dueA = ra.due == null ? Number.POSITIVE_INFINITY : ra.due;
      const dueB = rb.due == null ? Number.POSITIVE_INFINITY : rb.due;
      return ra.box - rb.box || dueA - dueB || (ra.lastSeen || 0) - (rb.lastSeen || 0);
    })
    .map((phrase) => phrase.id);
}

// Due reviews first, then up to six new phrases, then the weakest phrases to
// fill the session. A first session therefore has six cards; eight is the cap
// when reviews are waiting.
export function buildQueue(state, curriculum, now = Date.now(), cap = SESSION_CAP) {
  const queue = [];
  const due = dueIds(state, curriculum, now);
  queue.push(...due.slice(0, cap));

  if (queue.length < cap) {
    const fresh = newIds(state, curriculum).slice(0, NEW_PER_SESSION);
    queue.push(...fresh.slice(0, cap - queue.length));
  }

  if (queue.length < cap) {
    const weak = weakestIds(state, curriculum, queue, now);
    queue.push(...weak.slice(0, cap - queue.length));
  }

  return queue.slice(0, cap);
}

export function startSession(state, curriculum, now = Date.now()) {
  const ids = buildQueue(state, curriculum, now);
  state.active = ids.length
    ? { ids, index: 0, step: 'meet', results: [], startedAt: now, lastResult: null }
    : null;
  return state.active;
}

export function pushResult(state, result) {
  if (!state.active) return null;
  state.active.results.push(result);
  state.active.index = Math.min(state.active.results.length, state.active.ids.length);
  state.active.lastResult = null;
  state.active.step = 'meet';
  return result;
}

export function finishSession(state, now = Date.now(), { completed = true } = {}) {
  const active = state.active;
  if (!active) return null;
  const results = active.results.slice();
  const produced = results.filter((r) => r.outcome === 'success' || r.outcome === 'fixed');
  const times = produced.map((r) => r.ms).filter((ms) => typeof ms === 'number');
  const session = {
    id: 'session-' + now,
    date: dateKey(now),
    startedAt: active.startedAt,
    endedAt: now,
    phraseIds: active.ids.slice(),
    results,
    produced: produced.length,
    medianMs: median(times),
  };
  state.sessions.push(session);
  state.active = null;
  if (completed) touchStreak(state, now);
  return session;
}

export function median(values) {
  const nums = values.filter((v) => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b);
  if (!nums.length) return null;
  const mid = Math.floor(nums.length / 2);
  return nums.length % 2 ? nums[mid] : Math.round((nums[mid - 1] + nums[mid]) / 2);
}

export function speakableCount(state) {
  return Object.values(state.phrases).filter((rec) => rec.correct > 0).length;
}

export function dueCount(state, now = Date.now()) {
  return Object.values(state.phrases).filter((rec) => rec.due != null && rec.due <= now).length;
}

export function isDue(rec, now = Date.now()) {
  return Boolean(rec && rec.due != null && rec.due <= now);
}

export function lessonProgress(state, lesson) {
  const total = lesson.phrases.length;
  const said = lesson.phrases.filter((p) => {
    const rec = state.phrases[p.id];
    return rec && rec.correct > 0;
  }).length;
  const due = lesson.phrases.filter((p) => isDue(state.phrases[p.id])).length;
  return { total, said, due, ratio: total ? said / total : 0 };
}

export function returnReason(state, curriculum, now = Date.now()) {
  const due = dueCount(state, now);
  if (due > 0) return `${plural(due, 'phrase')} due now. Clear ${due === 1 ? 'it' : 'them'} before new ones.`;
  const fresh = newIds(state, curriculum).length;
  if (fresh > 0) return `${plural(fresh, 'new phrase')} waiting. A fresh session takes about five minutes.`;
  if (state.sessions.length > 0) return 'Everything is scheduled. A short session will bring the weakest phrases forward.';
  return 'Start with six phrases. Nothing to install, nothing to sign up for.';
}

export function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

export function formatMs(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '—';
  return (ms / 1000).toFixed(1) + 's';
}

export function describeTime(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '';
  if (ms <= FAST_MS) return 'Automatic. That came out without hunting for it.';
  if (ms <= SLOW_MS) return 'Retrieved, but not yet automatic. It will come back sooner.';
  return 'Still being assembled. It stays at this level and returns sooner.';
}

/* ---------------------------------------------------------- speech check */

// A recogniser can write the same Japanese in kanji, kana or katakana, and it
// can drop a particle. These forms are folded together before comparison so a
// correct answer is not marked wrong for a spelling difference. A *different*
// word is not folded: 水 and 茶 must stay different.
const KANJI_READINGS = Object.freeze({
  新: 'しん', 幹: 'かん', 線: 'せん', 番: 'ばん',
  大: 'だい', 丈: 'じょう', 夫: 'ぶ',
  勉: 'べん', 強: 'きょう', 日: 'に', 本: 'ほん', 語: 'ご',
  切: 'き', 符: 'ぷ', 東: 'とう', 京: 'きょう', 行: 'い',
  電: 'でん', 車: 'しゃ', 渋: 'しぶ', 谷: 'や', 止: 'と',
  道: 'みち', 迷: 'まよ', 助: 'たす', 英: 'えい',
  何: 'なん', 水: 'みず', 払: 'はら', 袋: 'ふくろ',
  私: 'わたし', 来: 'き', 人: 'じん', 少: 'すこ', 話: 'はな',
  度: 'ど', 名: 'な', 前: 'まえ', 駅: 'えき', 買: 'か',
});

const PARTICLES = /[をはが]/g;

export function normalizeSpeech(value) {
  return String(value || '')
    .normalize('NFKC')
    .replace(/[\u30a1-\u30f6]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0x60))
    .toLowerCase()
    .replace(/[\s。、．・！？!?.,'"’“”〜~ー]/g, '');
}

function readingForm(value) {
  return String(value || '').replace(/[\u4e00-\u9fff]/g, (char) => KANJI_READINGS[char] || char);
}

function withoutParticles(value) {
  return String(value || '').replace(PARTICLES, '');
}

function acceptableForms(phrase) {
  const forms = [];
  for (const raw of [phrase.kana, phrase.romaji]) {
    const text = normalizeSpeech(raw);
    if (text) forms.push({ text, key: withoutParticles(readingForm(text)) });
  }
  return forms;
}

function near(left, right, min) {
  if (!left || !right) return false;
  if (left === right) return true;
  const short = Math.min(left.length, right.length);
  return short >= min && (left.includes(right) || right.includes(left));
}

// The ways a recogniser can write the same content: as heard, with kanji read
// as kana, and with particles dropped. A content unit is only satisfied when
// the whole unit appears, so a short tail cannot stand in for a missing word.
function contentForms(value) {
  const text = normalizeSpeech(value);
  if (!text) return [];
  const reading = readingForm(text);
  return [...new Set([text, reading, withoutParticles(reading)])];
}

function containsContent(heardForms, form) {
  return heardForms.some((heard) => near(heard, form, form.length));
}

// Returns match, mismatch or unavailable. A match needs either the whole phrase
// on one surface (kana or romaji) or every chunk of its distinguishing content.
// On a mismatch it names the chunks that were absent.
export function checkTranscript(transcript, phrase) {
  const heard = normalizeSpeech(transcript);
  const expected = phrase ? phrase.kana : '';
  if (!heard || !phrase) return { status: 'unavailable', heard, expected, missing: [] };

  const heardForms = contentForms(heard);
  const wholeForms = acceptableForms(phrase).flatMap((form) => contentForms(form.text));
  const whole = wholeForms.some((form) => heardForms.includes(form));

  const chunks = phrase.chunks || [];
  const missing = [];
  for (const chunk of chunks) {
    const forms = contentForms(chunk);
    if (!forms.some((form) => containsContent(heardForms, form))) missing.push(chunk);
  }

  if (whole || (chunks.length > 0 && missing.length === 0)) {
    return { status: 'match', heard, expected, missing: [] };
  }
  return { status: 'mismatch', heard, expected, missing };
}

export function validateState(raw, curriculum) {
  if (!raw || typeof raw !== 'object') return newState();
  if (raw.version !== STATE_VERSION) return newState();
  const known = new Set(curriculum.phrases.map((p) => p.id));
  const state = {
    version: STATE_VERSION,
    createdAt: Number(raw.createdAt) || Date.now(),
    phrases: {},
    sessions: Array.isArray(raw.sessions) ? raw.sessions : [],
    streak: raw.streak && typeof raw.streak === 'object' ? raw.streak : { count: 0, last: null },
    active: null,
  };
  for (const [id, rec] of Object.entries(raw.phrases || {})) {
    if (!known.has(id) || !rec || typeof rec !== 'object') continue;
    state.phrases[id] = {
      box: clampBox(Number(rec.box) || 0),
      due: Number.isFinite(rec.due) ? rec.due : null,
      seen: Number(rec.seen) || 0,
      correct: Number(rec.correct) || 0,
      bestMs: Number.isFinite(rec.bestMs) ? rec.bestMs : null,
      lastMs: Number.isFinite(rec.lastMs) ? rec.lastMs : null,
      lastSeen: Number.isFinite(rec.lastSeen) ? rec.lastSeen : null,
    };
  }
  const active = raw.active;
  if (active && Array.isArray(active.ids) && active.ids.length) {
    const ids = active.ids.filter((id) => known.has(id));
    if (ids.length) {
      state.active = {
        ids,
        index: Math.max(0, Math.min(Number(active.index) || 0, ids.length - 1)),
        step: ['meet', 'produce', 'recognition', 'feedback', 'remediate'].includes(active.step)
          ? active.step
          : 'meet',
        results: Array.isArray(active.results) ? active.results : [],
        startedAt: Number(active.startedAt) || Date.now(),
        lastResult: active.lastResult && typeof active.lastResult === 'object' ? active.lastResult : null,
      };
    }
  }
  return state;
}
