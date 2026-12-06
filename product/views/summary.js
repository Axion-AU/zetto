// Session summary view.

import { dueCount, formatMs, newIds, plural, returnReason } from '../domain/learning.js';

export function renderSummary(ctx) {
  const { $, state, curriculum, snapshot, phraseById, formatMs: fmt } = ctx;
  const session = snapshot.lastSession || state.sessions[state.sessions.length - 1] || null;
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
            : `${result.outcome === 'fixed' ? 'fixed' : 'said'} · ${fmt(result.ms)}`
        : 'not reached';
      row.append(kana, meta);
      list.append(row);
    }
  }
}
