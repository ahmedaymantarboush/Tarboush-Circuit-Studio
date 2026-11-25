// Pure checks used by scripts/desktop-smoke.mjs (unit-tested).
export function checkTargets(targets) {
  const errs = [];
  const page = targets.find((t) => t.type === 'page');
  if (!page) errs.push('no page target (window did not open)');
  else if (!/^http:\/\/127\.0\.0\.1:\d+\//.test(page.url)) errs.push(`page is not served from the loopback server: ${page.url}`);
  else if (!/Tarboush Circuit Studio/.test(page.title ?? '')) errs.push(`unexpected page title: ${page.title}`);
  if (!targets.some((t) => t.type === 'service_worker')) errs.push('service worker did not register');
  return errs;
}

export function checkHeaders(headers) {
  const get = (name) => Object.entries(headers).find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1];
  const errs = [];
  const csp = get('Content-Security-Policy');
  if (!csp) errs.push('missing Content-Security-Policy header');
  else {
    if (!/default-src 'none'/.test(csp)) errs.push("CSP must contain default-src 'none'");
    if (/script-src[^;]*('unsafe-inline'|'unsafe-eval')/.test(csp)) errs.push('CSP allows unsafe script');
  }
  if (get('X-Content-Type-Options') !== 'nosniff') errs.push('missing X-Content-Type-Options: nosniff');
  return errs;
}
