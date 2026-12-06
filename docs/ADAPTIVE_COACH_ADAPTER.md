# Adaptive Coach adapter contract

Zetto has a small local spaced-production scheduler. It is **not** an Adaptive
Coach and is not intended to become one. Zetto, Forge and Nexus are meant to
share one coaching architecture; until that service exists, Zetto's scheduling
sits behind an adapter so the day the coach arrives, only the adapter changes.

There is no coach API in this repository to integrate against. This document
defines the seam Zetto needs, not an invented vendor interface.

## Boundary

`product/adapters/adaptive-coach.js` exports `localCoachAdapter()` and
`coachAdapter(options)`. `product/domain/session.js` is the only caller. Views
and speech providers never see a coach.

A coach adapter is any object with three fields:

```js
{
  id: 'local-box-scheduler',
  select({ candidateIds, dueIds, now, limit, state })
    -> { ids: string[], reason: string },
  record({ itemId, outcome, ms, at, state })
    -> { due: number | null, box: number, accepted: boolean },
}
```

### `select` — Zetto asks what to present next

Input:

| Field          | Meaning |
| -------------- | ------- |
| `candidateIds` | Ids the current curriculum or focused lesson makes eligible. |
| `dueIds`       | Ids this client believes are due, in the client's order. Informational. |
| `now`          | Injected clock (local milliseconds). No hidden `Date.now()` in the adapter. |
| `limit`        | Maximum number of cards the session may contain. |
| `state`        | The validated learning state; the adapter may read but not replace it. |

Output: an ordered `ids` list and a `reason` string. An empty list ends the
session without error.

The default adapter applies Zetto's published rules: due reviews first, then up
to six new phrases, then the weakest seen phrases, capped at eight. It
recomputes the due set from `state` because the local box ladder is the source
of truth for this adapter. A remote adapter may ignore that field and answer
from its own service.

### `record` — Zetto reports one item result

Input: `itemId`, `outcome` (`success`, `fixed`, `miss`, `hold`), `ms` (or `null`
when no audio produced a measurement), `at`, and `state`.

Output: the decided `due` timestamp, a `box` or equivalent strength value, and
`accepted`. `accepted: false` means the coach did not apply the result; Zetto
still reports the outcome to analytics and carries on with the lesson. The
session machine never reads a coach's private state.

`success` promotes a phrase and schedules it by its box; `fixed` records a
retry without undoing the earlier miss; `miss` resets and returns the phrase
tomorrow; `hold` leaves both box and due date alone. These rules live in
`product/domain/learning.js` and are unchanged by the adapter.

## Replacing the adapter

The machine takes an optional `coach` at construction. In the browser, a
non-production `window.zettoCoach` can be injected for a test or a vendor
pilot; a live visitor always gets the local adapter. A remote adapter would
implement the two methods with HTTP calls, but it must keep the same shapes:
no view, provider or machine code may change.

## What a real Adaptive Coach would need to provide

The seam above is deliberately small. A shared Zetto/Forge/Nexus coach would
need to supply, at minimum:

1. **A stable item identity and namespace.** A `candidateId` must mean the same
   item across products, with a product prefix and a version, or a shared coach
   cannot merge Zetto phrases with Forge and Nexus items.
2. **A due-set query with a cursor or snapshot id.** `select` currently receives
   a client-calculated `dueIds`. A shared service should own the due calculation
   and return it with a revision token, so two clients cannot disagree about
   what is due.
3. **An idempotency key per item result.** `record` should carry an attempt id
   (card id plus sequence, which Zetto already has) so a retried request cannot
   promote a phrase twice.
4. **A per-learner state revision and conflict response.** Zetto's local record
   has a revision counter; the coach must accept it and answer with the new
   revision, or explicitly reject a stale write.
5. **A common outcome vocabulary plus an "unknown speed" case.** Zetto's four
   outcomes and `ms: null` need equivalent meanings in the shared model;
   otherwise other products will encode "no measurement" as zero and corrupt
   scheduling.
6. **A bounded, explainable scheduling response.** `reason` must be a stable
   machine-readable value, not prose, if other products are to branch on it.
7. **An explicit authorization and privacy boundary.** Item results are
   learner data. The coach contract needs a learner scope, retention rule and
   opt-out signal before any of these calls cross a network.

Nothing in this repository asserts that those services exist. The local adapter
is the default, and the seam is the only commitment made here.
