// Session state machine for the spoken lesson.
//
// Phases: idle -> presenting -> listening -> feedback -> summary. `retrying`
// belongs to the machine, not to a sibling module variable, and every listening
// attempt carries a card id plus a sequence number so a late recogniser result
// cannot credit a different card.
//
// The machine is pure enough to run under node --test: rendering, persistence,
// timers, recognition and analytics are injected hooks, not imported globals.

import { phraseById } from '../curriculum.js';
import {
  FAST_MS,
  SESSION_CAP,
  SLOW_MS,
  dueIds,
  finishSession,
  pushResult,
  startSessionFromIds,
} from './learning.js';
import { coachAdapter } from '../adapters/adaptive-coach.js';
import { checkTranscript } from './evaluation.js';
import { responseBucket } from '../activation.js';

export const PHASES = Object.freeze(['idle', 'presenting', 'listening', 'feedback', 'summary']);

/**
 * @typedef {{
 *   render?: () => void,
 *   save?: () => void,
 *   track?: (name: string, props?: Record<string, unknown>) => void,
 *   listen?: (attempt: { id: string, seq: number }, cb: {
 *     onResult: (r: { transcript: string, typed?: boolean }) => void,
 *     onError: (e: unknown) => void,
 *     onEnd: () => void,
 *   }) => any,
 *   cancelListen?: () => void,
 *   startTimer?: () => void,
 *   stopTimer?: () => number,
 *   onSummary?: () => void,
 * }} SessionHooks
 */

/**
 * @param {{ state: any, curriculum: any, lessons?: any[], hooks?: SessionHooks, coach?: any, now?: () => number }} options
 */
