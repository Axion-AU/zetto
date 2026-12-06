/* Zetto analytics loader and event queue.
 *
 * Self-hosted Umami, cookie-free, no personal data. This file is the single
 * place that decides whether analytics runs at all, and the only writer of the
 * visit counter. It is deliberately explicit: a visitor is excluded by a named
 * signal, not inferred from a guess. When excluded, the tracker script is never
 * loaded, so no page view and no event is sent.
 *
 * The visit/return rule itself lives in activation.js (visitUpdate). This
 * loader only supplies the browser's storage, clock and event sink to that
 * rule, so every page writes one counter and emits the same return_visit event.
 *
 * Opt out on any Zetto page with ?analytics=off (remembered in this browser)
 * or ?analytics=on to undo it. No cookie and no identifier is used for the
 * opt-out; it is a local flag only.
 */
import { ACTIVATION, visitUpdate } from './activation.js';

export const CONFIG = Object.freeze({
  websiteId: '5f55bc46-5f1f-4703-9dac-a647cbe44134',
  hostUrl: 'https://analytics.axionventures.com.au',
  allowedHosts: ['axion-au.github.io'],
  verifyHosts: ['localhost', '127.0.0.1'],
  optOutKey: 'zetto.analytics.exclude',
});

export const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];
const AUTOMATION_UA = /HeadlessChrome|Electron|PhantomJS|SlimerJS|Puppeteer|Playwright|Chrome-Lighthouse|bingbot|Googlebot|crawler|spider|curl\/|wget\/|python-requests|axios\/|uptime|pingdom|statuscake|site24x7|datadog/i;

function readUtm(win) {
  const out = {};
  try {
    const params = new URLSearchParams(win.location.search);
    for (const key of UTM_KEYS) {
      const value = params.get(key);
      if (value) out[key] = String(value).slice(0, 120);
    }
  } catch (error) {}
  return out;
}

function automationUserAgent(nav) {
  const ua = (nav.userAgent || '') + ' ' + (nav.appVersion || '');
  return AUTOMATION_UA.test(ua);
}

/* The loader's decision function. Every browser dependency is passed in so the
 * same decision can be exercised under node --test with a fake window and
 * localStorage. The returned api is the only public surface pages use. */
export function createAnalytics(env = {}) {
  const win = env.window || (typeof window !== 'undefined' ? window : null);
  const nav = env.navigator || (typeof navigator !== 'undefined' ? navigator : {});
  const storage = env.localStorage || (typeof localStorage !== 'undefined' ? localStorage : null);
  const doc = env.document || (typeof document !== 'undefined' ? document : null);
  const now = env.now || Date.now;

  const pending = [];
  let visited = false;
  let verification = false;

  function exclusionReason() {
    const host = win.location.hostname;
    try {
      const params = new URLSearchParams(win.location.search);
      if (params.get('analytics') === 'off') {
        try { storage && storage.setItem(CONFIG.optOutKey, '1'); } catch (error) {}
        return 'opted-out-query';
      }
      if (params.get('analytics') === 'on') {
        try { storage && storage.removeItem(CONFIG.optOutKey); } catch (error) {}
      }
      // Verification mode lets an acceptance run exercise the real collector
      // from a local build. It still respects opt-out, DNT and GPC, and it is
      // only accepted on a local host, never on the live origin.
      if (params.get('analytics') === 'verify' && CONFIG.verifyHosts.indexOf(host) !== -1) {
        verification = true;
      }
      if (storage && storage.getItem(CONFIG.optOutKey) === '1') return 'opted-out';
    } catch (error) {}

    if (nav.doNotTrack === '1' || win.doNotTrack === '1' || nav.msDoNotTrack === '1') return 'do-not-track';
    if (nav.globalPrivacyControl === true || win.globalPrivacyControl === true) return 'global-privacy-control';
    if (verification) return null;
    if (nav.webdriver === true) return 'automation-webdriver';
    if (automationUserAgent(nav)) return 'automation-user-agent';
    if (CONFIG.allowedHosts.indexOf(host) === -1) return 'host-not-allowed';
    return null;
  }

  function send(name, data) {
    if (!name) return;
    try {
      if (win.umami && typeof win.umami.track === 'function') {
        win.umami.track(name, data && typeof data === 'object' ? data : undefined);
      }
    } catch (error) {}
  }

  function flush() {
    if (!win.umami || typeof win.umami.track !== 'function') return false;
    while (pending.length > 0) {
      const item = pending.shift();
      send(item[0], item[1]);
    }
    return true;
  }

  function track(name, data) {
    if (!api.enabled) return;
    if (verification && data && typeof data === 'object') {
      data = Object.assign({}, data, { verification: 1 });
    }
    if (win.umami && typeof win.umami.track === 'function') {
      flush();
      send(name, data);
      return;
    }
    pending.push([name, data]);
  }

  // Return is inferred from the last visit stored in this browser, not from an
  // account, and the rule is the tested rule in activation.js. A new local
  // calendar day counts as a return. This is the only visit counter writer.
  function recordVisit() {
    try {
      const raw = storage.getItem(ACTIVATION.visitKey);
      let previous = null;
      try { previous = raw ? JSON.parse(raw) : null; } catch {}
      const decision = visitUpdate(previous, now());
      storage.setItem(ACTIVATION.visitKey, JSON.stringify(decision.next));
      if (decision.isReturn) {
        track('return_visit', {
          days_since_last_visit: decision.dayGap,
          visit_number: decision.next.visits,
        });
      }
    } catch (error) {}
  }

  async function markVisit() {
    if (!api.enabled || !storage || visited) return;
    visited = true;
    try {
      if (nav.locks) {
        await nav.locks.request(ACTIVATION.visitKey, recordVisit);
      } else {
        recordVisit();
      }
    } catch {}
  }

  const utm = readUtm(win);
  const reason = exclusionReason();
  const api = {
    enabled: reason === null,
    excludedReason: reason,
    verification,
    utm,
    track,
    markVisit,
  };

  if (api.enabled && doc) {
    const script = doc.createElement('script');
    script.async = true;
    script.defer = true;
    script.src = CONFIG.hostUrl.replace(/\/$/, '') + '/script.js';
    script.setAttribute('data-website-id', CONFIG.websiteId);
    script.setAttribute('data-host-url', CONFIG.hostUrl.replace(/\/$/, ''));
    script.setAttribute('data-domains', verification ? win.location.hostname : CONFIG.allowedHosts.join(','));
    script.setAttribute('data-do-not-track', 'true');
    script.onload = function () {
      flush();
      if (Object.keys(utm).length > 0 && win.umami && typeof win.umami.identify === 'function') {
        try { win.umami.identify(utm); } catch (error) {}
      }
    };
    (doc.head || doc.documentElement).appendChild(script);
  }

  return api;
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  window.zettoAnalytics = createAnalytics({
    window,
    navigator: typeof navigator !== 'undefined' ? navigator : undefined,
    localStorage: typeof localStorage !== 'undefined' ? localStorage : undefined,
    document,
  });
}
