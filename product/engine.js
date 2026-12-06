// Zetto's learning engine. No DOM, no storage, no network: every rule here is
// pure and runs under `node --test`.
//

import { dayNumber } from './activation.js';

// Progression is over skills (lexemes, grammar, competencies), not phrases. A
// phrase is one surface form a competency can take. The Adaptive Coach seam is
// the state contract at the bottom: stage, latency bands, struggle counts and
// the weekly audit are computed locally and can be injected into a hosted
// coach without changing this module.

import {
  competencies,
  competencyById,
  framesByCompetency,
  frameById,
  grammarById,
  lexemeById,
  phrases,
  scenarioById,
  scenarios,
} from './curriculum.js';

export const STORAGE_KEY = 'zetto.v2';
export const STATE_VERSION = 3;
export const MAX_SESSIONS = 50;

export const BOX_DAYS = Object.freeze([0, 1, 3, 7, 16, 35]);
export const MAX_BOX = BOX_DAYS.length - 1;
export const DAY_MS = 24 * 60 * 60 * 1000;

export const FAST_MS = 3000;
export const SLOW_MS = 8000;
export const SESSION_CAP = 6;
export const NEW_PER_SESSION = 6;
export const MASTERY_AT = 0.3;

// Adaptive Coach telemetry bands, measured across a run of turns rather than a
// single utterance. Tighten these only with device evidence.
export const LATENCY = Object.freeze({ fast: 1500, steady: 3000, hesitant: 5000 });

const KANJI_READINGS = Object.freeze({
  新: 'しん', 幹: 'かん', 線: 'せん', 番: 'ばん', 大: 'だい', 丈: 'じょう', 夫: 'ぶ',
  勉: 'べん', 強: 'きょう', 日: 'に', 本: 'ほん', 語: 'ご', 切: 'き', 符: 'ぷ',
  東: 'とう', 京: 'きょう', 行: 'い', 電: 'でん', 車: 'しゃ', 渋: 'しぶ', 谷: 'や',
  道: 'みち', 迷: 'まよ', 助: 'たす', 英: 'えい', 何: 'なん', 水: 'みず', 払: 'はら',
  袋: 'ふくろ', 私: 'わたし', 来: 'き', 人: 'じん', 少: 'すこ', 話: 'はな', 度: 'ど',
  名: 'な', 前: 'まえ', 駅: 'えき', 買: 'か', 茶: 'ちゃ', 現: 'げん', 金: 'きん',
  出: 'で', 口: 'くち', 学: 'がく', 生: 'せい', 先: 'せん', 宿: 'しゅく', 止: 'と',
  高: 'こう', 食: 'しょく', 物: 'ぶつ', 飲: 'の', 返: 'かえ',
});

const WORD_READINGS = Object.freeze({
  切符: 'きっぷ', 現金: 'げんきん', 出口: 'でぐち', 迷いました: 'まよいました',
  話せます: 'はなせます', 話せますか: 'はなせますか', 行きたい: 'いきたい',
  大丈夫: 'だいじょうぶ', 何番線: 'なんばんせん', 日本語: 'にほんご',
  勉強: 'べんきょう', 学生: 'がくせい', 先生: 'せんせい', 新幹線: 'しんかんせん',
  お水: 'おみず', お茶: 'おちゃ', 少し: 'すこし', 名前: 'なまえ',
});

const PARTICLES = /[をはが]/g;

