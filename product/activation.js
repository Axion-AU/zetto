// Pure activation rules shared by the learner app and the test suite.
//
// Everything here takes explicit inputs and returns plain data, so the rules can
// be checked without a browser. The browser app supplies localStorage values and
// the clock; the analytics loader in analytics.js does the network transport.

export const ACTIVATION = Object.freeze({
  visitKey: 'zetto.analytics.visit.v1',
  priceKey: 'zetto.price.v1',
  priceAud: 12,
});

const DAY_MS = 24 * 60 * 60 * 1000;

// A local calendar day number, so "return" means a new day in the learner's own
// timezone rather than a fixed 24-hour window.
export function dayNumber(ms) {
  const date = new Date(ms);
  return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS);
}

// Decide whether this page load is a return visit. The result is inferred from
// the last visit stored in this browser; it is not a server-side identity.
export function visitUpdate(previous, now = Date.now()) {
  const prior =
    previous && Number.isFinite(previous.lastSeen) && Number.isFinite(previous.firstSeen)
      ? previous
      : null;
  const gapMs = prior ? Math.max(0, now - prior.lastSeen) : 0;
  const dayGap = prior ? Math.max(0, dayNumber(now) - dayNumber(prior.lastSeen)) : 0;
  return {
    isReturn: Boolean(prior) && dayGap >= 1,
    gapMs,
    dayGap,
    next: {
      firstSeen: prior ? prior.firstSeen : now,
      lastSeen: now,
      visits: (prior ? prior.visits : 0) + 1,
    },
  };
}

// Response time is sent as a bucket, not a raw millisecond value, so the event
// payload stays small and consistent with the "no free text" rule.
export function responseBucket(ms, fastMs = 3000, slowMs = 8000) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return 'unknown';
  if (ms <= fastMs) return 'fast';
  if (ms <= slowMs) return 'ok';
  return 'slow';
}

// Copy a phrase record before the engine mutates it. A live reference would
// make every "before" field read the promoted value once the step completes.
export function snapshotRecord(rec) {
  return rec ? { ...rec } : null;
}

// Build the step_complete payload from the record captured before the engine
// mutates it. The caller must pass a snapshot, not the live record, or the
// before/after fields collapse into the same box.
export function stepCompleteEvent(card, result, before, after, fastMs, slowMs) {
  return {
    lesson: card.lesson,
    phrase: card.id,
    outcome: result.outcome,
    ms_bucket: responseBucket(result.ms, fastMs, slowMs),
    phase: before && before.seen > 0 ? 'review' : 'new',
    box_before: before ? before.box : 0,
    box_after: after ? after.box : 0,
    due_before: before ? before.due : 0,
  };
}

export function priceRecord(answer, now = Date.now()) {
  if (answer !== 'yes' && answer !== 'no' && answer !== 'maybe') return null;
  return { answer, price_aud: ACTIVATION.priceAud, at: now };
}