export function createSessionMachine(options) {
  let state = options.state;
  const curriculum = options.curriculum;
  const hooks = options.hooks || {};
  const coach = coachAdapter({ coach: options.coach });
  const now = options.now || Date.now;
  const noop = () => {};
  const render = hooks.render || noop;
  const persist = hooks.save || noop;
  const track = hooks.track || noop;
  const cancelListen = hooks.cancelListen || noop;
  const startTimer = hooks.startTimer || noop;
  const stopTimer = hooks.stopTimer || (() => 0);

  const machine = {
    phase: 'idle',
    step: 'meet',
    retrying: false,
    attempt: null,
    seq: 0,
    listening: false,
    lastHeard: null,
    lastResult: null,
    lastSession: null,
    heardMs: null,
  };

  function activeCard() {
    const active = state.active;
    if (!active) return null;
    return phraseById.get(active.ids[active.index]) || null;
  }

  function phaseForStep(step) {
    if (step === 'feedback' || step === 'remediate') return 'feedback';
    if (step === 'produce' || step === 'recognition') return 'listening';
    return 'presenting';
  }

  function emit() {
    render();
  }

  function commit() {
    persist();
    emit();
  }

  function clearListening() {
    cancelListen();
    machine.attempt = null;
    machine.listening = false;
  }

  function cancel() {
    machine.seq += 1;
    machine.heardMs = null;
    clearListening();
    stopTimer();
  }

  function takeMs() {
    stopTimer();
    const value = machine.heardMs;
    machine.heardMs = null;
    return value;
  }

  function isCurrent(attempt) {
    return (
      attempt != null &&
      machine.attempt === attempt &&
      state.active != null &&
      activeCard() != null &&
      activeCard().id === attempt.id
    );
  }

  function setStep(step) {
    if (!state.active) return;
    state.active.step = step;
    machine.step = step;
    machine.phase = phaseForStep(step);
    commit();
  }

  function startListening() {
    const card = activeCard();
    if (!card || machine.listening || typeof hooks.listen !== 'function') return;
    const attempt = { id: card.id, seq: ++machine.seq };
    machine.attempt = attempt;
    machine.listening = true;
    const handle = hooks.listen(attempt, {
      onResult: ({ transcript, typed }) => {
        if (!isCurrent(attempt)) return;
        const heardCard = activeCard();
        if (!heardCard) return;
        machine.heardMs = typed ? null : stopTimer();
        const check = checkTranscript(transcript, heardCard);
        machine.lastHeard = { text: transcript, check, typed: Boolean(typed) };
        clearListening();
        if (check.status === 'match') record(heardCard, 'success', takeMs());
        else if (check.status === 'mismatch') setStep('recognition');
        else emit();
      },
      onError: () => {
        if (!isCurrent(attempt)) return;
        machine.heardMs = null;
        machine.lastHeard = { text: '', check: { status: 'unavailable' } };
        clearListening();
        emit();
      },
      onEnd: () => {
        if (!isCurrent(attempt)) return;
        clearListening();
        emit();
      },
    });
    if (!handle) {
      clearListening();
      machine.lastHeard = { text: '', check: { status: 'unavailable' } };
    }
    emit();
  }

  function record(card, kind, ms) {
    const active = state.active;
    if (!active || !card) return;
    const at = now();
    const before = state.phrases[card.id] || null;
    const rounded = ms == null ? null : Math.round(ms);
    const outcome = kind === 'success' && machine.retrying ? 'fixed' : kind;
    const decision = coach.record({ itemId: card.id, outcome, ms, at, state });
    /** @type {any} */
    const result = { id: card.id, outcome, ms: rounded, at };
    machine.retrying = false;
    machine.step = outcome === 'miss' ? 'remediate' : 'feedback';
    if (!decision.accepted) {
      // A coach that refuses an outcome still gets the result reported; the
      // local record simply was not changed by it.
      track('coach_rejected', { item: card.id, outcome });
    }
    active.step = machine.step;
    active.lastResult = result;
    machine.lastResult = result;
    machine.phase = 'feedback';
    commit();
    track('step_complete', {
      lesson: card.lesson,
      phrase: card.id,
      outcome: result.outcome,
      ms_bucket: responseBucket(result.ms, FAST_MS, SLOW_MS),
      phase: before && before.seen > 0 ? 'review' : 'new',
      box_before: before ? before.box : 0,
      box_after: (state.phrases[card.id] || {}).box || 0,
    });
  }

  function begin() {
    const active = state.active;
    if (active && active.index < active.ids.length) {
      machine.step = active.step || 'meet';
      machine.retrying = machine.step === 'produce' && active.lastResult != null;
      machine.phase = phaseForStep(machine.step);
      machine.lastResult = active.lastResult || null;
      emit();
      return true;
    }
    const at = now();
    const selected = coach.select({
      candidateIds: curriculum.phrases.map((phrase) => phrase.id),
      dueIds: dueIds(state, curriculum, at),
      now: at,
      limit: SESSION_CAP,
      state,
    });
    const created = startSessionFromIds(state, selected.ids, at);
    if (!created) return false;
    cancel();
    machine.step = 'meet';
    machine.phase = 'presenting';
    machine.retrying = false;
    machine.lastHeard = null;
    machine.lastResult = null;
    commit();
    track('lesson_start', { mode: 'mixed' });
    return true;
  }

  function focus(lessonId) {
    if (state.active && state.active.index < state.active.ids.length) {
      emit();
      return true;
    }
    const lesson = (options.lessons || []).find((item) => item.id === lessonId);
    if (!lesson) return false;
    const at = now();
    const selected = coach.select({
      candidateIds: lesson.phrases.map((phrase) => phrase.id),
      dueIds: dueIds(state, { phrases: lesson.phrases }, at),
      now: at,
      limit: SESSION_CAP,
      state,
    });
    const created = startSessionFromIds(state, selected.ids, at);
    if (!created) return false;
    cancel();
    machine.step = 'meet';
    machine.phase = 'presenting';
    machine.retrying = false;
    machine.lastHeard = null;
    machine.lastResult = null;
    commit();
    track('lesson_start', { mode: 'lesson', lesson: lessonId });
    return true;
  }

  function say() {
    const card = activeCard();
    if (!card) return;
    clearListening();
    machine.lastHeard = null;
    startTimer();
    setStep('produce');
    startListening();
  }

  function said() {
    const card = activeCard();
    if (!card || !state.active) return;
    const ms = takeMs();
    clearListening();
    record(card, 'success', ms);
  }

  function reveal() {
    const card = activeCard();
    if (!card || !state.active) return;
    const ms = takeMs();
    clearListening();
    record(card, 'miss', ms);
  }

  function misheard() {
    const card = activeCard();
    if (!card || !state.active) return;
    const ms = takeMs();
    clearListening();
    record(card, 'hold', ms);
  }

  function retry() {
    if (!state.active) return;
    clearListening();
    machine.retrying = true;
    machine.lastHeard = null;
    startTimer();
    setStep('produce');
    startListening();
  }

  function typed(transcript) {
    const card = activeCard();
    if (!card || !state.active) return false;
    const check = checkTranscript(transcript, card);
    machine.lastHeard = { text: transcript, check, typed: true };
    if (check.status === 'match') record(card, 'success', null);
    else if (check.status === 'mismatch') setStep('recognition');
    else emit();
    return true;
  }

  function next() {
    const active = state.active;
    if (!active) return;
    if (active.lastResult) pushResult(state, active.lastResult);
    machine.lastResult = null;
    commit();
    if (!state.active) {
      machine.phase = 'idle';
      emit();
      return;
    }
    if (state.active.index >= state.active.ids.length) {
      finish(true);
      return;
    }
    machine.step = state.active.step || 'meet';
    machine.phase = phaseForStep(machine.step);
    emit();
  }

  function finish(completed) {
    clearListening();
    const session = finishSession(state, now(), { completed: completed === true });
    machine.lastSession = session;
    machine.retrying = false;
    machine.lastHeard = null;
    machine.lastResult = null;
    machine.phase = 'summary';
    if (typeof hooks.onSummary === 'function') hooks.onSummary();
    track('lesson_complete', {
      completed: completed === true,
      produced: session ? session.produced : 0,
      phrases: session ? session.phraseIds.length : 0,
      median_bucket: responseBucket(session ? session.medianMs : null, FAST_MS, SLOW_MS),
    });
    commit();
  }

  function end() {
    if (!state.active) return;
    clearListening();
    if (state.active.lastResult) pushResult(state, state.active.lastResult);
    finish(state.active && state.active.index >= state.active.ids.length);
  }

  function snapshot() {
    return {
      phase: machine.phase,
      step: machine.step,
      retrying: machine.retrying,
      attempt: machine.attempt,
      listening: machine.listening,
      lastHeard: machine.lastHeard,
      lastResult: machine.lastResult,
      lastSession: machine.lastSession,
      card: activeCard(),
    };
  }

  return {
    machine,
    snapshot,
    activeCard,
    begin,
    focus,
    say,
    said,
    reveal,
    misheard,
    retry,
    typed,
    next,
    end,
    finish,
    cancel,
    setStep,
    startListening,
    bind(nextState) {
      state = nextState;
      cancel();
      machine.phase = 'idle';
      machine.step = 'meet';
      machine.lastSession = null;
    },
  };
}
