import test from 'node:test';
import assert from 'node:assert/strict';
import { createEnv, seedClientList } from './gas-mock.mjs';

const OWNER = 'abhi@example.com';

function fresh() {
  const env = createEnv({ owner: OWNER });
  seedClientList(env, 'LIST1');
  const data = env.addBook('DATA1', 'Client feedback Z1 pilot');
  data.insertSheet('Sheet1');
  env.setActive(data);
  env.run('setup');
  env.setSetting('Client list file', 'LIST1');
  env.setSetting('Form link', 'https://client-feedback.example.workers.dev/');
  return env;
}

const tokenIn = (mail) => /\?t=(L[0-9a-f]{32})/.exec(mail.htmlBody)[1];
const confirmIn = (mail) => /\?c=(K[0-9a-f]{32})/.exec(mail.htmlBody)[1];

function editCase(env, caseNo, col, value) {
  const sh = env.tab('Cases');
  const rows = sh.objects();
  const i = rows.findIndex((r) => r.Case === caseNo);
  const head = sh.data[0].map((h) => sh.cell(h));
  const c = head.indexOf(col) + 1;
  const old = rows[i][col];
  sh.set(i + 2, c, value);
  env.run('onEdit', { range: sh.getRange(i + 2, c), oldValue: old, value });
}

function goLive(env) {
  env.setSetting('Test mode', false);
  env.uiAnswers.prompt = 'Dec 2026';
  env.uiAnswers.alert = 'YES';
  env.run('menuStartRound');
}

test('setup builds the tabs, settings, dashboard and one trigger, and can run twice', () => {
  const env = fresh();
  const names = env.ctx.SpreadsheetApp.getActiveSpreadsheet().getSheets().map((s) => s.getName());
  assert.deepEqual(names, ['Dashboard', 'Cases', 'Responses', 'Round units', 'Case log', 'Settings', 'Test clients', 'Unsubscribed']);
  assert.deepEqual(env.rows('Test clients').map((r) => r['Site code']), ['TEST-01', 'TEST-02', 'TEST-03']);
  const settings = env.rows('Settings').map((r) => r.Setting);
  for (const key of ['Form link', 'Test mode', 'Round status', 'Emails per run', 'Pass mark']) assert.ok(settings.includes(key), key);
  assert.equal(env.rows('Settings').find((r) => r.Setting === 'Test mode').Value, true);
  env.run('setup');
  assert.equal(env.triggers.filter((t) => t.getHandlerFunction() === 'tick').length, 1);
  assert.equal(env.rows('Settings').length, settings.length, 'no duplicate settings');
  const dash = env.tab('Dashboard');
  assert.match(String(dash.get(6, 2)), /^=COUNTIFS\('Round units'!\$A:\$A,\$B\$4,'Round units'!\$O:\$O,\$B\$3\)$/);
  assert.match(String(dash.get(5, 4)), /FILTER\('Round units'!\$D\$2:\$D,'Round units'!\$A\$2:\$A=\$B\$4,'Round units'!\$O\$2:\$O=\$B\$3\)/);
  assert.equal(dash.get(29, 1), 'Guards and supervisors');
  assert.match(String(dash.get(29, 2)), /"\*"&A29&"\*"/);
  assert.equal(env.errors.length, 0, env.errors.join('\n'));
});

test('setup and the menu ask Google for every permission, and a refused one shows Google\'s reason', () => {
  const env = fresh();
  assert.deepEqual(env.scopeChecks, ['FULL']);
  env.run('menuPause');
  assert.deepEqual(env.scopeChecks, ['FULL', 'FULL']);

  const denied = createEnv({ owner: OWNER });
  const data = denied.addBook('DATA2', 'Client feedback Z1 pilot');
  data.insertSheet('Sheet1');
  denied.setActive(data);
  denied.setActiveError('Specified permissions are not sufficient to call SpreadsheetApp.getActiveSpreadsheet.');
  assert.throws(() => denied.run('setup'), /Google said: Specified permissions are not sufficient.*tick Select all/);
});

