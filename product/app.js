import {
  competencies,
  competencyById,
  curriculum,
  lessons,
  scenarioById,
  scenarios,
} from './curriculum.js';
import { responseBucket } from './activation.js';
import { DEBUG } from './build-flags.js';
import { createProgressStorage } from './progress-storage.js';
import { createSessionMachine } from './session.js';
import { recognitionProvider } from './services/speech-recognition.js';
import { synthesisProvider } from './services/speech-synthesis.js';
import {
  FAST_MS,
  SLOW_MS,
  STORAGE_KEY,
  competencyProgress,
  competencyReady,
  currentTask,
  describeTime,
  dueCount,
  formatMs,
  isMastered,
  median,
  newState,
  plural,
  progression,
  returnReason,
  speakableCount,
  stageProfile,
  weeklyAudit,
} from './engine.js';

const $ = (id) => document.getElementById(id);
const speech = recognitionProvider();
const synthesis = synthesisProvider();
const ANALYTICS = (typeof window !== 'undefined' && window.zettoAnalytics) || {
  enabled: false,
  utm: {},
  track: () => {},
  markVisit: () => {},
  excludedReason: null,
};

const KIND_LABEL = {
  comprehend: 'Comprehension',
  produce: 'Production',
  generalise: 'Generalisation',
  transfer: 'Transfer',
};
const TOPIC = { ask: 'ORDERING', intro: 'INTRODUCTIONS', around: 'GETTING AROUND' };

const FRAME_TIP = new Map(
  curriculum.frames.map((frame) => [frame.id, (frame.instances[0] || {}).tip || ''])
);

const progressLocks = window.navigator?.locks;
const progressStorage = createProgressStorage({
  storage: () => localStorage,
  locks: progressLocks,
  onChange: reloadProgress,
});
const loadedProgress = progressStorage.load();
let state = loadedProgress.state;
let view = 'home';
let timerId = null;
let timerStart = 0;
let timerEl = null;
let voicesLoaded = false;
let jaVoice = null;

const session = createSessionMachine({
  getState: () => state,
  save,
  render,
  setView,
  stopTimer,
  track: trackEvent,
  stepPayload: stepCompletePayload,
  speech,
});

function trackEvent(name, props) {
  if (!ANALYTICS.enabled) return;
  ANALYTICS.track(name, Object.assign({}, ANALYTICS.utm, props || {}));
}

function stepCompletePayload(task, result) {
  return {
    lesson: task.competency,
    kind: task.kind,
    frame: task.frame,
    outcome: result.outcome,
    ms_bucket: responseBucket(result.ms, FAST_MS, SLOW_MS),
  };
}

const PROGRESS_NOTICE = {
  newer: 'This browser has progress from a newer version of Zetto. Your saved progress is protected. Reload to use the latest version.',
  conflict: 'Progress changed in another tab. Zetto loaded the saved version. You can repeat this tab’s unsaved work.',
  updated: 'Progress changed in another tab. Zetto loaded the latest saved version.',
};

function showProgressNotice(reason) {
  const note = $('progress-note');
  const messages = [];
  if (reason) messages.push(PROGRESS_NOTICE[reason]);
  if (!progressLocks) messages.push('Keep Zetto open in one tab to avoid conflicting progress saves in this browser.');
  note.hidden = messages.length === 0;
  note.textContent = messages.join(' ');
}

function reloadProgress(savedState, reason) {
  state = savedState;
  session.clear();
  if (view === 'session' || view === 'summary') setView('home');
  else render();
  showProgressNotice(reason);
}

function save() {
  progressStorage.save(state);
}

function setView(next) {
  if (view === 'session' && next !== 'session') session.cancel();
  view = next;
  const sections = /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('.view'));
  for (const section of sections) {
    section.hidden = section.id !== 'view-' + next;
  }
  window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
  render();
}

function render() {
  if (view === 'home') renderHome();
  else if (view === 'session') renderSession();
  else if (view === 'summary') renderSummary();
  else if (view === 'progress') renderProgress();
}

/* ------------------------------------------------------------------ voice */

