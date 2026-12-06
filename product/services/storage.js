// Persisted progress storage.
//
// Writes carry a revision counter. A save is accepted only if the on-disk
// revision is still the one this tab last read; otherwise the write is refused
// and the caller is told about the newer record. A `storage` event reports
// changes made by other tabs while this tab is open.
//
// Trade-off: this is last-writer detection, not a distributed lock. It cannot
// merge two edits made concurrently, and `storage` events do not fire in the
// tab that wrote the change. It does prevent a stale tab from silently
// overwriting progress, which is the failure this guard exists for.

import { STORAGE_KEY } from '../domain/learning.js';
import { recordIsNewer, validateState } from '../domain/state.js';

/**
 * @typedef {{ raw: any, newer: boolean }} ReadResult
 * @typedef {{ written: boolean, conflict: boolean, revision: number, stored?: any }} SaveResult
 */

/**
 * @param {{
 *   storage?: any,
 *   key?: string,
 *   now?: () => number,
 *   onConflict?: (info: { stored: any }) => void,
 * }} options
 */
export function createStorage(options = {}) {
  const target = options.storage || (typeof localStorage === 'undefined' ? null : localStorage);
  const key = options.key || STORAGE_KEY;
  const now = options.now || Date.now;
  const onConflict = options.onConflict || (() => {});
  let revision = 0;

  function parse(text) {
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  }

  function read() {
    /** @type {ReadResult} */
    const result = { raw: null, newer: false };
    if (!target) return result;
    try {
      const raw = parse(target.getItem(key));
      result.raw = raw;
      result.newer = recordIsNewer(raw);
      revision = Number.isInteger(raw && raw.revision) ? raw.revision : 0;
    } catch {
      // Storage can be blocked; the lesson still runs in memory.
    }
    return result;
  }

  /**
   * @param {any} curriculum
   * @returns {{ state: any, newer: boolean, raw: any }}
   */
  function load(curriculum) {
    const { raw, newer } = read();
    return {
      state: newer || !raw ? null : validateState(raw, curriculum),
      newer,
      raw,
    };
  }

  /**
   * @param {any} state
   * @param {number} [expectedRevision]
   * @returns {SaveResult}
   */
  function save(state, expectedRevision = revision) {
    /** @type {SaveResult} */
    const result = { written: false, conflict: false, revision };
    if (!target || recordIsNewer(state)) return result;
    try {
      const stored = parse(target.getItem(key));
      if (recordIsNewer(stored)) {
        result.revision = Number.isInteger(stored.revision) ? stored.revision : revision;
        onConflict({ stored });
        return result;
      }
      const storedRevision = Number.isInteger(stored && stored.revision) ? stored.revision : 0;
      if (storedRevision !== expectedRevision) {
        result.conflict = true;
        result.stored = stored;
        result.revision = storedRevision;
        revision = storedRevision;
        onConflict({ stored });
        return result;
      }
      const next = Object.assign({}, state, { revision: expectedRevision + 1, updatedAt: now() });
      target.setItem(key, JSON.stringify(next));
      revision = next.revision;
      result.written = true;
      result.revision = revision;
    } catch {
      // Private-mode storage can fail; keep the in-memory session.
    }
    return result;
  }

  /** Start watching other tabs. Returns an unsubscribe function. */
  function watch() {
    if (!target || typeof target.addEventListener !== 'function') return () => {};
    const handler = (/** @type {any} */ event) => {
      if (!event || event.key !== key) return;
      const stored = parse(event.newValue);
      if (!stored || recordIsNewer(stored)) return;
      revision = Number.isInteger(stored.revision) ? stored.revision : revision;
      onConflict({ stored });
    };
    target.addEventListener('storage', handler);
    return () => {
      if (typeof target.removeEventListener === 'function') target.removeEventListener('storage', handler);
    };
  }

  return { read, load, save, watch, get revision() { return revision; } };
}
