/**
 * Stalwart client feedback system: Bengaluru Z1 pilot.
 *
 * What runs by itself:
 * - emails each client a one-minute feedback link, then one reminder;
 * - records every answer in this spreadsheet and keeps the Dashboard tab up to date;
 * - opens a case with a deadline for every Average or Poor rating, call request
 *   or urgent report, and alerts the case owners at once;
 * - escalates a case that misses its deadline;
 * - asks the client to confirm once a case is marked Fixed, and reopens it if they say no;
 * - deletes data older than the retention period every night.
 *
 * People only fix complaints (Cases tab) and keep client emails up to date
 * (the separate client list file).
 *
 * Setup: paste this file and Dashboard.html into Extensions > Apps Script of the
 * "Client feedback Z1 pilot" spreadsheet, run setup() once, then make two web app
 * deployments, both "Execute as: Me":
 *   - "Client page", Who has access: Anyone. Only the Cloudflare page calls it (doPost).
 *   - "Dashboard", Who has access: Anyone within the company. It shows the dashboard (doGet)
 *     to you and the people in Settings > Dashboard users.
 * The steps are in README.md of the client-feedback repository.
 */

const TZ = 'Asia/Kolkata';
const DAY = 86400000;
const HOUR = 3600000;

const TAB = {
  dashboard: 'Dashboard',
  cases: 'Cases',
  responses: 'Responses',
  units: 'Round units',
  log: 'Case log',
  settings: 'Settings',
  testClients: 'Test clients',
};

const COLS = {
  units: ['Round', 'Site code', 'Unit', 'FO / manager', 'Client name', 'Client email', 'Phone',
    'Link id', 'Added', 'Email status', 'Sent', 'Reminded', 'Answered', 'Rating', 'Test'],
  responses: ['Time', 'Round', 'Site code', 'Unit', 'FO / manager', 'Rating', 'Score', 'Areas',
    'Comment', 'Call me', 'Call on', 'Link id', 'Test', 'Replaced'],
  cases: ['Case', 'Opened', 'Round', 'Site code', 'Unit', 'FO / manager', 'Type', 'Rating',
    'What the client said', 'Client name', 'Client email', 'Client phone', 'Owner', 'Status',
    'Due by', 'Cause', 'Action taken', 'Fix date', 'Asked client', 'Client says fixed',
    'Escalated', 'Last update', 'Closed', 'Confirm id', 'Test'],
  log: ['Time', 'Case', 'Who', 'What', 'Detail'],
  settings: ['Setting', 'Value', 'What it does'],
  testClients: ['Site code', 'Unit', 'FO / manager', 'Client name', 'Client email', 'Phone'],
};

const TAB_COLS = {};
TAB_COLS[TAB.units] = COLS.units;
TAB_COLS[TAB.responses] = COLS.responses;
TAB_COLS[TAB.cases] = COLS.cases;
TAB_COLS[TAB.log] = COLS.log;
TAB_COLS[TAB.settings] = COLS.settings;
TAB_COLS[TAB.testClients] = COLS.testClients;

const SAMPLE_ROUND = 'TEST';
const LOGO_CID = 'stalwartlogo';

const RATINGS = { 4: 'Excellent', 3: 'Good', 2: 'Average', 1: 'Poor' };

const AREAS = {
  guards: 'Guards and supervisors',
  vacancies: 'Vacancies and overtime',
  incidents: 'Incident handling',
  operations: 'Operations team',
  training: 'Training',
  night: 'Night checks',
  documentation: 'Documentation and reports',
  other: 'Something else',
};

const STATUS = {
  open: 'Open',
  progress: 'In progress',
  fixed: 'Fixed',
  closed: 'Closed',
  reopened: 'Reopened',
};
const ACTIVE_STATUSES = [STATUS.open, STATUS.progress, STATUS.reopened];

const ROUND = { none: 'Not started', sending: 'Sending', paused: 'Paused', closed: 'Closed' };

const CLIENT_LIST_TAB = 'Pilot list';

const SETTINGS = [
  ['Form link', '', 'Address of the feedback page on Cloudflare, for example https://client-feedback.yourname.workers.dev. Every email links here.'],
  ['Client list file', '1dqs2cWfjPGRXt_ARdW-V_LyhHfJ1qNu1S3pWOXpT5t4', 'The Google Sheet with the Pilot list tab (file id or link). Units are read from it when a round starts.'],
  ['Sender name', 'Stalwart Client Feedback', 'Name clients see on the email. The address is your own.'],
  ['Reply-to email', '', 'Where client replies go. Blank means your own address.'],
  ['Case owner emails', '', 'Who gets new case alerts, comma separated. Blank means you. The first one is the default case owner.'],
  ['Escalation emails', '', 'Who hears when a case misses its deadline or a client says it is not fixed. Blank means the case owners.'],
  ['Dashboard users', '', 'Who may open the dashboard page besides you: emails, comma separated, for example your manager. They sign in with their company Google account.'],
  ['Dashboard link', '', 'Address of the dashboard page (the second web app deployment, see the README). Case alert emails link to it.'],
  ['Office phone', '', 'Shown to clients on the page and in emails.'],
  ['Urgent phone', '', 'Shown on the urgent issue page and in emails.'],
  ['Test mode', true, 'While ticked, nothing is emailed to real clients: a round goes only to the dummy addresses in the Test clients tab. Untick it to go live.'],
  ['Test email', '', 'Where sample emails and test alerts go. Blank means you.'],
  ['Round name', '', 'Set by the menu when a round starts.'],
  ['Round status', ROUND.none, 'Not started, Sending, Paused or Closed. Set by the menu.'],
  ['Round started', '', 'Set by the menu when a round starts.'],
  ['Emails per run', 20, 'How many emails go out every 10 minutes while a round is sending.'],
  ['Reminder after days', 4, 'Days before one reminder goes to clients who have not answered.'],
  ['Close round after days', 14, 'The round closes by itself after this many days.'],
  ['Hours to act on a case', 48, 'Deadline for each new case from a rating or a call request.'],
  ['Hours to act on an urgent case', 4, 'Deadline for each urgent report.'],
  ['Pass mark', 0.25, 'Share of units that must answer for the pilot to pass. 0.25 means one in four.'],
  ['Keep data for days', 90, 'Answers, closed cases and log rows older than this are deleted every night.'],
];

const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}$/i;

let BOOK_ = null;
let SETTINGS_CACHE_ = null;

// ---------------------------------------------------------------------------
// Menu and setup
// ---------------------------------------------------------------------------

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Client feedback')
    .addItem('Send me a sample email', 'menuSendTest')
    .addSeparator()
    .addItem('Start a new round', 'menuStartRound')
    .addItem('Pause sending', 'menuPause')
    .addItem('Resume sending', 'menuResume')
    .addItem('Close this round', 'menuCloseRound')
    .addSeparator()
    .addItem('Set up or repair', 'setup')
    .addToUi();
}

/**
 * Google's permission screen lets people untick items. If any permission is missing, this stops the run
 * and Google shows the permission screen again, so the person can tick Select all.
 */
function needAllScopes_() {
  if (typeof ScriptApp.requireAllScopes === 'function') ScriptApp.requireAllScopes(ScriptApp.AuthMode.FULL);
}

/** Creates any missing tabs, settings, formulas and the 10-minute trigger. Safe to run again. */
function setup() {
  needAllScopes_();
  const ss = book_();
  PropertiesService.getScriptProperties().setProperty('BOOK_ID', ss.getId());
  ss.setSpreadsheetTimeZone(TZ);
  ensureTab_(TAB.dashboard, null, 0);
  ensureTab_(TAB.cases, COLS.cases, 1);
  ensureTab_(TAB.responses, COLS.responses, 2);
  ensureTab_(TAB.units, COLS.units, 3);
  ensureTab_(TAB.log, COLS.log, 4);
  ensureTab_(TAB.settings, COLS.settings, 5);
  ensureTab_(TAB.testClients, COLS.testClients, 6);
  ensureSettings_();
  ensureTestClients_();
  try {
    formatTabs_();
  } catch (err) {
    console.warn('Formatting skipped: ' + err);
  }
  writeDashboard_();
  installTriggers_();
  notify_('Setup is done. Next, deploy this script as a web app (see the README), ' +
    'then put the page address in Settings > Form link and use Client feedback > Send me a sample email.');
}

function ensureTab_(name, cols, index) {
  const ss = book_();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    const blank = ss.getSheets().filter(function (x) {
      return x.getName() === 'Sheet1' && x.getLastRow() === 0;
    })[0];
    if (blank && !ss.getSheetByName(TAB.dashboard) && name === TAB.dashboard) {
      blank.setName(name);
      sh = blank;
    } else {
      sh = ss.insertSheet(name, Math.min(index, ss.getSheets().length));
    }
  }
  if (cols) {
    const first = sh.getLastRow() > 0 ? sh.getRange(1, 1, 1, cols.length).getValues()[0] : [];
    const empty = first.every(function (v) { return v === '' || v === null; });
    if (empty) sh.getRange(1, 1, 1, cols.length).setValues([cols]);
  }
  return sh;
}

function ensureSettings_() {
  const sh = book_().getSheetByName(TAB.settings);
  const last = sh.getLastRow();
  const have = last > 1 ? sh.getRange(2, 1, last - 1, 1).getValues().map(function (r) { return String(r[0]).trim(); }) : [];
  const add = SETTINGS.filter(function (s) { return have.indexOf(s[0]) < 0; });
  if (add.length) sh.getRange(sh.getLastRow() + 1, 1, add.length, 3).setValues(add);
  SETTINGS_CACHE_ = null;
}

function ensureTestClients_() {
  const sh = book_().getSheetByName(TAB.testClients);
  if (sh.getLastRow() > 1) return;
  sh.getRange(2, 1, 3, COLS.testClients.length).setValues([
    ['TEST-01', 'Demo site A', 'Test FO', 'Demo client 1', '', ''],
    ['TEST-02', 'Demo site B', 'Test FO', 'Demo client 2', '', ''],
    ['TEST-03', 'Demo site C', 'Test FO', 'Demo client 2', '', ''],
  ]);
  try {
    sh.getRange(1, COLS.testClients.indexOf('Client email') + 1).setNote(
      'Put dummy addresses here. While Test mode is on, a round goes only to these. ' +
      'Give two units the same address to see how a client with several sites gets one email.');
  } catch (err) {
    console.warn('Note skipped: ' + err);
  }
}

function installTriggers_() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'tick') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('tick').timeBased().everyMinutes(10).create();
}