export function normalizeSpeech(value) {
  return String(value || '')
    .normalize('NFKC')
    .replace(/[\u30a1-\u30f6]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0x60))
    .toLowerCase()
    .replace(/[\s。、．・！？!?.,'"’“”〜~ー]/g, '');
}

export function readingForm(value) {
  let text = String(value || '');
  for (const [word, reading] of Object.entries(WORD_READINGS)) {
    text = text.split(word).join(reading);
  }
  return text.replace(/[\u4e00-\u9fff]/g, (char) => KANJI_READINGS[char] || char);
}

export function withoutParticles(value) {
  return String(value || '').replace(PARTICLES, '');
}

function near(left, right, min = 2) {
  if (!left || !right) return false;
  if (left === right) return true;
  const short = Math.min(left.length, right.length);
  return short >= min && (left.includes(right) || right.includes(left));
}

function surfacesForLexeme(id) {
  const lexeme = lexemeById.get(id);
  if (!lexeme) return [];
  const out = new Set();
  for (const raw of [lexeme.kana, lexeme.romaji, readingForm(lexeme.kana)]) {
    const value = normalizeSpeech(raw);
    if (value) out.add(value);
  }
  return [...out];
}

function presentIn(heard, heardReading, surfaces) {
  return surfaces.some((surface) => {
    if (heard === surface || heardReading === surface) return true;
    if (heard.includes(surface) || heardReading.includes(surface)) return true;
    return near(heard, surface, 3) || near(heardReading, surface, 3);
  });
}

/* ------------------------------------------------------------------ state */

export function newState(now = Date.now()) {
  return {
    version: STATE_VERSION,
    createdAt: now,
    skills: {},
    sessions: [],
    sessionCount: 0,
    streak: { count: 0, last: null },
    active: null,
    settings: { voiceUri: null, rate: 0.9, neural: false },
  };
}

export function ensureSkill(state, id) {
  if (!state.skills[id]) {
    state.skills[id] = {
      box: 0, due: null, seen: 0, correct: 0, struggle: 0,
      bestMs: null, lastMs: null, lastSeen: null,
    };
  }
  return state.skills[id];
}

export function getSkill(state, id) {
  return state.skills[id] || null;
}

function clampBox(box) {
  return Math.max(0, Math.min(MAX_BOX, box));
}

function daysForBox(box) {
  return BOX_DAYS[clampBox(box)];
}

export function recordSuccess(state, skillIds, ms, now = Date.now()) {
  const rounded = ms == null ? null : Math.round(ms);
  for (const id of skillIds) {
    const rec = ensureSkill(state, id);
    rec.seen += 1;
    rec.correct += 1;
    rec.struggle = Math.max(0, rec.struggle - 1);
    rec.lastMs = rounded;
    rec.lastSeen = now;
    if (rounded != null && (rec.bestMs == null || rounded < rec.bestMs)) rec.bestMs = rounded;
    // No measurement is not evidence of automatic recall, so the box holds.
    if (rounded != null && rounded <= SLOW_MS) rec.box = clampBox(rec.box + 1);
    rec.due = now + daysForBox(rec.box) * DAY_MS;
  }
  return skillIds.map((id) => state.skills[id]);
}

export function recordMiss(state, skillIds, ms, now = Date.now()) {
  const rounded = ms == null ? null : Math.round(ms);
  for (const id of skillIds) {
    const rec = ensureSkill(state, id);
    rec.seen += 1;
    rec.box = 0;
    rec.struggle += 1;
    rec.due = now + DAY_MS;
    rec.lastMs = rounded;
    rec.lastSeen = now;
  }
  return skillIds.map((id) => state.skills[id]);
}

export function recordHold(state, skillIds, ms, now = Date.now()) {
  const rounded = ms == null ? null : Math.round(ms);
  for (const id of skillIds) {
    const rec = ensureSkill(state, id);
    // A hold is not an attempt at recall: it must not turn an unseen skill into
    // a seen-but-unscheduled one, nor disturb the schedule of a seen skill.
    rec.lastMs = rounded;
    rec.lastSeen = now;
  }
  return skillIds.map((id) => state.skills[id]);
}

export function recordPractice(state, skillIds, ms, now = Date.now()) {
  const rounded = ms == null ? null : Math.round(ms);
  for (const id of skillIds) {
    const rec = ensureSkill(state, id);
    rec.seen += 1;
    rec.correct += 1;
    rec.lastMs = rounded;
    rec.lastSeen = now;
    if (rounded != null && (rec.bestMs == null || rounded < rec.bestMs)) rec.bestMs = rounded;
  }
  return skillIds.map((id) => state.skills[id]);
}

export function skillMastery(rec) {
  if (!rec || !rec.seen) return 0;
  const penalty = Math.min(0.45, (rec.struggle || 0) * 0.12);
  const credit = rec.correct > 0 ? 0.1 : 0;
  return Math.max(0, Math.min(1, rec.box / MAX_BOX + credit - penalty));
}

export function isMastered(state, skillId) {
  return skillMastery(getSkill(state, skillId)) >= MASTERY_AT;
}

export function latencyBand(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return 'unknown';
  if (ms < LATENCY.fast) return 'fast';
  if (ms < LATENCY.steady) return 'steady';
  if (ms < LATENCY.hesitant) return 'hesitant';
  return 'scaffold';
}

export function coachStage(state) {
  const mastered = competencies.filter((item) => isMastered(state, `comp:${item.id}`)).length;
  if (mastered < 5) return 'crawl';
  if (mastered < 12) return 'walk';
  if (mastered < 20) return 'run';
  return 'fly';
}

export function stageProfile(stage) {
  return {
    crawl: { label: 'Crawl', inputOutput: '60:40', scaffold: 'full', hintAfterMs: 5000 },
    walk: { label: 'Walk', inputOutput: '40:60', scaffold: 'partial', hintAfterMs: 3000 },
    run: { label: 'Run', inputOutput: '10:90', scaffold: 'light', hintAfterMs: 2000 },
    fly: { label: 'Fly', inputOutput: '0:100', scaffold: 'none', hintAfterMs: 0 },
  }[stage] || { label: 'Crawl', inputOutput: '60:40', scaffold: 'full', hintAfterMs: 5000 };
}

export function competencyReady(state, competencyId) {
  const competency = competencyById.get(competencyId);
  if (!competency) return false;
  return competency.prereq.every((id) => isMastered(state, `comp:${id}`));
}

export function dueSkillIds(state, now = Date.now()) {
  return Object.entries(state.skills)
    .filter(([, rec]) => rec.due != null && rec.due <= now && rec.seen > 0)
    .sort((a, b) => a[1].due - b[1].due || a[1].box - b[1].box)
    .map(([id]) => id);
}

export function dueCount(state, now = Date.now()) {
  return dueSkillIds(state, now).length;
}

export function speakableCount(state) {
  return competencies.filter((item) => isMastered(state, `comp:${item.id}`)).length;
}

export function lexemeCount(state) {
  return [...lexemeById.keys()].filter((id) => isMastered(state, `lex:${id}`)).length;
}

export function dateKey(ms) {
  const d = new Date(ms);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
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
  if (state.streak.last === today) return state.streak;
  const yesterday = previousLocalDayKey(now);
  state.streak.count = state.streak.last === yesterday ? (state.streak.count || 0) + 1 : 1;
  state.streak.last = today;
  return state.streak;
}

export function median(values) {
  const nums = values.filter((v) => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b);
  if (!nums.length) return null;
  const mid = Math.floor(nums.length / 2);
  return nums.length % 2 ? nums[mid] : Math.round((nums[mid - 1] + nums[mid]) / 2);
}

export function formatMs(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '—';
  return (ms / 1000).toFixed(1) + 's';
}

export function describeTime(ms) {
  const band = latencyBand(ms);
  return {
    fast: 'Automatic. That came out without hunting for it.',
    steady: 'Retrieved, but not yet automatic. It will come back sooner.',
    hesitant: 'Still being assembled. It stays at this level and returns sooner.',
    scaffold: 'You needed the scaffold. The pattern comes back tomorrow.',
    unknown: '',
  }[band];
}

/* ------------------------------------------------------------ task making */

export function makeUtterance(frame, assignment) {
  const full = { ...Object.fromEntries(frame.lexemes.map((id) => [id, id])), ...(assignment || {}) };
  const field = (template, name) =>
    String(template).replace(/\{([a-z]+)\}/g, (whole, key) => {
      const lexeme = lexemeById.get(full[key]);
      return lexeme ? String(lexeme[name]) : whole;
    });
  const lexemeIds = [...frame.lexemes, ...Object.values(full).filter((id) => !frame.lexemes.includes(id))];
  return {
    frame: frame.id,
    competency: frame.competency,
    assignment: full,
    lexemeIds: [...new Set(lexemeIds)],
    grammar: frame.grammar.slice(),
    kana: field(frame.kana, 'kana'),
    romaji: field(frame.romaji, 'romaji'),
    en: field(frame.en, 'en'),
    chunks: frame.chunks.map((chunk) => field(chunk, 'kana')),
  };
}

export function skillIdsFor(utterance) {
  return [
    `comp:${utterance.competency}`,
    ...utterance.lexemeIds.map((id) => `lex:${id}`),
    ...utterance.grammar.map((id) => `gram:${id}`),
  ];
}

function surfacesForFrame(frame) {
  const sources = [...frame.lexemes, ...Object.values(frame.slots).flat()];
  return [...new Set(sources.flatMap(surfacesForLexeme))];
}

function distractors(utterance, seed, count = 2) {
  const pool = phrases.filter((item) => item.en !== utterance.en);
  const chosen = [];
  let at = seed % pool.length;
  while (chosen.length < count && chosen.length < pool.length) {
    const candidate = pool[at % pool.length];
    if (!chosen.includes(candidate.en)) chosen.push(candidate.en);
    at += 1;
  }
  return chosen;
}

// A task is generated, not looked up. `open` slots accept any known option, so
// free speech has more than one correct answer.
export function makeTask(state, spec, seed = 0) {
  const frame = frameById.get(spec.frameId);
  if (!frame) return null;
  const assignment = { ...(spec.assignment || {}) };
  const utterance = makeUtterance(frame, assignment);
  const groups = [
    ...frame.lexemes.map((id) => ({ label: lexemeById.get(id).en, surfaces: surfacesForLexeme(id), pinned: true })),
    ...Object.entries(frame.slots).map(([slot, options]) => {
      const selected = assignment[slot] || options[seed % options.length];
      assignment[slot] = selected;
      return {
        label: spec.open ? `any ${slot}` : lexemeById.get(selected).en,
        surfaces: spec.open ? options.flatMap(surfacesForLexeme) : surfacesForLexeme(selected),
        pinned: !spec.open,
        options: options.slice(),
        selected,
      };
    }),
  ];
  // Only required markers create speech groups. Soft markers stay in the
  // taught grammar. Each group accepts any spelling listed in markers.
  for (const id of utterance.grammar) {
    const rule = grammarById.get(id);
    if (!rule?.markers.length) continue;
    groups.push({
      label: rule.markers[0],
      surfaces: rule.markers.map((marker) => normalizeSpeech(marker)),
      pinned: true,
      kind: 'grammar',
    });
  }
  const finalUtterance = makeUtterance(frame, assignment);
  const markers = utterance.grammar.flatMap((id) => grammarById.get(id).markers.map((m) => normalizeSpeech(m)));
  const soft = utterance.grammar.flatMap((id) => grammarById.get(id).soft.map((m) => normalizeSpeech(m)));
  const confusables = groups
    .filter((group) => group.pinned && group.options)
    .flatMap((group) =>
      group.options
        .filter((id) => id !== group.selected)
        .map((id) => ({ id, label: lexemeById.get(id).en, surfaces: surfacesForLexeme(id) }))
    );
  const kind = spec.kind || 'produce';
  const task = {
    key: `${kind}:${frame.id}:${seed}`,
    kind,
    competency: frame.competency,
    frame: frame.id,
    assignment,
    open: spec.open === true,
    utterance: finalUtterance,
    groups,
    markers,
    soft,
    confusables,
    stage: coachStage(state),
    seed,
  };
  if (kind === 'comprehend') {
    const all = [finalUtterance.en, ...distractors(finalUtterance, seed + 1)];
    const rotate = seed % all.length;
    task.options = all.map((text, index) => ({ text, correct: index === rotate }));
    task.answer = all[rotate];
    // Rotate the utterance meaning so the right answer is not always first.
    task.utterance = { ...finalUtterance, en: task.answer };
  }
  if (kind === 'transfer') {
    task.scenario = spec.scenarioId || null;
    task.beat = spec.beat || null;
  }
  return task;
}

export function checkProduction(transcript, task) {
  const heard = normalizeSpeech(transcript);
  if (!heard || !task) return { status: 'unavailable', heard, expected: task ? task.utterance.kana : '' };
  const heardReading = readingForm(heard);
  const missing = [];
  for (const group of task.groups) {
    if (!presentIn(heard, heardReading, group.surfaces)) missing.push(group.label);
  }
  if (!missing.length) return { status: 'match', heard, expected: task.utterance.kana, missing: [], conflicts: [] };
  const conflicts = task.confusables
    .filter((item) => presentIn(heard, heardReading, item.surfaces))
    .map((item) => ({ id: item.id, label: item.label }));
  return { status: 'mismatch', heard, expected: task.utterance.kana, missing, conflicts };
}

export function checkComprehension(choice, task) {
  if (!task || task.kind !== 'comprehend') return { correct: false };
  const selected = task.options[choice];
  return { correct: Boolean(selected && selected.correct), answer: task.answer };
}

/* --------------------------------------------------------------- sessions */

function competencyTasks(state, competencyId, seed) {
  return framesByCompetency.get(competencyId) || [];
}

function taskFromCompetency(state, competencyId, kind, seed, open = false, extra = {}) {
  const frames = competencyTasks(state, competencyId, seed);
  if (!frames.length) return null;
  const frame = frames[seed % frames.length];
  const opts = frame.slots;
  const assignment = {};
  for (const [slot, options] of Object.entries(opts)) {
    assignment[slot] = options[(seed + Object.keys(opts).length) % options.length];
  }
  return makeTask(state, { kind, frameId: frame.id, assignment, open, ...extra }, seed);
}

export function buildSession(state, now = Date.now(), cap = SESSION_CAP) {
  const tasks = [];
  const used = new Set();
  let seed = (now / DAY_MS) | 0;

  const due = dueSkillIds(state, now);
  for (const skillId of due) {
    if (tasks.length >= cap) break;
    const [prefix, id] = skillId.split(':');
    if (!['comp', 'lex', 'gram'].includes(prefix)) continue;
    let competencyId = prefix === 'comp' ? id : null;
    if (!competencyId && prefix === 'lex') competencyId = (curriculumLexCompetencies.get(id) || [])[0];
    if (!competencyId && prefix === 'gram') competencyId = grammarCompetencies.get(id);
    if (!competencyId || used.has(competencyId)) continue;
    const kind = skillMastery(getSkill(state, skillId)) >= 0.3 ? 'produce' : 'comprehend';
    const task = taskFromCompetency(state, competencyId, kind, seed + tasks.length);
    if (task) { tasks.push(task); used.add(competencyId); }
  }

  // Leave one slot for generalisation or transfer once the learner has
  // something mastered: a session should never be only new material.
  const reserve = competencies.some((item) => isMastered(state, `comp:${item.id}`)) ? 1 : 0;
  const fresh = competencies.filter(
    (item) => !state.skills[`comp:${item.id}`] && competencyReady(state, item.id)
  );
  for (const item of fresh) {
    if (tasks.length >= Math.min(cap, NEW_PER_SESSION) - reserve) break;
    if (used.has(item.id)) continue;
    const kind = tasks.length % 2 === 0 ? 'comprehend' : 'produce';
    const task = taskFromCompetency(state, item.id, kind, seed + tasks.length);
    if (task) { tasks.push(task); used.add(item.id); }
  }

  const mastered = competencies.filter((item) => isMastered(state, `comp:${item.id}`));
  const advanced = new Set();
  for (const item of mastered) {
    if (tasks.length >= cap) break;
    if (advanced.has(item.id)) continue;
    const task = taskFromCompetency(state, item.id, 'generalise', seed + tasks.length, true);
    if (task) { tasks.push(task); advanced.add(item.id); }
  }

  const stage = coachStage(state);
  if (stage !== 'crawl') {
    for (const scenario of scenarios) {
      if (tasks.length >= cap) break;
      const beats = scenario.beats.filter(
        (beat) => beat.by === 'learner' && isMastered(state, `comp:${beat.competency}`) && !used.has(beat.competency)
      );
      if (!beats.length) continue;
      const beat = beats[seed % beats.length];
      const task = taskFromCompetency(state, beat.competency, 'transfer', seed + tasks.length, true, {
        scenarioId: scenario.id,
        beat: { by: 'learner', prompt: beat.prompt, scenario: scenario.title },
      });
      if (task) { tasks.push(task); used.add(beat.competency); }
    }
  }

  return tasks.slice(0, cap);
}

// Built once at module load from the curriculum, kept local so task building
// never scans the whole graph on every card.
const curriculumLexCompetencies = new Map();
for (const phrase of phrases) {
  for (const id of phrase.assignment ? Object.values(phrase.assignment) : []) {
    if (!curriculumLexCompetencies.has(id)) curriculumLexCompetencies.set(id, []);
    if (!curriculumLexCompetencies.get(id).includes(phrase.competency)) {
      curriculumLexCompetencies.get(id).push(phrase.competency);
    }
  }
}
const grammarCompetencies = new Map();
for (const competency of competencies) {
  for (const frame of framesByCompetency.get(competency.id) || []) {
    for (const id of frame.grammar) {
      if (!grammarCompetencies.has(id)) grammarCompetencies.set(id, competency.id);
    }
    for (const id of frame.lexemes) {
      if (!curriculumLexCompetencies.has(id)) curriculumLexCompetencies.set(id, []);
      if (!curriculumLexCompetencies.get(id).includes(competency.id)) {
        curriculumLexCompetencies.get(id).push(competency.id);
      }
    }
  }
}

export function startSession(state, now = Date.now()) {
  const tasks = buildSession(state, now);
  state.active = tasks.length
    ? { tasks, index: 0, results: [], startedAt: now, lastResult: null, seed: (now / DAY_MS) | 0 }
    : null;
  return state.active;
}

export function currentTask(state) {
  const active = state.active;
  if (!active) return null;
  return active.tasks[active.index] || null;
}

export function pushResult(state, result) {
  if (!state.active) return null;
  state.active.results.push(result);
  state.active.index = Math.min(state.active.results.length, state.active.tasks.length);
  state.active.lastResult = null;
  return result;
}

export function finishSession(state, now = Date.now(), { completed = true } = {}) {
  const active = state.active;
  if (!active) return null;
  const results = active.results.slice();
  const produced = results.filter((r) => r.outcome === 'success' || r.outcome === 'fixed');
  const times = produced.map((r) => r.ms).filter((ms) => typeof ms === 'number');
  const byKind = {};
  for (const result of results) byKind[result.kind] = (byKind[result.kind] || 0) + 1;
  const session = {
    id: 'session-' + now,
    date: dateKey(now),
    startedAt: active.startedAt,
    endedAt: now,
    tasks: active.tasks.map((task) => ({ key: task.key, kind: task.kind, competency: task.competency, frame: task.frame, scenario: task.scenario || null })),
    results,
    produced: produced.length,
    medianMs: median(times),
    stage: coachStage(state),
    byKind,
  };
  state.sessionCount = Math.max(state.sessionCount || 0, state.sessions.length) + 1;
  state.sessions.push(session);
  if (state.sessions.length > MAX_SESSIONS) state.sessions.splice(0, state.sessions.length - MAX_SESSIONS);
  state.active = null;
  if (completed) touchStreak(state, now);
  return session;
}

/* --------------------------------------------------------------- coaching */

export function weeklyAudit(state, now = Date.now()) {
  const since = now - 7 * DAY_MS;
  const recent = state.sessions.filter((session) => (session.endedAt || 0) >= since);
  const produced = recent.reduce((sum, session) => sum + (session.produced || 0), 0);
  const times = recent.map((session) => session.medianMs).filter((ms) => typeof ms === 'number');
  const weak = Object.entries(state.skills)
    .filter(([, rec]) => rec.seen > 0)
    .sort((a, b) => skillMastery(a[1]) - skillMastery(b[1]) || (b[1].struggle || 0) - (a[1].struggle || 0))
    .slice(0, 3)
    .map(([id]) => id);
  return {
    stage: coachStage(state),
    sessions: recent.length,
    produced,
    medianMs: median(times),
    trend: times.length >= 2 ? times[times.length - 1] - times[0] : null,
    weak,
    focus: weak[0] || competencies.find((item) => competencyReady(state, item.id) && !isMastered(state, `comp:${item.id}`))?.id || null,
  };
}

export function progression(state) {
  const mastered = competencies.filter((item) => isMastered(state, `comp:${item.id}`));
  const available = competencies.filter((item) => competencyReady(state, item.id) && !isMastered(state, `comp:${item.id}`));
  const scenariosReady = scenarios.filter((scenario) =>
    scenario.beats.filter((beat) => beat.by === 'learner').every((beat) => isMastered(state, `comp:${beat.competency}`))
  );
  return {
    stage: coachStage(state),
    profile: stageProfile(coachStage(state)),
    competenciesMastered: mastered.length,
    competenciesAvailable: available.length,
    competenciesTotal: competencies.length,
    lexemesMastered: lexemeCount(state),
    lexemesTotal: lexemeById.size,
    scenariosReady: scenariosReady.length,
    scenariosTotal: scenarios.length,
    due: dueCount(state),
    streak: (state.streak && state.streak.count) || 0,
    sessions: state.sessionCount,
  };
}

export function returnReason(state, now = Date.now()) {
  const due = dueCount(state, now);
  if (due > 0) return `${due} skill${due === 1 ? '' : 's'} due now. Clear ${due === 1 ? 'it' : 'them'} before new material.`;
  const fresh = competencies.filter(
    (item) => !state.skills[`comp:${item.id}`] && competencyReady(state, item.id)
  ).length;
  if (fresh > 0) return `${fresh} new thing${fresh === 1 ? '' : 's'} you can say are ready. A session takes about five minutes.`;
  if (progression(state).scenariosReady > 0) return 'New real-world situations are open. Practise a whole exchange, not another single line.';
  if (state.sessions.length) return 'Everything is scheduled. A short session brings the weakest skills forward.';
  return 'Start with four things you can say. Nothing to install, nothing to sign up for.';
}

export function competencyProgress(state, competencyId) {
  const frames = framesByCompetency.get(competencyId) || [];
  const skills = new Set();
  for (const frame of frames) for (const id of skillIdsFor(makeUtterance(frame, {}))) skills.add(id);
  const mastered = [...skills].filter((id) => isMastered(state, id)).length;
  const seen = [...skills].filter((id) => (getSkill(state, id)?.seen || 0) > 0).length;
  return { total: skills.size, mastered, seen, ready: competencyReady(state, competencyId), ratio: skills.size ? mastered / skills.size : 0 };
}

/* -------------------------------------------------------------- validation */

function sanitizeSkill(rec) {
  return {
    box: Math.max(0, Math.min(MAX_BOX, Number(rec.box) || 0)),
    due: Number.isFinite(rec.due) ? rec.due : null,
    seen: Number(rec.seen) || 0,
    correct: Number(rec.correct) || 0,
    struggle: Number(rec.struggle) || 0,
    bestMs: Number.isFinite(rec.bestMs) ? rec.bestMs : null,
    lastMs: Number.isFinite(rec.lastMs) ? rec.lastMs : null,
    lastSeen: Number.isFinite(rec.lastSeen) ? rec.lastSeen : null,
  };
}

function sanitizeSession(session) {
  if (!session || !Array.isArray(session.tasks) || !Array.isArray(session.results)) return null;
  return {
    ...session,
    endedAt: Number.isFinite(session.endedAt) ? session.endedAt : 0,
    produced: Number.isSafeInteger(session.produced) && session.produced >= 0 ? session.produced : 0,
    medianMs: Number.isFinite(session.medianMs) && session.medianMs >= 0 ? session.medianMs : null,
    tasks: session.tasks.filter((task) => task && typeof task.key === 'string'),
    results: session.results.filter((result) => result && typeof result.id === 'string'),
  };
}

function migrateV1(raw, now) {
  const state = newState(now);
  const byId = new Map(phrases.map((phrase) => [phrase.id, phrase]));
  for (const [id, rec] of Object.entries(raw.phrases || {})) {
    const phrase = byId.get(id);
    if (!phrase || !rec || typeof rec !== 'object') continue;
    for (const skillId of [`comp:${phrase.competency}`, ...phrase.assignment ? Object.values(phrase.assignment).map((key) => `lex:${key}`) : []]) {
      const skill = ensureSkill(state, skillId);
      const clean = sanitizeSkill(rec);
      skill.box = Math.max(skill.box, clean.box);
      skill.seen = Math.max(skill.seen, clean.seen);
      skill.correct = Math.max(skill.correct, clean.correct);
      skill.bestMs = clean.bestMs != null && (skill.bestMs == null || clean.bestMs < skill.bestMs) ? clean.bestMs : skill.bestMs;
      skill.lastSeen = Math.max(skill.lastSeen || 0, clean.lastSeen || 0) || null;
      skill.due = skill.box > 0 ? now + daysForBox(skill.box) * DAY_MS : null;
    }
  }
  if (raw.streak) state.streak = { count: Number(raw.streak.count) || 0, last: raw.streak.last || null };
  return state;
}

export function migrateState(raw, now = Date.now()) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.version === 1) return migrateV1(raw, now);
  if (raw.version === 2) return { ...raw, version: STATE_VERSION };
  return raw.version === STATE_VERSION ? raw : null;
}

