// Zetto composition root. It owns the browser-facing side effects (DOM, timers,
// speech providers, storage, analytics) and delegates lesson behaviour to the
// session machine and rendering to views/*.

import { curriculum, lessons, phraseById } from './curriculum.js';
import { ACTIVATION, visitUpdate } from './activation.js';
import { FAST_MS, SLOW_MS, describeTime, formatMs, newState } from './domain/learning.js';
import { createSessionMachine } from './domain/session.js';
import { analyticsFromWindow } from './services/analytics.js';
import { browserRecognitionProvider, typedRecognitionProvider } from './services/speech-recognition.js';
import { browserSynthesisProvider } from './services/speech-synthesis.js';
import { createStorage } from './services/storage.js';
import { renderHome } from './views/home.js';
import { renderSession } from './views/session.js';
import { renderSummary } from './views/summary.js';
import { renderProgress } from './views/progress.js';

const $ = (id) => document.getElementById(id);

const SPEECH = browserSynthesisProvider();
const RECOGNITION = browserRecognitionProvider();
const TYPED = typedRecognitionProvider();
const ANALYTICS = analyticsFromWindow();

let view = 'home';
let storageConflict = false;
let state = null;
let recognition = null;
let timerId = null;
let timerStart = 0;
let jaVoice = null;
let voicesLoaded = false;

const storage = createStorage({
  onConflict: () => {
    storageConflict = true;
    if (view === 'home') render();
  },
});

state = loadState();

function loadState() {
  const loaded = storage.load(curriculum);
  return loaded.state || newState();
}

function save() {
  storage.save(state);
}