function formatTabs_() {
  const ss = book_();
  [TAB.cases, TAB.responses, TAB.units, TAB.log, TAB.settings, TAB.testClients].forEach(function (name) {
    const sh = ss.getSheetByName(name);
    const cols = TAB_COLS[name];
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, cols.length).setFontWeight('bold').setBackground('#e8eaed');
  });

  const dt = 'dd mmm yyyy, hh:mm';
  setColFormat_(TAB.units, ['Added', 'Sent', 'Reminded', 'Answered'], dt);
  setColFormat_(TAB.responses, ['Time'], dt);
  setColFormat_(TAB.cases, ['Opened', 'Due by', 'Asked client', 'Escalated', 'Last update', 'Closed'], dt);
  setColFormat_(TAB.cases, ['Fix date'], 'dd mmm yyyy');
  setColFormat_(TAB.log, ['Time'], dt);

  const cases = ss.getSheetByName(TAB.cases);
  const statusCol = COLS.cases.indexOf('Status') + 1;
  cases.getRange(2, statusCol, cases.getMaxRows() - 1, 1).setDataValidation(
    SpreadsheetApp.newDataValidation()
      .requireValueInList([STATUS.open, STATUS.progress, STATUS.fixed, STATUS.closed, STATUS.reopened], true)
      .setAllowInvalid(false)
      .build());
  const fixCol = COLS.cases.indexOf('Fix date') + 1;
  cases.getRange(2, fixCol, cases.getMaxRows() - 1, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireDate().setAllowInvalid(false).build());

  const lastCol = colLetter_(COLS.cases.length);
  const st = colLetter_(statusCol);
  const due = colLetter_(COLS.cases.indexOf('Due by') + 1);
  const range = cases.getRange('A2:' + lastCol);
  cases.setConditionalFormatRules([
    SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied('=AND($' + due + '2<>"",$' + due + '2<NOW(),OR($' + st + '2="Open",$' + st + '2="In progress",$' + st + '2="Reopened"))')
      .setBackground('#f4cccc').setRanges([range]).build(),
    SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied('=$' + st + '2="Fixed"')
      .setBackground('#fff2cc').setRanges([range]).build(),
    SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied('=$' + st + '2="Closed"')
      .setFontColor('#80868b').setRanges([range]).build(),
  ]);

  const settings = ss.getSheetByName(TAB.settings);
  const keys = settings.getRange(2, 1, Math.max(settings.getLastRow() - 1, 1), 1).getValues()
    .map(function (r) { return String(r[0]).trim(); });
  const testRow = keys.indexOf('Test mode');
  if (testRow >= 0) settings.getRange(testRow + 2, 2).insertCheckboxes();
  settings.setColumnWidth(1, 210);
  settings.setColumnWidth(2, 330);
  settings.setColumnWidth(3, 520);
  settings.getRange(1, 1, settings.getMaxRows(), 3).setWrap(true).setVerticalAlignment('top');

  cases.setColumnWidth(COLS.cases.indexOf('What the client said') + 1, 320);
  cases.setColumnWidth(COLS.cases.indexOf('Unit') + 1, 220);
  cases.setColumnWidth(COLS.cases.indexOf('Cause') + 1, 220);
  cases.setColumnWidth(COLS.cases.indexOf('Action taken') + 1, 260);
  ss.getSheetByName(TAB.units).setColumnWidth(COLS.units.indexOf('Unit') + 1, 240);
  ss.getSheetByName(TAB.responses).setColumnWidth(COLS.responses.indexOf('Comment') + 1, 320);
  ss.getSheetByName(TAB.log).setColumnWidth(COLS.log.indexOf('Detail') + 1, 420);
}

function setColFormat_(tabName, names, format) {
  const sh = book_().getSheetByName(tabName);
  const cols = TAB_COLS[tabName];
  names.forEach(function (n) {
    const c = cols.indexOf(n) + 1;
    if (c > 0) sh.getRange(2, c, sh.getMaxRows() - 1, 1).setNumberFormat(format);
  });
}

/** Rewrites the Dashboard tab. It holds formulas only, so nothing is lost. */
function writeDashboard_() {
  const sh = book_().getSheetByName(TAB.dashboard);
  sh.clear();
  const U = function (n) { return colRef_(TAB.units, COLS.units, n); };
  const R = function (n) { return colRef_(TAB.responses, COLS.responses, n); };
  const C = function (n) { return colRef_(TAB.cases, COLS.cases, n); };
  const setting = function (key) {
    return '=IFERROR(INDEX(Settings!$B:$B,MATCH("' + key + '",Settings!$A:$A,0)),"")';
  };
  const real = U('Test') + ',$B$3';
  const thisRound = U('Round') + ',$B$4';
  const active = function (extra) {
    return ['Open', 'In progress', 'Reopened'].map(function (s) {
      return 'COUNTIFS(' + C('Status') + ',"' + s + '",' + C('Test') + ',$B$3' + (extra || '') + ')';
    }).join('+');
  };

  const left = [
    ['Client feedback dashboard', ''],
    ['Updates by itself. While Test mode is ticked it counts test data only, otherwise live data only.', ''],
    ['Test mode', setting('Test mode')],
    ['This round', setting('Round name')],
    ['Status', setting('Round status')],
    ['Units asked', '=COUNTIFS(' + thisRound + ',' + real + ')'],
    ['Units answered', '=COUNTIFS(' + thisRound + ',' + real + ',' + U('Answered') + ',"<>")'],
    ['Response rate', '=IF(B6=0,0,B7/B6)'],
    ['Pass mark', setting('Pass mark')],
    ['Pass mark reached?', '=IF(B6=0,"",IF(B8>=B9,"Yes","Not yet"))'],
    ['Emails that failed to send', '=COUNTIFS(' + thisRound + ',' + real + ',' + U('Email status') + ',"Failed*")'],
    ['Units sent a reminder', '=COUNTIFS(' + thisRound + ',' + real + ',' + U('Reminded') + ',"<>")'],
    ['', ''],
    ['Ratings this round', 'Units'],
    ['Excellent', '=COUNTIFS(' + thisRound + ',' + real + ',' + U('Rating') + ',A15)'],
    ['Good', '=COUNTIFS(' + thisRound + ',' + real + ',' + U('Rating') + ',A16)'],
    ['Average', '=COUNTIFS(' + thisRound + ',' + real + ',' + U('Rating') + ',A17)'],
    ['Poor', '=COUNTIFS(' + thisRound + ',' + real + ',' + U('Rating') + ',A18)'],
    ['', ''],
    ['Cases (all rounds)', 'Count'],
    ['Open, not yet fixed', '=' + active()],
    ['Past the deadline', '=SUMPRODUCT((' + bounded_(C('Due by')) + '<>"")*(' + bounded_(C('Due by')) + '<NOW())*((' +
      bounded_(C('Status')) + '="Open")+(' + bounded_(C('Status')) + '="In progress")+(' + bounded_(C('Status')) +
      '="Reopened"))*(' + bounded_(C('Test')) + '=$B$3))'],
    ['Fixed, waiting for the client', '=COUNTIFS(' + C('Status') + ',"Fixed",' + C('Test') + ',$B$3)'],
    ['Closed', '=COUNTIFS(' + C('Status') + ',"Closed",' + C('Test') + ',$B$3)'],
    ['Client said not fixed', '=COUNTIFS(' + C('Client says fixed') + ',"No",' + C('Test') + ',$B$3)'],
    ['Urgent reports', '=COUNTIFS(' + C('Type') + ',"Urgent",' + C('Test') + ',$B$3)'],
    ['', ''],
    ['What clients raised this round', 'Times'],
  ];
  Object.keys(AREAS).forEach(function (k, i) {
    const row = left.length + 1;
    left.push([AREAS[k], '=COUNTIFS(' + R('Round') + ',$B$4,' + R('Areas') + ',"*"&A' + row + '&"*",' +
      R('Test') + ',$B$3,' + R('Replaced') + ',FALSE)']);
  });
  sh.getRange(1, 1, left.length, 2).setValues(left);

  const fo = bounded_(U('FO / manager'));
  const right = [
    ['By FO / manager', 'Asked', 'Answered', 'Response rate', 'Average or poor'],
    ['=IFERROR(SORT(UNIQUE(FILTER(' + fo + ',' + bounded_(U('Round')) + '=$B$4,' + bounded_(U('Test')) + '=$B$3))),"")',
      '=ARRAYFORMULA(IF(D5:D="",,COUNTIFS(' + U('FO / manager') + ',D5:D,' + thisRound + ',' + real + ')))',
      '=ARRAYFORMULA(IF(D5:D="",,COUNTIFS(' + U('FO / manager') + ',D5:D,' + thisRound + ',' + real + ',' + U('Answered') + ',"<>")))',
      '=ARRAYFORMULA(IF(D5:D="",,IF(E5:E=0,0,F5:F/E5:E)))',
      '=ARRAYFORMULA(IF(D5:D="",,COUNTIFS(' + U('FO / manager') + ',D5:D,' + thisRound + ',' + real + ',' + U('Rating') + ',"Average")+COUNTIFS(' +
        U('FO / manager') + ',D5:D,' + thisRound + ',' + real + ',' + U('Rating') + ',"Poor")))'],
  ];
  sh.getRange(4, 4, 2, 5).setValues(right);

  try {
    sh.getRange('A1').setFontSize(14).setFontWeight('bold');
    sh.getRange('A2').setFontColor('#5f6368').setFontStyle('italic');
    ['A14:B14', 'A20:B20', 'A28:B28', 'D4:H4'].forEach(function (a) {
      sh.getRange(a).setFontWeight('bold').setBackground('#e8eaed');
    });
    sh.getRange('B8:B9').setNumberFormat('0%');
    sh.getRange('G5:G').setNumberFormat('0%');
    sh.setColumnWidth(1, 260);
    sh.setColumnWidth(2, 120);
    sh.setColumnWidth(3, 30);
    sh.setColumnWidth(4, 160);
    [5, 6, 7, 8].forEach(function (c) { sh.setColumnWidth(c, 110); });
  } catch (err) {
    console.warn('Dashboard formatting skipped: ' + err);
  }
}

function colRef_(tab, cols, name) {
  const c = colLetter_(cols.indexOf(name) + 1);
  return "'" + tab + "'!$" + c + ':$' + c;
}

/** Turns 'Tab'!$X:$X into 'Tab'!$X$2:$X for array maths that must skip the header. */
function bounded_(ref) {
  return ref.replace(/!\$([A-Z]+):\$([A-Z]+)$/, '!$$$1$$2:$$$2');
}

