// Speech recognition providers.
//
// The lesson depends on this interface, never on `webkitSpeechRecognition`
// directly. A provider starts an attempt, reports a transcript once, and can be
// aborted. Two implementations ship: the browser recogniser, and a typed/silent
// one that lets the same code path run where no recogniser exists.
//
// @typedef {{ transcript: string, typed?: boolean }} RecognitionResult
// @typedef {{
//   id: string,
//   available: () => boolean,
//   start: (handlers: { onResult: (r: RecognitionResult) => void, onError: (e: unknown) => void, onEnd: () => void, lang?: string }) => ({ abort: () => void }) | null,
// }} RecognitionProvider
// @typedef {{ abort: () => void }} RecognitionHandle

/**
 * Browser speech recognition. Returns a provider even when the API is absent,
 * so callers can inspect `available()` instead of guarding window themselves.
 * @param {Window | undefined} win
 * @returns {RecognitionProvider}
 */
export function browserRecognitionProvider(win = typeof window === 'undefined' ? undefined : window) {
  const Recognition = win && (win.SpeechRecognition || win.webkitSpeechRecognition);
  return {
    id: 'browser',
    available: () => Boolean(Recognition),
    start(handlers) {
      if (!Recognition) return null;
      /** @type {any} */
      let current;
      try {
        current = new Recognition();
        current.lang = handlers.lang || 'ja-JP';
        current.interimResults = false;
        current.maxAlternatives = 1;
      } catch {
        handlers.onError({ reason: 'constructor' });
        return null;
      }
      let settled = false;
      const clear = () => {
        current.onresult = null;
        current.onerror = null;
        current.onend = null;
      };
      current.onresult = (event) => {
        if (settled) return;
        settled = true;
        const transcript = event && event.results && event.results[0] && event.results[0][0]
          ? event.results[0][0].transcript || ''
          : '';
        clear();
        handlers.onResult({ transcript: String(transcript) });
      };
      current.onerror = (error) => {
        if (settled) return;
        settled = true;
        clear();
        handlers.onError(error || { reason: 'recognition' });
      };
      current.onend = () => {
        clear();
        handlers.onEnd();
      };
      try {
        current.start();
      } catch (error) {
        settled = true;
        clear();
        handlers.onError(error || { reason: 'start' });
        return null;
      }
      return {
        abort() {
          clear();
          try {
            current.abort();
          } catch {
            // A recogniser that cannot stop is harmless once its handlers are gone.
          }
        },
      };
    },
  };
}

/**
 * Typed/silent provider. It never opens a microphone: a caller feeds text with
 * `submit()` (an on-screen field, a test, or a future vendor adapter). This is
 * the fallback that keeps the lesson usable when recognition is unavailable.
 * @returns {RecognitionProvider & { submit: (text: string) => boolean }}
 */
export function typedRecognitionProvider() {
  /** @type {((r: RecognitionResult) => void) | null} */
  let sink = null;
  return {
    id: 'typed',
    available: () => true,
    start(handlers) {
      sink = handlers.onResult;
      return {
        abort() {
          sink = null;
        },
      };
    },
    submit(text) {
      if (!sink) return false;
      const result = sink({ transcript: String(text || ''), typed: true });
      sink = null;
      void result;
      return true;
    },
  };
}

/**
 * Pick the provider for this environment. A non-production `speech` override
 * lets the browser test inject a vendor or the typed provider without touching
 * views.
 * @param {{ speech?: RecognitionProvider, win?: Window | undefined }} options
 * @returns {RecognitionProvider}
 */
export function recognitionProvider(options = {}) {
  if (options.speech) return options.speech;
  const browser = browserRecognitionProvider(options.win);
  return browser.available() ? browser : typedRecognitionProvider();
}