function pickVoice() {
  if (!synthesis.available()) return;
  const voices = synthesis.voices();
  if (voices.length) voicesLoaded = true;
  const saved = state.settings && state.settings.voiceUri;
  jaVoice =
    (saved && voices.find((voice) => voice.voiceURI === saved)) ||
    voices.find((voice) => /^ja[-_]JP/i.test(voice.lang)) ||
    voices.find((voice) => /^ja/i.test(voice.lang)) ||
    null;
  if (jaVoice && state.settings) state.settings.voiceUri = jaVoice.voiceURI;
  updateVoiceNote();
}

function updateVoiceNote() {
  const note = $('voice-note');
  if (!note) return;
  if (!synthesis.available()) {
    note.hidden = false;
    note.textContent = 'This browser cannot speak Japanese. The kana and romaji still let you do the drill, but you will need to imagine the audio.';
    return;
  }
  if (voicesLoaded && !jaVoice) {
    note.hidden = false;
    note.textContent = 'No Japanese voice is installed on this device. The kana and romaji still let you drill, but the audio model is silent.';
    return;
  }
  note.hidden = true;
}

function speak(text, rate = 0.9) {
  synthesis.speak(text, { rate, voice: jaVoice });
}

function speakCurrent(rate) {
  const task = currentTask(state);
  if (task) speak(task.utterance.kana, rate);
}

/* ------------------------------------------------------------------- home */

function renderHome() {
  const p = progression(state);
  $('home-stats').hidden = p.sessions === 0 && p.competenciesMastered === 0;
  $('stat-known').textContent = String(p.competenciesMastered);
  $('stat-lex').textContent = String(p.lexemesMastered);
  $('stat-due').textContent = String(p.due);
  $('stat-streak').textContent = String(p.streak);
  $('home-stage-label').textContent = p.profile.label;
  $('home-stage-detail').textContent =
    `Listen ${p.profile.inputOutput.split(':')[0]}% · speak ${p.profile.inputOutput.split(':')[1]}% · ${p.profile.scaffold} scaffolding`;
  $('home-return').textContent = returnReason(state);

  const active = state.active;
  if (active && active.index < active.tasks.length) {
    $('start-btn').textContent = `Resume session (${active.results.length} of ${active.tasks.length} done)`;
    $('resume-note').hidden = false;
    $('resume-note').textContent = 'This session is saved in this browser. Resume at the skill where you stopped.';
  } else {
    $('start-btn').textContent = p.sessions ? "Start today's session" : 'Start a five-minute session';
    $('resume-note').hidden = true;
  }

  renderLessons();
  updateVoiceNote();
}

function renderLessons() {
  const list = $('lesson-list');
  list.replaceChildren();
  for (const lesson of lessons) {
    const total = lesson.competencies.length;
    const mastered = lesson.competencies.filter((item) => isMastered(state, `comp:${item.id}`)).length;
    const ready = lesson.competencies.filter(
      (item) => competencyReady(state, item.id) && !isMastered(state, `comp:${item.id}`)
    ).length;

    const article = document.createElement('article');
    article.className = 'lesson';

    const head = document.createElement('div');
    head.className = 'lesson-head';
    const titleWrap = document.createElement('div');
    const h3 = document.createElement('h3');
    h3.textContent = lesson.title;
    const sub = document.createElement('p');
    sub.className = 'lesson-sub';
    sub.textContent = lesson.subtitle;
    titleWrap.append(h3, sub);
    const pill = document.createElement('span');
    pill.className = 'pill';
    pill.textContent = `${mastered} / ${total} skills`;
    head.append(titleWrap, pill);

    const bar = document.createElement('div');
    bar.className = 'bar';
    const fill = document.createElement('span');
    fill.style.width = total ? Math.round((mastered / total) * 100) + '%' : '0%';
    bar.append(fill);

    const foot = document.createElement('div');
    foot.className = 'lesson-foot';
    const meta = document.createElement('span');
    meta.className = 'lesson-meta';
    const parts = [];
    if (ready) parts.push(`${ready} ready`);
    if (mastered) parts.push(`${mastered} mastered`);
    if (!ready && !mastered) parts.push('locked by prerequisites');
    meta.textContent = parts.join(' · ');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ghost small';
    button.textContent = 'Practise this lesson';
    button.addEventListener('click', () => session.begin(lesson.id));
    foot.append(meta, button);

    article.append(head, bar, foot);
    list.append(article);
  }
}

