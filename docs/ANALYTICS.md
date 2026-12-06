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
| `lesson_start` | `/`, `/lesson/` | A practice session or drill started. On `/` the `mode` says mixed or focused; on `/lesson/` the `trigger` says said-it or drill. | Measured |
| `step_complete` | `/`, `/lesson/` | One practice step finished. On `/` it carries `phrase`, `outcome`, `ms_bucket`, `phase`, `box_before`, `box_after`, `due_before` (all before/after fields read from the record captured before the engine updated it). On `/lesson/` it carries `step`, `phrase`/`drill`, `index`/`elapsed_s`. | Measured |
| `lesson_complete` | `/`, `/lesson/` | The session or drill reached its end. Carries `produced`, `phrases`, `median_bucket` or `elapsed_s`. | Measured |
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
  calendar day changes. The loader is the only writer of that key and applies
  the tested `visitUpdate` rule in `product/activation.js`, so the lesson page
  and the app produce the same event from one counter. Clearing site data, a
  different browser or a different device all erase the inference, so the rate
  is a floor, not a census.
- **Learning outcome.** `step_complete` records whether the learner said the
  phrase and how fast, and `box_after` records the spaced-repetition interval
  that followed. That is a behavioural proxy for learning, not a test score.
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

The acceptance browser run needs to exercise the real collector from a local
build. `?analytics=verify` is accepted only on `localhost` or `127.0.0.1`. It
skips the automation and host gates, still honours opt-out, DNT and GPC, and
tags every event with `verification: 1` so test traffic is filterable in Umami.
It has no effect on the live origin.

## Reproduce the acceptance run

```bash
npm test                                  # 31 deterministic tests, including content truth
node scripts/build.mjs
node scripts/e2e.mjs                      # local dist, real headless Chrome
CHROME_PATH=/path/to/chrome node scripts/e2e.mjs --url https://axion-au.github.io/zetto/
```

The local run asserts all five required events (`lesson_start`,
`step_complete`, `lesson_complete`, `return_visit`, `price_answer`), that the
stranger path reaches the first timed practice in under 30 seconds, and that the
collector answers with a 2xx. It prints the event sequence and the timing.

## What this does not do

- It does not create an account, a server-side user id or cross-device
  attribution.
- It does not measure revenue or churn. There is no payment path yet.
- It does not replace a human review of content; the content regression suite in
  `scripts/test.mjs` proves the shipped answer matches the reviewed truth, but a
  human still has to review new content once.
