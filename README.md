# Zetto

Zetto teaches adults to say Japanese out loud before a real person switches to English. It is not a tile-matching game and it does not sell a streak. A session is five minutes: hear a real phrase, produce it from the English under a clock, see the truth, fix a miss, and let the hard phrases come back.

The live product is a static web app at **https://axion-au.github.io/zetto/** (also at `/zetto/lesson/` and `/zetto/hiragana/`). It has no account, no backend and no API key. Cookie-free, first-party activation events go to an Axion-owned self-hosted Umami collector; no vendor script and no free text is sent. Progress lives in the browser's `localStorage`. See [`docs/ANALYTICS.md`](docs/ANALYTICS.md) for the event dictionary and what is measured versus inferred.

## What is actually built

- **30 phrases in 3 lessons** — ask and get (food, prices, thanks), say who you are (introductions and repair), get around and get help (trains, directions, rescue). Each phrase has kana, romaji, English, a usage tip, and remediation chunks.
- **The full loop** — meet the phrase → hear it normal or slow → produce it from the English with a live timer → feedback with response time and what the browser heard → remediation with chunk playback → retry.
- **Spaced production** — boxes at 1 / 3 / 7 / 16 / 35 days. Fast correct answers promote; slow correct answers hold their box; a miss resets the phrase and returns it tomorrow; a successful retry records practice without undoing the miss.
- **A neutral escape** — “the mic misheard me” records the attempt but does not move the box or due date, so an imperfect recogniser cannot demote a phrase the learner knows.
- **A record** — home shows phrases said, due count, and streak. Progress shows per-phrase best times, strength dots, due dates, and a median-response-time trend across sessions.
- **Resume and return** — a refresh mid-session resumes at the right card; a completed session updates the streak and names the concrete reason to come back.
- **Responsive** — usable at 390px with no horizontal scroll and 48px action buttons.
- **Honest voice handling** — speech synthesis uses the device's Japanese voice; if none is installed the page says so and the kana/romaji drill still works. Speech recognition is offered in Chromium browsers and treated as a hint, not an authority; everywhere else the learner's “I said it” is the signal.

## Run it locally

Requires Node 20+. The product itself needs no install; the developer checks install one dev-only tool (TypeScript).

```bash
npm test            # node --test: scheduling, evaluation, state, services, machine, wiring, content truth
npm run build:web   # writes the static site to dist/
python3 -m http.server 8000 --directory dist
# open http://localhost:8000/
npm run test:e2e    # real-browser acceptance run (needs a Chrome binary)
npm install         # only for the gates below: TypeScript, no runtime dependencies
npm run lint        # zero-dependency syntax and import/hygiene checks
npm run typecheck   # tsc --noEmit with checkJs over product/**/*.js
```

The app is plain HTML, CSS, and ES modules. There is no bundler, no runtime dependency, and no build-time secret.

## Deploy

Push to `main`. `.github/workflows/deploy.yml` gates the deploy on tests, lint, checked JavaScript, the browser acceptance suite, and `node scripts/build.mjs`; only then does it publish `dist/` with GitHub Pages. The product is copied to `dist/` and `dist/lesson/`; the standalone `public/lesson/` and `public/hiragana/` pages are copied over their paths. So `https://axion-au.github.io/zetto/`, `/zetto/lesson/` and `/zetto/hiragana/` all deploy from one build.

## Repository map

| Path | What it is |
| --- | --- |
| `product/` | The shipped app: `index.html`, `app.js`, `styles.css`, `analytics.js`, `activation.js`, `curriculum.js`, `engine.js` (compatibility barrel) |
| `product/domain/` | `learning.js` scheduling, `evaluation.js` speech matching, `state.js` validation/migration, `session.js` state machine |
| `product/services/` | Replaceable speech recognition/synthesis, guarded storage, analytics facade |
| `product/views/` | Home, session, summary and progress rendering |
| `product/adapters/` | Adaptive Coach seam with the local box scheduler as the default adapter |
| `public/` | Standalone landing pages deployed verbatim: the three-minute lesson and the hiragana guide |
| `scripts/build.mjs` | Copies `product/` into `dist/` and `dist/lesson/`, then overlays `public/` |
| `scripts/test.mjs` | Node test runner suite for domain rules, services, machine, data, analytics, content truth and DOM wiring |
| `scripts/lint.mjs` | Zero-dependency syntax, import-target and hygiene checks |
| `scripts/content-reference.mjs` | Reviewed kana/romaji truth that every shipped phrase is checked against |
| `scripts/e2e.mjs` | Real-browser acceptance run against a built site or the live URL |
| `docs/ANALYTICS.md` | Event dictionary, privacy controls, and measured-versus-inferred notes |
| `docs/ADAPTIVE_COACH_ADAPTER.md` | The coach seam contract and what a real shared coach must provide |
| `docs/STATE_AND_STORAGE.md` | Schema version, migration, session bound and the two-tab trade-off |
| `docs/` | Earlier research and brand notes, not built or deployed |

## Limitations a real user would still hit

- Voice quality depends on an installed OS Japanese voice. On a device without one there is no audio model.
- Word-level speech checking is Chromium-only and is treated as a hint; the app cannot judge whether an accent is understandable to a Japanese listener.
- Thirty phrases is a starter set. A keen learner exhausts new material in about five sessions and then only reviews.
- No account or sync: progress is per-browser and lost if site data is cleared. A return visit is inferred from that same local data, so the retention number is a floor.
- No payment path. The A$12/month question records a stated answer, not a sale, so willingness to pay is directional rather than proven.
