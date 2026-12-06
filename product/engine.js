// Compatibility barrel. The scheduling, speech-evaluation and persisted-state
// rules now live in product/domain/*.js so each can be tested on its own. This
// file keeps existing imports stable while the browser app moves to the domain
// modules directly.

export * from './domain/learning.js';
export * from './domain/evaluation.js';
export * from './domain/state.js';
