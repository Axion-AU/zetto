// Home view. Reads state, never mutates it; user actions go back through ctx.

import { dueCount, lessonProgress, newIds, returnReason, speakableCount } from '../domain/learning.js';

export function renderHome(ctx) {
  const { $, state, curriculum, lessons, storageConflict } = ctx;
  const known = speakableCount(state);
  const due = dueCount(state);
  const streak = (state.streak && state.streak.count) || 0;
  const hasRecord = state.sessions.length > 0 || Object.keys(state.phrases).length > 0;

  $('home-stats').hidden = !hasRecord;
  $('stat-known').textContent = String(known);
  $('stat-due').textContent = String(due);
  $('stat-streak').textContent = String(streak);
  $('home-return').textContent =
    returnReason(state, curriculum) +
    (storageConflict ? ' Another tab saved newer progress; reload to see it.' : '');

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

  renderLessons(ctx);
  ctx.updateVoiceNote();
}

function renderLessons(ctx) {
  const { $, state, lessons, onFocus } = ctx;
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
    button.addEventListener('click', () => onFocus(lesson.id));
    foot.append(meta, button);

    article.append(head, bar, foot);
    list.append(article);
  }
}

// Exported so the home numbers can be checked without a browser.
export function homeSummary(state, curriculum) {
  return {
    known: speakableCount(state),
    due: dueCount(state),
    newCount: newIds(state, curriculum).length,
    reason: returnReason(state, curriculum),
  };
}
