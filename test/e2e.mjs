// End-to-end run on this machine: the real Code.gs (in the Apps Script stand-in),
// the real Worker under `wrangler dev`, and Chrome clicking through the pages.
// Usage: node test/e2e.mjs [outDir]   (needs playwright and Chrome installed)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { sampleEnv, dashboardHtml, OWNER } from './sample-data.mjs';

const out = path.resolve(process.argv[2] || '/tmp/e2e');
fs.mkdirSync(out, { recursive: true });
const require = createRequire(import.meta.url);
const { chromium } = require(path.join(execSync('npm root -g').toString().trim(), 'playwright'));
const GAS_PORT = 9100;
const WORKER = 'http://127.0.0.1:8787';
const check = (ok, what) => { if (!ok) throw new Error('FAILED: ' + what); console.log('ok  ' + what); };

// 1. Test mode with three dummy clients, as abhi will run it.
const env = sampleEnv({ test: true });
env.setSetting('Form link', WORKER);
env.run('menuCloseRound');
env.outbox.length = 0;
env.uiAnswers.prompt = 'Test run 1';
env.run('menuStartRound');
check(env.outbox.length === 2 && env.outbox.every((m) => /^dummy[12]@example\.org$/.test(m.to)), 'test round emails go only to the dummy addresses');

// 2. Apps Script stand-in: POST /exec answers with a redirect, like Google does.
const pending = new Map();
let calls = 0;
let failSubmits = 0;
let slowDash = false;
const DASH_LIMIT_MS = 3000;
const SLOW_SAVE_MS = 1500;
const gas = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (req.method === 'POST' && u.pathname === '/exec') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const action = JSON.parse(body).action;
      const isSubmit = action === 'submit';
      if (isSubmit && failSubmits > 0) {
        failSubmits--;
        res.writeHead(500);
        res.end('Apps Script had a problem');
        return;
      }
      // Saving is slow on the real Apps Script; the page must not make the client wait for it.
      setTimeout(() => {
        calls++;
        const result = env.run('doPost', { postData: { contents: body } }).getContent();
        const id = String(calls);
        pending.set(id, result);
        res.writeHead(302, { location: `http://127.0.0.1:${GAS_PORT}/echo?k=${id}` });
        res.end();
      }, isSubmit ? SLOW_SAVE_MS : action === 'dash' && slowDash ? DASH_LIMIT_MS + 1500 : 0);
    });
    return;
  }
  if (req.method === 'GET' && u.pathname === '/echo' && pending.has(u.searchParams.get('k'))) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(pending.get(u.searchParams.get('k')));
    return;
  }
  res.writeHead(404);
  res.end();
});
await new Promise((r) => gas.listen(GAS_PORT, '127.0.0.1', r));

// 3. The real Worker.
const wr = spawn(path.join('node_modules', '.bin', 'wrangler'), ['dev', '--ip', '127.0.0.1', '--port', '8787',
  '--var', `APPS_SCRIPT_URL:http://127.0.0.1:${GAS_PORT}/exec`, '--var', `DASH_TIMEOUT_MS:${DASH_LIMIT_MS}`, '--log-level', 'warn'], {
  stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, WRANGLER_SEND_METRICS: 'false' }, detached: true,
});
let wrLog = '';
wr.stdout.on('data', (d) => { wrLog += d; });
wr.stderr.on('data', (d) => { wrLog += d; });
for (let i = 0; i < 120; i++) {
  try { const r = await fetch(WORKER + '/health'); if (r.ok) break; } catch { /* not up yet */ }
  await new Promise((r) => setTimeout(r, 500));
}
const health = await (await fetch(WORKER + '/health')).json();
check(health.configured === true, 'worker is up and pointed at the script');

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const errors = [];
async function page() {
  const ctx = await browser.newContext(phone);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  return p;
}
const shot = (p, name, full = true) => p.screenshot({ path: path.join(out, name), fullPage: full });
const linkOf = (mail) => /href="([^"]+\?t=L[0-9a-f]{32})/.exec(mail.htmlBody)[1].replace(/&amp;/g, '&');

