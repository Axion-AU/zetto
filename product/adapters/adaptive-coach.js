// Adaptive Coach adapter seam.
//
// Zetto's local scheduler is not a coaching engine. It is the default adapter
// behind a narrow contract so a real Adaptive Coach can replace it without the
// session machine or any view learning about the coach.
//
// Contract (see docs/ADAPTIVE_COACH_ADAPTER.md):
//   select({ candidateIds, dueIds, now, limit, state })
//     -> { ids: string[], reason: string }
//   record({ itemId, outcome, ms, at, state })
//     -> { due: number | null, box: number, accepted: boolean }
//
// Nothing in this file assumes a coach service exists. The local adapter uses
// Zetto's own scheduling rules, and a remote adapter can implement the same two
// methods later.

import { phraseById } from '../curriculum.js';
import {
  SESSION_CAP,
  applyHold,
  applyMiss,
  applyPractice,
  applySuccess,
  buildQueue,
} from '../domain/learning.js';

export const ADAPTER_ID = 'local-box-scheduler';

/**
 * @typedef {{
 *   id: string,
 *   select: (request: {
 *     candidateIds: string[], dueIds: string[], now: number, limit: number, state: any,
 *   }) => { ids: string[], reason: string },
 *   record: (request: {
 *     itemId: string, outcome: string, ms: number | null, at: number, state: any,
 *   }) => { due: number | null, box: number, accepted: boolean },
 * }} CoachAdapter
 */

/** @returns {CoachAdapter} */
export function localCoachAdapter() {
  return {
    id: ADAPTER_ID,
    select(request) {
      const limit = request.limit || SESSION_CAP;
      const pool = {
        phrases: request.candidateIds
          .map((id) => phraseById.get(id))
          .filter(Boolean),
      };
      const ids = buildQueue(request.state, pool, request.now, limit);
      return { ids, reason: ADAPTER_ID };
    },
    record(request) {
      const { itemId, outcome, ms, at, state } = request;
      if (outcome === 'success') applySuccess(state, itemId, ms, at);
      else if (outcome === 'fixed') applyPractice(state, itemId, ms, at);
      else if (outcome === 'miss') applyMiss(state, itemId, ms, at);
      else if (outcome === 'hold') applyHold(state, itemId, ms, at);
      else return { due: null, box: 0, accepted: false };
      const rec = state.phrases[itemId] || {};
      return { due: rec.due == null ? null : rec.due, box: rec.box || 0, accepted: true };
    },
  };
}

/**
 * Choose an adapter. A non-production `coach` override lets a test or a future
 * vendor adapter be injected without touching the machine or views.
 * @param {{ coach?: CoachAdapter }} options
 * @returns {CoachAdapter}
 */
export function coachAdapter(options = {}) {
  return options.coach || localCoachAdapter();
}
