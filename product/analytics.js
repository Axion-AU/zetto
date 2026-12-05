/* Zetto analytics loader and event queue.
 *
 * Self-hosted Umami, cookie-free, no personal data. This file is the single
 * place that decides whether analytics runs at all. It is deliberately
 * explicit: a visitor is excluded by a named signal, not inferred from a
 * guess. When excluded, the tracker script is never loaded, so no page view
 * and no event is sent.
 *
 * Opt out on any Zetto page with ?analytics=off (remembered in this browser)
 * or ?analytics=on to undo it. No cookie and no identifier is used for the
 * opt-out; it is a local flag only.
 */
(function () {
  'use strict';

  var CONFIG = {
    websiteId: '5f55bc46-5f1f-4703-9dac-a647cbe44134',
    hostUrl: 'https://analytics.axionventures.com.au',
    allowedHosts: ['axion-au.github.io'],
    verifyHosts: ['localhost', '127.0.0.1'],
    optOutKey: 'zetto.analytics.exclude'
  };

  var UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];
  var pending = [];
  var trackerRequested = false;
  var verification = false;

  function readUtm() {
    var out = {};
    try {
      var params = new URLSearchParams(window.location.search);
      UTM_KEYS.forEach(function (key) {
        var value = params.get(key);
        if (value) out[key] = String(value).slice(0, 120);
      });
    } catch (error) {}
    return out;
  }

  function automationUserAgent() {
    var ua = (navigator.userAgent || '') + ' ' + (navigator.appVersion || '');
    return /HeadlessChrome|Electron|PhantomJS|SlimerJS|Puppeteer|Playwright|Chrome-Lighthouse|bingbot|Googlebot|crawler|spider|curl\/|wget\/|python-requests|axios\/|uptime|pingdom|statuscake|site24x7|datadog/i.test(
      ua
    );
  }

  function exclusionReason() {
    var host = window.location.hostname;
    try {
      var params = new URLSearchParams(window.location.search);
      if (params.get('analytics') === 'off') {
        try { localStorage.setItem(CONFIG.optOutKey, '1'); } catch (error) {}
        return 'opted-out-query';
      }
      if (params.get('analytics') === 'on') {
        try { localStorage.removeItem(CONFIG.optOutKey); } catch (error) {}
      }
      // Verification mode exists so the acceptance browser run can exercise the
      // real collector from a local build. It still respects opt-out, DNT and
      // GPC, and it is only accepted on a local host, never on the live origin.
      if (params.get('analytics') === 'verify' && CONFIG.verifyHosts.indexOf(host) !== -1) {
        verification = true;
      }
      if (localStorage.getItem(CONFIG.optOutKey) === '1') return 'opted-out';
    } catch (error) {}

    if (navigator.doNotTrack === '1' || window.doNotTrack === '1' || navigator.msDoNotTrack === '1') return 'do-not-track';
    if (navigator.globalPrivacyControl === true || window.globalPrivacyControl === true) return 'global-privacy-control';
    if (verification) return null;
    if (navigator.webdriver === true) return 'automation-webdriver';
    if (automationUserAgent()) return 'automation-user-agent';
    if (CONFIG.allowedHosts.indexOf(host) === -1) return 'host-not-allowed';
    return null;
  }

  function send(name, data) {
    if (!name) return;
    try {
      if (window.umami && typeof window.umami.track === 'function') {
        window.umami.track(name, data && typeof data === 'object' ? data : undefined);
      }
    } catch (error) {}
  }

  function flush() {
    if (!window.umami || typeof window.umami.track !== 'function') return false;
    while (pending.length > 0) {
      var item = pending.shift();
      send(item[0], item[1]);
    }
    return true;
  }

  function track(name, data) {
    if (!api.enabled) return;
    if (verification && data && typeof data === 'object') {
      data = Object.assign({}, data, { verification: 1 });
    }
    if (window.umami && typeof window.umami.track === 'function') {
      flush();
      send(name, data);
      return;
    }
    pending.push([name, data]);
  }

  // Return is inferred from the last visit stored in this browser, not from an
  // account. A new local calendar day counts as a return.
  function markVisit() {
    var DAY = 24 * 60 * 60 * 1000;
    function dayNumber(ms) {
      var d = new Date(ms);
      return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY);
    }
    try {
      var key = 'zetto.analytics.visit.v1';
      var prior = null;
      var raw = localStorage.getItem(key);
      if (raw) prior = JSON.parse(raw);
      var now = Date.now();
      var valid = prior && Number.isFinite(prior.lastSeen) && Number.isFinite(prior.firstSeen);
      var gap = valid ? Math.max(0, dayNumber(now) - dayNumber(prior.lastSeen)) : 0;
      var visits = (valid ? prior.visits : 0) + 1;
      localStorage.setItem(
        key,
        JSON.stringify({ firstSeen: valid ? prior.firstSeen : now, lastSeen: now, visits: visits })
      );
      if (valid && gap >= 1) track('return_visit', { days_since_last_visit: gap, visit_number: visits });
    } catch (error) {}
  }

  var utm = readUtm();
  var reason = exclusionReason();
  var api = {
    enabled: reason === null,
    excludedReason: reason,
    verification: verification,
    utm: utm,
    track: track,
    markVisit: markVisit
  };
  window.zettoAnalytics = api;

  if (!api.enabled) return;

  if (trackerRequested) return;
  trackerRequested = true;

  var script = document.createElement('script');
  script.async = true;
  script.defer = true;
  script.src = CONFIG.hostUrl.replace(/\/$/, '') + '/script.js';
  script.setAttribute('data-website-id', CONFIG.websiteId);
  script.setAttribute('data-host-url', CONFIG.hostUrl.replace(/\/$/, ''));
  script.setAttribute('data-domains', verification ? window.location.hostname : CONFIG.allowedHosts.join(','));
  script.setAttribute('data-do-not-track', 'true');
  script.onload = function () {
    flush();
    if (Object.keys(utm).length > 0 && window.umami && typeof window.umami.identify === 'function') {
      try { window.umami.identify(utm); } catch (error) {}
    }
  };
  (document.head || document.documentElement).appendChild(script);
})();
