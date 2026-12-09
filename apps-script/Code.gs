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
  stops: 'Unsubscribed',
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
  stops: ['Time', 'Client email', 'Sites', 'How', 'Test'],
};

const TAB_COLS = {};
TAB_COLS[TAB.units] = COLS.units;
TAB_COLS[TAB.responses] = COLS.responses;
TAB_COLS[TAB.cases] = COLS.cases;
TAB_COLS[TAB.log] = COLS.log;
TAB_COLS[TAB.settings] = COLS.settings;
TAB_COLS[TAB.testClients] = COLS.testClients;
TAB_COLS[TAB.stops] = COLS.stops;

const SAMPLE_ROUND = 'TEST';
// The site a sample email asks about. A plain office name, so the sample reads like a real client email.
// Site name in sample emails (Settings > Sample site name). Reads like a client's site, as abhi asked.
const SAMPLE_UNIT = 'Test Client Site';
const LOGO_CID = 'stalwartlogo';
const EMAIL_FONT = 'font-family:Arial,Helvetica,sans-serif;';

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

// The subject clients see in their inbox (Settings > Email subject). abhi chose it, without the site name.
const DEFAULT_SUBJECT = 'Your feedback on our security service';

const SETTINGS = [
  ['Form link', '', 'Address of the feedback page on Cloudflare, for example https://client-feedback.yourname.workers.dev. Every email links here.'],
  ['Client list file', '1dqs2cWfjPGRXt_ARdW-V_LyhHfJ1qNu1S3pWOXpT5t4', 'The Google Sheet with the Pilot list tab (file id or link). Units are read from it when a round starts.'],
  ['Sender name', 'Stalwart Group', 'Name clients see on the email. Keep it short, so Gmail shows it in full. The address is your own.'],
  ['Email subject', DEFAULT_SUBJECT, 'Subject of client emails. You can add {site} to name the site (or "your 3 sites" for a client with several). Reminders start with "Reminder: ".'],
  ['Signed by', '', 'Name and designation at the end of client emails, comma separated, for example: Abhishek H G, Manager - Client Services. Blank means Client Care Team.'],
  ['Reply-to email', '', 'Where client replies go. Blank means your own address.'],
  ['Case owner emails', '', 'Who gets new case alerts, comma separated. Blank means you. The first one is the default case owner.'],
  ['Escalation emails', '', 'Who hears when a case misses its deadline or a client says it is not fixed. Blank means the case owners.'],
  ['Dashboard users', '', 'Who may open the dashboard besides you: emails, comma separated, for example your manager. They sign in at the dashboard link with that address: a sign-in link is emailed to them.'],
  ['Dashboard link', '', 'Address of the dashboard page, for example https://client-feedback.yourname.workers.dev/dashboard. Case alert emails link to it.'],
  ['Office phone', '', 'Shown to clients on the page and in emails.'],
  ['Urgent phone', '', 'Shown on the urgent issue page and in emails.'],
  ['Company address', '', 'Office address in small print at the bottom of client emails. Blank leaves it out.'],
  ['Test mode', true, 'While ticked, nothing is emailed to real clients: a round goes only to the dummy addresses in the Test clients tab. Untick it to go live.'],
  ['Test email', '', 'Where sample emails and test alerts go. Blank means you.'],
  ['Sample email also to', '', 'Others who should get the sample email as a client would, for example your manager, comma separated. Each gets their own link, and their answers are saved as test data. Emptied after sending, so each person gets it once.'],
  ['Sample site name', SAMPLE_UNIT, 'Site name in sample emails. Real emails use each client\'s own site name from the client list.'],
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
let CASES_URL_ = '';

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
  ensureTab_(TAB.stops, COLS.stops, 7);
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
  [TAB.cases, TAB.responses, TAB.units, TAB.log, TAB.settings, TAB.testClients, TAB.stops].forEach(function (name) {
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
  setColFormat_(TAB.stops, ['Time'], dt);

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
  const me = testAddress_(s);
  const others = list_(s['Sample email also to']).filter(function (x, i, all) {
    return x.toLowerCase() !== me.toLowerCase() && all.indexOf(x) === i;
  });
  const to = [me].concat(others);
  to.forEach(function (addr) { sendSample_(s, addr); });
  if (others.length) setSetting_('Sample email also to', '');
  notify_('A sample email for "' + sampleUnit_(s) + '" went to ' + to.join(', ') + '. ' +
    (others.length ? 'Settings > Sample email also to is empty again, so they get it only once. ' : '') +
    'Try a Poor rating to see a case open. Sample answers and cases are marked Test.');
}

// One sample email to one address, with its own link, for one sample site.
function sendSample_(s, to) {
  const now = new Date();
  const units = table_(TAB.units);
  const base = {
    Round: txt_(SAMPLE_ROUND), 'FO / manager': 'Test FO', 'Client name': sampleName_(to), 'Client email': to,
    Phone: '', Added: now, 'Email status': 'Sent', Sent: now, Test: true,
  };
  const row = Object.assign({}, base, { 'Site code': 'TEST-1', Unit: sampleUnit_(s), 'Link id': newId_('L') });
  append_(units, row);
  mail_(s, requestEmail_(s, [row], false, false), true);
}

function sampleUnit_(s) {
  return str_(s['Sample site name']).slice(0, 120) || SAMPLE_UNIT;
}

// A sample shows its reader exactly what a client sees: no [TEST] in the subject and no test note on the page.
// Its answers and cases are still saved as test data, and the team's own alerts still say [TEST].
function showsTest_(row) {
  return row['Test'] === true && String(row['Round']) !== SAMPLE_ROUND;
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
  const stopped = stoppedEmails_();
  const withEmail = all.filter(function (u) { return EMAIL_RE.test(u.email); });
  const ready = withEmail.filter(function (u) { return !isStopped_(stopped, u.email); });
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
    (all.length > withEmail.length ? ' ' + (all.length - withEmail.length) + ' units have no email yet and are left out.' : '') +
    (withEmail.length > ready.length ? ' ' + (withEmail.length - ready.length) +
      ' units are left out because the client unsubscribed (see the Unsubscribed tab).' : '') +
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
  const stopped = stoppedEmails_();
  let budget = Math.min(num_(s['Emails per run'], 20), MailApp.getRemainingDailyQuota() - 20);
  Object.keys(groups).forEach(function (id) {
    if (budget <= 0) return;
    const rows = groups[id];
    if (isStopped_(stopped, rows[0]['Client email'])) {
      rows.forEach(function (r) { setCells_(units, r._row, { 'Email status': 'Unsubscribed' }); });
      return;
    }
    budget--;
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
  const stopped = stoppedEmails_();
  let budget = Math.min(num_(s['Emails per run'], 20), MailApp.getRemainingDailyQuota() - 20);
  Object.keys(groups).forEach(function (id) {
    const rows = groups[id];
    if (budget <= 0) return;
    if (rows.some(function (r) { return r['Reminded']; })) return;
    if (isStopped_(stopped, rows[0]['Client email'])) return;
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
    if (mail_(s, confirmEmail_(s, c, showsTest_(c)), test)) {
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
    const running = s['Round status'] === ROUND.sending || s['Round status'] === ROUND.paused;
    deleteWhere_(TAB.units, function (r) {
      const live = r['Round'] === s['Round name'] && running;
      return (!live || r['Test'] === true) && old(r['Added'], r['Test'] === true);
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
      case 'stop': return stop_(p);
      case 'dashLink': return dashLink_(p);
      case 'dashSignIn': return dashSignIn_(p);
      case 'dash': return dash_(p);
      case 'dashSignOut': return dashSignOut_(p);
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
  const sample = mine[0]['Round'] === SAMPLE_ROUND;
  return ok_({
    closed: !sample && isClosed_(s, mine[0]['Round']),
    test: showsTest_(mine[0]),
    units: mine.map(function (r) {
      return { code: String(r['Site code']), name: String(r['Unit']), rating: String(r['Rating'] || '') };
    }),
    phoneOnFile: mask_(mine[0]['Phone']),
    stopped: p.stop === true && isStopped_(stoppedEmails_(), mine[0]['Client email']),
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
  created.forEach(function (c) { safeAlert_(s, c); });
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
  safeAlert_(s, created);
  return ok_({ urgentPhone: str_(s['Urgent phone']) });
}

// The Unsubscribe link in client emails opens the page, and only the button there lands here, because email
// security scanners open links. The address goes on the Unsubscribed tab, and no feedback email or reminder goes
// to it again, in this round or later ones. Emails about a case the client raised still go.
function stop_(p) {
  const t = id_(p.t, 'L');
  if (!t) return fail_('link');
  if (!rate_('stop:' + t, 10, 600)) return fail_('busy');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const mine = table_(TAB.units).rows.filter(function (r) { return r['Link id'] === t; });
    if (!mine.length) return fail_('link');
    const email = str_(mine[0]['Client email']).toLowerCase();
    if (!isStopped_(stoppedEmails_(), email)) {
      append_(stopTable_(), {
        Time: new Date(), 'Client email': safe_(email),
        Sites: safe_(mine.map(function (r) { return String(r['Unit']); }).join(', ')),
        How: 'Unsubscribe link', Test: mine[0]['Test'] === true,
      });
    }
  } finally {
    lock.releaseLock();
  }
  return ok_({});
}

// Addresses on the Unsubscribed tab, in lower case. Clients add themselves with the Unsubscribe link; the team can
// also type an address there, for example when a client asks by phone or replies "stop".
function stoppedEmails_() {
  const out = {};
  if (!book_().getSheetByName(TAB.stops)) return out;
  table_(TAB.stops).rows.forEach(function (r) {
    list_(r['Client email']).forEach(function (e) { out[e.toLowerCase()] = true; });
  });
  return out;
}

function isStopped_(stopped, email) {
  return Boolean(stopped[str_(email).toLowerCase()]);
}

// The Unsubscribed tab, created here too in case the newest code was pasted without running Set up or repair.
function stopTable_() {
  ensureTab_(TAB.stops, COLS.stops, 7);
  return table_(TAB.stops);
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

// ---------------------------------------------------------------------------
// The dashboard on our own address (.../dashboard/), signed in with an email link
// ---------------------------------------------------------------------------
// The page asks for a work email. If the address may open the dashboard (you, or Settings > Dashboard users),
// it gets a sign-in link that works once, for 15 minutes. Pressing Continue on the link signs that browser in
// for 30 days; the Worker keeps the session in a cookie that page scripts cannot read. Links and sessions are
// stored only as SHA-256 hashes in Script Properties. Every sign-in request gets the same answer, so nobody can
// find out which addresses are allowed.

const DASH_LINK_MINUTES = 15;
const DASH_SESSION_DAYS = 30;

function dashLink_(p) {
  const email = str_(p.email).toLowerCase();
  if (email.length > 200 || !EMAIL_RE.test(email)) return fail_('email');
  if (!rate_('dash-link:' + email, 5, 3600) || !rate_('dash-link', 50, 3600)) return ok_();
  const s = settings_();
  if (!canView_(email, s)) return ok_();
  const k = token_();
  props_().setProperty('DL_' + hash_(k), JSON.stringify({ e: email, x: Date.now() + DASH_LINK_MINUTES * 60000 }));
  mail_(s, signInEmail_(s, email, formBase_(s) + '/dashboard/?k=' + k), false);
  return ok_();
}

function dashSignIn_(p) {
  const k = tok_(p.k);
  if (!k) return fail_('link');
  if (!rate_('dash-signin', 120, 600)) return fail_('busy');
  const props = props_();
  const key = 'DL_' + hash_(k);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  let raw;
  try {
    raw = props.getProperty(key);
    if (raw !== null) props.deleteProperty(key); // a link works once
  } finally {
    lock.releaseLock();
  }
  const rec = parse_(raw);
  if (!rec || !(rec.x > Date.now()) || !canView_(rec.e, settings_())) return fail_('link');
  const session = token_();
  props.setProperty('DS_' + hash_(session), JSON.stringify({ e: rec.e, x: Date.now() + DASH_SESSION_DAYS * DAY }));
  pruneTokens_();
  return ok_({ session: session, email: rec.e });
}

/** The dashboard's numbers, for a signed-in viewer who is still allowed. Kept for a minute, unless asked fresh. */
function dash_(p) {
  const who = dashUser_(p.session);
  if (!who) return fail_('signin');
  const s = settings_();
  if (!canView_(who, s)) return fail_('signin');
  const cache = CacheService.getScriptCache();
  let data = p.fresh === true ? null : parse_(cache.get('dash-data'));
  if (!data) {
    data = dashboardData_(s);
    const json = JSON.stringify(data);
    if (json.length < 90000) cache.put('dash-data', json, 60);
  }
  data.viewer = who;
  return ok_({ data: data });
}

function dashSignOut_(p) {
  const k = tok_(p.session);
  if (k) props_().deleteProperty('DS_' + hash_(k));
  return ok_();
}

function dashUser_(session) {
  const k = tok_(session);
  if (!k) return '';
  const rec = parse_(props_().getProperty('DS_' + hash_(k)));
  return rec && rec.x > Date.now() && rec.e ? String(rec.e) : '';
}

/** Removes sign-in links and sessions that have run out. */
function pruneTokens_() {
  const props = props_();
  const all = props.getProperties();
  const now = Date.now();
  Object.keys(all).forEach(function (key) {
    if (!/^D[LS]_/.test(key)) return;
    const rec = parse_(all[key]);
    if (!rec || !(rec.x > now)) props.deleteProperty(key);
  });
}

function signInEmail_(s, email, link) {
  const html = emailFrame_(s, {
    preheader: 'Your sign-in link for the client feedback dashboard. It works once, for ' + DASH_LINK_MINUTES + ' minutes.',
    title: 'Sign in to the dashboard',
    footer: 'You received this email because someone asked to sign in to the client feedback dashboard with this address.',
    body: '<p style="margin:0 0 20px">Tap the button to open the client feedback dashboard on this device.</p>' +
      '<p style="margin:0 0 20px;text-align:center">' + pillButton_(link, 'Open the dashboard') + '</p>' +
      '<p style="margin:0;font-size:14px;color:#4b5563">The link works once, for ' + DASH_LINK_MINUTES + ' minutes. ' +
      'If you did not ask for it, you can ignore this email.</p>' + copyLink_(link),
  });
  const text = 'Open the client feedback dashboard: ' + link + '\n\nThe link works once, for ' + DASH_LINK_MINUTES +
    ' minutes. If you did not ask for it, you can ignore this email.';
  return { to: email, subject: 'Sign in to the client feedback dashboard', html: html, text: text, internal: true };
}

/** 64 hex characters from two random UUIDs. */
function token_() {
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').toLowerCase();
}

function tok_(v) {
  const s = String(v || '');
  return /^[0-9a-f]{64}$/.test(s) ? s : '';
}

function hash_(text) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}

function props_() {
  return PropertiesService.getScriptProperties();
}

function parse_(raw) {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (err) {
    return null;
  }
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
  const t = handle_(TAB.log);
  append_(t, { Time: new Date(), Case: caseNo, Who: safe_(who), What: what, Detail: safe_(text_(detail, 1000)) });
}

// ---------------------------------------------------------------------------
// Emails
// ---------------------------------------------------------------------------

/** The one place that sends email. In Test mode only internal and test addresses get mail. */
function mail_(s, msg, isTest) {
  const to = list_(msg.to);
  if (!to.length) return false;
  if ((isTestMode_(s) || isTest) && !msg.internal) {
    // Test emails go only to the team, the dummy test clients and people who were sent a sample.
    const lower = function (x) { return String(x).toLowerCase(); };
    let internal = [testAddress_(s)].concat(owners_(s), escalation_(s), testClientEmails_()).map(lower);
    const inside = function () { return to.every(function (x) { return internal.indexOf(lower(x)) >= 0; }); };
    if (!inside()) internal = internal.concat(sampleEmails_());
    if (!inside()) {
      console.warn('Not sent while in test mode: ' + msg.subject);
      return false;
    }
  }
  const opts = {
    to: to.join(','),
    subject: msg.subject,
    htmlBody: msg.html,
    body: msg.text,
    name: str_(s['Sender name']) || 'Stalwart Group',
  };
  const replyTo = msg.replyTo || str_(s['Reply-to email']);
  if (replyTo) opts.replyTo = replyTo;
  const images = inlineImages_(msg.html);
  if (Object.keys(images).length) opts.inlineImages = images;
  MailApp.sendEmail(opts);
  return true;
}

// Pictures that travel inside client emails (inline images), so mail apps show them without loading anything
// from the web: the logo and the four rating faces.
function inlineImages_(html) {
  const out = {};
  const re = /cid:([a-z0-9]+)/g;
  let m;
  while ((m = re.exec(String(html || '')))) {
    const id = m[1];
    const b64 = id === LOGO_CID ? LOGO_PNG_B64 : FACE_PNG_B64[id];
    if (b64 && !out[id]) out[id] = Utilities.newBlob(Utilities.base64Decode(b64), 'image/png', id + '.png');
  }
  return out;
}

function requestEmail_(s, rows, reminder, isTest) {
  const link = formBase_(s) + '/?t=' + rows[0]['Link id'];
  const units = rows.map(function (r) { return String(r['Unit']); });
  const single = units.length === 1;
  const where = single ? units[0] : 'your ' + units.length + ' sites';
  const urgentPhone = str_(s['Urgent phone']);
  const hours = num_(s['Hours to act on a case'], 48);
  const subject = (isTest ? '[TEST] ' : '') + (reminder ? 'Reminder: ' : '') +
    (str_(s['Email subject']) || DEFAULT_SUBJECT).replace(/\{site\}/g, where).slice(0, 200);
  const sign = signature_(s);
  const thanks = 'Thank you for your continued trust in Stalwart.';
  const nudge = 'This is a gentle reminder, in case our earlier email was missed.';
  const dear = 'Dear ' + (greetingName_(rows) || 'Sir/Madam') + ',';
  const promise = 'If you raise a concern, our team will call you within ' + hours + ' hours to discuss the next steps.';

  let choose;
  if (single) {
    // A row of four faces: one tap opens the page with that rating already chosen.
    const face = function (r, label) {
      return '<td align="center" width="25%" style="padding:0 4px">' +
        '<a href="' + esc_(link + '&r=' + r) + '" style="display:block;padding:12px 2px 10px;border:1px solid #dadce0;' +
        'border-radius:8px;background:#ffffff;color:#1f2933;text-decoration:none;' + EMAIL_FONT +
        'font-size:13px;font-weight:bold;text-align:center">' +
        '<img src="cid:face' + r + '" alt="" width="40" height="40" ' +
        'style="display:block;margin:0 auto 6px;border:0;width:40px;height:40px">' + label + '</a></td>';
    };
    choose = '<p style="margin:0 0 18px">' + thanks + ' Please tap one option below to rate our security service at <b>' +
      esc_(units[0]) + '</b>. ' +
      'We read every response.</p>' +
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="table-layout:fixed"><tr>' +
      face(4, 'Excellent') + face(3, 'Good') + face(2, 'Average') + face(1, 'Poor') + '</tr></table>';
  } else {
    const line = function (txt, color) {
      return '<tr><td style="padding:3px 0;' + EMAIL_FONT + 'font-size:15px;line-height:1.5;color:' + color + '">' + txt + '</td></tr>';
    };
    const shown = units.slice(0, 15).map(function (u) { return line('&bull;&nbsp; ' + esc_(u), '#1f2933'); }).join('');
    const more = units.length > 15 ? line('and ' + (units.length - 15) + ' more', '#4b5563') : '';
    choose = '<p style="margin:0 0 14px">' + thanks + ' We would value your feedback on our security service at these sites. ' +
      'We read every response.</p>' +
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">' +
      '<tr><td style="background:#f6f8fa;border-radius:8px;padding:12px 18px">' +
      '<table role="presentation" cellpadding="0" cellspacing="0" border="0">' + shown + more + '</table></td></tr></table>' +
      '<p style="margin:22px 0 0;text-align:center">' + pillButton_(link, 'Give feedback') + '</p>';
  }
  const urgent = 'For an urgent security issue, please ' + (urgentPhone ? 'call ' + esc_(urgentPhone) + ' or ' : '') +
    '<a href="' + esc_(link + '&urgent=1') + '" style="color:#1c2e51">report it here</a>.';
  const html = emailFrame_(s, {
    preheader: reminder ? 'A gentle reminder: it takes less than a minute to share your feedback.' :
      thanks + ' It takes less than a minute to share your feedback.',
    // The heading most service companies use. The site is named in the first sentence below it.
    title: 'We value your feedback',
    stopLink: link + '&stop=1',
    body: '<p style="margin:0 0 14px">' + esc_(dear) + '</p>' +
      (reminder ? '<p style="margin:0 0 14px">' + nudge + '</p>' : '') +
      choose +
      infoBox_(promise) +
      '<p style="margin:16px 0 0;font-size:14px;color:#4b5563">' + urgent + '</p>' +
      sign.html + copyLink_(link),
  });
  const text = dear + '\n\n' + (reminder ? nudge + '\n\n' : '') +
    thanks + ' We would value your feedback on our security service at ' + (single ? units[0] : 'these sites: ' + units.join(', ')) +
    '. Please tell us here. It takes less than a minute:\n' + link +
    '\n\n' + promise + '\n' +
    'For an urgent security issue, please ' + (urgentPhone ? 'call ' + urgentPhone + ' or report it here: ' : 'report it here: ') +
    link + '&urgent=1\n\n' + sign.text + '\n\n' + footerText_(s) + '\nUnsubscribe: ' + link + '&stop=1';
  return { to: rows[0]['Client email'], subject: subject, html: html, text: text };
}

function confirmEmail_(s, c, isTest) {
  const link = formBase_(s) + '/?c=' + c['Confirm id'];
  const on = c['Opened'] instanceof Date ? ' on ' + Utilities.formatDate(c['Opened'], TZ, 'd MMM') : '';
  const subject = (isTest ? '[TEST] ' : '') + 'Is it fixed? Your feedback on ' + c['Unit'];
  const sign = signature_(s);
  const ask = '. Our team has acted on it. Could you please confirm whether it is fixed now?';
  const dear = 'Dear ' + (greetingName_([c]) || 'Sir/Madam') + ',';
  const html = emailFrame_(s, {
    preheader: 'Our team has acted on the issue you reported. Please confirm whether it is fixed.',
    title: 'Is the issue at ' + esc_(c['Unit']) + ' fixed?',
    sub: 'One tap tells us.',
    body: '<p style="margin:0 0 14px">' + esc_(dear) + '</p>' +
      '<p style="margin:0 0 14px">Thank you for letting us know about the issue at <b>' + esc_(c['Unit']) + '</b>' +
      esc_(on) + esc_(ask) + '</p>' +
      '<p style="margin:22px 0 0;text-align:center">' + pillButton_(link + '&a=yes', 'Yes, it is fixed') +
      pillButton_(link + '&a=no', 'No, not yet', true) + '</p>' +
      sign.html,
  });
  const text = dear + '\n\nThank you for letting us know about the issue at ' + c['Unit'] + on + ask +
    ' Please tell us here:\n' + link + '\n\n' + sign.text + '\n\n' + footerText_(s);
  return { to: c['Client email'], subject: subject, html: html, text: text };
}

// Client emails follow the style of large companies' service emails: a light grey page, a white card with the
// logo, the question and a short subline centred on top, the text left-aligned, buttons centred, and the small print
// centred under the card (services, why the client got the email, Unsubscribe, company). Tables keep the layout in
// Outlook too. o: { preheader, title, sub, body, stopLink }; title, sub and body are HTML.
function emailFrame_(s, o) {
  const logo = '<img src="cid:' + LOGO_CID + '" alt="Stalwart" width="120" height="38" ' +
    'style="display:block;margin:0 auto;border:0;width:120px;height:38px">';
  const small = 'font-size:12px;line-height:1.6;color:#6b7280;';
  const address = str_(s['Company address']);
  const links = (o.stopLink ? '<a href="' + esc_(o.stopLink) + '" style="color:#6b7280">Unsubscribe</a> &nbsp;|&nbsp; ' : '') +
    '<a href="https://stalwartgroup.com/" style="color:#6b7280">stalwartgroup.com</a>';
  return preheader_(o.preheader) +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f1f3f5" ' +
    'style="background:#f1f3f5"><tr><td align="center" style="padding:28px 12px">' +
    '<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" ' +
    'style="width:100%;max-width:600px;background:#ffffff;border:1px solid #e3e7ec;border-radius:10px">' +
    '<tr><td align="center" style="padding:30px 28px 24px;' + EMAIL_FONT + 'text-align:center">' + logo +
    '<div style="margin:20px 0 0;font-size:24px;line-height:1.3;color:#1c2e51">' + o.title + '</div>' +
    (o.sub ? '<div style="margin:8px 0 0;font-size:15px;line-height:1.5;color:#6b7280">' + o.sub + '</div>' : '') +
    '</td></tr>' +
    '<tr><td style="padding:0 28px"><div style="border-top:1px solid #e6eaef;font-size:0;line-height:0">&nbsp;</div></td></tr>' +
    '<tr><td style="padding:24px 28px 30px;' + EMAIL_FONT + 'font-size:15px;line-height:1.6;color:#3c4043;text-align:left">' +
    o.body + '</td></tr></table>' +
    '<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px">' +
    '<tr><td align="center" style="padding:20px 20px 2px;' + EMAIL_FONT + 'font-size:13px;line-height:1.6;color:#1c2e51;' +
    'text-align:center">Security Services &middot; Facilities Management &middot; Staffing Solutions &middot; Intelisenz</td></tr>' +
    '<tr><td align="center" style="padding:10px 20px 4px;' + EMAIL_FONT + small + 'text-align:center">' +
    esc_(o.footer || footerText_(s)) + '</td></tr>' +
    '<tr><td align="center" style="padding:6px 20px 0;' + EMAIL_FONT + small + 'text-align:center">' + links + '<br>' +
    '&copy; ' + new Date().getFullYear() + ' Stalwart People Services India Limited' +
    (address ? '<br>' + esc_(address) : '') + '</td></tr></table>' +
    '</td></tr></table>';
}

// The grey line mail apps show after the subject in the inbox list. Hidden in the email itself; the spacer
// characters after it stop mail apps from running on into the text of the email.
function preheader_(text) {
  if (!text) return '';
  return '<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;' +
    'mso-hide:all;color:#f1f3f5">' + esc_(text) + new Array(41).join('&#847;&zwnj;&nbsp;') + '</div>';
}

function footerText_(s) {
  return 'You received this email because Stalwart provides security services at your site. ' +
    'Your answers are used only to improve our service and are kept for ' + num_(s['Keep data for days'], 90) + ' days.';
}

// Words in the client list that are titles or roles, not first names.
const NOT_NAMES = ['mr', 'mrs', 'ms', 'miss', 'dr', 'sir', 'madam', 'md', 'shri', 'smt', 'sri', 'admin', 'manager',
  'senior', 'assistant', 'deputy', 'head', 'security', 'spoc', 'team', 'helpdesk', 'desk', 'office', 'president',
  'secretary', 'treasurer', 'member', 'store', 'property', 'specialist', 'facility', 'facilities', 'client', 'test',
  'association', 'society', 'owners', 'welfare', 'general', 'officer', 'executive', 'supervisor', 'chairman', 'committee'];

// "Dear Gururaj," only when a first name in the client list also starts a part of the email address
// (Gururaj Shetty, gururaj.shetty@...), so an email never greets the wrong person: the list often names someone
// who does not own the address, or several people. Otherwise the email says "Dear Sir/Madam,".
function greetingName_(rows) {
  for (let i = 0; i < rows.length; i++) {
    const parts = str_(rows[i]['Client email']).toLowerCase().split('@')[0].split(/[^a-z]+/).filter(Boolean);
    const people = str_(rows[i]['Client name']).replace(/\([^)]*\)?/g, ' ').split(/[,&\/;]+/);
    for (let j = 0; j < people.length; j++) {
      const first = people[j].toLowerCase().split(/[^a-z]+/).filter(function (w) {
        return w && NOT_NAMES.indexOf(w) < 0;
      })[0] || '';
      if (first.length < 4) continue;
      if (parts.some(function (p) { return p.indexOf(first) === 0; })) return first.charAt(0).toUpperCase() + first.slice(1);
    }
  }
  return '';
}

// The sample greets its reader by the first part of their address (abhishek.hg@ gives "Dear Abhishek,"), the way a
// client whose listed name matches their address is greeted. A handle with digits (abhishekhg19@) is not a name,
// so that reader gets "Dear Sir/Madam,".
function sampleName_(email) {
  const first = str_(email).toLowerCase().split('@')[0].split(/[._+-]+/).filter(Boolean)[0] || '';
  const ok = /^[a-z]{4,}$/.test(first) && NOT_NAMES.indexOf(first) < 0;
  return ok ? first.charAt(0).toUpperCase() + first.slice(1) : 'Test client';
}

// The sign-off: the person in Settings > Signed by (name, then designation, comma separated), the company, the office phone.
function signature_(s) {
  const named = str_(s['Signed by']).split(',').map(function (x) { return x.trim(); }).filter(Boolean);
  const lines = (named.length ? named : ['Client Care Team']).concat(['Stalwart People Services India Limited']);
  const phone = str_(s['Office phone']);
  if (phone) lines.push('Phone: ' + phone);
  return {
    html: '<p style="margin:24px 0 0">Warm regards,<br><b style="color:#1f2933">' + esc_(lines[0]) + '</b><br>' +
      lines.slice(1).map(esc_).join('<br>') + '</p>',
    text: 'Warm regards,\n' + lines.join('\n'),
  };
}

// For mail apps that block buttons: the same personal link as plain text.
function copyLink_(link) {
  return '<p style="margin:22px 0 0;font-size:13px;line-height:1.5;color:#6b7280">If the buttons do not work, ' +
    'copy this link into your browser:<br><a href="' + esc_(link) + '" style="color:#1c2e51;word-break:break-all">' +
    esc_(link) + '</a></p>';
}

function infoBox_(html) {
  return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0 0">' +
    '<tr><td style="background:#eef3fa;border-radius:8px;padding:12px 16px;' + EMAIL_FONT +
    'font-size:14px;line-height:1.5;color:#1f2933">' + html + '</td></tr></table>';
}

function pillButton_(href, label, plain) {
  return '<a href="' + esc_(href) + '" style="display:inline-block;padding:12px 28px;margin:4px;border-radius:999px;' +
    EMAIL_FONT + 'font-size:15px;font-weight:bold;text-decoration:none;' +
    (plain ? 'background:#ffffff;color:#1c2e51;border:1px solid #9aa4b2' :
      'background:#1c2e51;color:#ffffff;border:1px solid #1c2e51') + '">' + esc_(label) + '</a>';
}

// The answer is already saved when the alert goes, so a mail problem is logged, not shown to the client.
function safeAlert_(s, c) {
  try {
    alertCase_(s, c);
  } catch (err) {
    console.error('Alert not sent for ' + (c && c['Case']) + ': ' + (err && err.stack || err));
  }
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
  if (CASES_URL_) return CASES_URL_;
  const ss = book_();
  CASES_URL_ = ss.getUrl() + '#gid=' + ss.getSheetByName(TAB.cases).getSheetId();
  return CASES_URL_;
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

// A tab to add rows to, without reading what is already there.
function handle_(name) {
  const sh = book_().getSheetByName(name);
  if (!sh) throw new Error('Missing tab "' + name + '". Run Client feedback > Set up or repair.');
  return { sh: sh, cols: TAB_COLS[name], rows: [] };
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

// Everyone who was sent a sample email, so test emails that follow from it (such as "Is it fixed?") reach them.
function sampleEmails_() {
  return table_(TAB.units).rows.filter(function (r) { return r['Round'] === SAMPLE_ROUND; })
    .map(function (r) { return str_(r['Client email']).toLowerCase(); });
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
  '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';

// The four rating faces for client emails (60x60 PNGs, shown at 40x40), the same colours as the page.
const FACE_PNG_B64 = {
  face4:
    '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',
  face3:
    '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',
  face2:
    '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',
  face1:
    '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',
};