function beginSession() {
  if (!session.begin()) $('home-return').textContent = 'No skills are available right now.';
}

/* ---------------------------------------------------------------- session */

function renderSession() {
  const active = state.active;
  if (!active) {
    setView('home');
    return;
  }
  if (active.index >= active.tasks.length) {
    session.finish(true);
    return;
  }
  const task = currentTask(state);
  if (!task) {
    session.finish(false);
    return;
  }

  $('session-count').textContent = `${active.index + 1} of ${active.tasks.length}`;
  $('session-bar').style.width = Math.round((active.index / active.tasks.length) * 100) + '%';
  const competency = competencyById.get(task.competency);
  $('session-topic').textContent = task.beat && task.beat.scenario
    ? task.beat.scenario
    : TOPIC[competency ? competency.lesson : 'ask'] || '';
  $('kind-pill').textContent = KIND_LABEL[task.kind] || 'Practice';
  $('competency-title').textContent = competency ? competency.title : task.competency;

  const blocks = [
    'meet-block', 'comprehend-block', 'produce-block',
    'recognition-block', 'feedback-block', 'remediate-block',
  ];
  for (const block of blocks) $(block).hidden = true;

  const phase = session.phase;
  if (phase === 'meet') renderMeet(task);
  else if (phase === 'choose') renderChoose(task);
  else if (phase === 'produce') renderProduce(task);
  else if (phase === 'recognition') renderRecognition(task);
  else if (phase === 'feedback') renderFeedback(active.lastResult, task);
  else if (phase === 'remediate') renderRemediate(task);
}

function staffLine(task) {
  if (!task || !task.scenario || !task.beat) return '';
  const scenario = scenarioById.get(task.scenario);
  const beats = scenario ? scenario.beats : [];
  const index = beats.findIndex((beat) => beat.by === 'learner' && beat.prompt === task.beat.prompt);
  const staff = beats.slice(0, index < 0 ? beats.length : index).reverse().find((beat) => beat.by === 'staff');
  return staff ? `${staff.kana} — ${staff.en}` : '';
}

function renderMeet(task) {
  stopTimer();
  $('meet-block').hidden = false;
  const utterance = task.utterance;
  const showJapanese = task.kind !== 'transfer';
  $('meet-kana').textContent = showJapanese ? utterance.kana : '';
  $('meet-romaji').textContent = showJapanese ? utterance.romaji : '';
  $('meet-en').textContent = task.kind === 'comprehend' ? '' : utterance.en;
  $('meet-tip').textContent = FRAME_TIP.get(task.frame) || '';
  const line = staffLine(task);
  const scenario = $('meet-scenario');
  scenario.hidden = !line;
  scenario.textContent = line;
  const prompt = $('meet-prompt');
  prompt.hidden = task.kind !== 'transfer';
  prompt.textContent = task.beat && task.beat.prompt ? task.beat.prompt : '';
  $('meet-next-btn').textContent =
    task.kind === 'comprehend' ? 'Show the choices'
      : task.kind === 'transfer' ? 'Join the exchange'
        : 'Now say it';
}

function startTimer(id) {
  stopTimer();
  timerEl = $(id);
  timerStart = performance.now();
  if (timerEl) timerEl.textContent = '0.0s';
  timerId = setInterval(() => {
    if (timerEl) timerEl.textContent = formatMs(performance.now() - timerStart);
  }, 100);
}

function stopTimer() {
  if (timerId) clearInterval(timerId);
  timerId = null;
  return timerStart ? performance.now() - timerStart : 0;
}

function renderChoose(task) {
  $('comprehend-block').hidden = false;
  $('choose-kana').textContent = task.utterance.kana;
  $('choose-romaji').textContent = task.utterance.romaji;
  startTimer('choose-timer');
  const list = $('option-list');
  list.replaceChildren();
  task.options.forEach((option, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary wide option';
    button.textContent = option.text;
    button.dataset.index = String(index);
    button.addEventListener('click', () => session.choose(index, task));
    list.append(button);
  });
}

