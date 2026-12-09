// A small in-memory stand-in for the Google Apps Script services that
// apps-script/Code.gs uses, so its logic can be tested with Node.
// It copies the behaviour that matters for correctness: text that looks
// like a number or TRUE/FALSE is converted on write the way Sheets does,
// a leading apostrophe keeps text as text, and every "execution" starts
// with fresh script globals.

import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

function chain(result = {}) {
  const proxy = new Proxy(function () {}, {
    get(_t, prop) {
      if (prop === 'build') return () => result;
      if (prop === 'then') return undefined;
      return () => proxy;
    },
    apply() {
      return proxy;
    },
  });
  return proxy;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

// Sheets parses a written string the way it parses typing: numbers, TRUE/FALSE and
// month-year text such as "Dec 2026" (which becomes a date). An apostrophe keeps text.
function sheetsValue(v) {
  if (typeof v !== 'string') return v;
  if (v.startsWith("'")) return { text: v.slice(1) };
  if (/^[+-]?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(v.trim())) return Number(v);
  if (/^(true|false)$/i.test(v.trim())) return v.trim().toUpperCase() === 'TRUE';
  const m = /^([a-z]{3})[a-z]*\.?\s+(\d{4})$/i.exec(v.trim());
  if (m && MONTHS.includes(m[1].toLowerCase())) return new Date(Number(m[2]), MONTHS.indexOf(m[1].toLowerCase()), 1);
  return v;
}

function htmlOutput(content) {
  return {
    content, title: '', meta: {},
    getContent() { return this.content; },
    setTitle(t) { this.title = t; return this; },
    addMetaTag(n, c) { this.meta[n] = c; return this; },
    setXFrameOptionsMode() { return this; },
  };
}

class Range {
  constructor(sheet, row, col, rows, cols) {
    Object.assign(this, { sheet, row, col, rows, cols });
    const proxy = new Proxy(this, {
      get(target, prop) {
        if (prop in target) {
          const v = target[prop];
          return typeof v === 'function' ? v.bind(target) : v;
        }
        if (typeof prop === 'symbol') return undefined;
        return () => proxy;
      },
    });
    this._proxy = proxy;
    return proxy;
  }
  getValues() {
    const out = [];
    for (let r = 0; r < this.rows; r++) {
      const line = [];
      for (let c = 0; c < this.cols; c++) line.push(this.sheet.get(this.row + r, this.col + c));
      out.push(line);
    }
    return out;
  }
  getValue() { return this.sheet.get(this.row, this.col); }
  setValues(values) {
    if (values.length !== this.rows || values.some((l) => l.length !== this.cols)) {
      throw new Error(`setValues size mismatch: range ${this.rows}x${this.cols}, data ${values.length}x${values[0] && values[0].length}`);
    }
    values.forEach((line, r) => line.forEach((v, c) => this.sheet.set(this.row + r, this.col + c, v)));
    return this._proxy;
  }
  setValue(v) { this.sheet.set(this.row, this.col, v); return this._proxy; }
  getRow() { return this.row; }
  getColumn() { return this.col; }
  getNumRows() { return this.rows; }
  getNumColumns() { return this.cols; }
  getSheet() { return this.sheet; }
}

function a1ToRange(sheet, a1) {
  const m = /^([A-Z]+)(\d+)?(?::([A-Z]+)(\d+)?)?$/.exec(a1);
  if (!m) throw new Error('Bad A1 ' + a1);
  const col = (s) => s.split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
  const c1 = col(m[1]);
  const r1 = m[2] ? Number(m[2]) : 1;
  const c2 = m[3] ? col(m[3]) : c1;
  const r2 = m[4] ? Number(m[4]) : m[3] ? sheet.maxRows : r1;
  return new Range(sheet, r1, c1, r2 - r1 + 1, c2 - c1 + 1);
}

class Sheet {
  constructor(book, name, id) {
    this.book = book;
    this.name = name;
    this.id = id;
    this.data = [];
    this.formulas = new Set();
    this.maxRows = 1000;
    return new Proxy(this, {
      get(target, prop) {
        if (prop in target) return target[prop];
        if (typeof prop === 'symbol') return undefined;
        return () => undefined;
      },
    });
  }
  get(r, c) {
    const v = (this.data[r - 1] || [])[c - 1];
    if (v === undefined || v === null) return '';
    if (typeof v === 'object' && !(v instanceof Date) && 'text' in v) return v.text;
    return v;
  }
  raw(r, c) { return (this.data[r - 1] || [])[c - 1]; }
  set(r, c, v) {
    while (this.data.length < r) this.data.push([]);
    const stored = sheetsValue(v);
    const key = r + ':' + c;
    if (typeof v === 'string' && v.startsWith('=')) this.formulas.add(key);
    else this.formulas.delete(key);
    this.data[r - 1][c - 1] = stored;
    if (r > this.maxRows) this.maxRows = r;
  }
  getName() { return this.name; }
  setName(n) { this.name = n; return this; }
  getSheetId() { return this.id; }
  getLastRow() {
    for (let r = this.data.length; r >= 1; r--) {
      if ((this.data[r - 1] || []).some((v) => v !== '' && v !== undefined && v !== null)) return r;
    }
    return 0;
  }
  getLastColumn() { return Math.max(0, ...this.data.map((l) => l.length)); }
  getMaxRows() { return this.maxRows; }
  getRange(a, b, c, d) {
    if (typeof a === 'string') return a1ToRange(this, a);
    return new Range(this, a, b, c || 1, d || 1);
  }
  getDataRange() { return new Range(this, 1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); }
  appendRow(values) { const r = this.getLastRow() + 1; values.forEach((v, i) => this.set(r, i + 1, v)); return this; }
  deleteRows(start, count) { this.data.splice(start - 1, count); return this; }
  deleteRow(r) { return this.deleteRows(r, 1); }
  clear() { this.data = []; this.formulas = new Set(); return this; }
  // Rows as plain objects keyed by the header row, for assertions.
  objects() {
    const head = (this.data[0] || []).map((h) => this.cell(h));
    return this.data.slice(1).map((line) => Object.fromEntries(head.map((h, i) => [h, this.cell(line[i])])));
  }
  cell(v) {
    if (v === undefined || v === null) return '';
    if (typeof v === 'object' && !(v instanceof Date) && 'text' in v) return v.text;
    return v;
  }
}

class Book {
  constructor(id, name) {
    this.id = id;
    this.name = name;
    this.sheets = [];
    this.nextSheetId = 100;
    this.tz = 'UTC';
  }
  getId() { return this.id; }
  getUrl() { return 'https://docs.google.com/spreadsheets/d/' + this.id + '/edit'; }
  getSheetByName(n) { return this.sheets.find((s) => s.name === n) || null; }
  getSheets() { return this.sheets.slice(); }
  insertSheet(name, index) {
    const s = new Sheet(this, name, this.nextSheetId++);
    this.sheets.splice(index === undefined ? this.sheets.length : index, 0, s);
    return s;
  }
  setSpreadsheetTimeZone(tz) { this.tz = tz; }
}

function formatDate(date, tz, pattern) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).map((p) => [p.type, p.value]));
  const monthShort = new Intl.DateTimeFormat('en-US', { timeZone: tz, month: 'short' }).format(date);
  const map = {
    yyyy: parts.year, MMM: monthShort, MM: parts.month, dd: parts.day, d: String(Number(parts.day)),
    HH: parts.hour, H: String(Number(parts.hour)), mm: parts.minute,
  };
  return pattern.replace(/yyyy|MMM|MM|dd|d|HH|H|mm/g, (t) => map[t]);
}

