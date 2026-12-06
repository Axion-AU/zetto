// Analytics service facade. The loader in product/analytics.js stays a plain
// script tag so it can decide about network transport before the app boots.
// Everything else reads it through this module, so views never reach into a
// global.

// @typedef {{ enabled: boolean, excludedReason: string | null, utm: Record<string,string>, track: (name: string, props?: Record<string,unknown>) => void }} AnalyticsService

/**
 * @param {Window | undefined} win
 * @returns {AnalyticsService}
 */
export function analyticsFromWindow(win = typeof window === 'undefined' ? undefined : window) {
  const source = win && win.zettoAnalytics;
  const enabled = Boolean(source && source.enabled === true);
  return {
    enabled,
    excludedReason: source && source.excludedReason ? source.excludedReason : null,
    utm: source && source.utm ? Object.assign({}, source.utm) : {},
    track(name, props) {
      if (!enabled || !source || typeof source.track !== 'function') return;
      source.track(name, Object.assign({}, source.utm || {}, props || {}));
    },
  };
}
