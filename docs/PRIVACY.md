# Zetto privacy and browser speech processing

Decision record from AXI-113, rechecked for the rebuilt app in AXI-128 on 2026-12-07. The learner-facing version is
`product/privacy.html`; it ships with the static build and is linked from the
app and the standalone lesson. This document is the repository record of what was decided and
why.

## The decision

The adaptive app uses browser speech recognition. It attempts to start
recognition when a learner enters a speaking exercise or retries it. The
standalone three-minute lesson at `/lesson/` uses speech synthesis and button
input. It does not start a recognizer.

Learners can finish an app session with the existing self-report, answer and
continue buttons when recognition is unavailable or microphone access is
blocked. The rebuilt app has no typed answer field. When neither recognition
interface is present, the app explains why the speech check is unavailable.

## What is processed where

| Thing | Where it is processed | Who controls it |
| --- | --- | --- |
| Spoken audio for the speech check | By the browser's recogniser. Chrome’s network recognizer sends audio to Google. Apple describes on-device recognition in its Safari demo. Zetto receives only the resulting transcript string. | The browser vendor. Zetto never receives or stores the audio. |
| Transcript string | In the browser tab. Checked by `checkProduction` in `product/engine.js`; used for immediate feedback and to derive the practice outcome. | Zetto, on the device. Not stored, not sent to analytics. |
| Progress: boxes, due dates, best times, sessions, streak, active session | `localStorage` key `zetto.v1` in this browser. | The learner. No account, no server copy, no sync. |
| Analytics opt-out and return-visit inference | `localStorage` keys `zetto.analytics.exclude` and `zetto.analytics.visit.v1`. | The learner, on this device. Local flags, not identifiers. |
| Analytics events | Axion-owned self-hosted Umami at `analytics.axionventures.com.au` (website id `5f55bc46-5f1f-4703-9dac-a647cbe44134`). | Axion. Sent only while collection is enabled. |

## What analytics excludes

`product/analytics.js` is the single gate. The collector script is not even
requested when collection is disabled.

- No cookies, no raw IP stored by the page, no email, no free text and no
  transcript.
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
| Chromium / Chrome desktop | Yes (`webkitSpeechRecognition` since 33, unprefixed `SpeechRecognition` since 139). | **Vendor cloud by default.** Chrome’s network recognizer sends microphone audio to Google's speech service and receives text back. Zetto does not set `processLocally`, so the spec default (`false`) applies. | Chromium source and MDN, below. |
| Chrome for Android | Yes (follows the Chromium engine). | **Vendor cloud**, same Chromium recogniser. Not separately device-tested. | MDN browser-compat data; Chromium source. |
| Safari desktop (macOS) | Yes (`webkitSpeechRecognition` since 14.1). | **On-device** according to Apple: "Safari does this processing locally, no data needs to be sent from the device". | Apple WWDC24 session 10065. |
| Safari on iOS | Yes (since 14.5). | **On-device** according to Apple, whose statement covers iPhone as well as Mac. | Apple WWDC24 session 10065; MDN browser-compat data. |
| Firefox desktop | Not available to end users by default; historically behind `media.webspeech.recognition.enable`. Compatibility data disagrees on whether recent versions expose it. | Not stated / not applicable. Zetto feature-detects and runs the whole lesson without it. | Mozilla’s enable-by-default tracker and MDN browser-compat data. |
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
6. Mozilla’s [enable-by-default tracker](https://bugzilla.mozilla.org/show_bug.cgi?id=1685416)
   remains open. Mozilla’s [web compatibility report](https://bugzilla.mozilla.org/show_bug.cgi?id=2069020)
   identifies `media.webspeech.recognition.enable` as the controlling preference.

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
  the interface, and Mozilla’s enable-by-default tracker remains open. Zetto
  feature-detects and provides manual controls, so the lesson works either way.
- Recognition routing for Chrome or Firefox on iOS. Those browsers use WebKit,
  but a separate routing statement was not verified; the safe copy applies.
- Real-device behaviour in Safari, Firefox and mobile Chrome. This review used
  vendor documentation and compatibility data. Zetto's own browser test runs
  only in headless Chrome, so none of those browsers was exercised here.
- Whether Chrome's on-device option (`processLocally`) is available for
  Japanese. This is moot for the shipped code: Zetto leaves the default
  `false`, so it does not request local processing.