function colLetter_(n) {
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

// ---------------------------------------------------------------------------
// Menu actions
// ---------------------------------------------------------------------------

function menuSendTest() {
  needAllScopes_();
  const s = settings_();
  if (!formBase_(s)) {
    notify_('Add the page address in Settings > Form link first.');
    return;
  }
  const to = testAddress_(s);
  const now = new Date();
  const units = table_(TAB.units);
  const base = {
    Round: txt_(SAMPLE_ROUND), 'FO / manager': 'Test FO', 'Client name': 'Test client', 'Client email': to,
    Phone: '', Added: now, 'Email status': 'Sent', Sent: now, Test: true,
  };
  const one = newId_('L');
  const two = newId_('L');
  const rows = [
    Object.assign({}, base, { 'Site code': 'TEST-1', Unit: 'Test site A', 'Link id': one }),
    Object.assign({}, base, { 'Site code': 'TEST-2', Unit: 'Test site B', 'Link id': two }),
    Object.assign({}, base, { 'Site code': 'TEST-3', Unit: 'Test site C', 'Link id': two }),
  ];
  rows.forEach(function (r) { append_(units, r); });
  mail_(s, requestEmail_(s, [rows[0]], false, true), true);
  mail_(s, requestEmail_(s, [rows[1], rows[2]], false, true), true);
  notify_('Two sample emails went to ' + to + ': one for a single site and one for two sites. ' +
    'Try a Poor rating to see a case open. Sample answers and cases are marked Test.');
}

function menuStartRound() {
  needAllScopes_();
  const ui = SpreadsheetApp.getUi();
  const s = settings_();
  const test = isTestMode_(s);
  if (!formBase_(s)) {
    ui.alert('Add the page address in Settings > Form link first.');
    return;
  }
  if (s['Round status'] === ROUND.sending || s['Round status'] === ROUND.paused) {
    ui.alert('A round is already running', 'Close "' + s['Round name'] + '" first (Client feedback > Close this round).', ui.ButtonSet.OK);
    return;
  }
  const suggested = test ? 'Test ' + Utilities.formatDate(new Date(), TZ, 'd MMM HH:mm') :
    Utilities.formatDate(new Date(), TZ, 'MMM yyyy');
  const answer = ui.prompt(test ? 'Start a test round' : 'Start a new round',
    'Name for this round, for example ' + suggested + ':', ui.ButtonSet.OK_CANCEL);
  if (answer.getSelectedButton() !== ui.Button.OK) return;
  const round = (answer.getResponseText() || '').trim() || suggested;
  if (round === SAMPLE_ROUND || table_(TAB.units).rows.some(function (r) { return r['Round'] === round; })) {
    ui.alert('A round called "' + round + '" already exists. Pick another name.');
    return;
  }

  let all;
  try {
    all = test ? testClientUnits_() : clientUnits_(s);
  } catch (err) {
    ui.alert('Could not read the client list', String(err.message || err), ui.ButtonSet.OK);
    return;
  }
  const ready = all.filter(function (u) { return EMAIL_RE.test(u.email); });
  const groups = groupBy_(ready, 'email');
  const emails = Object.keys(groups).length;
  if (!emails) {
    ui.alert(test ? 'Add dummy email addresses in the Test clients tab first.' :
      'No unit in the client list has a valid client email yet.');
    return;
  }
  const go = ui.alert((test ? 'Start test round "' : 'Start "') + round + '"?',
    (test ? 'Test mode is on, so this round goes only to the dummy addresses in the Test clients tab. ' : '') +
    emails + ' emails will go out, covering ' + ready.length + ' of ' + all.length + ' units, ' +
    num_(s['Emails per run'], 20) + ' every 10 minutes.' +
    (all.length > ready.length ? ' ' + (all.length - ready.length) + ' units have no email yet and are left out.' : '') +
    ' Continue?',
    ui.ButtonSet.YES_NO);
  if (go !== ui.Button.YES) return;

  const now = new Date();
  const units = table_(TAB.units);
  const rows = [];
  Object.keys(groups).forEach(function (email) {
    const id = newId_('L');
    groups[email].forEach(function (u) {
      rows.push(rowArray_(COLS.units, {
        Round: txt_(round), 'Site code': txt_(u.code), Unit: safe_(u.unit), 'FO / manager': safe_(u.fo),
        'Client name': safe_(u.client), 'Client email': u.email, Phone: phoneText_(u.phone),
        'Link id': id, Added: now, 'Email status': 'Queued', Test: test,
      }));
    });
  });
  units.sh.getRange(units.sh.getLastRow() + 1, 1, rows.length, COLS.units.length).setValues(rows);
  setSetting_('Round name', txt_(round));
  setSetting_('Round status', ROUND.sending);
  setSetting_('Round started', now);
  tick();
  ui.alert('Round started', 'The first emails are going out now. The rest follow every 10 minutes, ' +
    'and the Dashboard tab updates as answers come in.', ui.ButtonSet.OK);
}

function menuPause() {
  needAllScopes_();
  const s = settings_();
  if (s['Round status'] !== ROUND.sending) return notify_('No round is sending right now.');
  setSetting_('Round status', ROUND.paused);
  notify_('Sending is paused. Links already sent keep working.');
}

function menuResume() {
  needAllScopes_();
  const s = settings_();
  if (s['Round status'] !== ROUND.paused) return notify_('Sending is not paused.');
  setSetting_('Round status', ROUND.sending);
  notify_('Sending resumed. The next emails go out within 10 minutes.');
}

function menuCloseRound() {
  needAllScopes_();
  const s = settings_();
  if (s['Round status'] !== ROUND.sending && s['Round status'] !== ROUND.paused) return notify_('No round is running.');
  const ui = SpreadsheetApp.getUi();
  const go = ui.alert('Close "' + s['Round name'] + '"?',
    'Clients who have not answered will see that the round has closed. Open cases stay open.', ui.ButtonSet.YES_NO);
  if (go !== ui.Button.YES) return;
  setSetting_('Round status', ROUND.closed);
  notify_('The round is closed.');
}

// ---------------------------------------------------------------------------
// The 10-minute job
// ---------------------------------------------------------------------------

/** Runs every 10 minutes: sends emails, reminders, escalations and fix checks. */
function tick() {
  const cache = CacheService.getScriptCache();
  if (cache.get('tick-running')) return;
  cache.put('tick-running', '1', 540);
  try {
    SETTINGS_CACHE_ = null;
    const s = settings_();
    const status = s['Round status'];
    if (status === ROUND.sending) {
      sendQueued_(s);
      sendReminders_(s);
    }
    if (status === ROUND.sending || status === ROUND.paused) autoClose_(s);
    escalateOverdue_(s);
    askClientsToConfirm_(s);
    maybeNightly_(s);
  } catch (err) {
    console.error('tick failed: ' + (err && err.stack || err));
  } finally {
    cache.remove('tick-running');
  }
}

function sendQueued_(s) {
  const units = table_(TAB.units);
  const round = s['Round name'];
  const test = isTestMode_(s);
  const queued = units.rows.filter(function (r) {
    return r['Round'] === round && r['Email status'] === 'Queued' && (r['Test'] === true) === test;
  });
  const groups = groupBy_(queued, 'Link id');
  let budget = Math.min(num_(s['Emails per run'], 20), MailApp.getRemainingDailyQuota() - 20);
  Object.keys(groups).forEach(function (id) {
    if (budget <= 0) return;
    budget--;
    const rows = groups[id];
    let status = 'Sent';
    try {
      if (!mail_(s, requestEmail_(s, rows, false, test), test)) status = 'Queued';
    } catch (err) {
      status = 'Failed: ' + shortErr_(err);
    }
    if (status === 'Queued') return;
    const now = new Date();
    rows.forEach(function (r) {
      setCells_(units, r._row, { 'Email status': status, Sent: status === 'Sent' ? now : '' });
    });
  });
}

function sendReminders_(s) {
  const units = table_(TAB.units);
  const round = s['Round name'];
  const cutoff = Date.now() - num_(s['Reminder after days'], 4) * DAY;
  const test = isTestMode_(s);
  const sent = units.rows.filter(function (r) {
    return r['Round'] === round && (r['Test'] === true) === test && r['Email status'] === 'Sent';
  });
  const groups = groupBy_(sent, 'Link id');
  let budget = Math.min(num_(s['Emails per run'], 20), MailApp.getRemainingDailyQuota() - 20);
  Object.keys(groups).forEach(function (id) {
    const rows = groups[id];
    if (budget <= 0) return;
    if (rows.some(function (r) { return r['Reminded']; })) return;
    if (!(rows[0]['Sent'] instanceof Date) || rows[0]['Sent'].getTime() > cutoff) return;
    const open = rows.filter(function (r) { return !r['Answered']; });
    if (!open.length) return;
    budget--;
    let mark;
    try {
      mark = mail_(s, requestEmail_(s, open, true, test), test) ? new Date() : '';
    } catch (err) {
      mark = 'Failed: ' + shortErr_(err);
    }
    if (!mark) return;
    rows.forEach(function (r) { setCells_(units, r._row, { Reminded: mark }); });
  });
}

function autoClose_(s) {
  const started = s['Round started'];
  if (!(started instanceof Date)) return;
  if (Date.now() - started.getTime() > num_(s['Close round after days'], 14) * DAY) {
    setSetting_('Round status', ROUND.closed);
  }
}

function escalateOverdue_(s) {
  const cases = table_(TAB.cases);
  const now = Date.now();
  cases.rows.forEach(function (c) {
    if (ACTIVE_STATUSES.indexOf(c['Status']) < 0) return;
    const due = c['Due by'];
    if (!(due instanceof Date) || due.getTime() > now) return;
    const esc = c['Escalated'];
    if (esc instanceof Date && esc.getTime() >= due.getTime()) return;
    if (esc && !(esc instanceof Date)) return;
    escalationEmail_(s, c, 'overdue');
    const at = new Date();
    setCells_(cases, c._row, { Escalated: at, 'Last update': at });
    log_(c['Case'], 'System', 'Escalated', 'The deadline passed before the case was fixed.');
  });
}

function askClientsToConfirm_(s) {
  const cases = table_(TAB.cases);
  cases.rows.forEach(function (c) {
    if (c['Status'] !== STATUS.fixed || c['Asked client']) return;
    const test = c['Test'] === true;
    if (!test && isTestMode_(s)) return;
    const fix = c['Fix date'];
    if (fix instanceof Date && fix.getTime() > Date.now()) return;
    if (!EMAIL_RE.test(String(c['Client email']))) {
      setCells_(cases, c._row, { 'Asked client': 'No email on file' });
      return;
    }
    if (mail_(s, confirmEmail_(s, c, test), test)) {
      setCells_(cases, c._row, { 'Asked client': new Date(), 'Client says fixed': '' });
      log_(c['Case'], 'System', 'Asked the client to confirm the fix', 'Email to ' + c['Client email']);
    }
  });
}

function maybeNightly_(s) {
  const props = PropertiesService.getScriptProperties();
  const now = new Date();
  const today = Utilities.formatDate(now, TZ, 'yyyy-MM-dd');
  if (Number(Utilities.formatDate(now, TZ, 'H')) < 2 || props.getProperty('LAST_PURGE') === today) return;
  props.setProperty('LAST_PURGE', today);
  purge_(s);
}

/** Deletes rows older than "Keep data for days", and test rows older than 7 days. */
function purge_(s) {
  const cutoff = Date.now() - num_(s['Keep data for days'], 90) * DAY;
  const testCutoff = Date.now() - 7 * DAY;
  const old = function (d, test) {
    return d instanceof Date && d.getTime() < (test ? Math.max(cutoff, testCutoff) : cutoff);
  };
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    deleteWhere_(TAB.responses, function (r) { return old(r['Time'], r['Test'] === true); });
    deleteWhere_(TAB.log, function (r) { return old(r['Time'], false); });
    deleteWhere_(TAB.cases, function (r) {
      return (r['Status'] === STATUS.closed || r['Test'] === true) && old(r['Last update'] || r['Opened'], r['Test'] === true);
    });
    deleteWhere_(TAB.units, function (r) {
      return (r['Round'] !== s['Round name'] || r['Test'] === true) && old(r['Added'], r['Test'] === true);
    });
  } finally {
    lock.releaseLock();
  }
}

function deleteWhere_(tabName, test) {
  const t = table_(tabName);
  const doomed = t.rows.filter(test).map(function (r) { return r._row; }).sort(function (a, b) { return b - a; });
  let i = 0;
  while (i < doomed.length) {
    let end = doomed[i];
    let start = end;
    while (i + 1 < doomed.length && doomed[i + 1] === start - 1) {
      i++;
      start = doomed[i];
    }
    t.sh.deleteRows(start, end - start + 1);
    i++;
  }
  return doomed.length;
}

// ---------------------------------------------------------------------------
// Case edits by people (simple trigger, runs when someone edits the Cases tab)
// ---------------------------------------------------------------------------

function onEdit(e) {
  if (!e || !e.range) return;
  const sh = e.range.getSheet();
  if (sh.getName() !== TAB.cases || e.range.getRow() < 2) return;
  const watched = ['Owner', 'Status', 'Cause', 'Action taken', 'Fix date'];
  const now = new Date();
  let who = '';
  try { who = Session.getActiveUser().getEmail(); } catch (err) { who = ''; }
  who = who || 'Someone';
  const rows = e.range.getNumRows();
  const firstCol = e.range.getColumn();
  const width = e.range.getNumColumns();
  for (let i = 0; i < rows; i++) {
    const row = e.range.getRow() + i;
    const values = sh.getRange(row, 1, 1, COLS.cases.length).getValues()[0];
    const c = rowObj_(COLS.cases, values, row);
    if (!c['Case']) continue;
    let touched = false;
    for (let j = 0; j < width; j++) {
      const name = COLS.cases[firstCol - 1 + j];
      if (watched.indexOf(name) < 0) continue;
      touched = true;
      const single = rows === 1 && width === 1;
      const before = single && e.oldValue !== undefined ? String(e.oldValue) : '';
      const after = cellText_(c[name]);
      log_(c['Case'], who, name + ' changed', single ? (before || '(blank)') + ' -> ' + (after || '(blank)') : after);
      if (name === 'Status') {
        const patch = {};
        if (c['Status'] === STATUS.fixed) {
          if (!c['Fix date']) patch['Fix date'] = startOfDay_(now);
          patch['Asked client'] = '';
        }
        if (c['Status'] === STATUS.closed && !c['Closed']) patch['Closed'] = now;
        if (Object.keys(patch).length) setCellsOn_(sh, COLS.cases, row, patch);
      }
    }
    if (touched) setCellsOn_(sh, COLS.cases, row, { 'Last update': now });
  }
}