function renderSpeechStatus() {
  const note = $('speech-status');
  const lastHeard = session.lastHeard;
  if (session.listening) note.textContent = 'Listening… say it now.';
  else if (lastHeard && lastHeard.check && lastHeard.check.status === 'unavailable')
    note.textContent = 'Speech check could not hear you. Use the buttons below.';
  else if (speech.available())
    note.textContent = 'Speech check runs automatically. You can also answer with the buttons.';
  else note.textContent = 'This browser does not offer speech recognition. Use the buttons to continue.';
}

function renderProduce(task) {
  $('produce-block').hidden = false;
  $('prompt-en').textContent = task.kind === 'transfer' && task.beat
    ? task.beat.prompt
    : task.utterance.en;
  $('produce-hint').textContent =
    task.kind === 'generalise' ? 'Use words and patterns you already know. More than one answer is right.'
      : task.kind === 'transfer' ? 'Respond inside the exchange. Say it in Japanese.'
        : '';
  if (!timerId) startTimer('timer');
  renderSpeechStatus();
}

function renderRecognition(task) {
  stopTimer();
  $('recognition-block').hidden = false;
  const lastHeard = session.lastHeard;
  const check = lastHeard && lastHeard.check;
  const text = lastHeard ? lastHeard.text : '';
  $('heard-text').textContent = text
    ? `I heard “${text}”. The target was “${task.utterance.kana}”.`
    : 'The browser could not hear you. Use the buttons below.';
  if (!check || check.status !== 'mismatch') {
    $('heard-diff').textContent = 'That was not a clear match. Check the kana before you try again.';
    return;
  }
  const missing = check.missing || [];
  const conflicts = (check.conflicts || []).map((item) => item.label);
  let diff = missing.length ? `Missing or different: ${missing.join(', ')}.` : 'That was a different thing.';
  if (conflicts.length) diff += ` You may have said: ${conflicts.join(', ')}.`;
  $('heard-diff').textContent = diff;
}

function renderFeedback(result, task) {
  stopTimer();
  $('feedback-block').hidden = false;
  const outcome = result ? result.outcome : 'success';
  const ms = result ? result.ms : null;
  if (outcome === 'hold') {
    $('feedback-title').textContent = 'Held, not counted.';
    $('feedback-time').textContent = '—';
    $('feedback-quality').textContent = 'The schedule did not move. A misheard sentence is not a wrong one.';
  } else if (outcome === 'fixed') {
    $('feedback-title').textContent = 'Fixed on the retry.';
    $('feedback-time').textContent = formatMs(ms);
    $('feedback-quality').textContent = 'You said it. It still returns tomorrow, because the first attempt was missed.';
  } else if (outcome === 'miss') {
    $('feedback-title').textContent = 'Not yet.';
    $('feedback-time').textContent = formatMs(ms);
    $('feedback-quality').textContent = 'That one returns tomorrow. You can still hear it now.';
  } else {
    $('feedback-title').textContent = 'Said.';
    $('feedback-time').textContent = formatMs(ms);
    $('feedback-quality').textContent = describeTime(ms);
  }
  $('feedback-kana').textContent = task.utterance.kana;
  $('feedback-romaji').textContent = task.utterance.romaji;
  const profile = stageProfile(state.active ? state.active.tasks[state.active.index - 1]?.stage : null);
  $('feedback-note').textContent =
    outcome === 'hold'
      ? 'Use “Next skill” and keep going. Nothing was lost.'
      : `Working at ${profile.label}. ${profile.scaffold === 'none' ? 'No scaffold now — this is yours.' : 'Hear it once more before you move on.'}`;
  const active = state.active;
  $('feedback-next-btn').textContent =
    active && active.index + 1 >= active.tasks.length ? 'Finish session' : 'Next skill';
}

