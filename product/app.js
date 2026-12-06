import { curriculum, lessons, phraseById } from './curriculum.js';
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
  applyHold,
  applyMiss,
  applyPractice,
  applySuccess,
  checkTranscript,
  describeTime,
  dueCount,
  finishSession,
  formatMs,
  isDue,
  lessonProgress,
  median,
  newIds,
  newState,
  plural,
  pushResult,
  returnReason,
  speakableCount,
  startSession,
  validateState,
} from './engine.js';

const $ = (id) => document.getElementById(id);
const SPEECH = typeof window !== 'undefined' && 'speechSynthesis' in window;
const ANALYTICS = (typeof window !== 'undefined' && window.zettoAnalytics) || {
  enabled: false,
  utm: {},
  track: () => {},
};

function trackEvent(name, props) {
  if (!ANALYTICS.enabled) return;
  ANALYTICS.track(name, Object.assign({}, ANALYTICS.utm, props || {}));
}

// Return is inferred from a local calendar day, not a server identity. Storage
// can be blocked, in which case the visit is simply not counted as a return.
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
    // No storage, no inferred return. The lesson still runs.
  }
}

function trackStepComplete(card, result, before) {
  const after = state.phrases[card.id] || null;
  trackEvent('step_complete', {
    lesson: card.lesson,
    phrase: card.id,
    outcome: result.outcome,
    ms_bucket: responseBucket(result.ms, FAST_MS, SLOW_MS),
    phase: before && before.seen > 0 ? 'review' : 'new',
    box_before: before ? before.box : 0,
    box_after: after ? after.box : 0,
  });
}

let state = loadState();
let view = 'home';
let timerId = null;
let timerStart = 0;
let retrying = false;
let lastSession = null;
let lastHeard = null;
let heardMs = null;
let listening = false;
let recognition = null;
let typedMode = false;
let typedMessage = '';
let voicesLoaded = false;
let jaVoice = null;

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return newState();
    return validateState(JSON.parse(raw), curriculum);
  } catch {
    return newState();
  }
}

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Private-mode storage can fail. The session still runs in memory.
  }
}

function setView(next) {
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
  jaVoice =
    voices.find((voice) => /^ja[-_]JP/i.test(voice.lang)) ||
    voices.find((voice) => /^ja/i.test(voice.lang)) ||
    null;
  updateVoiceNote();
}