export function createEnv({ owner = 'abhi@example.com', ui = true } = {}) {
  const books = new Map();
  const outbox = [];
  const cache = new Map();
  const props = new Map();
  const triggers = [];
  const scopeChecks = [];
  let activeError = null;
  const alerts = [];
  const errors = [];
  const uiAnswers = { prompt: 'Dec 2026', alert: 'YES' };
  const viewer = { email: owner };
  let active = null;

  const Button = { OK: 'OK', CANCEL: 'CANCEL', YES: 'YES', NO: 'NO', CLOSE: 'CLOSE' };
  const uiMock = {
    Button,
    ButtonSet: { OK: 'OK', OK_CANCEL: 'OK_CANCEL', YES_NO: 'YES_NO' },
    alert(...args) {
      alerts.push(args.filter((a) => typeof a === 'string' && !['OK', 'OK_CANCEL', 'YES_NO'].includes(a)).join(' | '));
      return args.length > 1 && args[args.length - 1] === 'YES_NO' ? uiAnswers.alert : Button.OK;
    },
    prompt(...args) {
      alerts.push('PROMPT: ' + args.filter((a) => typeof a === 'string').join(' | '));
      return { getSelectedButton: () => Button.OK, getResponseText: () => uiAnswers.prompt };
    },
    createMenu: () => chain(),
  };

  const ctx = {
    console: {
      log: () => {},
      info: () => {},
      warn: () => {},
      error: (...a) => errors.push(a.join(' ')),
    },
    Date, Math, JSON, Object, Array, String, Number, RegExp, Error, isNaN, parseInt, parseFloat,
    SpreadsheetApp: {
      getActiveSpreadsheet: () => { if (activeError) throw new Error(activeError); return active; },
      getActive: () => { if (activeError) throw new Error(activeError); return active; },
      openById: (id) => {
        if (!books.has(id)) throw new Error('No file ' + id);
        return books.get(id);
      },
      getUi: () => {
        if (!ui) throw new Error('Cannot call SpreadsheetApp.getUi() from this context.');
        return uiMock;
      },
      newDataValidation: () => chain(),
      newConditionalFormatRule: () => chain(),
    },
    MailApp: {
      sendEmail: (opts) => { outbox.push(opts); },
      getRemainingDailyQuota: () => 1500 - outbox.length,
    },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' },
      // Like Apps Script: an array of signed bytes.
      computeDigest: (alg, text) => {
        if (alg !== 'SHA_256') throw new Error('Unknown digest ' + alg);
        return Array.from(crypto.createHash('sha256').update(String(text), 'utf8').digest()).map((b) => (b > 127 ? b - 256 : b));
      },
      base64Decode: (b64) => Array.from(Buffer.from(b64, 'base64')),
      newBlob: (bytes, type, name) => ({
        bytes, type, name,
        getContentType() { return type; },
        getBytes() { return bytes; },
      }),
      formatDate,
    },
    Session: {
      getEffectiveUser: () => ({ getEmail: () => owner }),
      getActiveUser: () => ({ getEmail: () => viewer.email }),
    },
    LockService: {
      getScriptLock: () => ({ waitLock() {}, tryLock() { return true; }, releaseLock() {} }),
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => (cache.has(k) ? cache.get(k) : null),
        put: (k, v, ttl) => {
          if (ttl > 21600) throw new Error('Cache TTL too long');
          cache.set(k, v);
        },
        remove: (k) => cache.delete(k),
      }),
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (props.has(k) ? props.get(k) : null),
        setProperty: (k, v) => props.set(k, String(v)),
        deleteProperty: (k) => props.delete(k),
        getProperties: () => Object.fromEntries(props),
      }),
    },
    ScriptApp: {
      AuthMode: { FULL: 'FULL' },
      requireAllScopes: (mode) => { scopeChecks.push(mode); },
      getProjectTriggers: () => triggers.slice(),
      deleteTrigger: (t) => triggers.splice(triggers.indexOf(t), 1),
      newTrigger: (fn) => {
        const b = new Proxy({}, {
          get: (_t, p) => (p === 'create' ? () => { triggers.push({ getHandlerFunction: () => fn }); } : () => b),
        });
        return b;
      },
    },
    HtmlService: {
      createHtmlOutputFromFile: (name) => htmlOutput(fs.readFileSync(path.join(here, '..', 'apps-script', name + '.html'), 'utf8')),
      createHtmlOutput: (content) => htmlOutput(content),
    },
    ContentService: {
      createTextOutput: (s) => ({ content: s, setMimeType() { return this; }, getContent() { return this.content; } }),
      MimeType: { JSON: 'JSON' },
    },
  };
  vm.createContext(ctx);
  const code = fs.readFileSync(path.join(here, '..', 'apps-script', 'Code.gs'), 'utf8');
  vm.runInContext(code, ctx, { filename: 'Code.gs' });

  const env = {
    ctx, books, outbox, cache, props, triggers, alerts, errors, uiAnswers, scopeChecks,
    /** Makes getActiveSpreadsheet() fail, as when Google was not given the Sheets permission. */
    setActiveError(msg) { activeError = msg; },
    addBook(id, name) { const b = new Book(id, name); books.set(id, b); return b; },
    setActive(book) { active = book; },
    /** Who Session.getActiveUser() reports, as for a signed-in visitor of the dashboard. */
    setViewer(email) { viewer.email = email; },
    /** Runs a Code.gs function as a fresh execution, like Apps Script does. */
    run(fn, ...args) {
      vm.runInContext('BOOK_ = null; SETTINGS_CACHE_ = null; CASES_URL_ = \'\';', ctx);
      return ctx[fn](...args);
    },
    eval(expr) { return vm.runInContext(expr, ctx); },
    post(body) {
      const out = env.run('doPost', { postData: { contents: JSON.stringify(body) } });
      return JSON.parse(out.getContent());
    },
    tab(name) { return active.getSheetByName(name); },
    rows(name) { return active.getSheetByName(name).objects(); },
    setSetting(key, value) {
      const sh = active.getSheetByName('Settings');
      const rows = sh.objects();
      const i = rows.findIndex((r) => r.Setting === key);
      if (i < 0) throw new Error('No setting ' + key);
      sh.set(i + 2, 2, value);
    },
    setCell(tabName, rowIndex0, colName, value) {
      const sh = active.getSheetByName(tabName);
      const head = sh.data[0].map((h) => sh.cell(h));
      const c = head.indexOf(colName);
      if (c < 0) throw new Error('No column ' + colName);
      sh.set(rowIndex0 + 2, c + 1, value);
    },
  };
  return env;
}

