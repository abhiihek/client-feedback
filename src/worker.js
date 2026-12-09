/**
 * Cloudflare Worker for the client feedback page.
 *
 * - Serves the page in public/ (index.html, app.js) from the free workers.dev address.
 * - Passes the page's answers to the Google Apps Script web app (APPS_SCRIPT_URL),
 *   which keeps everything in the private Google Sheet and sends the emails.
 *
 * - Serves the team's dashboard at /dashboard/ (public/dashboard/). People sign in with an email link;
 *   the session lives in an HttpOnly cookie that only this Worker reads and passes to the script.
 *
 * Clients never see a Google address, and the page works without any Google sign-in.
 */

const ACTIONS = new Set(['load', 'submit', 'urgent', 'confirmLoad', 'confirm', 'stop',
  'dashLink', 'dashSignIn', 'dash', 'dashSignOut']);
const MAX_BODY = 16 * 1024;
const COOKIE = 'fbdash';
const SESSION_SECONDS = 30 * 24 * 3600;
// The dashboard gives up on a slow answer from Google and says so, instead of loading for ever.
const DASH_TIMEOUT_MS = 25000;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api') return api(request, env, url);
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
  // The dashboard session comes only from the cookie, never from the page.
  delete body.session;
  if (body.action === 'dash' || body.action === 'dashSignOut') body.session = readCookie(request, COOKIE);
  // Signed out: say so at once, without waiting for Google.
  if (body.action === 'dash' && !body.session) return json({ ok: false, error: 'signin' });
  if (body.action === 'dashSignOut' && !body.session) return json({ ok: true }, 200, { 'set-cookie': sessionCookie(url, '', 0) });

  const dash = body.action === 'dash';
  const limit = Number(env.DASH_TIMEOUT_MS) > 0 ? Number(env.DASH_TIMEOUT_MS) : DASH_TIMEOUT_MS;
  let reply;
  try {
    // Apps Script answers a POST with a redirect to the result; fetch follows it.
    const res = await fetch(env.APPS_SCRIPT_URL, {
      method: 'POST',
      headers: { 'content-type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      redirect: 'follow',
      signal: dash ? AbortSignal.timeout(limit) : undefined,
    });
    reply = await res.text();
  } catch {
    return dash ? json({ ok: false, error: 'slow' }, 504) : json({ ok: false, error: 'server' }, 502);
  }
  let out;
  try {
    out = JSON.parse(reply);
  } catch {
    return json({ ok: false, error: 'server' }, 502);
  }
  if (!out || typeof out !== 'object' || typeof out.ok !== 'boolean') return json({ ok: false, error: 'server' }, 502);
  if (body.action === 'dashSignIn' && out.ok) {
    const sid = /^[0-9a-f]{64}$/.test(String(out.session || '')) ? out.session : '';
    delete out.session;
    if (!sid) return json({ ok: false, error: 'server' }, 502);
    return json(out, 200, { 'set-cookie': sessionCookie(url, sid, SESSION_SECONDS) });
  }
  if (body.action === 'dashSignOut' || (body.action === 'dash' && out.error === 'signin')) {
    return json(out, 200, { 'set-cookie': sessionCookie(url, '', 0) });
  }
  return json(out);
}

function readCookie(request, name) {
  const all = request.headers.get('cookie') || '';
  for (const part of all.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) {
      const v = part.slice(i + 1).trim();
      return /^[0-9a-f]{64}$/.test(v) ? v : '';
    }
  }
  return '';
}

/** Only sent back to /api, never readable by page scripts, never sent from another site. */
function sessionCookie(url, value, maxAge) {
  return COOKIE + '=' + value + '; Path=/api; Max-Age=' + maxAge + '; HttpOnly; SameSite=Strict' +
    (url.protocol === 'https:' ? '; Secure' : '');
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
