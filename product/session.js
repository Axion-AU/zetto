import { framesByCompetency, lessons } from './curriculum.js';
import { responseBucket } from './activation.js';
import {
  DAY_MS,
  FAST_MS,
  SESSION_CAP,
  SLOW_MS,
  checkComprehension,
  checkProduction,
  currentTask,
  finishSession,
  makeTask,
  pushResult,
  recordHold,
  recordMiss,
  recordPractice,
  recordSuccess,
  skillIdsFor,
  startSession,
} from './engine.js';

/**
 * Drill transitions and attempt state. The browser supplies rendering, storage,
 * timing and speech so the same rules can run without a document or microphone.
 * @param {{
 *   getState: () => ReturnType<import('./engine.js').newState>,
 *   save: () => void,
 *   render: () => void,
 *   setView: (view: string) => void,
 *   stopTimer: () => number,
 *   track: (event: string, data: Record<string, unknown>) => void,
 *   stepPayload: (task: NonNullable<ReturnType<typeof currentTask>>, result: {outcome: string, ms: number | null}) => Record<string, unknown>,
 *   speech: import('./services/speech-recognition.js').RecognitionProvider,
 *   now?: () => number,
 * }} options
 */
export function createSessionMachine({
  getState, save, render, setView, stopTimer, track, stepPayload, speech, now = Date.now,
}) {
  let phase = 'meet';
  let retrying = false;
  let lastSession = null;
  let lastHeard = null;
  let lastAnswer = null;
  let heardMs = null;
  let attempt = null;

  function cancel() {
    const previous = attempt;
    attempt = null;
    previous?.handle?.abort();
    heardMs = null;
    stopTimer();
  }

  function reset() {
    cancel();
    retrying = false;
    lastHeard = null;
    lastAnswer = null;
    phase = 'meet';
  }

  function clear() {
    reset();
    lastSession = null;
  }

  function createFocusedSession(state, lessonId, at) {
    const lesson = lessons.find((item) => item.id === lessonId);
    if (!lesson) return false;
    const seed = (at / DAY_MS) | 0;
    const tasks = [];
    for (const item of lesson.competencies) {
      if (tasks.length >= SESSION_CAP) break;
      const frames = framesByCompetency.get(item.id) || [];
      if (!frames.length) continue;
      const frame = frames[seed % frames.length];
      const assignment = {};
      for (const [slot, values] of Object.entries(frame.slots)) {
        assignment[slot] = values[(seed + tasks.length) % values.length];
      }
      const kind = tasks.length % 2 === 0 ? 'comprehend' : 'produce';
      const task = makeTask(state, { kind, frameId: frame.id, assignment }, seed + tasks.length);
      if (task) tasks.push(task);
    }
    if (!tasks.length) return false;
    state.active = { tasks, index: 0, results: [], startedAt: at, lastResult: null, seed };
    return true;
  }

  function begin(lessonId = '') {
    const state = getState();
    reset();
    if (currentTask(state)) {
      if (state.active.lastResult) {
        // This result already affected scheduling. Resume at feedback so it
        // can be committed to the session without applying the outcome again.
        phase = state.active.lastResult.outcome === 'miss' ? 'remediate' : 'feedback';
      }
      setView('session');
      return true;
    }

    const at = now();
    const created = lessonId ? createFocusedSession(state, lessonId, at) : startSession(state, at);
    if (!created) return false;
    lastSession = null;
    save();
    track('lesson_start', lessonId ? { mode: 'lesson', lesson: lessonId } : { mode: 'adaptive' });
    setView('session');
    return true;
  }

  function setPhase(next) {
    phase = next;
    save();
    render();
  }

  function record(outcome, task, ms) {
    const state = getState();
    if (!state.active || currentTask(state) !== task) return;
    const at = now();
    const ids = skillIdsFor(task.utterance);
    const result = {
      id: task.key,
      kind: task.kind,
      competency: task.competency,
      outcome,
      ms: ms == null ? null : Math.round(ms),
      at,
    };
    const payload = stepPayload(task, result);
    if (outcome === 'success') recordSuccess(state, ids, ms, at);
    else if (outcome === 'fixed') recordPractice(state, ids, ms, at);
    else if (outcome === 'miss') recordMiss(state, ids, ms, at);
    else recordHold(state, ids, ms, at);
    retrying = false;
    state.active.lastResult = result;
    phase = outcome === 'miss' ? 'remediate' : 'feedback';
    save();
    track('step_complete', payload);
    render();
  }

  function choose(index, task) {
    if (phase !== 'choose' || currentTask(getState()) !== task || !task.options[index]) return;
    const check = checkComprehension(index, task);
    cancel();
    if (!check.correct) {
      lastAnswer = { chosen: task.options[index].text, answer: check.answer };
    }
    record(check.correct ? (retrying ? 'fixed' : 'success') : 'miss', task, null);
  }

  function say(outcome = 'success') {
    const task = currentTask(getState());
    if (!task || (phase !== 'produce' && phase !== 'recognition')) return;
    // Only a result that carried audio is a response-time measurement.
    const ms = heardMs;
    cancel();
    if (outcome === 'hold') lastHeard = null;
    record(outcome === 'success' && retrying ? 'fixed' : outcome, task, ms);
  }

  function listen(task) {
    if (!speech.available() || attempt) return;
    const listening = { task, handle: null };
    attempt = listening;
    const settle = () => {
      if (attempt !== listening || currentTask(getState()) !== task) return false;
      attempt = null;
      return true;
    };
    const unavailable = () => {
      if (!settle()) return;
      heardMs = null;
      lastHeard = { text: '', check: { status: 'unavailable' } };
      render();
    };
    render();
    listening.handle = speech.start({
      onResult({ transcript, typed }) {
        if (!settle()) return;
        const check = checkProduction(transcript, task);
        lastHeard = { text: transcript, check };
        heardMs = transcript.trim() && !typed ? stopTimer() : null;
        if (check.status === 'match') say();
        else if (check.status === 'mismatch') setPhase('recognition');
        else render();
      },
      onError: unavailable,
      onEnd: unavailable,
    });
    if (!listening.handle) unavailable();
  }

  function present() {
    const task = currentTask(getState());
    if (!task || phase !== 'meet') return;
    if (task.kind === 'comprehend') {
      setPhase('choose');
      return;
    }
    cancel();
    lastHeard = null;
    setPhase('produce');
    listen(task);
  }

  function retry() {
    const task = currentTask(getState());
    if (!task || phase !== 'remediate') return;
    cancel();
    retrying = true;
    lastHeard = null;
    lastAnswer = null;
    const next = task.kind === 'comprehend' ? 'choose' : 'produce';
    setPhase(next);
    if (next === 'produce') listen(task);
  }

  function next() {
    const state = getState();
    if ((phase !== 'feedback' && phase !== 'remediate') || !state.active?.lastResult) return;
    pushResult(state, state.active.lastResult);
    if (state.active.index >= state.active.tasks.length) {
      finish(true);
      return;
    }
    reset();
    save();
    render();
  }

  function end() {
    const state = getState();
    if (!state.active) {
      setView('home');
      return;
    }
    if (state.active.lastResult) pushResult(state, state.active.lastResult);
    finish(state.active.index >= state.active.tasks.length);
  }

  function finish(completed) {
    lastSession = finishSession(getState(), now(), { completed });
    reset();
    save();
    track('lesson_complete', {
      completed: completed === true,
      produced: lastSession ? lastSession.produced : 0,
      skills: lastSession ? lastSession.tasks.length : 0,
      median_bucket: responseBucket(lastSession?.medianMs ?? null, FAST_MS, SLOW_MS),
    });
    setView(lastSession ? 'summary' : 'home');
  }

  return {
    get phase() { return phase; },
    get listening() { return attempt !== null; },
    get lastSession() { return lastSession; },
    get lastHeard() { return lastHeard; },
    get lastAnswer() { return lastAnswer; },
    begin, present, choose, say, retry, next, end, finish, cancel, clear,
  };
}
