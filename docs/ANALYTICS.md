# Zetto activation analytics

This document records what the live Zetto pages measure, what is only inferred,
and how to reproduce the acceptance run. It answers GitHub issue #21.

## Where the events go

Events go to the Axion-owned, self-hosted Umami collector at
`https://analytics.axionventures.com.au` (website id `5f55bc46-5f1f-4703-9dac-a647cbe44134`).
There is no paid analytics account, no third-party vendor script and no spend.
`product/analytics.js` loads the collector's own `script.js` from that
first-party host and sends events with `window.umami.track`.

No cookies are set, no raw IP is stored by the page, and no free text is sent.
The payload is limited to the page, the event name and small numeric or
enumerated properties.

## Event dictionary

| Event | Pages | Meaning | Kind |
| --- | --- | --- | --- |
| `app_view` | `/` | The learner app rendered. | Measured |
| `lesson_view` | `/lesson/` | The three-minute lesson rendered. | Measured |
| `hiragana_view` | `/hiragana/` | The hiragana landing page rendered. | Measured |
| `lesson_start` | `/`, `/lesson/` | A practice session or drill started. On `/` the `mode` says `adaptive` or `lesson`; on `/lesson/` the `trigger` says said-it or drill. | Measured |
| `step_complete` | `/`, `/lesson/` | One practice step finished. On `/` it carries `lesson` (competency), `kind`, `frame`, `outcome`, `ms_bucket`. On `/lesson/` it carries `step`, `phrase`/`drill`, `index`/`elapsed_s`. | Measured |
| `lesson_complete` | `/`, `/lesson/` | The session or drill reached its end. Carries `completed`, `produced`, `skills`, `median_bucket` on the app and `elapsed_s` on the standalone lesson. | Measured |
| `return_visit` | `/`, `/lesson/`, `/hiragana/` | This browser loaded a page on a later local calendar day. Carries `days_since_last_visit` and `visit_number`. | Inferred |
| `price_answer` | `/lesson/` | The answer to "Would you pay A$12 a month?". Carries `answer` (`yes` or `no`) and `price_aud`. | Measured (stated intent) |
| `price_interest_yes` / `price_interest_no` | `/lesson/` | The original named price events, kept for continuity. Carry `price`, `amount`, `currency`, `interval`. | Measured (stated intent) |
| `cta_click` | `/hiragana/` | A call to action was clicked. | Measured |
| `outbound_click` | `/hiragana/`, `/lesson/` | The visitor followed an external link or mailto. | Measured |

## Measurable versus inferred

**Measured by the product**

- A page loaded (`app_view`, `lesson_view`, `hiragana_view`).
- A lesson or drill started (`lesson_start`).
- A practice step finished, with its outcome and a response-time bucket
  (`step_complete`). The bucket is `fast` (≤3s), `ok` (3–8s), `slow` (>8s) or
  `unknown`.
- A session or drill finished, and how many phrases were produced
  (`lesson_complete`).
- The A$12 answer the visitor pressed (`price_answer`).

**Inferred, not proven**

- **Return visit.** Zetto has no account and no server identity. A return is
  inferred only from `localStorage` (`zetto.analytics.visit.v1`) when the local
  calendar day advances. The app, lesson and hiragana pages all use the same
  counter and payload through the analytics loader. Browsers with Web Locks
  serialize counter updates across tabs. Clearing site data or changing
  browsers or devices starts a new counter.
- **Learning outcome.** `step_complete` records the adaptive task’s competency, kind, frame,
  outcome and response-time bucket. Standalone lesson steps instead report their own fixed lesson fields.
- **Willingness to pay.** `price_answer` is a stated answer to a hypothetical
  question. It is not a purchase, a card, a trial or a commitment. Treat a
  `yes` as interest to follow up, never as revenue.
- **Automation and privacy exclusions.** The loader does not run for
  `navigator.webdriver`, known automation user agents, Do Not Track, Global
  Privacy Control, an opt-out flag, or a non-live host. This keeps the data
  clean and the visitor in control, but it also means a block or an extension
  can remove a real person from the counts. Counts are a floor.

## Privacy controls

- Opt out with `?analytics=off` on any page; the choice is remembered in
  `localStorage` (`zetto.analytics.exclude`). `?analytics=on` undoes it.
- Do Not Track and Global Privacy Control disable collection before the
  collector script is requested.
- The collector script is not requested at all when collection is disabled.
- No cookie, no email, no free text and no cross-site identifier is sent.

## Verification mode

The local acceptance run uses `?analytics=verify`, which is accepted only on
`localhost` or `127.0.0.1`. It skips the automation and host checks, honours
opt-out, DNT and GPC, and tags events with `verification: 1`. The suite
intercepts collector requests locally.

## Reproduce the acceptance run

```bash
npm ci
npm test
npm run lint
npm run typecheck
npm run build
npm run test:e2e -- --no-recognition
ZETTO_DEBUG=1 npm run build
npm run test:e2e -- --speech
```

Use Node 24 and Chromium or Chrome. Set `CHROME_PATH` if browser discovery
cannot find it. The suite runs the adaptive and standalone paths, validates
event payloads and privacy exclusions, and verifies that the daily return
counter is shared across pages.

## What this does not do

- It does not create an account, a server-side user id or cross-device
  attribution.
- It does not measure revenue or churn. There is no payment path yet.
- It does not replace a human review of content; the content regression suite in
  `scripts/test.mjs` proves the shipped answer matches the reviewed truth, but a
  human still has to review new content once.
