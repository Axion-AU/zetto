# Zetto Japanese TTS: research and decision

Date: 2026-12-06. Owner: Engineering. Decision class: routine, reversible.

## Question

The founder reported that the browser voice sounds unnatural and asked for research
first. Zetto must stay at zero spend, with no account and no first-load download
that breaks the "open the page and speak" property.

## Options researched

| Option | Japanese quality | Licence | First use | Runtime | Server / key |
| --- | --- | --- | --- | --- | --- |
| Browser `speechSynthesis`, `ja-JP` (shipped) | Device dependent; often adequate, sometimes flat | Device managed, no app licence | 0 bytes | 0 MB in app | None |
| `piper-plus` (ayutaz/piper-plus) | OpenJTalk G2P with pitch accent (A1/A2/A3); VITS voices | MIT, no espeak-ng/GPL dependency | ~19 MB gzip WASM with bundled NAIST-JDIC, plus an on-demand voice model cached in IndexedDB; ~38 MB FP16 model | WebGPU with WASM fallback | None at runtime; model files fetched once from Hugging Face |
| `kokoro-js-jp` (nerosui/kokoro-js-jp) | Kokoro-82M with `openjtalkjs` G2P; `jf_`/`jm_` voices | Apache-2.0 | ~24 MB dictionary archive expanded to ~107 MB in memory, plus Kokoro-82M (tens of MB) from Hugging Face | Worker + WASM; `DecompressionStream` required | None, but model revision is unpinned upstream |
| `@mintplex-labs/piper-tts-web` | espeak-ng G2P, limited Japanese prosody | MIT | Model download | WASM | None |
| Hosted neural speech API | High | Proprietary, metered | Network call every session | 0 MB | Paid key, recurring cost |

Sources: npm and GitHub package documentation for `piper-plus`, `kokoro-js-jp` and
`kokoro-js`; BetterTTS engine/licence matrix as a cross-check. No paid trial was
opened and no account was created.

## Decision

**Keep browser-native `speechSynthesis` as the default. Do not bundle a neural
engine in this release. Adopt `piper-plus` as an opt-in progressive enhancement
behind the existing `settings.neural` flag if device evidence justifies it.**

Reasons, in order:

1. **Unit economics.** A free product with no account spends nothing per session
   today. `piper-plus` keeps inference on the device, so it would not add a
   per-session cost, but it does add a one-time 20-60 MB transfer and a cold
   start before the first phrase can be heard. `kokoro-js-jp` is heavier again:
   a ~24 MB archive expanding to roughly 107 MB in memory, and an upstream model
   revision that is not pinned.
2. **Activation.** The product's first sixty seconds depend on a phrase being
   audible immediately. A first-use model download sits directly on that path.
3. **Language quality fit.** If a neural engine is added later, `piper-plus` is
   the right one: MIT-compatible, no GPL espeak-ng dependency, Japanese prosody
   handled by OpenJTalk, browser-only, and models cached after first use.
   `kokoro-js-jp` is English-optimised upstream and its Japanese path is a port.
4. **Reversibility.** The engine is isolated behind one `speak()` function and
   `state.settings` already carries `voiceUri`, `rate` and `neural`. Swapping the
   backend is a bounded change, not a rewrite.
5. **Licence hygiene.** The Tsukuyomi-chan model requires the credit
   `Piper Plus:つくよみちゃん` on generated audio. That is manageable, but it is
   another reason to make the upgrade explicit rather than silent.

## What shipped now

- Best-available `ja-JP` voice is selected and its `voiceURI` persisted per
  browser; normal and slow playback both use the same engine.
- Honest on-screen note when the device has no Japanese voice; kana and romaji
  remain usable so the drill never depends on audio being present.
- No third-party network request at first load, beyond the existing privacy-safe
  analytics endpoint.

## What would change the decision

- Device evidence that the default voice is unintelligible for a material share
  of learners, or
- a decision to package Zetto as an offline/PWA app where a one-time model
  download is acceptable, or
- a paid tier where a hosted voice's cost is covered by revenue.

Until then, the neutral engineering choice is the one already in the product:
zero download, zero spend, deterministic, local.