try {
  // Emails as the client sees them.
  const single = env.outbox.find((m) => m.to === 'dummy1@example.org');
  const multi = env.outbox.find((m) => m.to === 'dummy2@example.org');
  for (const [m, name] of [[single, 'email-single.png'], [multi, 'email-multi.png']]) {
    const p = await page();
    await p.setContent(`<!DOCTYPE html><meta name="viewport" content="width=device-width"><body style="margin:0;font-family:Arial,sans-serif;background:#fff">
      <div style="padding:14px 16px;border-bottom:1px solid #e0e0e0;font-size:14px;color:#444">
      <div style="font-size:18px;color:#111;margin-bottom:8px"></div><div class="from"></div><div class="to"></div></div>
      <div style="padding:6px 16px 20px" id="body"></div></body>`);
    await p.evaluate(({ subject, to, html }) => {
      document.querySelector('div div').textContent = subject;
      document.querySelector('.from').textContent = 'From: Stalwart Group <your work Gmail>';
      document.querySelector('.to').textContent = 'To: ' + to;
      document.getElementById('body').innerHTML = html;
    }, {
      subject: m.subject, to: m.to,
      // A mail app shows the inline logo; here it becomes a data address so the picture matches.
      html: m.htmlBody.replace(/cid:([a-z0-9]+)/g, (_, id) => 'data:image/png;base64,' +
        Buffer.from(m.inlineImages[id].getBytes()).toString('base64')),
    });
    await shot(p, name);
  }

  // Single site: the client taps Excellent in the email, then changes to Poor.
  let p = await page();
  await p.goto(linkOf(single).replace(/&r=\d$/, '') + '&r=4');
  await p.waitForSelector('h1');
  check(await p.isChecked('#rate0-4'), 'the face tapped in the email is preselected');
  check(await p.isVisible('#comment0') && !(await p.isVisible('#callme')), 'an optional comment box is in view, and no call-me tick');
  check(env.rows('Responses').length === 0, 'opening the link saves nothing (safe from email scanners)');
  await shot(p, 'page-1-opened.png');
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1 });
    const d = await ctx.newPage();
    d.on('pageerror', (e) => errors.push(e.message));
    d.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await d.goto(linkOf(single).replace(/&r=\d$/, '') + '&r=4');
    await d.waitForSelector('h1');
    await d.screenshot({ path: path.join(out, 'desktop-form.png') });
    await d.goto(WORKER + '/');
    await d.waitForSelector('h1');
    check(/feedback link/.test(await d.textContent('h1')), 'the bare page address explains how to use the link');
    await d.screenshot({ path: path.join(out, 'desktop-nolink.png') });
    await ctx.close();
  }
  await p.click('label[for="rate0-1"]');
  await p.click('label[for="area0-night"]');
  await p.click('label[for="area0-guards"]');
  await p.fill('#comment0', 'Night guard was not at the gate at 2 am.');
  await shot(p, 'page-2-poor.png');
  await p.click('#send');
  await p.waitForSelector('.done', { timeout: 500 });
  check(await p.isVisible('.done .saving') && env.rows('Responses').length === 0,
    'the thank-you shows at once, with "Sending your feedback" while the answer is saved');
  await shot(p, 'page-3a-sending.png');
  await p.waitForSelector('.done[data-saved="yes"]');
  await shot(p, 'page-3-thanks.png');
  check(/saved as test data/.test(await p.textContent('.done')), 'a test link shows the test banner');
  check((await p.textContent('.done .actions')).trim() === 'Edit my feedback', 'the thank-you page offers Edit my feedback');
  const resp = env.rows('Responses');
  check(resp.length === 1 && resp[0].Rating === 'Poor' && resp[0].Areas === 'Guards and supervisors, Night checks', 'the answer is saved with its areas');
  const cases = env.rows('Cases');
  check(cases.length === 1 && cases[0].Type === 'Poor rating' && /Night guard was not at the gate/.test(cases[0]['What the client said']), 'a case opens with the comment');
  check(env.outbox.some((m) => m.to === OWNER && /^\[TEST\] \[Poor rating\] Demo site A/.test(m.subject)), 'the case alert goes to the owner');

  // Kannada.
  await p.click('.btn.plain');
  await p.click('#lang');
  await p.waitForSelector('html[lang="kn"]');
  await shot(p, 'page-4-kannada.png');
  await p.click('#lang');

  // Several sites in one email.
  p = await page();
  await p.goto(linkOf(multi));
  await p.waitForSelector('legend');
  check((await p.locator('legend').count()) === 2, 'one email covers both of that client\'s sites');
  await p.click('label[for="rate0-3"]');
  await p.click('label[for="rate1-4"]');
  await shot(p, 'page-5-two-sites.png');
  const errorsBefore = errors.length;
  failSubmits = 2;
  await p.click('#send');
  await p.waitForSelector('.done', { timeout: 500 });
  await p.waitForSelector('#send', { timeout: 10000 });
  // The two failed tries show in the browser console as 502s, as they should; anything else still counts.
  errors.splice(errorsBefore).forEach((e) => { if (!/status of 502/.test(e)) errors.push(e); });
  check(/^Your feedback was not sent\. Something went wrong on our side/.test(await p.textContent('.error')) &&
    (await p.isChecked('#rate1-4')), 'a failed save (after one retry) brings the form back with the answers and a message');
  await p.click('#send');
  await p.waitForSelector('.done .saving', { timeout: 500 });
  await shot(p, 'page-5a-sending.png');
  await p.waitForSelector('.done[data-saved="yes"]');
  check(env.rows('Round units').filter((u) => u.Answered).length === 3, 'all three test sites show as answered');
  check(/Your feedback has been submitted successfully\./.test(await p.textContent('.done')), 'a good rating gets the plain success line');
  await shot(p, 'page-5b-thanks.png');

  // A live client link shows no test banner: switch this client's rows to live for one look.
  {
    const ru = env.tab('Round units');
    const h = ru.data[0].map((x) => ru.cell(x));
    const id = /\?t=(L[0-9a-f]{32})/.exec(multi.htmlBody)[1];
    const tc = h.indexOf('Test') + 1;
    const mine = [];
    for (let r = 2; r <= ru.getLastRow(); r++) if (ru.get(r, h.indexOf('Link id') + 1) === id) mine.push(r);
    mine.forEach((r) => ru.set(r, tc, false));
    p = await page();
    await p.goto(linkOf(multi));
    await p.waitForSelector('legend');
    check(mine.length === 2 && !/saved as test data/.test(await p.textContent('body')), 'a live client link shows no test banner');
    mine.forEach((r) => ru.set(r, tc, true));
  }

  // Urgent report.
  p = await page();
  await p.goto(linkOf(multi) + '&urgent=1');
  await p.waitForSelector('#utext');
  await p.fill('#utext', 'Main gate barrier broken, guard alone at night.');
  await p.fill('#uphone', '98450 54321');
  await shot(p, 'page-6-urgent.png');
  await p.click('#usend');
  await p.waitForSelector('.done');
  check(env.rows('Cases').some((c) => c.Type === 'Urgent'), 'the urgent report opens an urgent case');
  check(env.outbox.some((m) => /\[URGENT\]/.test(m.subject) && m.to === OWNER), 'the urgent alert goes out at once');

  // The case is fixed, the client is asked, says not yet.
  const sh = env.tab('Cases');
  const head = sh.data[0].map((h) => sh.cell(h));
  const col = head.indexOf('Status') + 1;
  sh.set(2, col, 'Fixed');
  env.run('onEdit', { range: sh.getRange(2, col), oldValue: 'Open', value: 'Fixed' });
  env.run('tick');
  const ask = env.outbox.find((m) => /Is it fixed\?/.test(m.subject));
  check(ask && ask.to === 'dummy1@example.org', 'the fix check goes to the client (dummy address)');
  const confirmLink = /href="([^"]+\?c=K[0-9a-f]{32})&amp;a=no"/.exec(ask.htmlBody)[1];
  p = await page();
  await p.goto(confirmLink + '&a=no');
  await p.waitForSelector('#csend');
  check(env.rows('Cases')[0].Status === 'Fixed', 'opening the fix check saves nothing');
  await p.fill('#cnote', 'Same guard again last night.');
  await shot(p, 'page-7-fix-check.png');
  await p.click('#csend');
  await p.waitForSelector('.done');
  check(env.rows('Cases')[0].Status === 'Reopened', 'a No reopens the case and escalates it');

  // Bad link.
  p = await page();
  await p.goto(WORKER + '/?t=L' + '0'.repeat(32));
  await p.waitForSelector('h1');
  check(/not valid/.test(await p.textContent('h1')), 'a wrong link shows a clear message');

  // Unsubscribe: the link opens a page, and only the button stops the emails.
  p = await page();
  await p.goto(linkOf(multi) + '&stop=1');
  await p.waitForSelector('#stopbtn');
  check(env.rows('Unsubscribed').length === 0, 'opening the Unsubscribe link changes nothing (safe from email scanners)');
  await shot(p, 'page-8-unsubscribe.png');
  await p.click('#stopbtn');
  await p.waitForSelector('.done');
  check(env.rows('Unsubscribed').some((r) => r['Client email'] === 'dummy2@example.org'), 'the Unsubscribe button puts the address on the Unsubscribed tab');
  check(/unsubscribed/.test(await p.textContent('h1')), 'the page confirms it');
  await shot(p, 'page-9-unsubscribed.png');

  // Dashboard after all this, in test mode.
  fs.writeFileSync(path.join(out, 'dashboard-test.html'), dashboardHtml(env));
  p = await page();
  await p.goto('file://' + path.join(out, 'dashboard-test.html'));
  await p.waitForSelector('.hero-num');
  await shot(p, 'dashboard-test-phone.png');

  // The dashboard on our own address: email-link sign-in, then the numbers (test data here).
  {
    const short = await fetch(WORKER + '/dashboard', { redirect: 'manual' });
    check([301, 302, 307, 308].includes(short.status) && /\/dashboard\/$/.test(short.headers.get('location') || ''),
      'the short link /dashboard opens the dashboard page');
    const askedGoogle = calls;
    const quick = await (await fetch(WORKER + '/api', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'dash' }) })).json();
    check(quick.error === 'signin' && calls === askedGoogle, 'signed out, the dashboard answers at once without asking Google');
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    const d = await ctx.newPage();
    d.on('pageerror', (e) => errors.push(e.message));
    d.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await d.goto(WORKER + '/dashboard/');
    await d.waitForSelector('#email');
    await d.screenshot({ path: path.join(out, 'dash-1-signin.png') });
    const before = env.outbox.length;
    await d.fill('#email', 'stranger@example.org');
    await d.click('button[type=submit]');
    await d.waitForSelector('text=Check your email');
    check(env.outbox.length === before, 'someone not on the list gets the same screen and no email');
    await d.click('text=Use a different email');
    await d.fill('#email', OWNER.toUpperCase());
    await d.click('button[type=submit]');
    await d.waitForSelector('text=Check your email');
    await d.screenshot({ path: path.join(out, 'dash-2-check-email.png') });
    const mail = env.outbox[env.outbox.length - 1];
    check(mail.to === OWNER && mail.subject === 'Sign in to the client feedback dashboard', 'the sign-in link is emailed to the owner');
    const link = /href="([^"]+\/dashboard\/\?k=[0-9a-f]{64})"/.exec(mail.htmlBody)[1];
    check(link.startsWith(WORKER + '/dashboard/?k='), 'the link opens our own address');
    await d.goto(link);
    await d.waitForSelector('text=Continue to the dashboard');
    check(Object.keys(env.props ? Object.fromEntries(env.props) : {}).some((k) => k.startsWith('DL_')), 'opening the link alone does not use it up (safe from email scanners)');
    await d.screenshot({ path: path.join(out, 'dash-3-continue.png') });
    await d.click('text=Continue to the dashboard');
    await d.waitForSelector('.kpis');
    check(!/[?&]k=/.test(d.url()), 'the sign-in code leaves the address bar');
    check(!(await d.evaluate(() => document.cookie)).includes('fbdash'), 'page scripts cannot read the session cookie');
    check(/Test mode is on/.test(await d.textContent('main')), 'the dashboard says when it shows test data');
    check(/Demo site A/.test(await d.textContent('main')), 'the dashboard shows the test round');
    await d.waitForTimeout(300);
    await d.screenshot({ path: path.join(out, 'dash-4-test-round.png'), fullPage: true });
    // Google slow: the page says so and keeps the numbers; reopening shows the last numbers at once.
    slowDash = true;
    await d.click('text=Refresh');
    await d.waitForSelector('#toast:not([hidden])', { timeout: DASH_LIMIT_MS + 5000 });
    check(/Google is slow right now/.test(await d.textContent('#toast')), 'when Google is slow, the page says so and keeps the numbers');
    await d.reload();
    await d.waitForSelector('.kpis', { timeout: 1500 });
    check(/Demo site A/.test(await d.textContent('main')), 'reopening shows the last numbers at once, then refreshes');
    await d.waitForSelector('#toast:not([hidden])', { timeout: DASH_LIMIT_MS + 5000 });
    slowDash = false;
    // The two deliberate time-outs show up in the console as 504s; they are expected.
    for (let i = errors.length - 1; i >= 0; i--) if (/status of 504/.test(errors[i])) errors.splice(i, 1);
    const sid = (await ctx.cookies()).find((c) => c.name === 'fbdash');
    check(sid && sid.httpOnly && sid.sameSite === 'Strict' && sid.path === '/api', 'the session cookie is HttpOnly, SameSite=Strict, for /api only');

    // The same link a second time does nothing.
    const other = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const d2 = await other.newPage();
    await d2.goto(link);
    await d2.click('text=Continue to the dashboard');
    await d2.waitForSelector('text=already used');
    check(!(await other.cookies()).some((c) => c.name === 'fbdash'), 'a used link cannot sign in again');
    await other.close();

    // Sign out ends the session on the server too.
    await d.click('text=Sign out');
    await d.waitForSelector('text=You are signed out.');
    check(await d.evaluate(() => localStorage.getItem('fb-dash-v1')) === null, 'signing out removes the numbers kept on the device');
    const again = await (await fetch(WORKER + '/api', { method: 'POST', headers: { 'content-type': 'application/json', cookie: 'fbdash=' + sid.value },
      body: JSON.stringify({ action: 'dash' }) })).json();
    check(again.ok === false && again.error === 'signin', 'after sign out the old session is refused');

    // The layout with made-up sample data, for anyone to see.
    await d.goto(WORKER + '/dashboard/?demo=1');
    await d.waitForSelector('.kpis');
    await d.waitForTimeout(300);
    await d.screenshot({ path: path.join(out, 'dash-5-sample-laptop.png'), fullPage: true });
    await ctx.close();
    const ph = await page();
    await ph.goto(WORKER + '/dashboard/?demo=1');
    await ph.waitForSelector('.kpis');
    await ph.waitForTimeout(300);
    await ph.screenshot({ path: path.join(out, 'dash-6-sample-phone.png'), fullPage: true });
  }

  // The API refuses what it should.
  const bad = await fetch(WORKER + '/api', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'setup' }) });
  check(bad.status === 400, 'the worker passes only the page and dashboard actions');
  const get = await fetch(WORKER + '/api');
  check(get.status === 405, 'the API takes POST only');
  const hdr = await fetch(WORKER + '/');
  check(/frame-ancestors 'none'/.test(hdr.headers.get('content-security-policy') || ''), 'the page sends its security headers');
  check(errors.length === 0, 'no errors in the browser console' + (errors.length ? ': ' + errors.join(' | ') : ''));
} finally {
  await browser.close();
  try { process.kill(-wr.pid, 'SIGTERM'); } catch { /* already gone */ }
  gas.close();
  if (process.exitCode) console.log(wrLog);
}
console.log('screenshots in ' + out);
process.exit(process.exitCode || 0);
