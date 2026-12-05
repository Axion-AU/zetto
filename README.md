# Zetto

Zetto teaches adults to say Japanese out loud before a real person switches to English. It is not a tile-matching game and it does not sell a streak. A session is five minutes: hear a real phrase, produce it from the English under a clock, see the truth, fix a miss, and let the hard phrases come back.

The live product is a static web app at **https://axion-au.github.io/zetto/** (also at `/zetto/lesson/`). It has no account, no backend, no API key, no analytics, and no third-party requests. Progress lives in the browser's `localStorage`.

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

Requires Node 20+ (no install step for the product).

```bash
npm test            # 22 automated tests: scheduling, queueing, data, wiring
npm run build:web   # writes the static site to dist/
python3 -m http.server 8000 --directory dist
# open http://localhost:8000/
```

The app is plain HTML, CSS, and ES modules. There is no bundler, no dependency install, and no build-time secret.

## Deploy

Push to `main`. `.github/workflows/deploy.yml` runs the tests, builds `dist/` with `node scripts/build.mjs`, and publishes it with GitHub Pages. The same relative-path build is copied to both `dist/` and `dist/lesson/`, so `https://axion-au.github.io/zetto/` and `https://axion-au.github.io/zetto/lesson/` serve the same app.

## Repository map

| Path | What it is |
| --- | --- |
| `product/` | The shipped app: `index.html`, `app.js`, `engine.js`, `curriculum.js`, `styles.css` |
| `scripts/build.mjs` | Copies `product/` into `dist/` and `dist/lesson/` |
| `scripts/test.mjs` | Node test runner suite for the engine, data, and DOM wiring |
| `app/`, `src/`, `docs/` | Earlier Expo/Gemini prototype and its research notes. Not built, not deployed. Kept for history. |
| `public/` | Earlier static demo. Not used by the current build. |

## Limitations a real user would still hit

- Voice quality depends on an installed OS Japanese voice. On a device without one there is no audio model.
- Word-level speech checking is Chromium-only and is treated as a hint; the app cannot judge whether an accent is understandable to a Japanese listener.
- Thirty phrases is a starter set. A keen learner exhausts new material in about five sessions and then only reviews.
- No account or sync: progress is per-browser and lost if site data is cleared.
- No payment path and no analytics, so the A$12/month willingness-to-pay hypothesis remains unmeasured.
