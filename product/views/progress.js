// Progress view, including the small SVG trend chart.

import { BOX_DAYS, dueCount, formatMs, lessonProgress, speakableCount } from '../domain/learning.js';
import { dueLabel } from './session.js';

export function renderProgress(ctx) {
  const { $, state, lessons } = ctx;
  $('progress-known').textContent = String(speakableCount(state));
  $('progress-due').textContent = String(dueCount(state));
  $('progress-streak').textContent = String((state.streak && state.streak.count) || 0);
  $('progress-sessions').textContent = String(state.sessions.length);
  renderTrend(ctx);
  renderProgressLessons(ctx);
}

export function renderTrend(ctx) {
  const { $, state } = ctx;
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

export function renderProgressLessons(ctx) {
  const { $, state, lessons } = ctx;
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