function renderRemediate(task) {
  stopTimer();
  $('remediate-block').hidden = false;
  $('remediate-kana').textContent = task.utterance.kana;
  $('remediate-romaji').textContent = task.utterance.romaji;
  const answer = $('remediate-answer');
  const lastAnswer = session.lastAnswer;
  if (lastAnswer) {
    answer.hidden = false;
    answer.textContent = `You chose “${lastAnswer.chosen}”. The meaning was “${lastAnswer.answer}”.`;
  } else {
    answer.hidden = true;
    answer.textContent = '';
  }
  const list = $('chunk-list');
  list.replaceChildren();
  for (const chunk of task.utterance.chunks) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'chunk';
    button.textContent = chunk;
    button.addEventListener('click', () => speak(chunk, 0.75));
    list.append(button);
  }
}

/* --------------------------------------------------------------- summary */

function renderSummary() {
  const summary = session.lastSession || state.sessions[state.sessions.length - 1] || null;
  const produced = summary ? summary.produced : 0;
  $('summary-title').textContent = produced > 0
    ? `You produced ${plural(produced, 'thing')} in Japanese.`
    : 'Session ended.';
  $('summary-produced').textContent = String(produced);
  $('summary-median').textContent = summary && summary.medianMs != null ? formatMs(summary.medianMs) : '—';
  $('summary-due').textContent = String(dueCount(state));
  const p = progression(state);
  $('summary-new').textContent = String(p.competenciesAvailable);
  $('summary-stage').textContent = `Now at ${p.profile.label}: listen ${p.profile.inputOutput.split(':')[0]}%, speak ${p.profile.inputOutput.split(':')[1]}%, ${p.profile.scaffold} scaffolding.`;
  const byKind = summary ? summary.byKind || {} : {};
  $('summary-bykind').textContent = Object.keys(byKind).length
    ? Object.entries(byKind).map(([kind, count]) => `${KIND_LABEL[kind] || kind} ${count}`).join(' · ')
    : '';
  $('summary-return').textContent = returnReason(state);

  const list = $('summary-list');
  list.replaceChildren();
  if (summary) {
    for (const task of summary.tasks) {
      const result = summary.results.find((item) => item.id === task.key);
      const competency = competencyById.get(task.competency);
      const row = document.createElement('li');
      const name = document.createElement('span');
      name.className = 'summary-kana';
      name.textContent = competency ? competency.title : task.competency;
      const meta = document.createElement('span');
      meta.className = 'summary-meta';
      meta.textContent = !result
        ? 'not reached'
        : result.outcome === 'miss'
          ? 'missed · returns tomorrow'
          : result.outcome === 'hold'
            ? 'held · not counted'
            : `${result.outcome === 'fixed' ? 'fixed' : 'said'} · ${formatMs(result.ms)}`;
      row.append(name, meta);
      list.append(row);
    }
  }
}

/* -------------------------------------------------------------- progress */

function renderProgress() {
  const p = progression(state);
  $('progress-stage').textContent = p.profile.label;
  $('progress-stage-detail').textContent =
    `Listen ${p.profile.inputOutput.split(':')[0]}% · speak ${p.profile.inputOutput.split(':')[1]}% · ${p.profile.scaffold} scaffolding · hint after ${p.profile.hintAfterMs}ms`;
  $('progress-known').textContent = String(p.competenciesMastered);
  $('progress-lex').textContent = String(p.lexemesMastered);
  $('progress-due').textContent = String(p.due);
  $('progress-streak').textContent = String(p.streak);
  $('progress-sessions').textContent = String(p.sessions);
  renderTrend();
  renderAudit();
  renderSkillGraph();
  renderScenarios();
}

