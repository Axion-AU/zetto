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
    optOutKey: 'zetto.analytics.exclude'
  };

  var UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];
  var pending = [];
  var trackerRequested = false;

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
    try {
      var params = new URLSearchParams(window.location.search);
      if (params.get('analytics') === 'off') {
        try { localStorage.setItem(CONFIG.optOutKey, '1'); } catch (error) {}
        return 'opted-out-query';
      }
      if (params.get('analytics') === 'on') {
        try { localStorage.removeItem(CONFIG.optOutKey); } catch (error) {}
      }
      if (localStorage.getItem(CONFIG.optOutKey) === '1') return 'opted-out';
    } catch (error) {}

    if (navigator.doNotTrack === '1' || window.doNotTrack === '1' || navigator.msDoNotTrack === '1') return 'do-not-track';
    if (navigator.globalPrivacyControl === true || window.globalPrivacyControl === true) return 'global-privacy-control';
    if (navigator.webdriver === true) return 'automation-webdriver';
    if (automationUserAgent()) return 'automation-user-agent';
    if (CONFIG.allowedHosts.indexOf(window.location.hostname) === -1) return 'host-not-allowed';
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
    if (window.umami && typeof window.umami.track === 'function') {
      flush();
      send(name, data);
      return;
    }
    pending.push([name, data]);
  }

  var utm = readUtm();
  var reason = exclusionReason();
  var api = {
    enabled: reason === null,
    excludedReason: reason,
    utm: utm,
    track: track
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
  script.setAttribute('data-domains', CONFIG.allowedHosts.join(','));
  script.setAttribute('data-do-not-track', 'true');
  script.onload = function () {
    flush();
    if (Object.keys(utm).length > 0 && window.umami && typeof window.umami.identify === 'function') {
      try { window.umami.identify(utm); } catch (error) {}
    }
  };
  (document.head || document.documentElement).appendChild(script);
})();
