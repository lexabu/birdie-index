// Cookieless Vercel Web Analytics. Page views come from the script tag in
// each HTML page. Custom events carry only public, non-personal labels.

export function track(name, data) {
  try {
    if (data) window.va?.("event", { name, data });
    else window.va?.("event", { name });
  } catch {
    // Analytics is optional: a blocked or missing script must not break the site.
  }
}
