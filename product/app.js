import {
  competencies,
  competencyById,
  curriculum,
  framesByCompetency,
  lessons,
  scenarioById,
  scenarios,
} from './curriculum.js';
import {
  ACTIVATION,
  responseBucket,
  visitUpdate,
} from './activation.js';
import {
  BOX_DAYS,
  DAY_MS,
  FAST_MS,
  SESSION_CAP,
  SLOW_MS,
  STORAGE_KEY,
  checkComprehension,
  checkProduction,
  competencyProgress,
  competencyReady,
  currentTask,
  describeTime,
  dueCount,
  finishSession,
  formatMs,
  isMastered,
  makeTask,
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
  skillIdsFor,
  speakableCount,
  stageProfile,
  startSession,
  validateState,
  weeklyAudit,
} from './engine.js';

const $ = (id) => document.getElementById(id);
const SPEECH = typeof window !== 'undefined' && 'speechSynthesis' in window;
const ANALYTICS = (typeof window !== 'undefined' && window.zettoAnalytics) || {
  enabled: false,
  utm: {},
  track: () => {},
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

let state = loadState();
let view = 'home';
let phase = 'meet';
let timerId = null;
let timerStart = 0;
let timerEl = null;
let retrying = false;
let lastSession = null;
let lastHeard = null;
let lastAnswer = null;
let heardMs = null;
let attemptSeq = 0;
let activeAttempt = null;
let listening = false;
let recognition = null;
let voicesLoaded = false;
let jaVoice = null;

function trackEvent(name, props) {
  if (!ANALYTICS.enabled) return;
  ANALYTICS.track(name, Object.assign({}, ANALYTICS.utm, props || {}));
}

function markVisit() {
  try {
    const raw = localStorage.getItem(ACTIVATION.visitKey);
    const previous = raw ? JSON.parse(raw) : null;
    const decision = visitUpdate(previous, Date.now());
    localStorage.setItem(ACTIVATION.visitKey, JSON.stringify(decision.next));
    if (decision.isReturn) {
      trackEvent('return_visit', {
        days_since_last_visit: decision.dayGap,
        visit_number: decision.next.visits,
      });
    }
  } catch {
    // No storage, no inferred return.
  }
}

function trackStepComplete(task, result) {
  trackEvent('step_complete', {
    lesson: task.competency,
    kind: task.kind,
    frame: task.frame,
    outcome: result.outcome,
    ms_bucket: responseBucket(result.ms, FAST_MS, SLOW_MS),
  });
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return newState();
    return validateState(JSON.parse(raw), Date.now());
  } catch {
    return newState();
  }
}

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Private-mode storage can fail; the session still runs in memory.
  }
}

