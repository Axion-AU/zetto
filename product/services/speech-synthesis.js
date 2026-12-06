// Speech synthesis providers. Views call this interface; a device without a
// Japanese voice gets a silent provider and the kana/romaji still carry the
// lesson.

// @typedef {{ available: () => boolean, voices: () => any[], cancel: () => void, speak: (text: string, opts?: { rate?: number, lang?: string, voice?: any }) => boolean, onChange: (cb: () => void) => void }} SynthesisProvider

/**
 * @param {Window | undefined} win
 * @returns {SynthesisProvider}
 */
export function browserSynthesisProvider(win = typeof window === 'undefined' ? undefined : window) {
  const synth = win && win.speechSynthesis;
  return {
    available: () => Boolean(synth),
    voices: () => (synth ? synth.getVoices() : []),
    cancel: () => {
      try {
        if (synth) synth.cancel();
      } catch {
        // A silent device is not a broken drill.
      }
    },
    speak(text, opts = {}) {
      if (!synth || !win.SpeechSynthesisUtterance) return false;
      try {
        synth.cancel();
        const utterance = new win.SpeechSynthesisUtterance(text);
        utterance.lang = opts.lang || 'ja-JP';
        utterance.rate = typeof opts.rate === 'number' ? opts.rate : 0.9;
        if (opts.voice) utterance.voice = opts.voice;
        synth.speak(utterance);
        return true;
      } catch {
        return false;
      }
    },
    onChange(cb) {
      if (synth && typeof synth.addEventListener === 'function') {
        synth.addEventListener('voiceschanged', cb);
      }
    },
  };
}

/** @returns {SynthesisProvider} */
export function silentSynthesisProvider() {
  return {
    available: () => false,
    voices: () => [],
    cancel: () => {},
    speak: () => false,
    onChange: () => {},
  };
}

/**
 * @param {{ speech?: SynthesisProvider, win?: Window | undefined }} options
 * @returns {SynthesisProvider}
 */
export function synthesisProvider(options = {}) {
  if (options.speech) return options.speech;
  const browser = browserSynthesisProvider(options.win);
  return browser.available() ? browser : silentSynthesisProvider();
}
