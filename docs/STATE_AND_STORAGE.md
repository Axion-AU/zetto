# Persisted state, migration and multi-tab writes

Zetto keeps progress in one `localStorage` record under `zetto.v1`. The browser
app talks to it only through `product/services/storage.js`; the rules that decide
what a valid record means live in `product/domain/state.js`.

## Schema version

`STATE_VERSION` (currently `1`) is written into every record. A record without a
version is treated as version 0 and migrated by copying its fields forward —
the version-0 shape already matches version 1. A record whose version is higher
than this build understands is **not** migrated and **not** overwritten: the app
starts with fresh in-memory progress and leaves the stored bytes untouched so a
newer build can still read them.

Migration is `migrateState(raw)` in `product/domain/state.js`. It is pure and
tested under `node --test`. A future shape change should add a numbered branch
there and bump `STATE_VERSION` in `product/domain/learning.js`.

## Validation policy

`validateState(raw, curriculum)` rebuilds a trusted object:

- A non-object record, or a `phrases` field that is not an object, starts fresh.
- Phrase ids unknown to the curriculum are dropped.
- A phrase row with a fractional or out-of-range `box`, or a negative/non-integer
  `seen` or `correct`, is dropped individually. Boxes are ladder indexes, not a
  continuous score.
- `due`, `bestMs`, `lastMs`, `lastSeen` and result times must be finite numbers
  or `null`; invalid values are dropped with their row.
- `active.ids` is filtered to known ids, `index` is clamped, and `step` must be
  one of the five known steps. `retrying` is not persisted: it belongs to the
  session machine.
- Session rows without timestamps or result arrays are dropped. The surviving
  list is bounded to `MAX_SESSIONS` (50), oldest first; the trend chart uses the
  last eight, so keeping more buys nothing.

This is fail-closed on shape but forgiving on individual rows: one corrupt row
does not destroy an otherwise sound history.

## Session bound

`MAX_SESSIONS` is 50. `finishSession` trims after appending, and `validateState`
trims on load. There is no user-visible session list beyond the last eight
trend points, so the cap is a storage guard, not a product feature.

## Two tabs: revision counter with last-writer detection

Every save writes `revision` (an integer) and `updatedAt`. A tab reads the
revision once, then each `save(state, expectedRevision)` checks that the on-disk
revision is still the one it last saw. If it is not, the write is refused and
`onConflict` is called. A `storage` event from another tab also calls
`onConflict` while this tab is open; the home view then tells the learner to
reload rather than silently showing stale numbers.

Trade-offs, stated plainly:

- This detects stale writers; it does not merge two concurrent edits. Two tabs
  that both answer a card at the same instant still lose one answer unless one
  reloads.
- `storage` events do not fire in the tab that made the change, so the writer
  relies on its own revision check.
- `localStorage` is per-origin and per-browser. There is no cross-device
  conflict protection because there is no account or server record.
- The alternative — listening only for `storage` events — was rejected because
  it cannot catch a write made between this tab's read and write. A revision
  check catches that race at the point it matters.
- A newer-schema record is never overwritten by an older build, even when its
  revision matches.

## Debug surface

`window.Zetto` is only attached when a non-production flag says so: a local
hostname (`localhost`, `127.0.0.1`, `*.test`, `*.local`), or
`?zetto_debug=1` on a deployed origin for the acceptance browser. A normal live
visitor gets no debug object. The browser acceptance suite drives the DOM
directly and does not need the flag; the Node test suite uses a stub window with
no `location`, which counts as non-production.
