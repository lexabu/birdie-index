// PostHog web analytics. The project key and host come from
// /analytics-config.js, written at build time from POSTHOG_KEY and
// POSTHOG_HOST. If either is missing, every call is a no-op.

const APP = "birdie-index";
const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];

let ready = null;

function config() {
  const value = window.BIRDIE_ANALYTICS ?? {};
  const key = typeof value.key === "string" ? value.key.trim() : "";
  const host = typeof value.host === "string" ? value.host.trim() : "";
  return key && host ? { key, host } : null;
}

function utmProperties() {
  const params = new URLSearchParams(location.search);
  const props = {};
  for (const key of UTM_KEYS) {
    const value = params.get(key);
    if (value) props[key] = value;
  }
  return props;
}

function loadSnippet(host) {
  if (window.posthog?.__loaded || window.posthog?._i) return;
  /* Official PostHog stub: queues calls until array.js loads. */
  !(function (t, e) {
    var o, n, p, r;
    e.__SV ||
      (window.posthog && window.posthog.__loaded) ||
      ((window.posthog = e),
      (e._i = []),
      (e.init = function (i, s, a) {
        function g(t, e) {
          var o = e.split(".");
          2 == o.length && ((t = t[o[0]]), (e = o[1])),
            (t[e] = function () {
              t.push([e].concat(Array.prototype.slice.call(arguments, 0)));
            });
        }
        p ||
          (((p = t.createElement("script")).type = "text/javascript"),
          (p.crossOrigin = "anonymous"),
          (p.async = !0),
          (p.src = s.api_host.replace(".i.posthog.com", "-assets.i.posthog.com") + "/static/array.js"),
          (p.onerror = function () {
            p = null;
          }),
          (r = t.getElementsByTagName("script")[0]).parentNode.insertBefore(p, r));
        var u = e;
        for (
          void 0 !== a ? (u = e[a] = []) : (a = "posthog"),
            u.people = u.people || [],
            o =
              "init capture register register_once register_for_session unregister unregister_for_session getFeatureFlag getFeatureFlagResult isFeatureEnabled reloadFeatureFlags updateEarlyAccessFeatureEnrollment getEarlyAccessFeatures on onFeatureFlags onSessionId getSurveys getActiveMatchingSurveys renderSurvey canRenderSurvey getNextSurveyStep identify setPersonProperties group resetGroups setPersonPropertiesForFlags resetPersonPropertiesForFlags setGroupPropertiesForFlags resetGroupPropertiesForFlags reset get_distinct_id getGroups get_session_id get_session_replay_url alias set_config startSessionRecording stopSessionRecording sessionRecordingStarted captureException loadToolbar get_property getSessionProperty createPersonProfile opt_in_capturing opt_out_capturing has_opted_in_capturing has_opted_out_capturing clear_opt_in_out_capturing debug".split(
                " ",
              ),
            n = 0;
          n < o.length;
          n++
        )
          g(u, o[n]);
        e._i.push([i, s, a]);
      }),
      (e.__SV = 1));
  })(document, window.posthog || []);
}

function capturePageview() {
  try {
    window.posthog?.capture("$pageview", {
      app: APP,
      $current_url: location.origin + location.pathname,
      $referrer: document.referrer || undefined,
      ...utmProperties(),
    });
  } catch {
    // Analytics must never break navigation.
  }
}

function watchHistory() {
  const wrap = (method) => {
    const original = history[method].bind(history);
    history[method] = (...args) => {
      const before = location.pathname;
      const result = original(...args);
      if (location.pathname !== before) capturePageview();
      return result;
    };
  };
  wrap("pushState");
  wrap("replaceState");
  window.addEventListener("popstate", capturePageview);
}

function start() {
  const settings = config();
  if (!settings) {
    if (location.hostname === "localhost" || location.hostname === "127.0.0.1") {
      console.warn("POSTHOG_KEY variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once POSTHOG_KEY is configured");
    }
    return Promise.resolve(false);
  }
  try {
    loadSnippet(settings.host);
    window.posthog.init(settings.key, {
      api_host: settings.host,
      defaults: "2026-08-30",
      autocapture: false,
      capture_pageview: false,
      capture_pageleave: true,
      disable_session_recording: true,
      disable_surveys: true,
      capture_heatmaps: false,
      enable_heatmaps: false,
      capture_dead_clicks: false,
      rageclick: false,
      persistence: "localStorage",
      person_profiles: "identified_only",
      ip: false,
      advanced_disable_flags: true,
    });
    window.posthog.register({ app: APP });
    capturePageview();
    watchHistory();
    return Promise.resolve(true);
  } catch {
    return Promise.resolve(false);
  }
}

ready = start();

export async function track(name, data) {
  try {
    if (!(await ready)) return;
    window.posthog?.capture(name, { app: APP, ...(data ?? {}) });
  } catch {
    // Analytics is optional: a blocked script must not break the site.
  }
}