export function validateState(record, now = Date.now()) {
  const raw = migrateState(record, now);
  if (!raw) return newState(now);
  const state = newState(Number(raw.createdAt) || now);
  for (const [id, rec] of Object.entries(raw.skills || {})) {
    if (!/^(comp|lex|gram):/.test(id) || !rec || typeof rec !== 'object') continue;
    state.skills[id] = sanitizeSkill(rec);
  }
  const sessions = Array.isArray(raw.sessions)
    ? raw.sessions.map(sanitizeSession).filter(Boolean)
    : [];
  state.sessions = sessions.slice(-MAX_SESSIONS);
  state.sessionCount = Number.isSafeInteger(raw.sessionCount)
    ? Math.max(raw.sessionCount, sessions.length)
    : sessions.length;
  state.streak = raw.streak && typeof raw.streak === 'object'
    ? { count: Number(raw.streak.count) || 0, last: raw.streak.last || null }
    : { count: 0, last: null };
  if (raw.settings && typeof raw.settings === 'object') {
    state.settings = {
      voiceUri: typeof raw.settings.voiceUri === 'string' ? raw.settings.voiceUri : null,
      rate: Number(raw.settings.rate) > 0 ? Number(raw.settings.rate) : 0.9,
      neural: raw.settings.neural === true,
    };
  }
  const active = raw.active;
  if (active && Array.isArray(active.tasks) && active.tasks.length) {
    const tasks = active.tasks.filter((task) => task && frameById.has(task.frame));
    if (tasks.length) {
      state.active = {
        tasks,
        index: Math.max(0, Math.min(Math.trunc(Number(active.index)) || 0, tasks.length)),
        results: Array.isArray(active.results) ? active.results : [],
        startedAt: Number(active.startedAt) || now,
        lastResult: active.lastResult && typeof active.lastResult === 'object' ? active.lastResult : null,
        seed: Number(active.seed) || 0,
      };
    }
  }
  return state;
}

export function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

export const curriculum = {
  competencies,
  competencyById,
  framesByCompetency,
  frameById,
  grammarById,
  lexemeById,
  phrases,
  scenarios,
  scenarioById,
};