// ---------------------------------------------------------------------------
// Web API, called by the Cloudflare page
// ---------------------------------------------------------------------------

/**
 * The dashboard page. It opens only for you and the people in Settings > Dashboard users,
 * through the second deployment that makes them sign in with Google (see the README).
 * Anyone else, and every visit through the public deployment, gets a plain "private" note.
 */
function doGet(e) {
  const s = settings_();
  const who = viewer_();
  if (!canView_(who, s)) {
    return ContentService.createTextOutput(who ?
      'This dashboard is private. Ask the owner to add ' + who + ' in Settings > Dashboard users.' :
      'This page is private.');
  }
  return dashboardPage_(dashboardData_(s));
}

function doPost(e) {
  let p = {};
  try {
    p = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json_(fail_('bad'));
  }
  return json_(api_(p.action, p));
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function api_(action, p) {
  try {
    switch (action) {
      case 'load': return load_(p);
      case 'submit': return submit_(p);
      case 'urgent': return urgent_(p);
      case 'confirmLoad': return confirmLoad_(p);
      case 'confirm': return confirm_(p);
      default: return fail_('bad');
    }
  } catch (err) {
    console.error(action + ' failed: ' + (err && err.stack || err));
    return fail_('server');
  }
}

function load_(p) {
  const t = id_(p.t, 'L');
  if (!t) return fail_('link');
  if (!rate_('load:' + t, 60, 600)) return fail_('busy');
  const s = settings_();
  const mine = table_(TAB.units).rows.filter(function (r) { return r['Link id'] === t; });
  if (!mine.length) return fail_('link');
  const test = mine[0]['Test'] === true;
  const sample = mine[0]['Round'] === SAMPLE_ROUND;
  return ok_({
    closed: !sample && isClosed_(s, mine[0]['Round']),
    test: test,
    units: mine.map(function (r) {
      return { code: String(r['Site code']), name: String(r['Unit']), rating: String(r['Rating'] || '') };
    }),
    phoneOnFile: mask_(mine[0]['Phone']),
    officePhone: str_(s['Office phone']),
    urgentPhone: str_(s['Urgent phone']),
    keepDays: num_(s['Keep data for days'], 90),
    caseHours: num_(s['Hours to act on a case'], 48),
  });
}

function submit_(p) {
  const t = id_(p.t, 'L');
  if (!t) return fail_('link');
  if (!rate_('submit:' + t, 15, 600)) return fail_('busy');
  const s = settings_();
  const callMe = p.callMe === true;
  const given = digits_(p.phone);
  if (given && (given.length < 8 || given.length > 13)) return fail_('phone');
  const answers = Array.isArray(p.answers) ? p.answers.slice(0, 60) : [];
  const created = [];
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const units = table_(TAB.units);
    const mine = units.rows.filter(function (r) { return r['Link id'] === t; });
    if (!mine.length) return fail_('link');
    const test = mine[0]['Test'] === true;
    const round = mine[0]['Round'];
    if (round !== SAMPLE_ROUND && isClosed_(s, round)) return fail_('closed');
    const byCode = {};
    mine.forEach(function (r) { byCode[String(r['Site code'])] = r; });
    const clean = [];
    const seen = {};
    answers.forEach(function (a) {
      if (!a || typeof a !== 'object') return;
      const r = byCode[String(a.code)];
      const score = Number(a.rating);
      if (!r || seen[r['Site code']] || [1, 2, 3, 4].indexOf(score) < 0) return;
      seen[r['Site code']] = true;
      const areas = (Array.isArray(a.areas) ? a.areas : []).filter(function (k, i, arr) {
        return AREAS[k] && arr.indexOf(k) === i;
      }).map(function (k) { return AREAS[k]; });
      clean.push({ r: r, score: score, areas: areas, comment: text_(a.comment, 1000) });
    });
    if (!clean.length) return fail_('empty');
    const phone = given || digits_(mine[0]['Phone']);
    if (callMe && !phone) return fail_('phone');

    const now = new Date();
    const resp = table_(TAB.responses);
    const codes = clean.map(function (c) { return c.r['Site code']; });
    resp.rows.forEach(function (x) {
      if (x['Round'] === round && x['Replaced'] !== true && codes.indexOf(x['Site code']) >= 0) {
        setCells_(resp, x._row, { Replaced: true });
      }
    });
    clean.forEach(function (c) {
      append_(resp, {
        Time: now, Round: txt_(round), 'Site code': txt_(c.r['Site code']), Unit: safe_(c.r['Unit']),
        'FO / manager': safe_(c.r['FO / manager']), Rating: RATINGS[c.score], Score: c.score,
        Areas: c.areas.join(', '), Comment: safe_(c.comment), 'Call me': callMe,
        'Call on': callMe ? phoneText_(phone) : '', 'Link id': t, Test: test, Replaced: false,
      });
      setCells_(units, c.r._row, { Answered: now, Rating: RATINGS[c.score] });
    });

    const low = clean.filter(function (c) { return c.score <= 2; });
    low.forEach(function (c) {
      created.push(openCase_(s, {
        round: round, unit: c.r, type: RATINGS[c.score] + ' rating', rating: RATINGS[c.score],
        said: said_(c, callMe, phone), phone: phone, test: test, urgent: false,
      }));
    });
    if (callMe && !low.length) {
      const c = clean[0];
      created.push(openCase_(s, {
        round: round, unit: c.r, type: 'Call request', rating: RATINGS[c.score],
        said: said_(c, true, phone), phone: phone, test: test, urgent: false,
      }));
    }
  } finally {
    lock.releaseLock();
  }
  created.forEach(function (c) { alertCase_(s, c); });
  return ok_({ cases: created.length });
}

function urgent_(p) {
  const t = id_(p.t, 'L');
  if (!t) return fail_('link');
  const text = text_(p.text, 1000);
  if (!text) return fail_('empty');
  const given = digits_(p.phone);
  if (given && (given.length < 8 || given.length > 13)) return fail_('phone');
  if (!rate_('urgent:' + t, 5, 21600)) return fail_('busy');
  const s = settings_();
  let created;
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const mine = table_(TAB.units).rows.filter(function (r) { return r['Link id'] === t; });
    if (!mine.length) return fail_('link');
    const unit = mine.filter(function (r) { return String(r['Site code']) === String(p.code); })[0] || mine[0];
    const phone = given || digits_(mine[0]['Phone']);
    created = openCase_(s, {
      round: unit['Round'], unit: unit, type: 'Urgent', rating: '',
      said: 'Urgent report: ' + text + (phone ? ' Call back on ' + phone + '.' : ''),
      phone: phone, test: mine[0]['Test'] === true, urgent: true,
    });
  } finally {
    lock.releaseLock();
  }
  alertCase_(s, created);
  return ok_({ urgentPhone: str_(s['Urgent phone']) });
}

function confirmLoad_(p) {
  const c = id_(p.c, 'K');
  if (!c) return fail_('link');
  if (!rate_('cload:' + c, 30, 600)) return fail_('busy');
  const row = table_(TAB.cases).rows.filter(function (x) { return x['Confirm id'] === c; })[0];
  if (!row) return fail_('link');
  const s = settings_();
  return ok_({
    unit: String(row['Unit']),
    opened: row['Opened'] instanceof Date ? Utilities.formatDate(row['Opened'], TZ, 'd MMM yyyy') : '',
    canAnswer: row['Status'] === STATUS.fixed && row['Asked client'] instanceof Date && !row['Client says fixed'],
    answered: String(row['Client says fixed'] || ''),
    status: String(row['Status']),
    officePhone: str_(s['Office phone']),
    urgentPhone: str_(s['Urgent phone']),
  });
}

function confirm_(p) {
  const c = id_(p.c, 'K');
  if (!c) return fail_('link');
  const answer = p.answer === 'yes' ? 'Yes' : p.answer === 'no' ? 'No' : '';
  if (!answer) return fail_('empty');
  if (!rate_('confirm:' + c, 10, 600)) return fail_('busy');
  const note = text_(p.comment, 500);
  const s = settings_();
  let row;
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const cases = table_(TAB.cases);
    row = cases.rows.filter(function (x) { return x['Confirm id'] === c; })[0];
    if (!row) return fail_('link');
    if (row['Status'] !== STATUS.fixed || row['Client says fixed']) {
      return ok_({ already: true, answered: String(row['Client says fixed'] || '') });
    }
    const now = new Date();
    if (answer === 'Yes') {
      setCells_(cases, row._row, { 'Client says fixed': 'Yes', Status: STATUS.closed, Closed: now, 'Last update': now });
      log_(row['Case'], 'Client', 'Client confirmed the fix', note);
    } else {
      const due = new Date(now.getTime() + num_(s['Hours to act on a case'], 48) * HOUR);
      setCells_(cases, row._row, {
        'Client says fixed': 'No', Status: STATUS.reopened, 'Due by': due, Escalated: now,
        'Asked client': '', 'Last update': now,
      });
      log_(row['Case'], 'Client', 'Client says it is not fixed', note);
      row['Due by'] = due;
      row['Status'] = STATUS.reopened;
    }
  } finally {
    lock.releaseLock();
  }
  if (answer === 'No') escalationEmail_(s, row, 'not fixed', note);
  return ok_({ answer: answer.toLowerCase() });
}

// ---------------------------------------------------------------------------
// Dashboard page
// ---------------------------------------------------------------------------

function viewer_() {
  try {
    return String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
  } catch (err) {
    return '';
  }
}

function canView_(email, s) {
  if (!email) return false;
  const allowed = [me_()].concat(list_(s['Dashboard users'])).map(function (x) { return x.toLowerCase(); });
  return allowed.indexOf(email) >= 0;
}