test('test emails work end to end and never reach a client', () => {
  const env = fresh();
  env.run('menuSendTest');
  assert.equal(env.outbox.length, 1, 'one sample email');
  assert.equal(env.outbox[0].to, OWNER);
  assert.equal(env.outbox[0].subject, 'Your feedback on our security service', 'a sample looks like a client email');
  assert.match(env.outbox[0].body, /We would value your feedback on our security service at Test Client Site\. Please tell us here\./, 'plain-text version says the same');
  assert.match(env.outbox[0].htmlBody, /&amp;r=4/);

  const t = tokenIn(env.outbox[0]);
  const loaded = env.post({ action: 'load', t });
  assert.equal(loaded.ok, true);
  assert.equal(loaded.test, false, 'no test note on the page for a sample');
  assert.equal(loaded.closed, false);
  assert.deepEqual(loaded.units.map((u) => u.name), ['Test Client Site']);

  assert.deepEqual(env.post({ action: 'submit', t, answers: [{ code: 'TEST-1', rating: 1 }], callMe: true }),
    { ok: false, error: 'phone' });

  const res = env.post({
    action: 'submit', t, callMe: true, phone: '+91 98765 43210',
    answers: [{ code: 'TEST-1', rating: 1, areas: ['guards', 'night', 'bogus', 'guards'], comment: '=1+1 guards sleeping' }],
  });
  assert.deepEqual(res, { ok: true, cases: 1 });

  const resp = env.rows('Responses');
  assert.equal(resp.length, 1);
  assert.equal(resp[0].Rating, 'Poor');
  assert.equal(resp[0].Areas, 'Guards and supervisors, Night checks');
  assert.equal(resp[0].Comment, '=1+1 guards sleeping');
  assert.equal(resp[0]['Call on'], '9876543210');
  assert.equal(env.tab('Responses').formulas.size, 0, 'client text must never become a formula');

  const cases = env.rows('Cases');
  assert.equal(cases.length, 1);
  assert.equal(cases[0].Case, 'C-0001');
  assert.equal(cases[0].Type, 'Poor rating');
  assert.equal(cases[0].Status, 'Open');
  assert.equal(cases[0].Owner, OWNER);
  assert.equal(cases[0].Test, true);
  assert.equal(cases[0]['Client phone'], '9876543210');
  const hours = (cases[0]['Due by'] - cases[0].Opened) / 3600000;
  assert.equal(hours, 48);

  const alert = env.outbox[1];
  assert.equal(alert.to, OWNER);
  assert.match(alert.subject, /^\[TEST\] \[Poor rating\] Test Client Site: client feedback needs action$/);
  assert.match(alert.htmlBody, /9876543210/);
  assert.doesNotMatch(alert.htmlBody, /'9876543210/);

  const again = env.post({ action: 'submit', t, answers: [{ code: 'TEST-1', rating: 2, comment: 'a bit better' }] });
  assert.deepEqual(again, { ok: true, cases: 1 });
  assert.equal(env.rows('Cases').length, 1, 'the open case is updated, not duplicated');
  assert.equal(env.rows('Cases')[0].Type, 'Average rating');
  assert.deepEqual(env.rows('Responses').map((r) => r.Replaced), [true, false]);
  assert.match(env.outbox[2].subject, /\[Updated\]/);
  assert.equal(env.errors.length, 0, env.errors.join('\n'));
});

test('client emails carry the logo inside the email, not as a web image', () => {
  const env = fresh();
  env.run('menuSendTest');
  assert.equal(env.outbox.length, 1);
  for (const mail of env.outbox) {
    assert.match(mail.htmlBody, /<img src="cid:stalwartlogo"/);
    assert.doesNotMatch(mail.htmlBody, /logo\.png/);
    const logo = mail.inlineImages && mail.inlineImages.stalwartlogo;
    assert.ok(logo, 'logo attached inline');
    assert.equal(logo.getContentType(), 'image/png');
    const bytes = Buffer.from(logo.getBytes());
    assert.equal(bytes.subarray(1, 4).toString(), 'PNG');
    assert.ok(bytes.length > 1000 && bytes.length < 20000);
  }
  const single = env.outbox[0];
  for (const r of [1, 2, 3, 4]) {
    assert.match(single.htmlBody, new RegExp('<img src="cid:face' + r + '"'));
    assert.match(single.htmlBody, new RegExp('[?]t=L[0-9a-f]{32}&amp;r=' + r + '"'));
    assert.equal(single.inlineImages['face' + r].getContentType(), 'image/png');
  }
  assert.match(single.htmlBody, /<p style="margin:0 0 14px">Dear Abhi,<\/p>/, 'the sample greets by the address');
  assert.equal(single.name, 'Stalwart Group', 'a short sender name that Gmail shows in full');
  assert.match(single.htmlBody, />We value your feedback<\/div><\/td>/, 'the heading stands alone');
  assert.match(single.htmlBody, /Please tap one option below to rate our security service at <b>Test Client Site<\/b>\. We read every response\./);
  assert.match(single.htmlBody, /our team will call you within 48 hours to discuss the next steps\./);
  assert.doesNotMatch(single.htmlBody + single.body, /put it right|fix it\./);
  assert.match(single.htmlBody, /^<div style="display:none[^>]*>Thank you for your continued trust in Stalwart\. It takes less than a minute to share your feedback\./);
  assert.match(single.htmlBody, /[?]t=L[0-9a-f]{32}&amp;stop=1" style="color:#6b7280">Unsubscribe<\/a>/);
  assert.match(single.body, /\nUnsubscribe: https:\/\/client-feedback\.example\.workers\.dev\/\?t=L[0-9a-f]{32}&stop=1$/);
  assert.doesNotMatch(single.htmlBody + single.body, /reply with/i);
  assert.match(single.htmlBody, /Warm regards,<br><b[^>]*>Client Care Team<\/b>/);
  assert.doesNotMatch(single.htmlBody, /Pune|Chennai/, 'no address unless one is set');
  const live = fresh();
  goLive(live);
  const multi = live.outbox.find((m) => /these sites:/.test(m.body));
  assert.match(multi.htmlBody, />We value your feedback<\/div><\/td>/);
  assert.match(multi.htmlBody, /Dear Arun,/, 'the listed name matches the address');
  assert.match(live.outbox.find((m) => /FOXCONN/.test(m.body)).htmlBody, /Dear Sir\/Madam,/,
    'the listed name (Pradeep) is not the owner of the address');
  assert.ok(!/cid:face/.test(multi.htmlBody) && !multi.inlineImages.face4, 'faces only where there is one site');
  assert.ok(multi.inlineImages.stalwartlogo, 'the logo still goes inline');
  assert.equal(live.post({ action: 'load', t: tokenIn(multi) }).test, false, 'a live client link carries no test banner');

  env.setSetting('Signed by', 'Abhishek H G, Manager - Client Services');
  env.setSetting('Office phone', '080 1234 5678');
  env.run('menuSendTest');
  const signed = env.outbox[env.outbox.length - 1];
  assert.match(signed.htmlBody, /<b[^>]*>Abhishek H G<\/b><br>Manager - Client Services<br>Stalwart People Services India Limited<br>Phone: 080 1234 5678/);
  assert.match(signed.body, /Warm regards,\nAbhishek H G\nManager - Client Services/);

  env.setSetting('Company address', 'No. 1, Sample Road, Bengaluru 560001');
  env.run('menuSendTest');
  assert.match(env.outbox[env.outbox.length - 1].htmlBody, /India Limited<br>No\. 1, Sample Road, Bengaluru 560001<\/td>/);
});

test('Unsubscribe: only the button on the page stops emails, and no reminder or later round goes to that address', () => {
  const env = fresh();
  goLive(env);
  const hiveMail = env.outbox.find((m) => m.to === 'arun_kumar@hive.example');
  const t = tokenIn(hiveMail);
  assert.match(hiveMail.htmlBody, new RegExp('[?]t=' + t + '&amp;stop=1"'));
  assert.equal(env.post({ action: 'load', t, stop: true }).stopped, false, 'opening the link changes nothing');
  assert.equal(env.rows('Unsubscribed').length, 0);

  assert.deepEqual(env.post({ action: 'stop', t: 'Lbad' }), { ok: false, error: 'link' });
  assert.deepEqual(env.post({ action: 'stop', t }), { ok: true });
  assert.deepEqual(env.post({ action: 'stop', t }), { ok: true }, 'a second tap is fine');
  const stops = env.rows('Unsubscribed');
  assert.equal(stops.length, 1, 'listed once');
  assert.equal(stops[0]['Client email'], 'arun_kumar@hive.example');
  assert.equal(stops[0].Sites, 'THE HIVE VR, THE HIVE-SILA');
  assert.equal(stops[0].How, 'Unsubscribe link');
  assert.equal(stops[0].Test, false);
  assert.equal(env.post({ action: 'load', t, stop: true }).stopped, true);
  assert.equal(env.post({ action: 'load', t }).stopped, false, 'the Unsubscribed tab is read only for the Unsubscribe page');

  // No reminder for that address, while the others still get one.
  const old = new Date(Date.now() - 5 * 86400000);
  env.rows('Round units').forEach((u, i) => env.setCell('Round units', i, 'Sent', old));
  env.outbox.length = 0;
  env.run('tick');
  const reminders = env.outbox.filter((m) => m.subject.startsWith('Reminder:')).map((m) => m.to).sort();
  assert.deepEqual(reminders, ['anandh.g@foxconn.example', 'jagadish@divyasree.example']);

  // The next round leaves that address out and says so.
  env.uiAnswers.alert = 'YES';
  env.setSetting('Round status', 'Closed');
  env.uiAnswers.prompt = 'Jan 2027';
  env.outbox.length = 0;
  env.run('menuStartRound');
  assert.match(env.alerts.join('\n'), /2 units are left out because the client unsubscribed/);
  assert.deepEqual(env.outbox.map((m) => m.to).sort(), ['anandh.g@foxconn.example', 'jagadish@divyasree.example']);
  assert.ok(!env.rows('Round units').some((u) => u.Round === 'Jan 2027' && u['Client email'] === 'arun_kumar@hive.example'));
  assert.equal(env.errors.length, 0, env.errors.join('\n'));
});

test('an address the team types on the Unsubscribed tab is skipped too, even if its emails are already queued', () => {
  const env = fresh();
  env.setSetting('Emails per run', 1);
  goLive(env);
  const queued = env.rows('Round units').filter((u) => u['Email status'] === 'Queued');
  assert.ok(queued.length >= 1);
  const who = queued[0]['Client email'];
  env.tab('Unsubscribed').appendRow([new Date(), who.toUpperCase(), '', 'Asked by phone', false]);
  env.setSetting('Emails per run', 20);
  env.run('tick');
  const mine = env.rows('Round units').filter((u) => u['Client email'] === who);
  assert.ok(mine.every((u) => u['Email status'] === 'Unsubscribed'));
  assert.ok(!env.outbox.some((m) => m.to === who));
});

test('the sample email also goes once to the people in Sample email also to, each with their own link', () => {
  const env = fresh();
  env.setSetting('Sample email also to', 'maam@example.com, ' + OWNER);
  env.run('menuSendTest');
  assert.deepEqual(env.outbox.map((m) => m.to), [OWNER, 'maam@example.com']);
  assert.notEqual(tokenIn(env.outbox[0]), tokenIn(env.outbox[1]), 'each person gets their own link');
  assert.match(env.alerts.join('\n'), /went to abhi@example\.com, maam@example\.com/);
  assert.equal(env.rows('Settings').find((r) => r.Setting === 'Sample email also to').Value, '');

  // A Poor rating from the manager opens a test case; the alert goes to the owner, and "Is it fixed?" reaches her.
  const t = tokenIn(env.outbox[1]);
  env.post({ action: 'submit', t, answers: [{ code: 'TEST-1', rating: 1 }] });
  assert.equal(env.outbox[env.outbox.length - 1].to, OWNER);
  editCase(env, 'C-0001', 'Status', 'Fixed');
  env.run('tick');
  const ask = env.outbox[env.outbox.length - 1];
  assert.equal(ask.to, 'maam@example.com');
  assert.match(ask.subject, /^Is it fixed\?/);
  assert.doesNotMatch(ask.htmlBody, /Unsubscribe/, 'no Unsubscribe on an email about their own issue');

  env.run('menuSendTest');
  assert.deepEqual(env.outbox.slice(-1).map((m) => m.to), [OWNER], 'only once to the others');
  assert.equal(env.errors.length, 0, env.errors.join('\n'));
});

test('a fixed case asks the client, reopens on no and closes on yes', () => {
  const env = fresh();
  env.run('menuSendTest');
  const t = tokenIn(env.outbox[0]);
  env.post({ action: 'submit', t, answers: [{ code: 'TEST-1', rating: 1, areas: ['training'] }] });

  editCase(env, 'C-0001', 'Status', 'Fixed');
  let c = env.rows('Cases')[0];
  assert.ok(c['Fix date'] instanceof Date);
  assert.equal(c['Asked client'], '');
  assert.ok(env.rows('Case log').some((l) => l.What === 'Status changed' && /Open -> Fixed/.test(l.Detail)));

  const before = env.outbox.length;
  env.run('tick');
  const ask = env.outbox[before];
  assert.match(ask.subject, /^Is it fixed\? Your feedback on Test Client Site$/);
  const cid = confirmIn(ask);
  assert.ok(env.rows('Cases')[0]['Asked client'] instanceof Date);
  env.run('tick');
  assert.equal(env.outbox.length, before + 1, 'asked only once');

  assert.equal(env.post({ action: 'confirmLoad', c: cid }).canAnswer, true);
  assert.deepEqual(env.post({ action: 'confirm', c: cid, answer: 'no', comment: 'still sleeping' }), { ok: true, answer: 'no' });
  c = env.rows('Cases')[0];
  assert.equal(c.Status, 'Reopened');
  assert.equal(c['Client says fixed'], 'No');
  assert.ok(c.Escalated instanceof Date);
  assert.match(env.outbox[env.outbox.length - 1].subject, /\[Not fixed\] Case C-0001/);
  assert.equal(env.post({ action: 'confirmLoad', c: cid }).canAnswer, false);

  editCase(env, 'C-0001', 'Status', 'Fixed');
  env.run('tick');
  assert.match(env.outbox[env.outbox.length - 1].subject, /Is it fixed\?/);
  assert.deepEqual(env.post({ action: 'confirm', c: cid, answer: 'yes' }), { ok: true, answer: 'yes' });
  c = env.rows('Cases')[0];
  assert.equal(c.Status, 'Closed');
  assert.ok(c.Closed instanceof Date);
  assert.equal(env.post({ action: 'confirm', c: cid, answer: 'no' }).already, true);
  assert.equal(env.errors.length, 0, env.errors.join('\n'));
});

test('a test round goes only to the dummy addresses in the Test clients tab', () => {
  const env = fresh();
  env.run('menuStartRound');
  assert.match(env.alerts.join('\n'), /Add dummy email addresses in the Test clients tab first/);
  assert.equal(env.rows('Round units').length, 0);
  assert.equal(env.outbox.length, 0);

  env.setCell('Test clients', 0, 'Client email', 'Dummy1@Example.org');
  env.setCell('Test clients', 1, 'Client email', 'dummy2@example.org');
  env.setCell('Test clients', 2, 'Client email', 'dummy2@example.org');
  env.uiAnswers.prompt = 'Test run 1';
  env.run('menuStartRound');
  const units = env.rows('Round units');
  assert.deepEqual(units.map((u) => u['Site code']), ['TEST-01', 'TEST-02', 'TEST-03']);
  assert.ok(units.every((u) => u.Test === true && u['Email status'] === 'Sent'));
  assert.deepEqual(env.outbox.map((m) => m.to).sort(), ['dummy1@example.org', 'dummy2@example.org']);
  assert.ok(env.outbox.every((m) => m.subject.startsWith('[TEST] ')));
  assert.equal(env.outbox.find((m) => m.to === 'dummy2@example.org').subject, '[TEST] Your feedback on our security service');

  const t = tokenIn(env.outbox.find((m) => m.to === 'dummy1@example.org'));
  assert.equal(env.post({ action: 'load', t }).test, true);
  assert.deepEqual(env.post({ action: 'submit', t, answers: [{ code: 'TEST-01', rating: 1, areas: ['night'] }] }), { ok: true, cases: 1 });
  const alert = env.outbox[env.outbox.length - 1];
  assert.equal(alert.to, OWNER);
  assert.match(alert.subject, /^\[TEST\] \[Poor rating\] Demo site A: client feedback needs action$/);

  editCase(env, 'C-0001', 'Status', 'Fixed');
  env.run('tick');
  const ask = env.outbox[env.outbox.length - 1];
  assert.equal(ask.to, 'dummy1@example.org');
  assert.match(ask.subject, /^\[TEST\] Is it fixed\?/);

  const old = new Date(Date.now() - 5 * 86400000);
  env.rows('Round units').forEach((u, i) => env.setCell('Round units', i, 'Sent', old));
  env.run('tick');
  const reminder = env.outbox[env.outbox.length - 1];
  assert.equal(reminder.to, 'dummy2@example.org');
  assert.equal(reminder.subject, '[TEST] Reminder: Your feedback on our security service');

  assert.ok(env.outbox.every((m) => !/\.example$/.test(m.to)), 'no real client address is ever used');
  assert.equal(env.errors.length, 0, env.errors.join('\n'));
});

test('test rows are never sent once Test mode is off, and live rows never while it is on', () => {
  const env = fresh();
  env.setCell('Test clients', 0, 'Client email', 'dummy1@example.org');
  env.setSetting('Emails per run', 0);
  env.uiAnswers.prompt = 'Test run 1';
  env.run('menuStartRound');
  assert.equal(env.outbox.length, 0);
  env.setSetting('Emails per run', 20);
  env.setSetting('Test mode', false);
  env.run('tick');
  assert.equal(env.outbox.length, 0, 'queued test rows wait while live');
  env.setSetting('Test mode', true);
  env.run('tick');
  assert.deepEqual(env.outbox.map((m) => m.to), ['dummy1@example.org']);
});

test('a live round starts cleanly and sends one email per client address', () => {
  const env = fresh();
  goLive(env);
  const units = env.rows('Round units');
  assert.deepEqual(units.map((u) => u['Site code']), ['Z1-001', 'Z1-002', 'Z1-003', 'Z1-005']);
  assert.equal(new Set(units.map((u) => u['Link id'])).size, 3, 'one link per client email');
  assert.equal(units[0]['Link id'], units[1]['Link id']);
  assert.equal(units[2]['Client name'], '=HYPERLINK("http://bad.example","x")');
  assert.equal(env.tab('Round units').formulas.size, 0);
  assert.equal(units[0].Phone, '8675577678');
  assert.ok(units.every((u) => u['Email status'] === 'Sent' && u.Sent instanceof Date && u.Test === false));
  const s = Object.fromEntries(env.rows('Settings').map((r) => [r.Setting, r.Value]));
  assert.equal(s['Round name'], 'Dec 2026');
  assert.equal(s['Round status'], 'Sending');

  assert.deepEqual(env.outbox.map((m) => m.to).sort(),
    ['anandh.g@foxconn.example', 'arun_kumar@hive.example', 'jagadish@divyasree.example']);
  const hive = env.outbox.find((m) => m.to === 'arun_kumar@hive.example');
  assert.equal(hive.subject, 'Your feedback on our security service');
  assert.match(hive.htmlBody, /THE HIVE VR[\s\S]*THE HIVE-SILA/);
  const fox = env.outbox.find((m) => m.to === 'anandh.g@foxconn.example');
  assert.equal(fox.subject, 'Your feedback on our security service');
  assert.match(fox.body, /https:\/\/client-feedback\.example\.workers\.dev\/\?t=L[0-9a-f]{32}/);

  env.uiAnswers.prompt = 'Jan 2027';
  env.run('menuStartRound');
  assert.match(env.alerts.join('\n'), /already running/);
  assert.equal(env.errors.length, 0, env.errors.join('\n'));
});

test('sending respects the per-run limit and continues on the next run', () => {
  const env = fresh();
  env.setSetting('Emails per run', 2);
  goLive(env);
  assert.equal(env.outbox.length, 2);
  assert.equal(env.rows('Round units').filter((u) => u['Email status'] === 'Queued').length, 1);
  env.run('tick');
  assert.equal(env.outbox.length, 3);
  assert.ok(env.rows('Round units').every((u) => u['Email status'] === 'Sent'));
  env.run('tick');
  assert.equal(env.outbox.length, 3);
});

test('one reminder goes only for units still unanswered', () => {
  const env = fresh();
  goLive(env);
  const hiveMail = env.outbox.find((m) => m.to === 'arun_kumar@hive.example');
  const t = tokenIn(hiveMail);
  assert.deepEqual(env.post({ action: 'submit', t, answers: [{ code: 'Z1-001', rating: 3 }] }), { ok: true, cases: 0 });

  const old = new Date(Date.now() - 5 * 86400000);
  env.rows('Round units').forEach((u, i) => env.setCell('Round units', i, 'Sent', old));
  env.outbox.length = 0;
  env.run('tick');
  const reminders = env.outbox.filter((m) => m.subject.startsWith('Reminder:'));
  assert.equal(reminders.length, 3);
  const hive = reminders.find((m) => m.to === 'arun_kumar@hive.example');
  assert.equal(hive.subject, 'Reminder: Your feedback on our security service');
  env.run('tick');
  assert.equal(env.outbox.filter((m) => m.subject.startsWith('Reminder:')).length, 3, 'only one reminder');

  const answered = env.rows('Round units').find((u) => u['Site code'] === 'Z1-001');
  assert.equal(answered.Rating, 'Good');
});

test('links are checked, and a closed round stops new answers', () => {
  const env = fresh();
  goLive(env);
  const t = tokenIn(env.outbox.find((m) => m.to === 'anandh.g@foxconn.example'));
  assert.deepEqual(env.post({ action: 'load', t: 'Lnot-a-token' }), { ok: false, error: 'link' });
  assert.deepEqual(env.post({ action: 'load', t: 'L' + '0'.repeat(32) }), { ok: false, error: 'link' });
  assert.deepEqual(env.post({ action: 'submit', t, answers: [{ code: 'Z1-001', rating: 1 }] }), { ok: false, error: 'empty' });
  assert.deepEqual(env.post({ action: 'submit', t, answers: [{ code: 'Z1-005', rating: 7 }] }), { ok: false, error: 'empty' });
  assert.deepEqual(env.post({ action: 'nope' }), { ok: false, error: 'bad' });
  assert.equal(env.post({ action: 'load', t }).units[0].name, 'FOXCONN');

  env.setSetting('Round status', 'Closed');
  assert.equal(env.post({ action: 'load', t }).closed, true);
  assert.deepEqual(env.post({ action: 'submit', t, answers: [{ code: 'Z1-005', rating: 4 }] }), { ok: false, error: 'closed' });
});

test('overdue cases escalate once, and urgent reports alert at once', () => {
  const env = fresh();
  goLive(env);
  const t = tokenIn(env.outbox.find((m) => m.to === 'jagadish@divyasree.example'));
  env.post({ action: 'submit', t, answers: [{ code: 'Z1-003', rating: 1, areas: ['incidents'] }] });
  assert.equal(env.rows('Cases')[0].Test, false);
  assert.match(env.outbox[env.outbox.length - 1].subject, /^\[Poor rating\] DIVYASREE 77 SKY/);

  env.setCell('Cases', 0, 'Due by', new Date(Date.now() - 3600000));
  const before = env.outbox.length;
  env.run('tick');
  assert.equal(env.outbox.length, before + 1);
  assert.match(env.outbox[before].subject, /^\[Overdue\] Case C-0001, DIVYASREE 77 SKY: past its deadline$/);
  assert.equal(env.outbox[before].to, OWNER);
  env.run('tick');
  assert.equal(env.outbox.length, before + 1, 'escalated once');

  const u = env.post({ action: 'urgent', t, code: 'Z1-003', text: 'Intruder at gate 2', phone: '' });
  assert.equal(u.ok, true);
  const urgent = env.rows('Cases').find((c) => c.Type === 'Urgent');
  assert.equal((urgent['Due by'] - urgent.Opened) / 3600000, 4);
  assert.match(urgent['What the client said'], /Intruder at gate 2/);
  assert.match(env.outbox[env.outbox.length - 1].subject, /^\[URGENT\] DIVYASREE 77 SKY: client reported an urgent issue$/);
  for (let i = 0; i < 4; i++) env.post({ action: 'urgent', t, text: 'x' });
  assert.deepEqual(env.post({ action: 'urgent', t, text: 'x' }), { ok: false, error: 'busy' });
});

test('test mode blocks client emails even for real cases', () => {
  const env = fresh();
  goLive(env);
  const t = tokenIn(env.outbox.find((m) => m.to === 'anandh.g@foxconn.example'));
  env.post({ action: 'submit', t, answers: [{ code: 'Z1-005', rating: 2 }] });
  env.setSetting('Test mode', true);
  editCase(env, 'C-0001', 'Status', 'Fixed');
  const before = env.outbox.length;
  env.run('tick');
  assert.equal(env.outbox.length, before, 'no fix check to the client while in test mode');
  assert.equal(env.rows('Cases')[0]['Asked client'], '');
  env.setSetting('Test mode', false);
  env.run('tick');
  assert.equal(env.outbox[env.outbox.length - 1].to, 'anandh.g@foxconn.example');
});

test('the nightly clean-up deletes only old rows', () => {
  const env = fresh();
  goLive(env);
  const t = tokenIn(env.outbox.find((m) => m.to === 'anandh.g@foxconn.example'));
  env.post({ action: 'submit', t, answers: [{ code: 'Z1-005', rating: 1 }] });
  env.post({ action: 'submit', t, answers: [{ code: 'Z1-005', rating: 4 }] });
  const ancient = new Date(Date.now() - 100 * 86400000);
  env.setCell('Responses', 0, 'Time', ancient);
  env.setCell('Case log', 0, 'Time', ancient);
  editCase(env, 'C-0001', 'Status', 'Closed');
  env.setCell('Cases', 0, 'Last update', ancient);
  const logBefore = env.rows('Case log').length;
  env.run('purge_', env.run('settings_'));
  assert.equal(env.rows('Responses').length, 1);
  assert.equal(env.rows('Cases').length, 0);
  assert.equal(env.rows('Case log').length, logBefore - 1);
  assert.equal(env.rows('Round units').length, 4, 'current round kept');
  env.rows('Round units').forEach((u, i) => env.setCell('Round units', i, 'Added', ancient));
  env.run('purge_', env.run('settings_'));
  assert.equal(env.rows('Round units').length, 4, 'a running round is kept');
  env.setSetting('Round status', 'Closed');
  env.run('purge_', env.run('settings_'));
  assert.equal(env.rows('Round units').length, 0, 'a closed round goes after the same number of days');
});

test('the greeting uses a name only when it matches the email address', () => {
  const env = fresh();
  const g = (name, email) => env.run('greetingName_', [{ 'Client name': name, 'Client email': email }]);
  assert.equal(g('Gururaj Shetty', 'gururaj.shetty@mobileum.example'), 'Gururaj');
  assert.equal(g('SHASHI KUMAR', 'shashi.kumar@indiqube.example'), 'Shashi');
  assert.equal(g('Mr. Venkat Thiru', 'venkatmani1369@gmail.example'), 'Venkat');
  assert.equal(g('Md Anif, Jagadish, Arun mani', 'jagadish.rudrappa@divyasree.example'), 'Jagadish');
  assert.equal(g('Rahul Kothari(deputy manager admin)', 'rahulk@nesl.example'), 'Rahul');
  assert.equal(g('Madhu(Security Head)', 'madhu.kumar@bhive.example'), 'Madhu');
  assert.equal(g('Pradeep', 'anandh.g@foxconn.example'), '', 'someone else owns the address');
  assert.equal(g('Rakesh(CSO), Ashok', 'cso@psaowa.example'), '', 'a role mailbox');
  assert.equal(g('Assistant manager, imrul Hossain, Ranjan()', 'treasurer@dnra.example'), '');
  assert.equal(g('Anu', 'manu.v@cbre.example'), '', 'short names are too risky');
  assert.equal(g('', 'securityhelpdesk@bagmane.example'), '');
  assert.equal(g('=HYPERLINK("http://bad.example","x")', 'jagadish@divyasree.example'), '');
  assert.equal(env.run('sampleName_', 'abhishek.hg@stalwartgroup.example'), 'Abhishek');
  assert.equal(env.run('sampleName_', 'hr@stalwartgroup.example'), 'Test client');
  assert.equal(env.run('sampleName_', 'abhishekhg19@gmail.example'), 'Test client', 'a handle with digits is not a name');
  assert.equal(env.run('sampleName_', 'priya_k@stalwartgroup.example'), 'Priya');
});

test('a mail problem after saving does not tell the client the answer failed', () => {
  const env = fresh();
  env.run('menuSendTest');
  const t = tokenIn(env.outbox[0]);
  const send = env.ctx.MailApp.sendEmail;
  env.ctx.MailApp.sendEmail = () => { throw new Error('Service invoked too many times for one day: email.'); };
  assert.deepEqual(env.post({ action: 'submit', t, answers: [{ code: 'TEST-1', rating: 1 }] }), { ok: true, cases: 1 },
    'otherwise the page would send the answer again');
  assert.equal(env.rows('Cases').length, 1);
  assert.equal(env.rows('Case log').length, 1, 'the case log line is added without reading the log');
  env.ctx.MailApp.sendEmail = send;
});

test('pasting over several case cells is logged without errors', () => {
  const env = fresh();
  env.run('menuSendTest');
  const t = tokenIn(env.outbox[0]);
  env.post({ action: 'submit', t, answers: [{ code: 'TEST-1', rating: 1 }] });
  const sh = env.tab('Cases');
  const head = sh.data[0].map((h) => sh.cell(h));
  const c = head.indexOf('Cause') + 1;
  sh.set(2, c, 'Guard on leave');
  sh.set(2, c + 1, 'Replaced the guard');
  env.run('onEdit', { range: sh.getRange(2, c, 1, 2) });
  const log = env.rows('Case log').map((l) => l.What);
  assert.ok(log.includes('Cause changed') && log.includes('Action taken changed'));
  assert.equal(env.errors.length, 0, env.errors.join('\n'));
});

function dashboard(env) {
  const out = env.run('doGet', { parameter: {} });
  const html = out.getContent();
  const m = /<script id="data" type="application\/json">([\s\S]*?)<\/script>/.exec(html);
  return { out, html, data: m ? JSON.parse(m[1]) : null };
}

test('the dashboard page opens only for the owner and the listed users', () => {
  const env = fresh();
  env.setViewer('');
  assert.equal(env.run('doGet', { parameter: {} }).getContent(), 'This page is private.');
  env.setViewer('fo.someone@example.com');
  assert.match(env.run('doGet', { parameter: {} }).getContent(), /private\. Ask the owner to add fo\.someone@example\.com/);
  env.setSetting('Dashboard users', 'Mam@Example.com, not-an-email');
  env.setViewer('mam@example.com');
  const page = dashboard(env);
  assert.equal(page.out.title, 'Client feedback dashboard');
  assert.equal(page.out.meta.viewport, 'width=device-width, initial-scale=1');
  assert.equal(page.data.viewer, 'mam@example.com');
  env.setViewer(OWNER);
  assert.ok(dashboard(env).data);
  assert.equal(env.post({ action: 'load' }).error, 'link', 'the API still answers through doPost');
});

test('dashboard data follows test mode, keeps round names as text and leaves out contact details', () => {
  const env = fresh();
  env.setCell('Test clients', 0, 'Client email', 'dummy1@example.org');
  env.setCell('Test clients', 1, 'Client email', 'dummy2@example.org');
  env.uiAnswers.prompt = 'Test run 1';
  env.run('menuStartRound');
  const t = tokenIn(env.outbox.find((m) => m.to === 'dummy1@example.org'));
  env.post({ action: 'submit', t, callMe: true, phone: '9876543210', answers: [{ code: 'TEST-01', rating: 1, areas: ['night'], comment: '</script><img src=x onerror=alert(1)> guards asleep' }] });
  editCase(env, 'C-0001', 'Status', 'In progress');

  let page = dashboard(env);
  assert.doesNotMatch(page.html, /<\/script><img/);
  let d = page.data;
  assert.equal(d.test, true);
  assert.equal(d.current, 'Test run 1');
  assert.deepEqual(d.rounds.map((r) => [r.name, r.status, r.current]), [['Test run 1', 'Sending', true]]);
  assert.deepEqual(d.sites.map((s) => [s.code, s.email, Boolean(s.ans), s.rating]),
    [['TEST-01', 'Sent', true, 'Poor'], ['TEST-02', 'Sent', false, '']], 'a site with no address is left out');
  assert.deepEqual(d.list, { total: 3, noEmail: 1, missing: [{ code: 'TEST-03', unit: 'Demo site C', fo: 'Test FO' }], error: '' });
  assert.equal(d.answers[0].comment, '</script><img src=x onerror=alert(1)> guards asleep');
  assert.deepEqual(d.answers[0].areas, ['Night checks']);
  assert.equal(d.cases[0].status, 'In progress');
  assert.ok(d.cases[0].acted >= d.cases[0].opened, 'first action comes from the case log');
  assert.doesNotMatch(JSON.stringify(d), /dummy1@example\.org|9876543210/);
  assert.match(d.cases[0].said, /Asked for a call on \u2022{4}3210\./);

  env.setSetting('Test mode', false);
  env.uiAnswers.prompt = 'Test run 2';
  env.run('menuCloseRound');
  goLive(env);
  d = dashboard(env).data;
  assert.equal(d.test, false);
  assert.equal(d.current, 'Dec 2026', 'Sheets must not turn the round name into a date');
  assert.equal(env.rows('Round units').find((u) => u.Test === false).Round, 'Dec 2026');
  assert.deepEqual(d.sites.map((s) => s.code), ['Z1-001', 'Z1-002', 'Z1-003', 'Z1-005']);
  assert.equal(d.cases.length, 0, 'test cases are hidden once live');
  assert.equal(d.list.total, 5);
  assert.equal(d.list.noEmail, 1);
  assert.doesNotMatch(JSON.stringify(d), /@hive\.example|8675577678/);
  assert.equal(env.errors.length, 0, env.errors.join('\n'));
});

test('the email subject comes from Settings, and {site} names the site', () => {
  const env = fresh();
  env.setSetting('Email subject', 'Please rate our security service at {site}');
  env.run('menuSendTest');
  assert.equal(env.outbox[0].subject, 'Please rate our security service at Test Client Site');
  env.outbox.length = 0;
  env.setSetting('Email subject', '');
  env.run('menuSendTest');
  assert.equal(env.outbox[0].subject, 'Your feedback on our security service', 'blank means the default');
  env.setSetting('Email subject', 'Your feedback on our security service at {site}');
  env.outbox.length = 0;
  env.run('menuSendTest');
  assert.equal(env.outbox[0].subject, 'Your feedback on our security service at Test Client Site');
  env.setSetting('Sample site name', 'ABC Tech Park');
  env.outbox.length = 0;
  env.run('menuSendTest');
  assert.equal(env.outbox[0].subject, 'Your feedback on our security service at ABC Tech Park', 'the sample site name comes from Settings');
  assert.match(env.outbox[0].htmlBody, /rate our security service at <b>ABC Tech Park<\/b>\./);
});

const signInLink = (mail) => /\/dashboard\/\?k=([0-9a-f]{64})/.exec(mail.htmlBody)[1];

test('the dashboard on our own address signs people in by an email link that works once', () => {
  const env = fresh();
  env.setSetting('Dashboard users', 'maam@example.com');

  // Someone not on the list gets the same answer and no email.
  assert.deepEqual(env.post({ action: 'dashLink', email: 'stranger@example.com' }), { ok: true });
  assert.equal(env.outbox.length, 0);
  assert.deepEqual(env.post({ action: 'dashLink', email: 'not an email' }), { ok: false, error: 'email' });

  // A listed user, even in Test mode, gets one sign-in email.
  assert.deepEqual(env.post({ action: 'dashLink', email: ' MAAM@example.com ' }), { ok: true });
  assert.equal(env.outbox.length, 1);
  const mail = env.outbox[0];
  assert.equal(mail.to, 'maam@example.com');
  assert.equal(mail.subject, 'Sign in to the client feedback dashboard');
  assert.match(mail.htmlBody, /https:\/\/client-feedback\.example\.workers\.dev\/dashboard\/\?k=[0-9a-f]{64}/);
  assert.match(mail.htmlBody, /someone asked to sign in to the client feedback dashboard/);
  assert.doesNotMatch(mail.htmlBody, /Unsubscribe/);
  const k = signInLink(mail);
  assert.ok(![...env.props.keys()].some((key) => key.includes(k)), 'only a hash of the link is kept');

  // Opening the link signs in once.
  const first = env.post({ action: 'dashSignIn', k });
  assert.equal(first.ok, true);
  assert.equal(first.email, 'maam@example.com');
  assert.match(first.session, /^[0-9a-f]{64}$/);
  assert.deepEqual(env.post({ action: 'dashSignIn', k }), { ok: false, error: 'link' }, 'a link works once');
  assert.deepEqual(env.post({ action: 'dashSignIn', k: 'x' }), { ok: false, error: 'link' });

  // The session gets the dashboard data.
  const got = env.post({ action: 'dash', session: first.session });
  assert.equal(got.ok, true);
  assert.equal(got.data.viewer, 'maam@example.com');
  assert.equal(got.data.test, true);
  assert.ok(Array.isArray(got.data.sites));
  assert.deepEqual(env.post({ action: 'dash' }), { ok: false, error: 'signin' });
  assert.deepEqual(env.post({ action: 'dash', session: 'f'.repeat(64) }), { ok: false, error: 'signin' });

  // Taking someone off Settings > Dashboard users locks them out at once.
  env.setSetting('Dashboard users', '');
  assert.deepEqual(env.post({ action: 'dash', session: first.session }), { ok: false, error: 'signin' });
  env.setSetting('Dashboard users', 'maam@example.com');
  assert.equal(env.post({ action: 'dash', session: first.session }).ok, true);

  // Signing out ends the session.
  assert.deepEqual(env.post({ action: 'dashSignOut', session: first.session }), { ok: true });
  assert.deepEqual(env.post({ action: 'dash', session: first.session }), { ok: false, error: 'signin' });
  assert.equal(env.errors.length, 0, env.errors.join('\n'));
});

test('dashboard sign-in links run out, and asking too often sends nothing more', () => {
  const env = fresh();
  env.post({ action: 'dashLink', email: OWNER });
  const k = signInLink(env.outbox[0]);
  const key = [...env.props.keys()].find((x) => x.startsWith('DL_'));
  const rec = JSON.parse(env.props.get(key));
  env.props.set(key, JSON.stringify({ ...rec, x: Date.now() - 1000 }));
  assert.deepEqual(env.post({ action: 'dashSignIn', k }), { ok: false, error: 'link' }, 'an old link does not work');

  for (let i = 0; i < 6; i++) env.post({ action: 'dashLink', email: OWNER });
  assert.equal(env.outbox.length, 5, 'five links an hour per address');

  // Expired sessions are cleared when someone signs in.
  env.props.set('DS_' + 'a'.repeat(64), JSON.stringify({ e: OWNER, x: Date.now() - 1 }));
  const k2 = signInLink(env.outbox[1]);
  assert.equal(env.post({ action: 'dashSignIn', k: k2 }).ok, true);
  assert.ok(!env.props.has('DS_' + 'a'.repeat(64)));
});
