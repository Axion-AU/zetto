# Zetto privacy and browser speech processing

Decision record for AXI-113, checked 2026-12-06. The learner-facing version is
`product/privacy.html`; it ships with the static build and is linked from the
lesson page. This document is the repository record of what was decided and
why.

## The decision

Zetto must not imply that a spoken phrase stays on the learner's device. Speech
recognition is a **browser** service, not a Zetto service. Where the browser
sends audio to its vendor, Zetto has no control over that transfer and no
contract with the learner about it. The lesson therefore:

- says that progress is local and that analytics is cookie-free and can be
  excluded;
- says that the browser, not Zetto, performs the speech check and that the
  browser's company may process audio away from the device;
- offers a typed path and a self-report path that never use recognition, both
  visible before the learner is asked to speak and reachable in one click;
- stays fully usable where recognition is unavailable (notably Firefox).

## What is processed where

| Thing | Where it is processed | Who controls it |
| --- | --- | --- |
| Spoken audio for the speech check | By the browser's recogniser. In Chromium it is sent to Google's speech service; in Safari, Apple states recognition is local. Zetto receives only the resulting transcript string. | The browser vendor. Zetto never receives or stores the audio. |
| Transcript string | In the browser tab. Compared with the phrase by `checkTranscript` in `product/engine.js`; only the derived outcome is used. | Zetto, on the device. Not stored, not sent to analytics. |
| Typed answer | In the browser tab, through the same `checkTranscript` path. No recognition service is involved. | Zetto, on the device. Not stored, not sent to analytics. |
| Progress: boxes, due dates, best times, sessions, streak, active session | `localStorage` key `zetto.v1` in this browser. | The learner. No account, no server copy, no sync. |
| Analytics opt-out and return-visit inference | `localStorage` keys `zetto.analytics.exclude` and `zetto.analytics.visit.v1`. | The learner, on this device. Local flags, not identifiers. |
| Analytics events | Axion-owned self-hosted Umami at `analytics.axionventures.com.au` (website id `5f55bc46-5f1f-4703-9dac-a647cbe44134`). | Axion. Sent only while collection is enabled. |

## What analytics excludes

`product/analytics.js` is the single gate. The collector script is not even
requested when collection is disabled.

- No cookies, no raw IP stored by the page, no email, no free text, no
  transcript and no typed answer.
- The payload is limited to the page, the event name and small numeric or
  enumerated properties.
- Collection is off with `?analytics=off` (remembered locally),
  `?analytics=on` restores it, and Do Not Track or Global Privacy Control
  disables it before the script is requested.
- Collection is also off for headless or known automation user agents, for
  `navigator.webdriver`, and for any host other than `axion-au.github.io`.
  Local `?analytics=verify` still honours opt-out, DNT and GPC and tags events
  `verification: 1`; it has no effect on the live origin.

See `docs/ANALYTICS.md` for the event dictionary and the measured-versus-inferred
split.

## Browser facts

| Browser | Recognition available? | Where recognition runs | Basis |
| --- | --- | --- | --- |
| Chromium / Chrome desktop | Yes (`webkitSpeechRecognition` since 33, unprefixed `SpeechRecognition` since 139). | **Vendor cloud by default.** Chromium sends microphone audio to Google's speech service and receives text back. Zetto does not set `processLocally`, so the spec default (`false`) applies. | Chromium source and MDN, below. |
| Chrome for Android | Yes (follows the Chromium engine). | **Vendor cloud**, same Chromium recogniser. Not separately device-tested. | MDN browser-compat data; Chromium source. |
| Safari desktop (macOS) | Yes (`webkitSpeechRecognition` since 14.1). | **On-device** according to Apple: "Safari does this processing locally, no data needs to be sent from the device". | Apple WWDC24 session 10065. |
| Safari on iOS | Yes (since 14.5). | **On-device** according to Apple, whose statement covers iPhone as well as Mac. | Apple WWDC24 session 10065; MDN browser-compat data. |
| Firefox desktop | Not available to end users by default; historically behind `dom.webspeech.recognition.enable`. Compatibility data disagrees on whether recent versions expose it. | Not stated / not applicable. Zetto feature-detects and runs the whole lesson without it. | MDN browser-compat data; caniuse. |
| Firefox for Android | No. | Not applicable. | MDN browser-compat data. |

### Sources

1. Chromium source, `content/browser/speech/network_speech_recognition_engine_impl.cc`:
   `https://chromium.googlesource.com/chromium/src/+/HEAD/content/browser/speech/network_speech_recognition_engine_impl.cc`
   The `speech_recognition_upstream` network annotation states that Chrome
   "provides translation from speech audio recorded with a microphone to text,
   by using the Google speech recognition web service. Audio is sent to
   Google's servers (upstream) and text is returned (downstream)", marks the
   data as `USER_CONTENT` with destination `GOOGLE_OWNED_SERVICE`, and gives
   the trigger as the user starting recognition on a page using the Web Speech
   API. The base URL in the same file is the Google speech API full-duplex
   endpoint. Annotation last reviewed 2024-02-21. This is Google's own
   documentation of Chrome's behaviour.
2. MDN, `SpeechRecognition`:
   `https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition`
   "On some browsers, like Chrome, using Speech Recognition on a web page
   involves a server-based recognition engine. Your audio is sent to a web
   service for recognition processing, so it won't work offline."
3. Apple, WWDC24 session 10065 "Optimize for the spatial web":
   `https://developer.apple.com/videos/play/wwdc2024/10065`
   Transcript: "Because Safari does this processing locally, no data needs to
   be sent from the device to make it happen"; and "this works on Safari
   everywhere, on Mac, on iPhone and in visionOS".
4. W3C Web Speech API: `https://w3c.github.io/speech-api/`
   The API is implementation-agnostic. "When `processLocally` is false (the
   default), user speech data might be sent to a remote server for processing"
   and user agents "are encouraged to be transparent with users about where
   speech processing occurs".
5. MDN browser-compat data:
   `https://github.com/mdn/browser-compat-data/blob/main/api/SpeechRecognition.json`
   Support by browser and the `processLocally` / Firefox-for-Android gaps.
6. caniuse: `https://caniuse.com/speech-recognition`
   Lists Firefox as "disabled by default" and the partial support in Chromium
   and WebKit browsers.

## What could not be established

- Whether Safari's local processing holds for **every** locale, language and
  device, in particular Japanese (`ja-JP`). Apple's statement is general and
  comes from a visionOS web session; no per-language guarantee was found, and
  some secondary references suggest Apple servers may be used depending on
  language and device. Zetto's copy therefore says audio *may* be processed
  away from the device rather than claiming either behaviour universally.
- Google's retention period or actual processing terms for speech audio. The
  Chromium annotation proves the transfer and its destination but says nothing
  about how long Google keeps the data. Zetto does not control this.
- Firefox's final status. MDN browser-compat data lists Firefox 160 as adding
  the interface while caniuse still marks it disabled by default. Zetto
  feature-detects and provides a typed path, so the lesson works either way.
- Recognition routing for Chrome or Firefox on iOS. Those browsers use WebKit,
  but a separate routing statement was not verified; the safe copy applies.
- Real-device behaviour in Safari, Firefox and mobile Chrome. This review used
  vendor documentation and compatibility data. Zetto's own browser test runs
  only in headless Chrome, so none of those browsers was exercised here.
- Whether Chrome's on-device option (`processLocally`) is available for
  Japanese. This is moot for the shipped code: Zetto leaves the default
  `false`, so it does not request local processing.
