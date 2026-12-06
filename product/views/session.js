// Session view: meet, produce, recognise, feedback and remediate blocks.
// All state comes from the machine snapshot through ctx; no module variables.

import { BOX_DAYS } from '../domain/learning.js';

export function renderSession(ctx) {
  const { $, state, snapshot, onFinish } = ctx;
  const active = state.active;
  if (!active) {
    onFinish('home');
    return;
  }
  if (active.index >= active.ids.length) {
    onFinish(true);
    return;
  }
  const card = snapshot.card;
  if (!card) {
    onFinish(false);
    return;
  }

  $('session-count').textContent = `${active.index + 1} of ${active.ids.length}`;
  $('session-bar').style.width = Math.round((active.index / active.ids.length) * 100) + '%';
  $('session-topic').textContent = card.topic;

  for (const block of ['meet-block', 'produce-block', 'recognition-block', 'feedback-block', 'remediate-block']) {
    $(block).hidden = true;
  }

  const step = snapshot.step || 'meet';
  if (step === 'meet') {
    ctx.onStopTimer();
    $('meet-block').hidden = false;
    $('meet-kana').textContent = card.kana;
    $('meet-romaji').textContent = card.romaji;
    $('meet-en').textContent = card.en;
    $('meet-tip').textContent = card.tip;
  } else if (step === 'produce') {
    $('produce-block').hidden = false;
    $('prompt-en').textContent = card.en;
    if (!ctx.timerRunning()) ctx.onStartTimer();
    renderSpeechStatus(ctx);
  } else if (step === 'recognition') {
    ctx.onStopTimer();
    $('recognition-block').hidden = false;
    renderHeard(ctx);
  } else if (step === 'feedback') {
    ctx.onStopTimer();
    $('feedback-block').hidden = false;
    renderFeedback(ctx);
  } else if (step === 'remediate') {
    ctx.onStopTimer();
    $('remediate-block').hidden = false;
    renderRemediation(ctx);
  }
}

export function renderTimer(ctx, ms) {
  ctx.$('timer').textContent = ctx.formatMs(ms);
}

export function renderSpeechStatus(ctx) {
  const { $, snapshot, hasRecognition } = ctx;
  const note = $('speech-status');
  if (snapshot.listening) note.textContent = 'Listening… say the phrase now.';
  else if (snapshot.lastHeard && snapshot.lastHeard.check && snapshot.lastHeard.check.status === 'unavailable')
    note.textContent = 'Speech check could not hear you. Use the buttons below.';
  else if (hasRecognition())
    note.textContent = 'Speech check runs automatically. You can also answer with the buttons.';
  else note.textContent = 'Speech check is not available here. Use the buttons.';
}

export function renderHeard(ctx) {
  const { $, snapshot } = ctx;
  const card = snapshot.card;
  const check = snapshot.lastHeard && snapshot.lastHeard.check;
  if (!card) return;
  if (!check || check.status !== 'mismatch') {
    $('heard-text').textContent = snapshot.lastHeard
      ? `I heard: “${snapshot.lastHeard.text}”.`
      : 'The browser could not hear you. Use “I said it” instead.';
    $('heard-diff').textContent = '';
    return;
  }
  $('heard-text').textContent = `I heard “${snapshot.lastHeard.text}”. The phrase was “${card.kana}”.`;
  const chunk = check.missing[0];
  $('heard-diff').textContent = chunk
    ? `The part that changed was “${chunk}”. That is a different phrase, not a timing issue.`
    : 'That was a different phrase. Check the kana before you say it again.';
}

export function renderFeedback(ctx) {
  const { $, state, snapshot, formatMs, describeTime } = ctx;
  const result = snapshot.lastResult;
  const card = result ? ctx.phraseById.get(result.id) : snapshot.card;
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

export function renderRemediation(ctx) {
  const { $, snapshot, speak } = ctx;
  const card = snapshot.card;
  if (!card) return;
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

// Kept local to the session view: the strength dots are presentation detail.
export function dueLabel(rec, now) {
  if (!rec || rec.seen === 0) return 'New';
  if (rec.due == null) return 'Unscheduled';
  if (rec.due <= now) return 'Due now';
  const days = Math.ceil((rec.due - now) / 86400000);
  if (days <= 1) return 'Tomorrow';
  return `In ${days} days`;
}

export function strengthDots(rec) {
  return BOX_DAYS.map((_, index) => (rec && index <= rec.box ? 'on' : '')).join(' ');
}
