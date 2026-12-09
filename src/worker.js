/**
 * Cloudflare Worker for the client feedback page.
 *
 * - Serves the page in public/ (index.html, app.js) from the free workers.dev address.
 * - Passes the page's answers to the Google Apps Script web app (APPS_SCRIPT_URL),
 *   which keeps everything in the private Google Sheet and sends the emails.
 *
 * - /dashboard is the team's short link: it forwards to the dashboard web app (DASHBOARD_URL),
 *   which asks for the company Google sign-in and lets in only Settings > Dashboard users.
 *
 * Clients never see a Google address, and the page works without any Google sign-in.
 */

const ACTIONS = new Set(['load', 'submit', 'urgent', 'confirmLoad', 'confirm', 'stop']);
const MAX_BODY = 16 * 1024;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api') return api(request, env, url);
    if (url.pathname === '/dashboard' || url.pathname === '/dashboard/') return dashboard(env);
    if (url.pathname === '/health') {
      return json({ ok: true, configured: validTarget(env.APPS_SCRIPT_URL) });
    }
    return env.ASSETS.fetch(request);
  },
};

async function api(request, env, url) {
  if (request.method !== 'POST') return json({ ok: false, error: 'bad' }, 405, { allow: 'POST' });
  const origin = request.headers.get('origin');
  if (origin && origin !== url.origin) return json({ ok: false, error: 'bad' }, 403);
  if (!(request.headers.get('content-type') || '').toLowerCase().startsWith('application/json')) {
    return json({ ok: false, error: 'bad' }, 415);
  }
  if (!validTarget(env.APPS_SCRIPT_URL)) return json({ ok: false, error: 'server' }, 503);

  const text = await request.text();
  if (text.length > MAX_BODY) return json({ ok: false, error: 'bad' }, 413);
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ ok: false, error: 'bad' }, 400);
  }
  if (!body || typeof body !== 'object' || Array.isArray(body) || !ACTIONS.has(body.action)) {
    return json({ ok: false, error: 'bad' }, 400);
  }

  let res;
  try {
    // Apps Script answers a POST with a redirect to the result; fetch follows it.
    res = await fetch(env.APPS_SCRIPT_URL, {
      method: 'POST',
      headers: { 'content-type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      redirect: 'follow',
    });
  } catch {
    return json({ ok: false, error: 'server' }, 502);
  }
  let out;
  try {
    out = JSON.parse(await res.text());
  } catch {
    return json({ ok: false, error: 'server' }, 502);
  }
  if (!out || typeof out !== 'object' || typeof out.ok !== 'boolean') return json({ ok: false, error: 'server' }, 502);
  return json(out);
}

/** The team's short dashboard link. A redirect, so Google's own sign-in and access check still apply. */
function dashboard(env) {
  const to = String(env.DASHBOARD_URL || '');
  if (!googleApp(to)) {
    return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
  }
  return new Response(null, {
    status: 302,
    headers: { location: to, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex, nofollow' },
  });
}

/** A Google Apps Script web app address. */
function googleApp(v) {
  return /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(v) ||
    /^https:\/\/script\.google\.com\/a\/macros\/[\w.-]+\/s\/[\w-]+\/exec$/.test(v);
}

/** Only the Apps Script web app, or a local test server while developing. */
function validTarget(value) {
  const v = String(value || '');
  return googleApp(v) || /^http:\/\/(127\.0\.0\.1|localhost):\d+\//.test(v);
}

function json(obj, status = 200, extra = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...extra,
    },
  });
}
