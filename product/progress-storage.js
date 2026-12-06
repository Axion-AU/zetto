import { STATE_VERSION, STORAGE_KEY, validateState } from './engine.js';

/**
 * Track the exact record a tab loaded. Serialize writes across tabs where Web
 * Locks is available, and reject a write whenever the stored record changed.
 * @param {{
 *   storage: () => Storage,
 *   locks?: LockManager,
 *   onChange: (state: ReturnType<typeof validateState>, reason: 'updated' | 'conflict' | 'newer') => void
 * }} options
 */
export function createProgressStorage({ storage, locks, onChange }) {
  /** @type {string | null} */
  let baseline = null;
  let generation = 0;
  let pending = 0;
  let newer = false;

  /** @param {string | null} text */
  function read(text) {
    baseline = text;
    let record = null;
    try {
      if (text !== null) record = JSON.parse(text);
    } catch {
      // A damaged record has no progress we can recover.
    }
    newer = record?.version > STATE_VERSION;
    return { state: validateState(record), newer };
  }

  function load() {
    try {
      return read(storage().getItem(STORAGE_KEY));
    } catch {
      return read(null);
    }
  }

  /** @param {boolean} pendingEdit */
  function refresh(pendingEdit = false) {
    let text;
    try {
      text = storage().getItem(STORAGE_KEY);
    } catch {
      return;
    }
    if (text === baseline && !pendingEdit) return;
    generation += 1;
    const { state, newer } = read(text);
    onChange(state, newer ? 'newer' : pendingEdit || pending ? 'conflict' : 'updated');
  }

  /** @param {ReturnType<typeof validateState>} state */
  function save(state) {
    const snapshot = JSON.stringify(state);
    const currentGeneration = generation;
    const write = () => {
      if (generation !== currentGeneration) return;
      try {
        const target = storage();
        const current = target.getItem(STORAGE_KEY);
        if (current !== baseline) {
          refresh(true);
          return;
        }
        if (newer) return;
        if (current !== snapshot) target.setItem(STORAGE_KEY, snapshot);
        baseline = snapshot;
      } catch {
        // The session can continue in memory when storage is unavailable.
      }
    };
    if (!locks) {
      write();
      return;
    }
    pending += 1;
    void locks.request(STORAGE_KEY, write).catch(write).finally(() => { pending -= 1; });
  }

  return { load, save, refresh };
}