function renderTrend() {
  const box = $('trend');
  const sessions = state.sessions
    .filter((session) => typeof session.medianMs === 'number')
    .slice(-8);
  box.replaceChildren();
  if (sessions.length < 2) {
    const note = document.createElement('p');
    note.className = 'muted';
    note.textContent = 'Finish one more session to see the trend.';
    box.append(note);
    return;
  }
  const width = 320;
  const height = 96;
  const pad = 10;
  const values = sessions.map((session) => session.medianMs);
  const max = Math.max(...values, 1000);
  const min = Math.min(...values, 0);
  const span = Math.max(max - min, 1);
  const points = values.map((value, index) => {
    const x = pad + (index / (values.length - 1)) * (width - pad * 2);
    const y = height - pad - ((value - min) / span) * (height - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Median response time by session, in seconds');
  const polyline = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
  polyline.setAttribute('points', points.join(' '));
  polyline.setAttribute('fill', 'none');
  polyline.setAttribute('stroke', 'currentColor');
  polyline.setAttribute('stroke-width', '2');
  polyline.setAttribute('stroke-linejoin', 'round');
  svg.append(polyline);
  for (const point of points) {
    const [x, y] = point.split(',');
    const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    dot.setAttribute('cx', x);
    dot.setAttribute('cy', y);
    dot.setAttribute('r', '2.8');
    dot.setAttribute('fill', 'currentColor');
    svg.append(dot);
  }
  const caption = document.createElement('p');
  caption.className = 'muted';
  caption.textContent = `Last ${sessions.length} sessions · latest median ${formatMs(values[values.length - 1])}`;
  box.append(svg, caption);
}

function skillLabel(id) {
  const [prefix, key] = String(id).split(':');
  if (prefix === 'comp') {
    const item = competencyById.get(key);
    return item ? item.title : key;
  }
  if (prefix === 'lex') {
    const item = curriculum.lexemes.find((lexeme) => lexeme.id === key);
    return item ? item.kana : key;
  }
  return key;
}

function renderAudit() {
  const audit = weeklyAudit(state, Date.now());
  const parts = [
    `${plural(audit.sessions, 'session')} in the last seven days`,
    `${plural(audit.produced, 'thing')} produced`,
    audit.medianMs != null ? `median ${formatMs(audit.medianMs)}` : 'no median yet',
  ];
  if (typeof audit.trend === 'number') {
    parts.push(audit.trend <= 0 ? `${formatMs(-audit.trend)} faster` : `${formatMs(audit.trend)} slower`);
  }
  let text = parts.join(' · ') + '.';
  if (audit.focus) text += ` Focus: ${skillLabel(audit.focus)}.`;
  $('audit-note').textContent = text;
}

function renderSkillGraph() {
  const wrap = $('progress-lessons');
  wrap.replaceChildren();
  for (const lesson of lessons) {
    const section = document.createElement('section');
    section.className = 'progress-lesson';
    const head = document.createElement('div');
    head.className = 'progress-lesson-head';
    const heading = document.createElement('h3');
    heading.textContent = lesson.title;
    const mastered = lesson.competencies.filter((item) => isMastered(state, `comp:${item.id}`)).length;
    const count = document.createElement('span');
    count.className = 'pill';
    count.textContent = `${mastered} / ${lesson.competencies.length}`;
    head.append(heading, count);
    section.append(head);

    for (const item of lesson.competencies) {
      const progress = competencyProgress(state, item.id);
      const ready = competencyReady(state, item.id);
      const done = isMastered(state, `comp:${item.id}`);
      const row = document.createElement('div');
      row.className = 'phrase-row';

      const main = document.createElement('div');
      main.className = 'phrase-main';
      const name = document.createElement('span');
      name.className = 'phrase-kana';
      name.textContent = item.title;
      const meaning = document.createElement('span');
      meaning.className = 'phrase-en';
      const blockers = item.prereq.filter((id) => !isMastered(state, `comp:${id}`));
      meaning.textContent = done
        ? 'can use it'
        : ready
          ? `ready · ${progress.mastered}/${progress.total} parts`
          : `needs ${blockers.map(skillLabel).join(', ')}`;
      main.append(name, meaning);

      const dots = document.createElement('div');
      dots.className = 'dots';
      dots.setAttribute('aria-label', `${progress.mastered} of ${progress.total} parts mastered`);
      for (let index = 0; index < progress.total; index += 1) {
        const dot = document.createElement('span');
        dot.className = 'dot' + (index < progress.mastered ? ' on' : '');
        dots.append(dot);
      }
      row.append(main, dots);
      section.append(row);
    }
    wrap.append(section);
  }
}

function renderScenarios() {
  const wrap = $('scenario-list');
  wrap.replaceChildren();
  for (const scenario of scenarios) {
    const beats = scenario.beats.filter((beat) => beat.by === 'learner');
    const open = beats.every((beat) => isMastered(state, `comp:${beat.competency}`));
    const row = document.createElement('div');
    row.className = 'phrase-row';
    const main = document.createElement('div');
    main.className = 'phrase-main';
    const name = document.createElement('span');
    name.className = 'phrase-kana';
    name.textContent = scenario.title;
    const meaning = document.createElement('span');
    meaning.className = 'phrase-en';
    meaning.textContent = open
      ? 'open — all the parts are yours'
      : `needs ${beats.filter((beat) => !isMastered(state, `comp:${beat.competency}`)).map((beat) => skillLabel(`comp:${beat.competency}`)).join(', ')}`;
    main.append(name, meaning);
    const pill = document.createElement('span');
    pill.className = 'pill soft';
    pill.textContent = open ? 'Ready' : `${beats.length} parts`;
    row.append(main, pill);
    wrap.append(row);
  }
}

/* ----------------------------------------------------------------- wiring */

function wire() {
  $('start-btn').addEventListener('click', beginSession);
  $('nav-progress').addEventListener('click', () => setView('progress'));
  $('brand-home').addEventListener('click', () => setView(state.active ? 'session' : 'home'));

  $('hear-btn').addEventListener('click', () => speakCurrent((state.settings && state.settings.rate) || 0.9));
  $('hear-slow-btn').addEventListener('click', () => speakCurrent(0.6));
  $('meet-next-btn').addEventListener('click', session.present);
  $('choose-hear-btn').addEventListener('click', () => speakCurrent((state.settings && state.settings.rate) || 0.9));
  $('said-btn').addEventListener('click', () => session.say());
  $('reveal-btn').addEventListener('click', () => session.say('miss'));
  $('misheard-btn').addEventListener('click', () => session.say('hold'));
  $('heard-right-btn').addEventListener('click', () => session.say());
  $('heard-wrong-btn').addEventListener('click', () => session.say('miss'));
  $('heard-misheard-btn').addEventListener('click', () => session.say('hold'));
  $('feedback-hear-btn').addEventListener('click', () => speakCurrent((state.settings && state.settings.rate) || 0.9));
  $('feedback-next-btn').addEventListener('click', session.next);
  $('remediate-hear-btn').addEventListener('click', () => speakCurrent((state.settings && state.settings.rate) || 0.9));
  $('retry-btn').addEventListener('click', session.retry);
  $('moveon-btn').addEventListener('click', session.next);
  $('end-btn').addEventListener('click', session.end);

  $('summary-again-btn').addEventListener('click', beginSession);
  $('summary-progress-btn').addEventListener('click', () => setView('progress'));
  $('back-home-btn').addEventListener('click', () => setView('home'));
  $('progress-reset-btn').addEventListener('click', resetProgress);
  $('home-reset-btn').addEventListener('click', resetProgress);

  showProgressNotice(loadedProgress.newer ? 'newer' : null);
  window.addEventListener?.('storage', (event) => {
    if (event.key === STORAGE_KEY || event.key === null) progressStorage.refresh();
  });

  if (synthesis.available()) {
    pickVoice();
    synthesis.onChange(pickVoice);
    window.setTimeout(() => {
      voicesLoaded = true;
      pickVoice();
    }, 900);
  }
}

function resetProgress() {
  if (!window.confirm('Reset all progress in this browser? This cannot be undone.')) return;
  state = newState();
  session.clear();
  save();
  setView('home');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    wire();
    setView('home');
    ANALYTICS.markVisit?.();
    trackEvent('app_view', { product: 'zetto' });
  });
} else {
  wire();
  setView('home');
  ANALYTICS.markVisit?.();
  trackEvent('app_view', { product: 'zetto' });
}

if (DEBUG) window.Zetto = {
  getState: () => JSON.parse(JSON.stringify(state)),
  getView: () => view,
  render: () => render(),
  analytics: () => ({
    enabled: ANALYTICS.enabled === true,
    excludedReason: ANALYTICS.excludedReason || null,
  }),
  currentTask: () => {
    const task = currentTask(state);
    return task ? JSON.parse(JSON.stringify(task)) : null;
  },
  lessons,
  curriculum,
  competencies,
  scenarios,
};