function setView(next) {
  if (view === 'session' && next !== 'session') cancelRecognition();
  view = next;
  for (const section of document.querySelectorAll('.view')) {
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
  if (!SPEECH) return;
  const voices = speechSynthesis.getVoices();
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
  if (!SPEECH) {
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
  if (!SPEECH) return;
  try {
    speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'ja-JP';
    utterance.rate = rate;
    if (jaVoice) utterance.voice = jaVoice;
    speechSynthesis.speak(utterance);
  } catch {
    // A silent device is not a broken drill.
  }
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
    button.addEventListener('click', () => startFocusedSession(lesson.id));
    foot.append(meta, button);

    article.append(head, bar, foot);
    list.append(article);
  }
}

function resetSessionLocals() {
  retrying = false;
  lastHeard = null;
  lastAnswer = null;
  heardMs = null;
  listening = false;
  phase = 'meet';
  cancelRecognition();
}

function beginSession() {
  if (state.active && state.active.index < state.active.tasks.length) {
    phase = 'meet';
    setView('session');
    return;
  }
  const active = startSession(state, Date.now());
  if (!active) {
    $('home-return').textContent = 'No skills are available right now.';
    return;
  }
  resetSessionLocals();
  save();
  trackEvent('lesson_start', { mode: 'adaptive' });
  setView('session');
}

function startFocusedSession(lessonId) {
  if (state.active && state.active.index < state.active.tasks.length) {
    phase = 'meet';
    setView('session');
    return;
  }
  const lesson = lessons.find((item) => item.id === lessonId);
  if (!lesson) return;
  const now = Date.now();
  const seed = (now / DAY_MS) | 0;
  const tasks = [];
  for (const item of lesson.competencies) {
    if (tasks.length >= SESSION_CAP) break;
    const frames = framesByCompetency.get(item.id) || [];
    if (!frames.length) continue;
    const frame = frames[seed % frames.length];
    const assignment = {};
    for (const [slot, options] of Object.entries(frame.slots)) {
      assignment[slot] = options[(seed + tasks.length) % options.length];
    }
    const kind = tasks.length % 2 === 0 ? 'comprehend' : 'produce';
    const task = makeTask(state, { kind, frameId: frame.id, assignment }, seed + tasks.length);
    if (task) tasks.push(task);
  }
  if (!tasks.length) return;
  state.active = {
    tasks,
    index: 0,
    results: [],
    startedAt: now,
    lastResult: null,
    seed,
  };
  resetSessionLocals();
  save();
  trackEvent('lesson_start', { mode: 'lesson', lesson: lessonId });
  setView('session');
}

/* ---------------------------------------------------------------- session */

function renderSession() {
  const active = state.active;
  if (!active) {
    setView('home');
    return;
  }
  if (active.index >= active.tasks.length) {
    finishCurrent(true);
    return;
  }
  const task = currentTask(state);
  if (!task) {
    finishCurrent(false);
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

  if (phase === 'meet') renderMeet(task);
  else if (phase === 'choose') renderChoose(task);
  else if (phase === 'produce') renderProduce(task);
  else if (phase === 'recognition') renderRecognition(task);
  else if (phase === 'feedback') renderFeedback(active.lastResult, task);
  else if (phase === 'remediate') renderRemediate(task);
  else {
    phase = 'meet';
    renderMeet(task);
  }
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

// Only a result that actually carried audio is a measurement. A failed,
// cancelled or unavailable attempt yields null rather than a stopped clock.
function takeMs() {
  stopTimer();
  const value = heardMs;
  heardMs = null;
  return value;
}

function setPhase(next) {
  phase = next;
  save();
  renderSession();
}

function applyOutcome(outcome, task, ms, now) {
  const ids = skillIdsFor(task.utterance);
  if (outcome === 'success') recordSuccess(state, ids, ms, now);
  else if (outcome === 'fixed') recordPractice(state, ids, ms, now);
  else if (outcome === 'miss') recordMiss(state, ids, ms, now);
  else recordHold(state, ids, ms, now);
  return {
    id: task.key,
    kind: task.kind,
    competency: task.competency,
    outcome,
    ms: ms == null ? null : Math.round(ms),
    at: now,
  };
}

function setResult(result, nextPhase) {
  if (!state.active) return;
  state.active.lastResult = result;
  phase = nextPhase;
  save();
  trackStepComplete(currentTask(state), result);
  renderSession();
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
    button.addEventListener('click', () => onChoose(index, task));
    list.append(button);
  });
}

function onChoose(index, task) {
  if (!state.active) return;
  const ms = takeMs();
  cancelRecognition();
  const now = Date.now();
  const check = checkComprehension(index, task);
  const outcome = check.correct ? (retrying ? 'fixed' : 'success') : 'miss';
  retrying = false;
  if (check.correct) {
    setResult(applyOutcome(outcome, task, ms, now), 'feedback');
    return;
  }
  lastAnswer = { chosen: task.options[index].text, answer: check.answer };
  setResult(applyOutcome('miss', task, ms, now), 'remediate');
}

function hasRecognition() {
  return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

function renderSpeechStatus() {
  const note = $('speech-status');
  if (listening) note.textContent = 'Listening… say it now.';
  else if (lastHeard && lastHeard.check && lastHeard.check.status === 'unavailable')
    note.textContent = 'Speech check could not hear you. Use the buttons below.';
  else if (hasRecognition())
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

function cancelRecognition() {
  attemptSeq += 1;
  activeAttempt = null;
  heardMs = null;
  if (timerId) {
    clearInterval(timerId);
    timerId = null;
  }
  if (!recognition) return;
  const current = recognition;
  recognition = null;
  listening = false;
  current.onresult = null;
  current.onerror = null;
  current.onend = null;
  try {
    current.abort();
  } catch {
    // A recogniser that cannot stop is harmless once its handlers are gone.
  }
}

function autoListen() {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const task = currentTask(state);
  if (!Recognition || !task || listening) return;
  try {
    const current = new Recognition();
    recognition = current;
    current.lang = 'ja-JP';
    current.interimResults = false;
    current.maxAlternatives = 1;
    const attempt = { id: task.key, seq: ++attemptSeq };
    activeAttempt = attempt;
    let settled = false;
    const clear = () => {
      if (recognition === current) recognition = null;
      activeAttempt = null;
      listening = false;
    };
    const isCurrent = () =>
      activeAttempt === attempt &&
      state.active != null &&
      view === 'session' &&
      currentTask(state) != null &&
      currentTask(state).key === attempt.id;
    current.onresult = (event) => {
      if (settled || !isCurrent()) return;
      settled = true;
      const text = event.results[0][0].transcript || '';
      heardMs = stopTimer();
      const check = checkProduction(text, task);
      lastHeard = { text, check };
      clear();
      if (check.status === 'match') {
        const ms = takeMs();
        recordSaid(task, ms);
      } else if (check.status === 'mismatch') setPhase('recognition');
      else renderSession();
    };
    current.onerror = () => {
      if (settled || !isCurrent()) return;
      settled = true;
      heardMs = null;
      lastHeard = { text: '', check: { status: 'unavailable' } };
      clear();
      renderSession();
    };
    current.onend = () => {
      clear();
      if (!settled && view === 'session') renderSession();
    };
    listening = true;
    renderSpeechStatus();
    current.start();
  } catch {
    listening = false;
    recognition = null;
    lastHeard = { text: '', check: { status: 'unavailable' } };
    renderSession();
  }
}

function onMeetNext() {
  const task = currentTask(state);
  if (!task) return;
  if (task.kind === 'comprehend') {
    setPhase('choose');
    return;
  }
  cancelRecognition();
  lastHeard = null;
  setPhase('produce');
  autoListen();
}

// The task is passed in so a delayed recognition callback cannot credit a
// different task from the one whose audio it was judging.
function recordSaid(task, ms) {
  const now = Date.now();
  const outcome = retrying ? 'fixed' : 'success';
  retrying = false;
  setResult(applyOutcome(outcome, task, ms, now), 'feedback');
}

function onSaid() {
  const task = currentTask(state);
  if (!task || !state.active) return;
  const ms = takeMs();
  cancelRecognition();
  recordSaid(task, ms);
}

function onReveal() {
  const task = currentTask(state);
  if (!task) return;
  const ms = takeMs();
  cancelRecognition();
  retrying = false;
  setResult(applyOutcome('miss', task, ms, Date.now()), 'remediate');
}

function onMisheard() {
  const task = currentTask(state);
  if (!task) return;
  const ms = takeMs();
  cancelRecognition();
  retrying = false;
  lastHeard = null;
  setResult(applyOutcome('hold', task, ms, Date.now()), 'feedback');
}

function onRetry() {
  if (!state.active) return;
  cancelRecognition();
  retrying = true;
  lastHeard = null;
  lastAnswer = null;
  const task = currentTask(state);
  phase = task && task.kind === 'comprehend' ? 'choose' : 'produce';
  save();
  renderSession();
  if (phase === 'produce') autoListen();
}

function nextCard() {
  if (!state.active) return;
  if (state.active.lastResult) pushResult(state, state.active.lastResult);
  save();
  if (!state.active || state.active.index >= state.active.tasks.length) {
    finishCurrent(true);
    return;
  }
  phase = 'meet';
  lastAnswer = null;
  renderSession();
}

function endSession() {
  if (!state.active) {
    setView('home');
    return;
  }
  cancelRecognition();
  if (state.active.lastResult) pushResult(state, state.active.lastResult);
  finishCurrent(state.active.index >= state.active.tasks.length);
}

function finishCurrent(completed) {
  lastSession = finishSession(state, Date.now(), { completed });
  cancelRecognition();
  retrying = false;
  lastHeard = null;
  lastAnswer = null;
  heardMs = null;
  listening = false;
  phase = 'meet';
  save();
  trackEvent('lesson_complete', {
    completed: completed === true,
    produced: lastSession ? lastSession.produced : 0,
    skills: lastSession ? lastSession.tasks.length : 0,
    median_bucket: responseBucket(lastSession ? lastSession.medianMs : null, FAST_MS, SLOW_MS),
  });
  setView(lastSession ? 'summary' : 'home');
}

/* --------------------------------------------------------------- summary */

function renderSummary() {
  const session = lastSession || state.sessions[state.sessions.length - 1] || null;
  const produced = session ? session.produced : 0;
  $('summary-title').textContent = produced > 0
    ? `You produced ${plural(produced, 'thing')} in Japanese.`
    : 'Session ended.';
  $('summary-produced').textContent = String(produced);
  $('summary-median').textContent = session && session.medianMs != null ? formatMs(session.medianMs) : '—';
  $('summary-due').textContent = String(dueCount(state));
  const p = progression(state);
  $('summary-new').textContent = String(p.competenciesAvailable);
  $('summary-stage').textContent = `Now at ${p.profile.label}: listen ${p.profile.inputOutput.split(':')[0]}%, speak ${p.profile.inputOutput.split(':')[1]}%, ${p.profile.scaffold} scaffolding.`;
  const byKind = session ? session.byKind || {} : {};
  $('summary-bykind').textContent = Object.keys(byKind).length
    ? Object.entries(byKind).map(([kind, count]) => `${KIND_LABEL[kind] || kind} ${count}`).join(' · ')
    : '';
  $('summary-return').textContent = returnReason(state);

  const list = $('summary-list');
  list.replaceChildren();
  if (session) {
    for (const task of session.tasks) {
      const result = session.results.find((item) => item.id === task.key);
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
  $('meet-next-btn').addEventListener('click', onMeetNext);
  $('choose-hear-btn').addEventListener('click', () => speakCurrent((state.settings && state.settings.rate) || 0.9));
  $('said-btn').addEventListener('click', onSaid);
  $('reveal-btn').addEventListener('click', onReveal);
  $('misheard-btn').addEventListener('click', onMisheard);
  $('heard-right-btn').addEventListener('click', onSaid);
  $('heard-wrong-btn').addEventListener('click', onReveal);
  $('heard-misheard-btn').addEventListener('click', onMisheard);
  $('feedback-hear-btn').addEventListener('click', () => speakCurrent((state.settings && state.settings.rate) || 0.9));
  $('feedback-next-btn').addEventListener('click', nextCard);
  $('remediate-hear-btn').addEventListener('click', () => speakCurrent((state.settings && state.settings.rate) || 0.9));
  $('retry-btn').addEventListener('click', onRetry);
  $('moveon-btn').addEventListener('click', nextCard);
  $('end-btn').addEventListener('click', endSession);

  $('summary-again-btn').addEventListener('click', () => {
    lastSession = null;
    beginSession();
  });
  $('summary-progress-btn').addEventListener('click', () => setView('progress'));
  $('back-home-btn').addEventListener('click', () => setView('home'));
  $('progress-reset-btn').addEventListener('click', resetProgress);
  $('home-reset-btn').addEventListener('click', resetProgress);

  if (SPEECH) {
    pickVoice();
    speechSynthesis.addEventListener('voiceschanged', pickVoice);
    window.setTimeout(() => {
      voicesLoaded = true;
      pickVoice();
    }, 900);
  }
}

function resetProgress() {
  if (!window.confirm('Reset all progress in this browser? This cannot be undone.')) return;
  state = newState();
  lastSession = null;
  resetSessionLocals();
  save();
  setView('home');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    wire();
    setView('home');
    markVisit();
    trackEvent('app_view', { product: 'zetto' });
  });
} else {
  wire();
  setView('home');
  markVisit();
  trackEvent('app_view', { product: 'zetto' });
}

window.Zetto = {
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