export function seedClientList(env, id = 'LIST1') {
  const list = env.addBook(id, 'Z1 pilot client list');
  const sh = list.insertSheet('Pilot list');
  const rows = [
    ['Site code', 'Unit', 'FO / manager', 'Strength', 'Client name', 'Client email', 'Other emails', 'Phone', 'Email check', 'Notes'],
    ['Z1-001', 'THE HIVE VR', 'Nibash', 4, 'Arun Kumar. A', 'arun_kumar@hive.example', '', "'8675577678", 'OK', ''],
    ['Z1-002', 'THE HIVE-SILA', 'Biswajith', 4, 'Arun Kumar. A', 'arun_kumar@hive.example', '', "'8675577678", 'OK', ''],
    ['Z1-003', 'DIVYASREE 77 SKY', 'Kedar', 11, '=HYPERLINK("http://bad.example","x")', 'jagadish@divyasree.example', 'arun.mani@divyasree.example', "'9900038779", 'OK', ''],
    ['Z1-004', 'BIG BASKET CUSTOMER SERVICE CENTRE', 'Biswajith', 2, 'Thrilochan', '', '', "'8951817411", 'Missing', ''],
    ['Z1-005', 'FOXCONN', 'Yousuf', 204, 'Pradeep', 'anandh.g@foxconn.example', '', '', 'OK', ''],
  ];
  rows.forEach((r) => sh.appendRow(r));
  return list;
}