function updateVoiceNote() {
  const note = $('voice-note');
  if (!note) return;
  if (!SPEECH) {
    note.hidden = false;
    note.textContent =
      'This browser cannot speak Japanese. The kana and romaji still let you do the drill, but you will need to imagine the audio.';
    return;
  }
  if (voicesLoaded && !jaVoice) {
    note.hidden = false;
    note.textContent =
      'No Japanese voice is installed on this device. The kana and romaji still let you drill, but the audio model is silent.';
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

/* ------------------------------------------------------------------- home */

function renderHome() {
  const known = speakableCount(state);
  const due = dueCount(state);
  const streak = (state.streak && state.streak.count) || 0;
  const hasRecord = state.sessions.length > 0 || Object.keys(state.phrases).length > 0;

  $('home-stats').hidden = !hasRecord;
  $('stat-known').textContent = String(known);
  $('stat-due').textContent = String(due);
  $('stat-streak').textContent = String(streak);
  $('home-return').textContent = returnReason(state, curriculum);

  const active = state.active;
  if (active && active.index < active.ids.length) {
    $('start-btn').textContent = `Resume session (${active.results.length} of ${active.ids.length} done)`;
    $('resume-note').hidden = false;
    $('resume-note').textContent =
      'This session is saved in this browser. Resume at the card where you stopped.';
  } else {
    $('start-btn').textContent = hasRecord ? "Start today's session" : 'Start a five-minute session';
    $('resume-note').hidden = true;
  }

  renderLessons();
  updateVoiceNote();
}

function renderLessons() {
  const list = $('lesson-list');
  list.replaceChildren();
  for (const lesson of lessons) {
    const progress = lessonProgress(state, lesson);
    const fresh = lesson.phrases.filter((phrase) => {
      const rec = state.phrases[phrase.id];
      return !rec || rec.seen === 0;
    }).length;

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
    pill.textContent = `${progress.said} / ${progress.total} said`;
    head.append(titleWrap, pill);

    const bar = document.createElement('div');
    bar.className = 'bar';
    const fill = document.createElement('span');
    fill.style.width = Math.round(progress.ratio * 100) + '%';
    bar.append(fill);

    const foot = document.createElement('div');
    foot.className = 'lesson-foot';
    const meta = document.createElement('span');
    meta.className = 'lesson-meta';
    const parts = [];
    if (progress.due) parts.push(`${progress.due} due`);
    if (fresh) parts.push(`${fresh} new`);
    if (!progress.due && !fresh) parts.push('scheduled');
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

function beginSession() {
  if (state.active && state.active.index < state.active.ids.length) {
    retrying = state.active.step === 'produce' && state.active.lastResult != null;
    setView('session');
    return;
  }
  const active = startSession(state, curriculum, Date.now());
  if (!active) {
    $('home-return').textContent = 'No phrases are available right now.';
    return;
  }
  retrying = false;
  lastHeard = null;
  heardMs = null;
  listening = false;
  resetTyping();
  save();
  trackEvent('lesson_start', { mode: 'mixed' });
  setView('session');
}

function startFocusedSession(lessonId) {
  if (state.active && state.active.index < state.active.ids.length) {
    setView('session');
    return;
  }
  const lesson = lessons.find((item) => item.id === lessonId);
  if (!lesson) return;
  const pool = { phrases: curriculum.phrases.filter((phrase) => phrase.lesson === lessonId) };
  const active = startSession(state, pool, Date.now());
  if (!active) return;
  retrying = false;
  lastHeard = null;
  heardMs = null;
  listening = false;
  resetTyping();
  save();
  trackEvent('lesson_start', { mode: 'lesson', lesson: lessonId });
  setView('session');
}

/* ---------------------------------------------------------------- session */

function activeCard() {
  const active = state.active;
  if (!active) return null;
  return phraseById.get(active.ids[active.index]) || null;
}

function renderSession() {
  const active = state.active;
  if (!active) {
    setView('home');
    return;
  }
  if ((active.step || 'meet') !== 'produce') resetTyping();
  if (active.index >= active.ids.length) {
    finishCurrent(true);
    return;
  }
  const card = activeCard();
  if (!card) {
    finishCurrent(false);
    return;
  }

  $('session-count').textContent = `${active.index + 1} of ${active.ids.length}`;
  $('session-bar').style.width = Math.round((active.index / active.ids.length) * 100) + '%';
  $('session-topic').textContent = card.topic;

  for (const block of ['meet-block', 'produce-block', 'recognition-block', 'feedback-block', 'remediate-block']) {
    $(block).hidden = true;
  }

  const step = active.step || 'meet';
  if (step === 'meet') {
    stopTimer();
    $('meet-block').hidden = false;
    $('meet-kana').textContent = card.kana;
    $('meet-romaji').textContent = card.romaji;
    $('meet-en').textContent = card.en;
    $('meet-tip').textContent = card.tip;
  } else if (step === 'produce') {
    $('produce-block').hidden = false;
    $('prompt-en').textContent = card.en;
    if (!timerId) startTimer();
    $('typed-row').hidden = !typedMode;
    renderTypedFeedback();
    renderSpeechStatus();
  } else if (step === 'recognition') {
    stopTimer();
    $('recognition-block').hidden = false;
    renderHeard(card);
  } else if (step === 'feedback') {
    stopTimer();
    $('feedback-block').hidden = false;
    renderFeedback(active.lastResult);
  } else if (step === 'remediate') {
    stopTimer();
    $('remediate-block').hidden = false;
    renderRemediation(card);
  }
}

function startTimer() {
  stopTimer();
  timerStart = performance.now();
  $('timer').textContent = '0.0s';
  timerId = setInterval(() => {
    $('timer').textContent = formatMs(performance.now() - timerStart);
  }, 100);
}

function stopTimer() {
  if (timerId) clearInterval(timerId);
  timerId = null;
  return timerStart ? performance.now() - timerStart : 0;
}

function setStep(step) {
  if (!state.active) return;
  state.active.step = step;
  save();
  renderSession();
}

function hasRecognition() {
  return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

function renderSpeechStatus() {
  const note = $('speech-status');
  if (listening) note.textContent = 'Listening… say the phrase now. You can also type it below.';
  else if (typedMode)
    note.textContent = 'Typing is on and the speaking check is paused. Type the phrase and press "Check my typing".';
  else if (lastHeard && lastHeard.check && lastHeard.check.status === 'unavailable')
    note.textContent = 'Speech check could not hear you. Use the buttons below, or type the phrase.';
  else if (hasRecognition())
    note.textContent = 'Speech check runs automatically. You can also type the phrase or answer with the buttons.';
  else note.textContent = 'This browser does not offer speech recognition (for example, Firefox), so there is nothing to listen. The lesson still works: type the phrase below or use the buttons. No microphone is needed.';
}

function renderHeard(card) {
  const check = lastHeard && lastHeard.check;
  const typed = lastHeard && lastHeard.source === 'typed';
  $('heard-misheard-btn').textContent = typed ? 'I typed it wrong' : 'It misheard me';
  const subject = typed ? 'You typed' : 'I heard';
  if (!check || check.status !== 'mismatch') {
    $('heard-text').textContent = lastHeard
      ? `${subject}: “${lastHeard.text}”.`
      : typed
        ? 'Type the phrase or use the buttons below.'
        : 'The browser could not hear you. Use “I said it” instead.';
    $('heard-diff').textContent = '';
    return;
  }
  $('heard-text').textContent = `${subject} “${lastHeard.text}”. The phrase was “${card.kana}”.`;
  const chunk = check.missing[0];
  $('heard-diff').textContent = chunk
    ? `The part that changed was “${chunk}”. That is a different phrase, not a timing issue.`
    : 'That was a different phrase. Check the kana before you try it again.';
}

function onHear() {
  const card = activeCard();
  if (card) speak(card.kana, 0.9);
}

function onHearSlow() {
  const card = activeCard();
  if (card) speak(card.kana, 0.6);
}

function cancelRecognition() {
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
    // A recogniser that cannot stop is still harmless once its handlers are gone.
  }
}

function takeMs() {
  const elapsed = stopTimer();
  if (heardMs != null) {
    const value = heardMs;
    heardMs = null;
    return value;
  }
  return elapsed;
}

function onSay() {
  if (!activeCard()) return;
  heardMs = null;
  lastHeard = null;
  listening = false;
  resetTyping();
  setStep('produce');
  autoListen();
}

function onSaid() {
  const active = state.active;
  const card = activeCard();
  if (!active || !card) return;
  cancelRecognition();
  const ms = takeMs();
  const now = Date.now();
  const before = state.phrases[card.id] || null;
  let result;
  if (retrying) {
    applyPractice(state, card.id, ms, now);
    result = { id: card.id, outcome: 'fixed', ms: Math.round(ms), at: now };
    retrying = false;
  } else {
    applySuccess(state, card.id, ms, now);
    result = { id: card.id, outcome: 'success', ms: Math.round(ms), at: now };
  }
  active.lastResult = result;
  active.step = 'feedback';
  save();
  trackStepComplete(card, result, before);
  renderSession();
}

function onReveal() {
  const active = state.active;
  const card = activeCard();
  if (!active || !card) return;
  cancelRecognition();
  const ms = takeMs();
  const now = Date.now();
  const before = state.phrases[card.id] || null;
  applyMiss(state, card.id, ms, now);
  const result = { id: card.id, outcome: 'miss', ms: Math.round(ms), at: now };
  active.lastResult = result;
  active.step = 'remediate';
  retrying = false;
  save();
  trackStepComplete(card, result, before);
  renderSession();
}

function onMisheard() {
  const active = state.active;
  const card = activeCard();
  if (!active || !card) return;
  cancelRecognition();
  const ms = takeMs();
  const now = Date.now();
  const before = state.phrases[card.id] || null;
  applyHold(state, card.id, ms, now);
  const result = { id: card.id, outcome: 'hold', ms: Math.round(ms), at: now };
  active.lastResult = result;
  active.step = 'feedback';
  retrying = false;
  save();
  trackStepComplete(card, result, before);
  renderSession();
}

// The typed path uses the same text checker as speech, so it never touches the
// recognition service. It is offered before speaking and stays available in
// the produce step for learners who prefer to write or have no microphone.
function resetTyping() {
  typedMode = false;
  typedMessage = '';
  const row = $('typed-row');
  if (row) row.hidden = true;
  const note = $('typed-feedback');
  if (note) {
    note.hidden = true;
    note.textContent = '';
  }
  const input = $('typed-input');
  if (input) input.value = '';
}

function renderTypedFeedback() {
  const note = $('typed-feedback');
  if (!note) return;
  if (!typedMessage) {
    note.hidden = true;
    note.textContent = '';
    return;
  }
  note.hidden = false;
  note.textContent = typedMessage;
}

function onTypeInstead() {
  if (!activeCard()) return;
  cancelRecognition();
  listening = false;
  heardMs = null;
  lastHeard = null;
  typedMode = true;
  typedMessage = '';
  if (state.active.step !== 'produce') setStep('produce');
  else renderSession();
  const input = $('typed-input');
  if (input) input.focus();
}

function onTypedCheck() {
  const card = activeCard();
  const input = $('typed-input');
  if (!card || !input) return;
  const text = (input.value || '').trim();
  const check = checkTranscript(text, card);
  if (check.status === 'unavailable') {
    typedMessage = 'Type the phrase in kana or romaji first, or use the buttons above.';
    renderTypedFeedback();
    return;
  }
  const ms = takeMs();
  lastHeard = { text, check, source: 'typed' };
  typedMessage = '';
  if (check.status === 'match') {
    heardMs = ms;
    onSaid();
  } else {
    setStep('recognition');
  }
}

function renderFeedback(result) {
  const card = result ? phraseById.get(result.id) : activeCard();
  if (!card) return;
  const outcome = result ? result.outcome : 'success';
  const ms = result ? result.ms : null;
  if (outcome === 'hold') {
    $('feedback-title').textContent = 'Held, not counted.';
    $('feedback-time').textContent = '—';
    $('feedback-quality').textContent =
      'The schedule did not move. A misheard sentence is not a wrong one.';
  } else if (outcome === 'fixed') {
    $('feedback-title').textContent = 'Fixed on the retry.';
    $('feedback-time').textContent = formatMs(ms);
    $('feedback-quality').textContent = 'You said it. It still returns tomorrow, because the first attempt was missed.';
  } else {
    $('feedback-title').textContent = 'Said.';
    $('feedback-time').textContent = formatMs(ms);
    $('feedback-quality').textContent = describeTime(ms);
  }
  $('feedback-kana').textContent = card.kana;
  $('feedback-romaji').textContent = card.romaji;
  $('feedback-note').textContent =
    outcome === 'hold' ? 'Use “Next phrase” and keep going. Nothing was lost.' : 'Hear it once more before you move on.';
  $('feedback-next-btn').textContent =
    state.active && state.active.index + 1 >= state.active.ids.length ? 'Finish session' : 'Next phrase';
}

function renderRemediation(card) {
  $('remediate-kana').textContent = card.kana;
  $('remediate-romaji').textContent = card.romaji;
  const list = $('chunk-list');
  list.replaceChildren();
  for (const chunk of card.chunks) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'chunk';
    button.textContent = chunk;
    button.addEventListener('click', () => speak(chunk, 0.75));
    list.append(button);
  }
}

function onRetry() {
  if (!state.active) return;
  retrying = true;
  heardMs = null;
  lastHeard = null;
  listening = false;
  resetTyping();
  state.active.step = 'produce';
  save();
  renderSession();
  autoListen();
}

function nextCard() {
  const active = state.active;
  if (!active) return;
  if (active.lastResult) pushResult(state, active.lastResult);
  save();
  if (!state.active) {
    setView('home');
    return;
  }
  if (state.active.index >= state.active.ids.length) finishCurrent(true);
  else renderSession();
}

function endSession() {
  if (!state.active) {
    setView('home');
    return;
  }
  if (state.active.lastResult) pushResult(state, state.active.lastResult);
  finishCurrent(state.active.index >= state.active.ids.length);
}

function finishCurrent(completed) {
  lastSession = finishSession(state, Date.now(), { completed });
  retrying = false;
  lastHeard = null;
  heardMs = null;
  listening = false;
  resetTyping();
  save();
  trackEvent('lesson_complete', {
    completed: completed === true,
    produced: lastSession ? lastSession.produced : 0,
    phrases: lastSession ? lastSession.phraseIds.length : 0,
    median_bucket: responseBucket(lastSession ? lastSession.medianMs : null, FAST_MS, SLOW_MS),
  });
  setView(lastSession ? 'summary' : 'home');
}

/* --------------------------------------------------------------- summary */

function renderSummary() {
  const session = lastSession || state.sessions[state.sessions.length - 1] || null;
  $('summary-title').textContent = session && session.produced > 0
    ? `You said ${plural(session.produced, 'phrase')}.`
    : 'Session ended.';
  $('summary-produced').textContent = session ? String(session.produced) : '0';
  $('summary-median').textContent = session && session.medianMs != null ? formatMs(session.medianMs) : '—';
  $('summary-due').textContent = String(dueCount(state));
  $('summary-new').textContent = String(newIds(state, curriculum).length);
  $('summary-return').textContent = returnReason(state, curriculum);

  const list = $('summary-list');
  list.replaceChildren();
  if (session) {
    for (const id of session.phraseIds) {
      const card = phraseById.get(id);
      if (!card) continue;
      const result = session.results.find((item) => item.id === id);
      const row = document.createElement('li');
      const kana = document.createElement('span');
      kana.className = 'summary-kana';
      kana.textContent = card.kana;
      const meta = document.createElement('span');
      meta.className = 'summary-meta';
      meta.textContent = result
        ? result.outcome === 'miss'
          ? 'missed · returns tomorrow'
          : result.outcome === 'hold'
            ? 'held · not counted'
            : `${result.outcome === 'fixed' ? 'fixed' : 'said'} · ${formatMs(result.ms)}`
        : 'not reached';
      row.append(kana, meta);
      list.append(row);
    }
  }
}

/* -------------------------------------------------------------- progress */

function renderProgress() {
  $('progress-known').textContent = String(speakableCount(state));
  $('progress-due').textContent = String(dueCount(state));
  $('progress-streak').textContent = String((state.streak && state.streak.count) || 0);
  $('progress-sessions').textContent = String(state.sessions.length);
  renderTrend();
  renderProgressLessons();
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

function renderProgressLessons() {
  const wrap = $('progress-lessons');
  wrap.replaceChildren();
  const now = Date.now();
  for (const lesson of lessons) {
    const section = document.createElement('section');
    section.className = 'progress-lesson';
    const head = document.createElement('div');
    head.className = 'progress-lesson-head';
    const heading = document.createElement('h3');
    heading.textContent = lesson.title;
    const progress = lessonProgress(state, lesson);
    const count = document.createElement('span');
    count.className = 'pill';
    count.textContent = `${progress.said} / ${progress.total}`;
    head.append(heading, count);
    section.append(head);

    for (const phrase of lesson.phrases) {
      const rec = state.phrases[phrase.id] || null;
      const row = document.createElement('div');
      row.className = 'phrase-row';

      const main = document.createElement('div');
      main.className = 'phrase-main';
      const kana = document.createElement('span');
      kana.className = 'phrase-kana';
      kana.textContent = phrase.kana;
      const en = document.createElement('span');
      en.className = 'phrase-en';
      en.textContent = phrase.en;
      main.append(kana, en);

      const dots = document.createElement('div');
      dots.className = 'dots';
      dots.setAttribute('aria-label', rec ? `Strength ${rec.box} of ${BOX_DAYS.length - 1}` : 'Not started');
      for (let index = 0; index < BOX_DAYS.length; index += 1) {
        const dot = document.createElement('span');
        dot.className = 'dot' + (rec && index <= rec.box ? ' on' : '');
        dots.append(dot);
      }

      const meta = document.createElement('div');
      meta.className = 'phrase-meta';
      meta.textContent = rec
        ? `${rec.bestMs != null ? 'best ' + formatMs(rec.bestMs) : 'no time yet'} · ${dueLabel(rec, now)}`
        : 'New';

      row.append(main, dots, meta);
      section.append(row);
    }
    wrap.append(section);
  }
}

function dueLabel(rec, now) {
  if (!rec || rec.seen === 0) return 'New';
  if (rec.due == null) return 'Unscheduled';
  if (rec.due <= now) return 'Due now';
  const days = Math.ceil((rec.due - now) / DAY_MS);
  if (days <= 1) return 'Tomorrow';
  return `In ${days} days`;
}

/* ----------------------------------------------------------- recognition */

// Speech checking starts with the clock, not behind another button. A clean
// match moves straight to feedback; a different phrase stops at the comparison
// so the learner sees the error and chooses how to treat it.
function autoListen() {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const card = activeCard();
  if (!Recognition || !card || listening) return;
  try {
    const current = new Recognition();
    recognition = current;
    current.lang = 'ja-JP';
    current.interimResults = false;
    current.maxAlternatives = 1;
    let settled = false;
    const clear = () => {
      if (recognition === current) recognition = null;
      listening = false;
    };
    current.onresult = (event) => {
      if (settled) return;
      settled = true;
      const text = event.results[0][0].transcript || '';
      heardMs = stopTimer();
      const check = checkTranscript(text, card);
      lastHeard = { text, check };
      clear();
      if (check.status === 'match') onSaid();
      else if (check.status === 'mismatch') setStep('recognition');
      else renderSession();
    };
    current.onerror = () => {
      if (settled) return;
      settled = true;
      heardMs = stopTimer();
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

/* ----------------------------------------------------------------- wiring */

function wire() {
  $('start-btn').addEventListener('click', beginSession);
  $('nav-progress').addEventListener('click', () => setView('progress'));
  $('brand-home').addEventListener('click', () => setView(state.active ? 'session' : 'home'));

  $('hear-btn').addEventListener('click', onHear);
  $('hear-slow-btn').addEventListener('click', onHearSlow);
  $('say-btn').addEventListener('click', onSay);
  $('type-instead-btn').addEventListener('click', onTypeInstead);
  $('type-btn').addEventListener('click', onTypeInstead);
  $('typed-check-btn').addEventListener('click', onTypedCheck);
  $('typed-input').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      onTypedCheck();
    }
  });
  $('said-btn').addEventListener('click', onSaid);
  $('reveal-btn').addEventListener('click', onReveal);
  $('misheard-btn').addEventListener('click', onMisheard);
  $('heard-right-btn').addEventListener('click', onSaid);
  $('heard-wrong-btn').addEventListener('click', onReveal);
  $('heard-misheard-btn').addEventListener('click', onMisheard);
  $('feedback-hear-btn').addEventListener('click', onHear);
  $('feedback-next-btn').addEventListener('click', nextCard);
  $('remediate-hear-btn').addEventListener('click', onHear);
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

// A small, explicit surface for the browser test. It reads state and renders,
// but it cannot bypass the same scheduling functions the UI uses.
window.Zetto = {
  getState: () => JSON.parse(JSON.stringify(state)),
  getView: () => view,
  render: () => render(),
  analytics: () => ({
    enabled: ANALYTICS.enabled === true,
    excludedReason: ANALYTICS.excludedReason || null,
  }),
  lessons,
  curriculum,
};