function trackEvent(name, props) {
  ANALYTICS.track(name, props || {});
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

/* ---------------------------------------------------------------- timers */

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

/* --------------------------------------------------------------- speech IO */

function pickVoice() {
  if (!SPEECH.available()) return;
  const voices = SPEECH.voices();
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
  if (!SPEECH.available()) {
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
  SPEECH.speak(text, { rate, lang: 'ja-JP', voice: jaVoice });
}

function listen(attempt, handlers) {
  if (!RECOGNITION.available()) return null;
  recognition = RECOGNITION.start({
    lang: 'ja-JP',
    onResult: (result) => handlers.onResult(result),
    onError: (error) => handlers.onError(error),
    onEnd: () => handlers.onEnd(),
  });
  return recognition;
}

function cancelListening() {
  if (!recognition) return;
  const current = recognition;
  recognition = null;
  try {
    current.abort();
  } catch {
    // A stale attempt token is enough to ignore a recogniser that will not stop.
  }
}

// Typed completion uses the silent provider, so the lesson runs where no
// recogniser exists. There is no audio and therefore no time measurement.
function typePhrase(text) {
  if (view !== 'session' || !state.active) return false;
  TYPED.start({
    onResult: ({ transcript }) => machine.typed(transcript),
    onError: () => {},
    onEnd: () => {},
  });
  return TYPED.submit(text);
}

/* ---------------------------------------------------------------- machine */

const machine = createSessionMachine({
  state,
  curriculum,
  lessons,
  coach: debugEnabled() && window.zettoCoach ? window.zettoCoach : undefined,
  hooks: {
    render: () => render(),
    save,
    track: trackEvent,
    listen,
    cancelListen: cancelListening,
    startTimer,
    stopTimer,
    onSummary: () => setView('summary'),
  },
});

function viewContext() {
  return {
    $,
    document,
    state,
    curriculum,
    lessons,
    snapshot: machine.snapshot(),
    phraseById,
    storageConflict,
    formatMs,
    describeTime,
    speak,
    hasRecognition: () => RECOGNITION.available(),
    updateVoiceNote,
    onFocus: (id) => {
      if (!machine.focus(id)) return;
      setView('session');
    },
    onStartTimer: startTimer,
    onStopTimer: stopTimer,
    timerRunning: () => timerId !== null,
    onFinish: (arg) => {
      if (arg === 'home') setView('home');
      else machine.finish(arg === true);
    },
  };
}

/* ------------------------------------------------------------------ views */

function render() {
  if (view === 'home') renderHome(viewContext());
  else if (view === 'session') renderSession(viewContext());
  else if (view === 'summary') renderSummary(viewContext());
  else if (view === 'progress') renderProgress(viewContext());
}

function setView(next) {
  if (view === 'session' && next !== 'session') machine.cancel();
  view = next;
  const sections = /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('.view'));
  for (const section of sections) {
    section.hidden = section.id !== 'view-' + next;
  }
  window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
  render();
}

/* ----------------------------------------------------------------- wiring */

function beginSession() {
  if (!machine.begin()) {
    $('home-return').textContent = 'No phrases are available right now.';
    return;
  }
  setView('session');
}

function resetProgress() {
  if (!window.confirm('Reset all progress in this browser? This cannot be undone.')) return;
  state = newState();
  machine.bind(state);
  save();
  setView('home');
}

function wire() {
  $('start-btn').addEventListener('click', beginSession);
  $('nav-progress').addEventListener('click', () => setView('progress'));
  $('brand-home').addEventListener('click', () => setView(state.active ? 'session' : 'home'));

  $('hear-btn').addEventListener('click', () => {
    const card = machine.activeCard();
    if (card) speak(card.kana, 0.9);
  });
  $('hear-slow-btn').addEventListener('click', () => {
    const card = machine.activeCard();
    if (card) speak(card.kana, 0.6);
  });
  $('say-btn').addEventListener('click', () => machine.say());
  $('said-btn').addEventListener('click', () => machine.said());
  $('reveal-btn').addEventListener('click', () => machine.reveal());
  $('misheard-btn').addEventListener('click', () => machine.misheard());
  $('heard-right-btn').addEventListener('click', () => machine.said());
  $('heard-wrong-btn').addEventListener('click', () => machine.reveal());
  $('heard-misheard-btn').addEventListener('click', () => machine.misheard());
  $('feedback-hear-btn').addEventListener('click', () => {
    const card = machine.activeCard();
    if (card) speak(card.kana, 0.9);
  });
  $('feedback-next-btn').addEventListener('click', () => machine.next());
  $('remediate-hear-btn').addEventListener('click', () => {
    const card = machine.activeCard();
    if (card) speak(card.kana, 0.9);
  });
  $('retry-btn').addEventListener('click', () => machine.retry());
  $('moveon-btn').addEventListener('click', () => machine.next());
  $('end-btn').addEventListener('click', () => machine.end());

  $('summary-again-btn').addEventListener('click', () => {
    machine.machine.lastSession = null;
    beginSession();
  });
  $('summary-progress-btn').addEventListener('click', () => setView('progress'));
  $('back-home-btn').addEventListener('click', () => setView('home'));
  $('progress-reset-btn').addEventListener('click', resetProgress);
  $('home-reset-btn').addEventListener('click', resetProgress);

  if (SPEECH.available()) {
    pickVoice();
    SPEECH.onChange(pickVoice);
    window.setTimeout(() => {
      voicesLoaded = true;
      pickVoice();
    }, 900);
  }
}

function boot() {
  wire();
  setView('home');
  storage.watch();
  markVisit();
  trackEvent('app_view', { product: 'zetto' });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}

// The debug surface is a non-production flag. `?zetto_debug=1` re-enables it on
// a deployed origin for the acceptance browser; a normal live visitor never
// gets a window.Zetto object.
function debugEnabled() {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('zetto_debug') === '1') return true;
    const host = window.location.hostname;
    return host === 'localhost' || host === '127.0.0.1' || /\.(test|local)$/.test(host || '');
  } catch {
    // No location (unit tests): the debug surface is available.
    return true;
  }
}

if (debugEnabled()) {
  window.Zetto = {
    getState: () => JSON.parse(JSON.stringify(state)),
    getView: () => view,
    getPhase: () => machine.snapshot().phase,
    render: () => render(),
    type: typePhrase,
    analytics: () => ({
      enabled: ANALYTICS.enabled === true,
      excludedReason: ANALYTICS.excludedReason || null,
    }),
    lessons,
    curriculum,
  };
}