function dashboardPage_(data) {
  const html = HtmlService.createHtmlOutputFromFile('Dashboard').getContent()
    .replace('__DASHBOARD_DATA__', function () { return safeJson_(data); });
  return HtmlService.createHtmlOutput(html)
    .setTitle('Client feedback dashboard')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** JSON that can sit inside a <script> tag: client text can never close the tag. */
function safeJson_(o) {
  return JSON.stringify(o).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

/**
 * Everything the dashboard shows. Live data only, or test data only while Test mode is on,
 * the same rule as the Dashboard tab. Phone numbers and email addresses are left out.
 */
function dashboardData_(s) {
  const test = isTestMode_(s);
  const mine = function (r) { return (r['Test'] === true) === test; };
  const ms = function (d) { return d instanceof Date ? d.getTime() : null; };
  const units = table_(TAB.units).rows.filter(function (r) {
    return mine(r) && String(r['Round']) !== SAMPLE_ROUND;
  });
  const answers = table_(TAB.responses).rows.filter(function (r) {
    return mine(r) && r['Replaced'] !== true && String(r['Round']) !== SAMPLE_ROUND;
  });
  const cases = table_(TAB.cases).rows.filter(mine);
  const acted = firstActions_();
  const current = str_(s['Round name']);

  const rounds = [];
  const byName = {};
  units.forEach(function (u) {
    const name = String(u['Round']);
    const added = ms(u['Added']);
    if (!byName[name]) {
      byName[name] = { name: name, started: added };
      rounds.push(byName[name]);
    } else if (added && (!byName[name].started || added < byName[name].started)) {
      byName[name].started = added;
    }
  });
  rounds.forEach(function (r) {
    r.current = r.name === current;
    r.status = r.current ? str_(s['Round status']) : ROUND.closed;
  });
  rounds.sort(function (a, b) { return (b.started || 0) - (a.started || 0); });

  return {
    v: 1,
    generated: Date.now(),
    test: test,
    passMark: num_(s['Pass mark'], 0.25),
    caseHours: num_(s['Hours to act on a case'], 48),
    urgentHours: num_(s['Hours to act on an urgent case'], 4),
    current: current,
    status: str_(s['Round status']),
    sheetUrl: book_().getUrl(),
    casesUrl: casesUrl_(),
    viewer: viewer_(),
    list: listStats_(s, test),
    rounds: rounds,
    sites: units.map(function (u) {
      return {
        r: String(u['Round']), code: String(u['Site code']), unit: cellText_(u['Unit']),
        fo: cellText_(u['FO / manager']), client: cellText_(u['Client name']),
        email: String(u['Email status'] || ''), sent: ms(u['Sent']), rem: ms(u['Reminded']),
        ans: ms(u['Answered']), rating: String(u['Rating'] || ''),
      };
    }),
    answers: answers.map(function (a) {
      return {
        r: String(a['Round']), code: String(a['Site code']), unit: cellText_(a['Unit']),
        fo: cellText_(a['FO / manager']), time: ms(a['Time']), rating: String(a['Rating'] || ''),
        areas: String(a['Areas'] || '').split(', ').filter(Boolean),
        comment: maskDigits_(cellText_(a['Comment'])).slice(0, 600), call: a['Call me'] === true,
      };
    }),
    cases: cases.map(function (c) {
      return {
        no: String(c['Case']), r: String(c['Round']), code: String(c['Site code']), unit: cellText_(c['Unit']),
        fo: cellText_(c['FO / manager']), type: String(c['Type'] || ''), rating: String(c['Rating'] || ''),
        said: maskDigits_(cellText_(c['What the client said'])).slice(0, 600), owner: cellText_(c['Owner']),
        status: String(c['Status'] || ''), opened: ms(c['Opened']), due: ms(c['Due by']), fix: ms(c['Fix date']),
        asked: ms(c['Asked client']), says: String(c['Client says fixed'] || ''), esc: ms(c['Escalated']),
        closed: ms(c['Closed']), acted: acted[String(c['Case'])] || null,
        cause: maskDigits_(cellText_(c['Cause'])).slice(0, 300),
        action: maskDigits_(cellText_(c['Action taken'])).slice(0, 300), row: c._row,
      };
    }),
  };
}

/** Phone-like digit runs show only their last 4 digits on the dashboard; the sheet keeps them whole. */
function maskDigits_(text) {
  return String(text).replace(/\+?\d[\d\s-]{6,}\d/g, function (m) {
    const d = m.replace(/\D/g, '');
    return d.length >= 8 ? '\u2022\u2022\u2022\u2022' + d.slice(-4) : m;
  });
}

/** When a person first touched each case (owner, status, cause, action or fix date), from the Case log. */
function firstActions_() {
  const out = {};
  table_(TAB.log).rows.forEach(function (l) {
    if (l['Who'] === 'System' || l['Who'] === 'Client' || !/ changed$/.test(String(l['What']))) return;
    const t = l['Time'] instanceof Date ? l['Time'].getTime() : null;
    const k = String(l['Case']);
    if (t && (!out[k] || t < out[k])) out[k] = t;
  });
  return out;
}

/** How many units the source list has, and which have no usable client email yet. */
function listStats_(s, test) {
  try {
    const all = test ? testClientUnits_() : clientUnits_(s);
    const missing = all.filter(function (u) { return !EMAIL_RE.test(u.email); });
    return {
      total: all.length,
      noEmail: missing.length,
      missing: missing.slice(0, 300).map(function (u) { return { code: u.code, unit: u.unit, fo: u.fo }; }),
      error: '',
    };
  } catch (err) {
    return { total: 0, noEmail: 0, missing: [], error: shortErr_(err) };
  }
}

// ---------------------------------------------------------------------------
// Cases
// ---------------------------------------------------------------------------

function openCase_(s, o) {
  const cases = table_(TAB.cases);
  const now = new Date();
  const code = o.unit['Site code'];
  if (!o.urgent) {
    const existing = cases.rows.filter(function (x) {
      return x['Round'] === o.round && x['Site code'] === code && x['Type'] !== 'Urgent' &&
        x['Status'] !== STATUS.closed && x['Test'] === o.test;
    })[0];
    if (existing) {
      const said = String(existing['What the client said'] || '') + '\nUpdate ' +
        Utilities.formatDate(now, TZ, 'd MMM, HH:mm') + ': ' + o.said;
      const patch = {
        Type: o.type, Rating: o.rating, 'What the client said': safe_(said), 'Last update': now,
      };
      if (o.phone) patch['Client phone'] = phoneText_(o.phone);
      setCells_(cases, existing._row, patch);
      log_(existing['Case'], 'Client', 'New answer on an open case', o.said);
      return Object.assign({}, existing, patch, { updated: true });
    }
  }
  const hours = o.urgent ? num_(s['Hours to act on an urgent case'], 4) : num_(s['Hours to act on a case'], 48);
  const row = {
    Case: nextCaseNo_(cases.rows), Opened: now, Round: txt_(o.round), 'Site code': txt_(code), Unit: safe_(o.unit['Unit']),
    'FO / manager': safe_(o.unit['FO / manager']), Type: o.type, Rating: o.rating || '',
    'What the client said': safe_(o.said), 'Client name': safe_(o.unit['Client name']),
    'Client email': o.unit['Client email'], 'Client phone': phoneText_(o.phone),
    Owner: owners_(s)[0], Status: STATUS.open, 'Due by': new Date(now.getTime() + hours * HOUR),
    'Last update': now, 'Confirm id': newId_('K'), Test: o.test,
  };
  append_(cases, row);
  log_(row['Case'], 'System', 'Case opened', o.type + (o.test ? ' (test)' : ''));
  return row;
}

function nextCaseNo_(rows) {
  let max = 0;
  rows.forEach(function (r) {
    const m = /^C-(\d+)$/.exec(String(r['Case']));
    if (m) max = Math.max(max, Number(m[1]));
  });
  return 'C-' + ('000' + (max + 1)).slice(-4);
}

function said_(c, callMe, phone) {
  const parts = [];
  if (c.areas.length) parts.push('Areas: ' + c.areas.join(', ') + '.');
  if (c.comment) parts.push('Comment: ' + c.comment);
  if (callMe) parts.push('Asked for a call' + (phone ? ' on ' + phone : '') + '.');
  return parts.join(' ') || 'No details given.';
}

function log_(caseNo, who, what, detail) {
  const t = table_(TAB.log);
  append_(t, { Time: new Date(), Case: caseNo, Who: safe_(who), What: what, Detail: safe_(text_(detail, 1000)) });
}

// ---------------------------------------------------------------------------
// Emails
// ---------------------------------------------------------------------------

/** The one place that sends email. In Test mode only internal and test addresses get mail. */
function mail_(s, msg, isTest) {
  let internal = [testAddress_(s)].concat(owners_(s), escalation_(s));
  if (isTestMode_(s) || isTest) internal = internal.concat(testClientEmails_());
  internal = internal.map(function (x) { return x.toLowerCase(); });
  const to = list_(msg.to);
  if (!to.length) return false;
  const allInternal = to.every(function (x) { return internal.indexOf(x.toLowerCase()) >= 0; });
  if ((isTestMode_(s) || isTest) && !allInternal && !msg.internal) {
    console.warn('Not sent while in test mode: ' + msg.subject);
    return false;
  }
  const opts = {
    to: to.join(','),
    subject: msg.subject,
    htmlBody: msg.html,
    body: msg.text,
    name: str_(s['Sender name']) || 'Stalwart Client Feedback',
  };
  const replyTo = msg.replyTo || str_(s['Reply-to email']);
  if (replyTo) opts.replyTo = replyTo;
  if (String(msg.html || '').indexOf('cid:' + LOGO_CID) >= 0) opts.inlineImages = { [LOGO_CID]: logoBlob_() };
  MailApp.sendEmail(opts);
  return true;
}

function logoBlob_() {
  return Utilities.newBlob(Utilities.base64Decode(LOGO_PNG_B64), 'image/png', 'stalwart-logo.png');
}

function requestEmail_(s, rows, reminder, isTest) {
  const link = formBase_(s) + '/?t=' + rows[0]['Link id'];
  const units = rows.map(function (r) { return String(r['Unit']); });
  const single = units.length === 1;
  const where = single ? units[0] : 'your ' + units.length + ' sites';
  const urgentPhone = str_(s['Urgent phone']);
  const keep = num_(s['Keep data for days'], 90);
  const hours = num_(s['Hours to act on a case'], 48);
  const subject = (isTest ? '[TEST] ' : '') + (reminder ? 'Reminder: ' : '') +
    'How is our security service at ' + where + '?';

  const button = function (href, label) {
    return '<a href="' + esc_(href) + '" style="display:inline-block;width:116px;padding:11px 0;margin:4px 8px 4px 0;' +
      'border:1px solid #9aa4b2;border-radius:6px;color:#1c2e51;text-decoration:none;font-weight:bold;' +
      'font-size:15px;text-align:center;background:#ffffff">' + label + '</a>';
  };
  let choose;
  if (single) {
    choose = '<p style="margin:20px 0 6px;font-weight:bold">How is our security service at ' + esc_(units[0]) + '?</p>' +
      '<p style="margin:0 0 4px;color:#4b5563;font-size:14px">Choose one:</p><p style="margin:0 0 18px">' +
      button(link + '&r=4', 'Excellent') + button(link + '&r=3', 'Good') + '<br>' +
      button(link + '&r=2', 'Average') + button(link + '&r=1', 'Poor') + '</p>';
  } else {
    const shown = units.slice(0, 15).map(function (u) { return '<li>' + esc_(u) + '</li>'; }).join('');
    const more = units.length > 15 ? '<li>and ' + (units.length - 15) + ' more</li>' : '';
    choose = '<ul style="margin:8px 0 18px;padding-left:20px">' + shown + more + '</ul><p style="margin:0 0 18px">' +
      '<a href="' + esc_(link) + '" style="display:inline-block;padding:12px 24px;border-radius:6px;' +
      'background:#1c2e51;color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px">' +
      'Give feedback</a></p>';
  }
  const urgentLine = 'Urgent security issue? ' + (urgentPhone ? 'Call ' + esc_(urgentPhone) + ' or ' : '') +
    '<a href="' + esc_(link + '&urgent=1') + '" style="color:#1c2e51">report it here</a>.';
  const html = emailFrame_(s,
    '<p>Hello,</p>' +
    (reminder ? '<p>A gentle reminder, in case our earlier email was missed.</p>' : '') +
    '<p>We would like your feedback on our security service' + (single ? '' : ' at these sites') +
    '. It takes less than a minute.</p>' +
    choose +
    '<p>If anything is not right, our team will call you within ' + hours + ' hours and fix it.</p>' +
    '<p style="font-size:14px;color:#4b5563">' + urgentLine + '</p>' +
    '<p>Thank you,<br>' + esc_(str_(s['Sender name']) || 'Stalwart Client Feedback') +
    '<br>Stalwart People Services India Limited</p>',
    'You are getting this email because Stalwart provides security at your site. ' +
    'Your answers are used only to improve our service and are kept for ' + keep + ' days. ' +
    'Reply to this email with any question.');
  const text = 'Hello,\n\n' + (reminder ? 'A gentle reminder, in case our earlier email was missed.\n\n' : '') +
    'We would like to know how our security service is going at ' + (single ? units[0] : 'these sites: ' + units.join(', ')) +
    '. It takes less than a minute:\n' + link + '\n\nIf anything is not right, our team will call you within ' + hours +
    ' hours and fix it.\nUrgent security issue? ' + (urgentPhone ? 'Call ' + urgentPhone + ' or report it at ' : 'Report it at ') +
    link + '&urgent=1\n\nThank you,\n' + (str_(s['Sender name']) || 'Stalwart Client Feedback') +
    '\nStalwart People Services India Limited';
  return { to: rows[0]['Client email'], subject: subject, html: html, text: text };
}

function confirmEmail_(s, c, isTest) {
  const link = formBase_(s) + '/?c=' + c['Confirm id'];
  const opened = c['Opened'] instanceof Date ? Utilities.formatDate(c['Opened'], TZ, 'd MMM') : 'recently';
  const subject = (isTest ? '[TEST] ' : '') + 'Is it fixed? Your feedback on ' + c['Unit'];
  const html = emailFrame_(s,
    '<p>Hello,</p><p>Thank you for telling us about the issue at <b>' + esc_(c['Unit']) + '</b> on ' + esc_(opened) +
    '. Our team has acted on it. Is it fixed now?</p><p style="margin:18px 0">' +
    '<a href="' + esc_(link + '&a=yes') + '" style="display:inline-block;padding:11px 20px;margin:4px 8px 4px 0;border-radius:6px;' +
    'background:#1c2e51;border:1px solid #1c2e51;color:#ffffff;text-decoration:none;font-weight:bold">Yes, it is fixed</a>' +
    '<a href="' + esc_(link + '&a=no') + '" style="display:inline-block;padding:11px 20px;margin:4px 0;border-radius:6px;' +
    'border:1px solid #9aa4b2;color:#1c2e51;text-decoration:none;font-weight:bold">No, not yet</a></p>' +
    '<p>Thank you,<br>' + esc_(str_(s['Sender name']) || 'Stalwart Client Feedback') +
    '<br>Stalwart People Services India Limited</p>',
    'Reply to this email with any question.');
  const text = 'Hello,\n\nThank you for telling us about the issue at ' + c['Unit'] + ' on ' + opened +
    '. Our team has acted on it. Is it fixed now? Please tell us here:\n' + link +
    '\n\nThank you,\n' + (str_(s['Sender name']) || 'Stalwart Client Feedback') + '\nStalwart People Services India Limited';
  return { to: c['Client email'], subject: subject, html: html, text: text };
}

// The plain company frame around every client email: logo, body, small print.
// The logo travels inside the email (see mail_), so Gmail and Outlook show it without asking to load images.
function emailFrame_(s, body, small) {
  const logo = '<img src="cid:' + LOGO_CID + '" alt="Stalwart" width="114" height="36" ' +
    'style="display:block;border:0;height:36px;width:114px">';
  return '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#1f2933;max-width:560px">' +
    '<div style="border-top:4px solid #071831;border-bottom:1px solid #d6dce4;padding:14px 0 12px;margin:0 0 18px">' + logo + '</div>' +
    body +
    '<div style="border-top:1px solid #e6eaef;margin-top:22px;padding-top:12px;font-size:12px;line-height:1.5;color:#6b7280">' +
    esc_(small) + '<br>Stalwart People Services India Limited &middot; ' +
    '<a href="https://stalwartgroup.com/" style="color:#6b7280">stalwartgroup.com</a></div></div>';
}

function alertCase_(s, c) {
  if (!c) return;
  const test = c['Test'] === true;
  const tag = c['Type'] === 'Urgent' ? 'URGENT' : c['updated'] ? 'Updated' : c['Type'];
  const subject = (test ? '[TEST] ' : '') + '[' + tag + '] ' + c['Unit'] + ': ' +
    (c['Type'] === 'Urgent' ? 'client reported an urgent issue' : 'client feedback needs action');
  const due = c['Due by'] instanceof Date ? Utilities.formatDate(c['Due by'], TZ, 'd MMM, HH:mm') : '';
  const fields = [
    ['Case', c['Case']], ['Unit', c['Unit'] + ' (' + c['Site code'] + ')'], ['FO / manager', c['FO / manager']],
    ['Type', c['Type']], ['Rating', c['Rating']], ['What the client said', c['What the client said']],
    ['Client', c['Client name']], ['Email', c['Client email']], ['Phone', cellText_(c['Client phone'])],
    ['Owner', c['Owner']], ['Act by', due],
  ];
  const to = test ? [testAddress_(s)] : owners_(s);
  mail_(s, {
    to: to.join(','), subject: subject, internal: true,
    html: caseHtml_(c['Type'] === 'Urgent' ? 'An urgent issue was reported. Call the client now.' :
      'A client needs action. Call them, fix it, then set the case to Fixed in the Cases tab.', fields, s),
    text: fields.map(function (f) { return f[0] + ': ' + cellText_(f[1]); }).join('\n') + '\n\nCases tab: ' + casesUrl_(),
  }, test);
}

function escalationEmail_(s, c, why, note) {
  const test = c['Test'] === true;
  const subject = (test ? '[TEST] ' : '') + (why === 'overdue' ? '[Overdue] ' : '[Not fixed] ') + 'Case ' + c['Case'] +
    ', ' + c['Unit'] + (why === 'overdue' ? ': past its deadline' : ': client says it is not fixed');
  const due = c['Due by'] instanceof Date ? Utilities.formatDate(c['Due by'], TZ, 'd MMM, HH:mm') : '';
  const fields = [
    ['Case', c['Case']], ['Unit', c['Unit'] + ' (' + c['Site code'] + ')'], ['FO / manager', c['FO / manager']],
    ['Type', c['Type']], ['Status', c['Status']], ['Owner', c['Owner']], ['Deadline', due],
    ['What the client said', c['What the client said']], ['Client', c['Client name']],
    ['Phone', cellText_(c['Client phone'])],
  ];
  if (note) fields.push(['Client note', note]);
  const to = test ? [testAddress_(s)] : escalation_(s);
  mail_(s, {
    to: to.join(','), subject: subject, internal: true,
    html: caseHtml_(why === 'overdue' ? 'This case missed its deadline.' :
      'The client says the issue is not fixed. The case is reopened with a new deadline.', fields, s),
    text: fields.map(function (f) { return f[0] + ': ' + cellText_(f[1]); }).join('\n') + '\n\nCases tab: ' + casesUrl_(),
  }, test);
}

function caseHtml_(lead, fields, s) {
  const dash = str_(s && s['Dashboard link']);
  return '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1f2933;max-width:620px">' +
    '<p><b>' + esc_(lead) + '</b></p><table cellpadding="6" style="border-collapse:collapse">' +
    fields.filter(function (f) { return cellText_(f[1]); }).map(function (f) {
      return '<tr><td style="color:#52606d;vertical-align:top;border-bottom:1px solid #e4e7eb">' + esc_(f[0]) +
        '</td><td style="border-bottom:1px solid #e4e7eb">' + esc_(cellText_(f[1])).replace(/\n/g, '<br>') + '</td></tr>';
    }).join('') + '</table><p><a href="' + esc_(casesUrl_()) + '">Open the Cases tab</a>' +
    (dash ? ' &middot; <a href="' + esc_(dash) + '">Open the dashboard</a>' : '') + '</p></div>';
}

function casesUrl_() {
  const ss = book_();
  return ss.getUrl() + '#gid=' + ss.getSheetByName(TAB.cases).getSheetId();
}

// ---------------------------------------------------------------------------
// Data helpers
// ---------------------------------------------------------------------------

function book_() {
  if (BOOK_) return BOOK_;
  let why = '';
  try {
    BOOK_ = SpreadsheetApp.getActiveSpreadsheet();
  } catch (err) {
    BOOK_ = null;
    why = String((err && err.message) || err);
  }
  if (!BOOK_) {
    const id = PropertiesService.getScriptProperties().getProperty('BOOK_ID');
    if (id) BOOK_ = SpreadsheetApp.openById(id);
  }
  if (!BOOK_ && why) {
    throw new Error('The script could not open this sheet. Google said: ' + why +
      ' Fix: click Client feedback > Set up or repair, and when Google asks for permission, tick Select all, then Continue.');
  }
  if (!BOOK_) throw new Error('Run setup() from the spreadsheet first.');
  return BOOK_;
}

function table_(name) {
  const sh = book_().getSheetByName(name);
  if (!sh) throw new Error('Missing tab "' + name + '". Run Client feedback > Set up or repair.');
  const cols = TAB_COLS[name];
  const last = sh.getLastRow();
  const values = last > 1 ? sh.getRange(2, 1, last - 1, cols.length).getValues() : [];
  return {
    sh: sh,
    cols: cols,
    rows: values.map(function (v, i) { return rowObj_(cols, v, i + 2); })
      .filter(function (r) { return r[cols[0]] !== '' || r[cols[1]] !== ''; }),
  };
}

function rowObj_(cols, values, rowNum) {
  const o = { _row: rowNum };
  cols.forEach(function (c, i) { o[c] = values[i]; });
  return o;
}

function rowArray_(cols, obj) {
  return cols.map(function (c) { return obj[c] === undefined || obj[c] === null ? '' : obj[c]; });
}

function append_(t, obj) {
  t.sh.appendRow(rowArray_(t.cols, obj));
}

function setCells_(t, rowNum, patch) {
  setCellsOn_(t.sh, t.cols, rowNum, patch);
}

function setCellsOn_(sh, cols, rowNum, patch) {
  Object.keys(patch).forEach(function (k) {
    const c = cols.indexOf(k);
    if (c < 0) throw new Error('No column ' + k);
    sh.getRange(rowNum, c + 1).setValue(patch[k]);
  });
}

function settings_() {
  if (SETTINGS_CACHE_) return SETTINGS_CACHE_;
  const sh = book_().getSheetByName(TAB.settings);
  const last = sh ? sh.getLastRow() : 0;
  const values = last > 1 ? sh.getRange(2, 1, last - 1, 2).getValues() : [];
  const s = {};
  values.forEach(function (r) {
    const k = String(r[0]).trim();
    if (k) s[k] = typeof r[1] === 'string' ? r[1].trim() : r[1];
  });
  SETTINGS_CACHE_ = s;
  return s;
}

function setSetting_(key, value) {
  const sh = book_().getSheetByName(TAB.settings);
  const last = sh.getLastRow();
  const keys = last > 1 ? sh.getRange(2, 1, last - 1, 1).getValues().map(function (r) { return String(r[0]).trim(); }) : [];
  const i = keys.indexOf(key);
  if (i >= 0) sh.getRange(i + 2, 2).setValue(value);
  else sh.appendRow([key, value, '']);
  SETTINGS_CACHE_ = null;
}

function clientUnits_(s) {
  const id = fileId_(s['Client list file']);
  if (!id) throw new Error('Settings > Client list file is empty.');
  const sh = SpreadsheetApp.openById(id).getSheetByName(CLIENT_LIST_TAB);
  if (!sh) throw new Error('The client list file has no "' + CLIENT_LIST_TAB + '" tab.');
  const values = sh.getDataRange().getValues();
  const head = values.shift().map(function (h) { return String(h).trim(); });
  const need = ['Site code', 'Unit', 'FO / manager', 'Client name', 'Client email', 'Phone'];
  need.forEach(function (n) {
    if (head.indexOf(n) < 0) throw new Error('The ' + CLIENT_LIST_TAB + ' tab has no "' + n + '" column.');
  });
  const ix = function (n) { return head.indexOf(n); };
  return values.map(function (r) {
    return {
      code: str_(r[ix('Site code')]), unit: str_(r[ix('Unit')]), fo: str_(r[ix('FO / manager')]),
      client: str_(r[ix('Client name')]), email: str_(r[ix('Client email')]).toLowerCase(),
      phone: digits_(r[ix('Phone')]),
    };
  }).filter(function (u) { return u.code && u.unit; });
}

function testClientUnits_() {
  const t = table_(TAB.testClients);
  return t.rows.map(function (r) {
    return {
      code: str_(r['Site code']), unit: str_(r['Unit']), fo: str_(r['FO / manager']),
      client: str_(r['Client name']), email: str_(r['Client email']).toLowerCase(), phone: digits_(r['Phone']),
    };
  }).filter(function (u) { return u.code && u.unit; });
}

function testClientEmails_() {
  const sh = book_().getSheetByName(TAB.testClients);
  if (!sh) return [];
  return testClientUnits_().map(function (u) { return u.email; }).filter(function (e) { return EMAIL_RE.test(e); });
}

function isClosed_(s, round) {
  return round !== s['Round name'] || s['Round status'] === ROUND.closed || s['Round status'] === ROUND.none;
}

function isTestMode_(s) {
  const v = s['Test mode'];
  return v === true || String(v).toUpperCase() === 'TRUE';
}

function formBase_(s) {
  return str_(s['Form link']).replace(/\/+$/, '');
}

function me_() {
  try {
    return Session.getEffectiveUser().getEmail() || '';
  } catch (err) {
    return '';
  }
}

function owners_(s) {
  const l = list_(s['Case owner emails']);
  return l.length ? l : [me_()].filter(Boolean);
}

function escalation_(s) {
  const l = list_(s['Escalation emails']);
  return l.length ? l : owners_(s);
}

function testAddress_(s) {
  return list_(s['Test email'])[0] || me_();
}

function list_(v) {
  return String(v || '').split(/[,;\s]+/).map(function (x) { return x.trim(); })
    .filter(function (x) { return EMAIL_RE.test(x); });
}

function groupBy_(rows, key) {
  const out = {};
  rows.forEach(function (r) {
    const k = String(r[key]);
    (out[k] = out[k] || []).push(r);
  });
  return out;
}

function newId_(prefix) {
  return prefix + Utilities.getUuid().replace(/-/g, '').toLowerCase();
}

function id_(v, prefix) {
  const s = String(v || '');
  return new RegExp('^' + prefix + '[0-9a-f]{32}$').test(s) ? s : '';
}

function fileId_(v) {
  const s = str_(v);
  const m = /\/d\/([a-zA-Z0-9_-]{20,})/.exec(s);
  return m ? m[1] : s;
}

function rate_(key, max, seconds) {
  const cache = CacheService.getScriptCache();
  const n = Number(cache.get('rl:' + key) || 0);
  if (n >= max) return false;
  cache.put('rl:' + key, String(n + 1), Math.min(seconds, 21600));
  return true;
}

function str_(v) {
  return v === null || v === undefined ? '' : String(v).trim();
}

function num_(v, dflt) {
  const n = Number(v);
  return v === '' || v === null || v === undefined || isNaN(n) ? dflt : n;
}

function text_(v, max) {
  return String(v || '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max);
}

function digits_(v) {
  const d = String(v === null || v === undefined ? '' : v).replace(/\D/g, '');
  if (d.length === 12 && d.indexOf('91') === 0) return d.slice(2);
  return d.slice(0, 15);
}

/** Text that would start a formula is stored as plain text. */
function safe_(v) {
  const s = String(v === null || v === undefined ? '' : v);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

/** Values that must stay exactly as typed (round names, site codes): Sheets would turn "Dec 2026" into a date. */
function txt_(v) {
  const s = String(v === null || v === undefined ? '' : v);
  return s ? "'" + s : '';
}

/** Phone numbers stay text, so the sheet does not turn them into numbers. */
function phoneText_(v) {
  const d = digits_(v);
  return d ? "'" + d : '';
}

function mask_(v) {
  const d = digits_(v);
  return d.length >= 8 ? d.slice(-4) : '';
}

function cellText_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, TZ, 'd MMM yyyy, HH:mm');
  return v === null || v === undefined ? '' : String(v).replace(/^'/, '');
}

function esc_(v) {
  return String(v === null || v === undefined ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function shortErr_(err) {
  return String((err && err.message) || err).slice(0, 120);
}

function startOfDay_(d) {
  const day = Utilities.formatDate(d, TZ, 'yyyy-MM-dd');
  return new Date(day + 'T00:00:00+05:30');
}

function ok_(o) {
  return Object.assign({ ok: true }, o || {});
}

function fail_(error) {
  return { ok: false, error: error };
}

function notify_(msg) {
  try {
    SpreadsheetApp.getUi().alert(msg);
  } catch (err) {
    console.log(msg);
  }
}

// The Stalwart logo for client emails: a 342x108 PNG on white, about 6 KB. It is sent inside each email
// (an inline image), so mail apps show it without loading anything from the web.
const LOGO_PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAVYAAABsCAMAAAAG52rOAAAAYFBMVEX///////7+/////v7+/v7+/v3+/f39/f38/Pzz8vLSzs6gmpubV1hCPj9NJicoJCUnIiQmIiMmISMlIiIlISMlISIkISGvHB8lICMlICIlICElHyIiHh8gGxwcFxkWERLb4Fc0AAAW7ElEQVR42u1dZ5ukOK9lp7yFSY8N70BfGAP//19eSc6B6jDd2xPaH3ancZEOsnQUbFfV79+a9nYr9/CWV6/t+WrU7lXT8yKu2NMUz7lRz/0LvAew3tqntgjRvXp9z1dzEPVPXRk8ftlTdU/dv7cv8B7pgKen/l4e6dDTVLeiDnh6KvV8tepGjcN4fnpqb3f9Z9CD2uEJx3reUzjnq8UmHUb6U3Gs32+6J7daDegAEOQv5VrEUzccz0+9/YtnPY39C8d+secXoloMWl3zT2k13BjGcW/aEzb7B9r3N/Toq7pGd9HH2H8FKL0aA2A/V7M27VPW+hYYLPT0hZ77rbrxYk9ze25UfOirgnh6LHnTNK1pXam1H9T0xVFhNilGnVWjpZ6bpgBd3vMN/LS2/PhNw+3o/BDBBRnVCr5u8An6gZoQSqnlOEtNfUwzd+uqGp6njcWuMkaIV/dYlF1Pes5TyypeV92xZ4+/fBcC37FHiBsjuOydxVT73oinEOsOr3Yc+w4vOY7jLEWpjR/TJrr43ld1hUTJiyUwVG5Hc9ZzD3oCUUa1evtWsf4sPP6s1L4fx3kowLeHAYIg1O+l+xh9IoAUED0ATKXmkYCU0rzpXGwfBCvdTR4IK2HkELqFfCnqaeKeu8eV8GZVMxyi+PhSwpvKeVEA70HQOkB+lscQpgjpuS9ClmE0j0BPIaRto/wQXPEuJK0wpoPB3txCGhr2tDzq4UHPHXo0rFfSYV4PbqrOE6SWkP1JYFFL87Yb4GMpCZgmdyPs8F96uCQNDu3l9ka1as7Ga6NuJRPkLVDsEdwf9LRBD0drVPXnBgotkdMU6BEsCeAwdBhTZPXbQYXTm25YTgW3ST8myOWya6WwLGS/+qQNH9Tw2l0LQqa9fhjlhGAUHQSWRSO9M1rgsgfPAZOF113WbbGfj6QilySEQYHMIuWo6zfaKbCaKKijGLNBIUcwnRKeRVORpjF8Wn8OauySzjdvbN4biAQPUCP7FEb6TE/LqCdUrvpT2B57Dj1TyOBQKMQOeq8gtOrYNbDsTTq17cShMlDhAGjwHRV423yek2djgk8dh2dFCWwj8Lqgp4sA74is3onCdtdxAeSyaFJQaDOZVQfogtfrWBBVGP6nygR1FgqODp1BtOboIlArReZYqd3Yz7VY8ADMO2ADFqp3/Ap6eK/J6r36B3ru94AiQM+Neio8J3DGtUPOzGAz2HYgtDBg0/EKB1FiX0e3cPyXQIXPZDQLOQj15/qvSE4NWb3jv1unQnXPLei5Rz0EM1HY6xwBqw37B2TVASKaQCFRYtkrNAGKar/sOahyPwTKfsXu9SeHBLTkgU32eDWhSmqasKe9BxbL9/D4nCIUjPKJ/XjsuTbcT/Ts6heLKijVWV7I/fvQ4XcLZQeym6qg53teFMFmXIsscMwxZUMgZvxluKJWVbmogk7VoNa/DqhVFNm/3656bpfn3F4JbAqLUPvQvkQRcNSqmcsxSvgub+QUf0RDutngIM5cohNwfU4jwtktenL5+O/bn/bZfu+GbLnt1S4zgVXPKQKArZMq06ozKNW/WFJDiQWBTTnBOJ5ISB6hyrs9Q1WqHU6r6+qrgWQ1fYbQKM6huZZXQLU/M+df7ALoGf9K+1rj1QEiKUYHKFh+xa4B1ZysHi9QyX+XJmjz8CzhyspuNqKaMwCU7y9UI67UDGcB16IeYNW3Aqrj0fPqS6tmzL4v45qLH+ddjup8dFXZaWa1CXqw985JloIqvxyuOLC/J9ry7Dm7Zb8sobp3dTEMzmv7LbzD+3cxgoIQirNP1SXo4TmL1wKqRWNFHkdrstoYqX/PyuYw+v0LG66qAtKUWfcupgP3qhUZG8NflYa3zhrobBWlJzBWWDSDr0/4oJk12ZoeXZBfxfqzkoFP+YBUIo4zsm85ZwBUeRnVphfnLqWcqEkp1hIdZvUbpI2DLrLJxrP8rf57qlpf2K3hkBkZbW4sVKy7zCxbz76VNIAOcMs1aFLAZ6pDRPX3YA1/A6y2AOL4fFiNmDZtwcgjz0pRw2d2ONS3VuQ/GBrGSz5DKw4xrVGbthjWSj9LNxQ5x2MlALDqi4qz+2xLiLfnmNEa2sKj8KpVmTlSrdN8rOrzqg5RuhJ8ASxVWJM2rTKWVoJUHOerYWW/FKw6laXAeJTBqLoUNxjj9o3BTOxZIODinehKa9bE6e/7DXTvgOZsE9tvDSuQqGE/drWKtSitYLbyKqNxNz8Fm5bpXlQBF+YK9Ekop9OUQgBqQu2C7Nn+s7DyT9UAjTjxPdZJlWFFNSCXMbVanEgpqog05o2MlT8vrHJS8DGRCwSwgk0TPwjsN8BaoT4yFz/aT4a1HRSJ0CWscLBPJHIcd1OBxDIHVwIeF65jf3hzJY9dDAPWYoRWGx5HbPNjWF19fD4kLKzTKtr3UgL+ds9BGVRe43uo6TGsjMFvxlS7oriicKXCKo8rtQY6wME6YWVHQxWao+OYoFLgVpuTVhc7cA+SRBCSP5mDdd70uzBb0H+PcNKHwpPdD1kUYIj/Tr6jOwePs+hEfA8PK/xZdDgzaz+isWc0rlP/Sl0IK34C5WW1485g9qFH1C0G933gBcqCJ+iq8la7vf5VbxXqeU/aflIJ2AtTeZUtqr6M4KD32IYFUE48AI9Lnp25p0Ym6yHlAeLKv0FYN4sqjnCu62uqygGAJWKd/sgIa0s1acxfAIWbysbEtqmZypyb8AYeVmWUQOuK+Rv/GHZmAhWDmKO+/N+rHl1IhbebFRZVU+UU808TzBWAq/ZY562tinkPJ60NvgkvBZ1SFTruwzf6Jol2IDHmz8FqdIhRSW7o9GJQ3lvYaIKB07DooR2myJGug3oZVIm7EPNaxsHan7au1WkmPrhjVgGjUdbltOoc7PWo2nnX5fj4NGQGPOjIa8yFFEgSXmDDMBTHx4BPsLvXkDpMUUgAwGBX6VgX+K27TFiPS0sDnMNI4hqbNfsvEDY1b54rKKU2d7lae2gumkARhUnuZ29LjwJYJdU14DmnoF8KXdiun2I1pzsWRu6ZvqLShxiBpqboflL+8D4K0UVz8bNFWoj/6DHsCYR0U1P0HtBdzKs0qViiFqjyTAtd+UqXeJM1HQXzyGNauxIcVnoCzzSOKHiDF8HaaFiNhpP282AEY/VjJjnR0Q8kSFvqZq/r/8HrGUYQsPBp7/U/8eUZwRqdSp9rKE8+7hO5hEvUhXjBrC55OAt4K9n5eyrNAVNwpm3gzJ2tiSBN6fCUYlNGDvACKpJWXdjvGBfXmuaQwUPgqeiDmPMA6G/OmkwmEiR8bAi+c2sl3Ds30645KnmfOjqVeuhKNFdRjFS5NnDvxE8g3cAuKbKHDb5KwldweJZgdTqF8JjkRvNy1ikgFfpFQ1jNadyJuPE5WOzp6S+CEjw5L8JoWzI5E9Y5nufpT3GDI/IZ5WRfCrPWiTPpvmARkgTBcR7bPNcy5rQoCd7a+8i9+yfSA1ewcgcreLU/wM5gUmH47n5K6YoSrLUWOq0F0EjewgP6ZamgmjEjXqQ77gbWQ+AX3Gm6weD8GKs4clecHmWoXwlrk1IpdI5y1roPDz06Z7RA4eADsoTXyghXGO/H8K81vQPabnQiOEbchH10J9D4XTb78vqYVyxSD3geaWiElTSw+ZFzo284f2U/tsEwMz+sMZJ8DSvelmtbFqnWSZZhJU4oMpvV5yHuR+Hj2upHjdkZzSVDWIHNhKAqJDzeguP0m9rmYzrHKjysrfzh3o+bY0bQiHKhX9iHsBI/AKg30inTJlurT+B19WQfmg7sZdwNn1LgiG7LiQgG70Fzl47hn4u4QDLg5d5XuTPwOCpf8+Ct0KwG6RYUGmibF6UD/3bXa/SUg5qmJHPeWJcthHVfE1j9h5z2tronZpEw8hwDr6Rpx83eTXuvcDcL4SWsAnntSdJK76F8j86uXSc0Ui+1GtT4slBrYO2DKJaIQ9U0b9s/f6+9rCBfaYs5saS7U2sO6xYYRGahNh4COgTw6UIjPWkexi1dOMJQmr9bje7CmklrG8I64SRB46MxfA+r7lB2mrKTZXS4zGBNicAchqSvAmbBw4gsBeBEAD9QKur0OsQbeefMW6QENm/GDKyOkmry00WwKqJdrfnQPxaf9NDV+DbU0g7B3QqwTuvex4l5Zz3z93gM6zwvlcqyLc/ASmYrwrUP0o1B4AcfhwI/SUmCyRANyo1lB+vdEzgHK0aJ9Ag3JDWixtM6t96KZcEdPc+BN10vwruVYEXf6ObiX0AdnaMO1qbwHo9gXd8AKwlHhGuoNSLbkMUWSJTMZKeQt5Zh5V55adDQ23aya74dcV4TBk4UGAHRdHQ3JddHsKKZiTLwMHBUSqtfAeurlUAur1MYcKZkg37vdUyvhNYFMJ3PfZsCIgbmSUNQhNW9/Yxm3oUdlXI6mBuf2miE4G4gpsOOkQE5rQ9hXWTyrPAohulO0/5aWLdXmyx7qcV//vEIoi7c+bfTpGJp1VMTp+OYElfdweqdpUBEGPDdQ9hjRiPAcNdQUtrN6B0ffrBxv0Edu4yLGjys3r1F68qyzL2DVb0WVvE2WPFa3xfvxgb217N158R7y4x0cJMydcTQ7/n3ElZ/FCXY8BB4Sn0fklDDgEOxAng7uNsqZBbaAW+NJ7DmIWY0jQbWdXoG1gLB6vdXuQPBxZSTV3JN7mkBRTIkcWLCeojJa1QZxgTq6hJWUHPLZnUw2PwJX3VpWktVW+MgTGE0A+M6oackReC86sISDysNrPoK1od5Cu2eZLB2x5tgZTwkOoE+Zpew8u5YhMd0O44s1BLAGkgeRQro2CJafXX4kHeDCZxsKB0ohjpEZXVWXk4/jtP6dC4mgGZgmgqPmsCqHsOaFQug+csKM8ajf1k2s/LxOVJ6LpV1lGClx3QcB2fP9t24eXLzAFZKxEkzVq1G7SoPZrePkdCTNRqVD07tuxg6S8yCUEu7rFMQ3H0Aa/2gnKAUasnyruN+mRCL0mtA7HzQJQjP1H2YjeKlUCyAOvRt3S5rAqF/lzW0E4ELoIfy9EO0lEUiF0AINcd5Z4ZPIdzddowNRF4Ki62rPAqw9i+Etc0rhjqsMXh5vDWcR8yiILCn4XwoDZ4o7qSnJFcO1lVlsM4/5hDW1no8m0sdNP6K2+TcXV+AFxh+fTcnrQGsNpQbBC/DyooXwZqO9xE/Ly+UEV0ZPta2Htiae/nzsUjm8zLoANV6iRksD3ARmglnz2F9vOPbmyW4IaxLqAR4XFCHbix3DHbNeFAg9ZRlQK85t/p1CGtTgNWbrDu/zoRnSRe8WFXIZQ3FKYNY2C2CDHJgs7wSCGANWUsQoCHayGvKWVpYff7U6etNRj5Gl8AK7mQY+vVBF3O7IbwOZ2Gg2DFI9hhWH6DFPOTldL8sRYg0EMCZE+Va0N/eyJ+jWVCkbjqxBFTQJfmCLCKldlnT1mEMziZLPayzUzv3aOTdeTF6bihPmjibfA0kdY0W7JrFPnVAzK1gPIZVCzxvWlYmmmmN69yV0H5UhQlf99x1zkQcasrDAhGs4MQP8MMewyshrBi4qL3V97CyC4VWCrKyNOiyByTPw4phbsbgC7XjOiWliC7X+BhW/x6l8oshY62YSmSZbkBx5Zf+BDietJbYHmRXAvmOYAVwsL6iM5l3F4W1SsT+MJDWqKjlHtU6TUlwh8UhQuWRCas4nNbXfkQEK38Iax+kQeA9VCk8yPPaNkxa4RIuuUs7quLKMBxLNSaT2ZmmNXrNkAkEUZhJYjlETbOUrclSfdu0YJ1zWNkVrIENMsXfPM7/JO4nD60pFhU1VWu9FEvnAgl4aLKwfcecXMFNYnmKVbNnVqgUGGGQFaqGEdZpKtRPxHWbSb32NiE+kVN2iAFjfA6pK1hZsUxpNfNL64ChrdO8JL6Hu9u+qF223vmzEaDnYO3iJHIpsof12CovYnWJ+ATWZS65a9wPpDi5egSrdPGkdGXSgzNO2aoNb+7IlIUwrGyLa2Oj4gBjIKNjMTBBsBR+rpVUl5YiBqqiAOs9VjH6u9XZBJUsw2pHLqqHwjwXzlgx3ZLBKuNpcbo0MeI9PLZG1m6VYG0uYQ3cJvQear38QeBKhWSbsSr4OTLlQqgiKEoowMqicoSYv0UEpeBM8YsJG3MxIE7OThIqlUIdXR07tWHC2VkoCn2LUMDxzSenBO5WfkyBWuJCowISjp43npmYsrUfsSekq6iChAoLSt+Mj0uwSlM2l1fz1Xe8elxAkCDPCzMJPdVkwLHmQjXhvTRJQQGSkmZiUC0eLjjGottRpZ4Qboqh92lacehzJ7kOrab+uNyrmJWXVldrFrMRjsFB+DGuDnsMXt/oVUvzkhOalWdmhsA3asEyn1j3F9AWuhudXcKMNBLO65u05fW5tciOppMukF2xoGAtX/SiSX0tCrcPUk92NUu2Dn1bZcOn6U+sKdVTYoWPf4AOOXUR6ok+fb+L78d5HOc5cB8BFHp1XRXDSvoBZ2zCBZWLzrZUPjuIEat903cGf+U89HOKhtedgJ+KUYoQViH0sTwmQIqnw5Ub9dqjZ1bdWlABUZEFq5vSMhnFyAC3U7NpPe6uKy0GxyixqlvX+SyxrsU2xxFlu66nLyxvgiXbWT73zCyx7gSC+9Xkm4Kv7e/Go0tz/zKulb11mrYn0qLxq0BrMvGqzucXXczLMA/0ry9HuBdX0qiogKHhLJ85gMffMoPl1fNfKQXAL8smXnhPhl+O6vTrJN6cK9ZxSTV8YZEGtRVYFotmklwtfBGEDyNNEhduMtqPAv/Doik84RK7+awUHt6zLhxLShLcd7b7XwRXrgvHipM68sWFS5ClXj+F+jP1+iDZ8II1Py5/8d+uFvLTdyuvbwLm8n9jplh7ns6OQmozZw5D+7X+zUXGqcvNFU1Dyzjpkq3XJvbhcydI/rKw4pqBaYBKqdJkCvD3lhxX0X6tgpWrbNZla7AAqt3V7Pg5X19QdNWXwKZsqDtSCZTz1YRWjNksOa5H13zhGqHagHuYaoDlOgFIuGZ2ixYZ/LJcXlTbIUNVLBdrW1lc1S5KCw1/KQLrYWC1c2aC1N49MkF1aRVNVAS0YvnXsrgkqgXCND+uBmQ02VdkSRh5klvN//bxj6tj5ytcH8+vOo4K+cy+B4g5nMuqmv29S45T/O5YCstbvoTc03K6R2F/jEOhJvg7F3Oml+6Gcx/zfQOW/kVMiRTBueQaVp6S5oLUf5uS5XqDq70gbKgdXxhcwymfKLAlTbAPulrob4HWBOBoqcp8vxysRXyFF0oWb99lbrpGygc0OoT3h0OLe+Xg/3H20anGfDMW3Cunfg2jByrBsfI+W9Z9lmI/ZmE2O9Q7v7I/yY7d7P5OWmZ40/ZiKezFBCiftG/Ia9dQJMO3j7mOFas6cJ51kCup3rTxc/2JzW2PFR8KIcAkzzCch5pznQqSKt62b4gB9pAi30kSN4uiEjda8Kf5g8gBM7stUxZM4R6vpRF7vBVUbbq0Acw3zqNtJHHvvGPX9YPdH9L0xpRi18V7sygMfiCqesc89lbvCAcFKpcdN+YdS0I7jiPtLUv7Ix9LvH+o/f/5+zS9mNRS3pFUD/59NRtc/VxsgUQWVQyBWNpc1m32/L/yfrfid2olNO0GwSMtA47c/af3YtKijrqGPiRgJC838H2wPfNv21BuYajSmJxsJXr9PgQOC8lwpjNufQpyu0hxJbqf9e4fsaU0bV09A54nTpy1i76856Zhek44M1UpAK7ejvgXQXVR79t2peza/wdV7+DeCgaHd+bowPHsBr5U4IM2U6hpXh+35/pf0J4VVSU+aktpu+WyHbQvxvT/AWkgf1XwfGULAAAAAElFTkSuQmCC';
