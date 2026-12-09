/* Client feedback dashboard on our own address. Signs in with an email link, then loads the
   numbers from the Apps Script through the Worker (/api). ?demo=1 shows made-up sample data. */
(function () {
  'use strict';
  var app = document.getElementById('app');
  var tip = document.getElementById('tip');

  var TZ = 'Asia/Kolkata';
  var HOUR = 3600000;
  var DAYMS = 86400000;
  var RATINGS = ['Excellent', 'Good', 'Average', 'Poor'];
  var RKEY = { Excellent: 'r4', Good: 'r3', Average: 'r2', Poor: 'r1' };
  var SCORE = { Excellent: 4, Good: 3, Average: 2, Poor: 1 };
  var ACTIVE = ['Open', 'In progress', 'Reopened'];
  var AREAS = ['Guards and supervisors', 'Vacancies and overtime', 'Incident handling', 'Operations team',
    'Training', 'Night checks', 'Documentation and reports', 'Something else'];
  var TIME_KEYS = ['generated', 'started', 'sent', 'rem', 'ans', 'time', 'opened', 'due', 'fix', 'asked', 'esc', 'closed', 'acted'];

  var D = null;
  var NOW = 0;
  var demo = false;
  var state = { round: '', fo: '', filter: 'all', q: '', allFollow: false };
  var params = new URLSearchParams(location.search);
  var redraws = [];

  // ---------------------------------------------------------------- helpers
  function el(tag, props, kids) {
    var n = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (k) {
        var v = props[k];
        if (v === null || v === undefined || v === false) return;
        if (k === 'text') n.textContent = String(v);
        else if (k === 'class') n.className = v;
        else if (k.indexOf('on') === 0) n.addEventListener(k.slice(2), v);
        else n.setAttribute(k, v === true ? '' : String(v));
      });
    }
    (kids || []).forEach(function (c) {
      if (c === null || c === undefined || c === false || c === '') return;
      n.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c)));
    });
    return n;
  }
  var NS = 'http://www.w3.org/2000/svg';
  function sv(tag, attrs, kids) {
    var n = document.createElementNS(NS, tag);
    Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    (kids || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }
  /** Line icons (24px grid) and the filled status marks (16px). */
  function icon(kind, size) {
    var s = sv('svg', { viewBox: '0 0 24 24', width: size || 20, height: size || 20, 'aria-hidden': 'true', class: 'ic',
      fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
    var paths = {
      sites: ['M4 21V5.5A1.5 1.5 0 0 1 5.5 4h7A1.5 1.5 0 0 1 14 5.5V21', 'M14 9.5h4.5A1.5 1.5 0 0 1 20 11v10', 'M3 21h18', 'M7.5 8h3', 'M7.5 12h3', 'M7.5 16h3', 'M16.5 13.5h1', 'M16.5 17h1'],
      thumb: ['M7 10.5v9.5H4.5A1.5 1.5 0 0 1 3 18.5V12a1.5 1.5 0 0 1 1.5-1.5z', 'M7 10.5 11 3.6a1.9 1.9 0 0 1 3.5 1.3L14 9h5a2 2 0 0 1 2 2.3l-1.2 7A2 2 0 0 1 17.8 20H7'],
      alert: ['M10.3 4.2 2.6 17.6A2 2 0 0 0 4.3 20.6h15.4a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z', 'M12 9.5v4.5', 'M12 17.2v.1'],
      clock: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 7.5V12l3 2'],
      refresh: ['M20 11a8 8 0 0 0-14.6-4.5L4 8', 'M4 4v4h4', 'M4 13a8 8 0 0 0 14.6 4.5L20 16', 'M20 20v-4h-4'],
      sheet: ['M5 3.5h9l5 5v12a.5.5 0 0 1-.5.5h-13a.5.5 0 0 1-.5-.5V4a.5.5 0 0 1 .5-.5z', 'M14 3.5V9h5', 'M8 13h8', 'M8 17h8', 'M12 11v8'],
      mail: ['M4 5.5h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1z', 'm3.5 6.5 8.5 6.5 8.5-6.5'],
    };
    if (paths[kind]) {
      paths[kind].forEach(function (d) { s.appendChild(sv('path', { d: d })); });
      return s;
    }
    s = sv('svg', { viewBox: '0 0 16 16', width: 16, height: 16, 'aria-hidden': 'true', class: 'ic' });
    if (kind === 'good') {
      s.appendChild(sv('circle', { cx: 8, cy: 8, r: 8, style: 'fill:var(--good)' }));
      s.appendChild(sv('path', { d: 'M4.6 8.3l2.2 2.2 4.6-4.8', fill: 'none', stroke: '#fff', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
    } else if (kind === 'warn') {
      s.appendChild(sv('path', { d: 'M8 1.3l7.2 13.3H0.8z', style: 'fill:var(--warning)' }));
      s.appendChild(sv('rect', { x: 7.1, y: 5.7, width: 1.8, height: 4.6, rx: 0.9, fill: '#0b0b0b' }));
      s.appendChild(sv('circle', { cx: 8, cy: 12.3, r: 1, fill: '#0b0b0b' }));
    } else if (kind === 'info') {
      s.appendChild(sv('circle', { cx: 8, cy: 8, r: 8, style: 'fill:var(--info)' }));
      s.appendChild(sv('path', { d: 'M8 4.5V8l2.4 1.6', fill: 'none', stroke: '#fff', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
    } else {
      s.appendChild(sv('circle', { cx: 8, cy: 8, r: 8, style: 'fill:var(--critical)' }));
      s.appendChild(sv('rect', { x: 7.1, y: 3.5, width: 1.8, height: 5.8, rx: 0.9, fill: '#fff' }));
      s.appendChild(sv('circle', { cx: 8, cy: 11.8, r: 1.1, fill: '#fff' }));
    }
    return s;
  }
  function fmt(ms, opts) {
    var o = { timeZone: TZ };
    Object.keys(opts).forEach(function (k) { o[k] = opts[k]; });
    return new Intl.DateTimeFormat('en-GB', o).format(new Date(ms));
  }
  function day(ms) { return ms ? fmt(ms, { day: 'numeric', month: 'short' }) : ''; }
  function time(ms) { return ms ? fmt(ms, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : ''; }
  function dayTime(ms) { return ms ? day(ms) + ', ' + time(ms) : ''; }
  /** Midnight in India for the day of ms. */
  function dayStart(ms) {
    var p = fmt(ms, { year: 'numeric', month: '2-digit', day: '2-digit' }).split('/');
    return Date.UTC(+p[2], +p[1] - 1, +p[0]) - 5.5 * HOUR;
  }
  function pct(a, b) { return b ? Math.round(a / b * 100) : 0; }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }
  function count(arr, fn) { var n = 0; arr.forEach(function (x) { if (fn(x)) n++; }); return n; }
  function span(ms) {
    var h = Math.abs(ms) / HOUR;
    if (h < 1) return Math.max(1, Math.round(h * 60)) + ' min';
    if (h < 36) return Math.round(h) + ' h';
    return plural(Math.round(h / 24), 'day');
  }
  function clip(t, n) { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; }
  function isActive(c) { return ACTIVE.indexOf(c.status) >= 0; }
  function isLate(c) { return isActive(c) && c.due && c.due < NOW; }
  function hoursFor(c) { return c.type === 'Urgent' ? D.urgentHours : D.caseHours; }
  function caseLink(c) { return D.casesUrl ? D.casesUrl + (c.row ? '&range=A' + c.row : '') : ''; }
  function person(x) { x = String(x || ''); return x.indexOf('@') > 0 ? x.split('@')[0] : x; }
  function ratingChip(r) {
    if (!r) return el('span', { class: 'muted', text: '-' });
    return el('span', { class: 'rating' }, [el('i', { class: 'sw ' + RKEY[r] }), r]);
  }
  function chip(kind, text, ic) { return el('span', { class: 'chip ' + (kind || '') }, [ic ? icon(ic) : null, text]); }
  function card(title, hint, right, kids, cls) {
    return el('section', { class: 'card' + (cls ? ' ' + cls : '') }, [
      el('div', { class: 'card-head' }, [
        el('div', null, [el('h2', { text: title }), hint ? el('p', { class: 'hint', text: hint }) : null]),
        right || null,
      ]),
    ].concat(kids));
  }
  function grid(kids, cls) { return el('div', { class: 'grid ' + (cls || '') }, kids); }
  function isNum(v) { return typeof v === 'number' || /^\d+%$/.test(String(v)); }
  function table(headers, rows, cls) {
    // A column of numbers (a "-" may stand for none) lines up on the right, header included.
    var numCol = headers.map(function (h, i) {
      return i > 0 && rows.some(function (r) { return isNum(r[i]); }) &&
        rows.every(function (r) { return isNum(r[i]) || r[i] === '-'; });
    });
    return el('div', { class: 'tbl-wrap' }, [el('table', { class: cls || '' }, [
      el('thead', null, [el('tr', null, headers.map(function (h, i) {
        return el('th', { class: numCol[i] ? 'num' : '', text: h });
      }))]),
      el('tbody', null, rows.map(function (r) {
        return el('tr', null, r.map(function (v, i) {
          return el('td', { class: (numCol[i] ? 'num' : '') + (i ? '' : ' first'), 'data-label': headers[i] },
            [typeof v === 'object' ? v : String(v)]);
        }));
      })),
    ])]);
  }
  /** A chart and its table twin, with a button to switch between them. */
  function withTable(chart, tbl) {
    tbl.hidden = true;
    var btn = el('button', { class: 'btn small', type: 'button', 'aria-pressed': 'false', text: 'Show table' });
    btn.addEventListener('click', function () {
      var showTable = tbl.hidden;
      tbl.hidden = !showTable;
      chart.hidden = showTable;
      btn.textContent = showTable ? 'Show chart' : 'Show table';
      btn.setAttribute('aria-pressed', String(showTable));
      if (!showTable) afterLayout();
    });
    return btn;
  }
  function toast(text) {
    var t = document.getElementById('toast');
    if (!t) { t = el('div', { id: 'toast', role: 'status' }); document.body.appendChild(t); }
    t.textContent = text;
    t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { t.hidden = true; }, 4000);
  }

  // ---------------------------------------------------------------- tooltip
  function showTip(val, txt, x, y) {
    tip.textContent = '';
    tip.appendChild(el('strong', { text: val }));
    if (txt) tip.appendChild(el('span', { text: txt }));
    tip.hidden = false;
    var w = tip.offsetWidth;
    var h = tip.offsetHeight;
    tip.style.left = Math.min(window.innerWidth - w - 8, Math.max(8, x - w / 2)) + 'px';
    var top = y - h - 14;
    tip.style.top = (top < 8 ? y + 18 : top) + 'px';
  }
  function tipTarget(e) { return e.target && e.target.closest ? e.target.closest('[data-tip]') : null; }
  document.addEventListener('pointermove', function (e) {
    var t = tipTarget(e);
    if (t) showTip(t.getAttribute('data-val'), t.getAttribute('data-tip'), e.clientX, e.clientY);
    else if (!e.target.closest || !e.target.closest('.chart')) tip.hidden = true;
  });
  document.addEventListener('focusin', function (e) {
    var t = tipTarget(e);
    if (!t) return;
    var r = t.getBoundingClientRect();
    showTip(t.getAttribute('data-val'), t.getAttribute('data-tip'), r.left + r.width / 2, r.top);
  });
  document.addEventListener('focusout', function () { tip.hidden = true; });
  window.addEventListener('scroll', function () { tip.hidden = true; }, { passive: true });

  // ---------------------------------------------------------------- data
  function api(body) {
    // Never wait for ever: the Worker gives up on Google after 25 seconds, the page after 35.
    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 35000) : 0;
    return fetch('/api', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin',
      signal: ctrl ? ctrl.signal : undefined,
    }).then(function (r) {
      return r.json().catch(function () { return { ok: false, error: 'server' }; });
    }).catch(function (err) {
      return { ok: false, error: err && err.name === 'AbortError' ? 'slow' : 'offline' };
    }).then(function (res) { clearTimeout(timer); return res; });
  }

  // The last numbers stay on this device, so the dashboard opens at once next time and then refreshes.
  // Signing out, or a session that has ended, removes them.
  var CACHE_KEY = 'fb-dash-v1';
  function saveCache(data) { try { localStorage.setItem(CACHE_KEY, JSON.stringify(data)); } catch (e) { /* full or blocked */ } }
  function clearCache() { try { localStorage.removeItem(CACHE_KEY); } catch (e) { /* blocked */ } }
  function readCache() {
    try {
      var d = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
      return d && d.v === 1 && Array.isArray(d.rounds) && Date.now() - d.generated < 7 * DAYMS ? d : null;
    } catch (e) { return null; }
  }

  function setData(data) {
    D = data;
    NOW = D.generated || Date.now();
    var names = D.rounds.map(function (r) { return r.name; });
    if (names.indexOf(state.round) < 0) state.round = D.current && names.indexOf(D.current) >= 0 ? D.current : (names[0] || '');
  }

  function load(fresh) {
    return api({ action: 'dash', fresh: Boolean(fresh) }).then(function (res) {
      if (res.ok && res.data) {
        var y = window.scrollY;
        setData(res.data);
        render();
        window.scrollTo(0, y);
        saveCache(res.data);
        return true;
      }
      if (res.error === 'signin') { D = null; clearCache(); signInScreen(); return false; }
      if (res.error === 'bad') { oneStepLeft(); return false; }
      if (D) {
        toast(res.error === 'slow' ? 'Google is slow right now. Showing the numbers from ' + time(NOW) + '.' :
          'Could not refresh just now. Showing the last numbers.');
        return false;
      }
      if (res.error === 'slow') {
        problem('Google is taking longer than usual', 'The numbers come from the Google Sheet, which is slow to answer right now. Please try again in a minute.');
      } else {
        problem('The dashboard did not load', 'Check your connection, then try again.');
      }
      return false;
    });
  }

  /** Made-up sites, moved to today's dates so the layout looks current. */
  function loadDemo() {
    demo = true;
    return fetch('sample.json').then(function (r) { return r.json(); }).then(function (data) {
      var shift = Date.now() - data.generated;
      (function walk(o) {
        if (Array.isArray(o)) { o.forEach(walk); return; }
        if (!o || typeof o !== 'object') return;
        Object.keys(o).forEach(function (k) {
          if (TIME_KEYS.indexOf(k) >= 0 && typeof o[k] === 'number') o[k] += shift;
          else if (o[k] && typeof o[k] === 'object') walk(o[k]);
        });
      })(data);
      setData(data);
      render();
    }).catch(function () { problem('The sample did not load', 'Refresh the page to try again.'); });
  }

  // ---------------------------------------------------------------- screens
  function loading() {
    app.textContent = '';
    app.appendChild(el('div', { class: 'sk-bar' }));
    app.appendChild(el('div', { class: 'wrap', 'aria-busy': 'true', 'aria-label': 'Loading the dashboard' }, [
      el('div', { class: 'sk sk-title' }),
      el('div', { class: 'sk-kpis' }, [0, 1, 2, 3].map(function () { return el('div', { class: 'sk sk-kpi' }); })),
      el('div', { class: 'sk-cols' }, [el('div', { class: 'sk sk-card' }), el('div', { class: 'sk sk-card' })]),
    ]));
    var box = app.lastChild;
    setTimeout(function () {
      if (box.parentNode === app) box.insertBefore(el('p', { class: 'sk-note', role: 'status', text: 'Getting the latest numbers from the Google Sheet. This can take a few seconds.' }), box.firstChild);
    }, 4000);
  }

  function shell(kids) {
    app.textContent = '';
    app.appendChild(el('main', { class: 'auth' }, [el('div', { class: 'auth-card' },
      [el('img', { src: '/logo.png', alt: 'Stalwart', class: 'auth-logo' })].concat(kids))]));
  }

  function signInScreen(note) {
    var input = el('input', { type: 'email', id: 'email', name: 'email', autocomplete: 'email', inputmode: 'email', required: true, placeholder: 'name@company.com' });
    var err = el('p', { class: 'err', role: 'alert' });
    var btn = el('button', { class: 'btn primary wide', type: 'submit', text: 'Email me a sign-in link' });
    var form = el('form', { novalidate: true }, [el('label', { for: 'email', text: 'Work email' }), input, err, btn]);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var v = input.value.trim();
      if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}$/i.test(v)) { err.textContent = 'Please enter a valid email address.'; input.focus(); return; }
      err.textContent = '';
      btn.disabled = true;
      btn.textContent = 'Sending…';
      api({ action: 'dashLink', email: v }).then(function (res) {
        if (res.ok) { sentScreen(v.toLowerCase()); return; }
        btn.disabled = false;
        btn.textContent = 'Email me a sign-in link';
        if (res.error === 'bad') { oneStepLeft(); return; }
        err.textContent = res.error === 'email' ? 'Please enter a valid email address.' : 'Something went wrong. Please try again.';
      });
    });
    shell([
      el('h1', { text: 'Client feedback dashboard' }),
      el('p', { class: 'muted', text: 'Sign in with your work email. We will email you a link that opens the dashboard.' }),
      note ? el('p', { class: 'note', role: 'status', text: note }) : null,
      form,
      el('p', { class: 'alt' }, [el('a', { href: '?demo=1', text: 'See the layout with sample data' })]),
    ]);
    input.focus();
  }

  function sentScreen(email) {
    shell([
      el('div', { class: 'big-icon' }, [icon('mail', 26)]),
      el('h1', { text: 'Check your email' }),
      el('p', null, ['If ', el('b', { text: email }), ' can open the dashboard, a sign-in link is on its way. It works once, for 15 minutes.']),
      el('p', { class: 'small muted', text: 'Nothing after a minute? Look in spam, or ask the owner to add you in Settings > Dashboard users.' }),
      el('button', { class: 'btn wide', type: 'button', text: 'Use a different email', onclick: function () { signInScreen(); } }),
    ]);
  }

  /** The emailed link opens this. A press of Continue signs in, so email scanners that open links cannot use it up. */
  function linkScreen(k) {
    var err = el('p', { class: 'err', role: 'alert' });
    var btn = el('button', { class: 'btn primary wide', type: 'button', text: 'Continue to the dashboard' });
    btn.addEventListener('click', function () {
      btn.disabled = true;
      btn.textContent = 'Signing in…';
      api({ action: 'dashSignIn', k: k }).then(function (res) {
        if (res.ok || res.error === 'link') history.replaceState(null, '', location.pathname);
        if (res.ok) { loading(); load(true); return; }
        if (res.error === 'link') { signInScreen('This sign-in link has expired or was already used. Ask for a new one below.'); return; }
        if (res.error === 'bad') { oneStepLeft(); return; }
        btn.disabled = false;
        btn.textContent = 'Continue to the dashboard';
        err.textContent = 'Something went wrong. Please try again.';
      });
    });
    shell([
      el('h1', { text: 'Sign in to the dashboard' }),
      el('p', { class: 'muted', text: 'Press Continue to open the client feedback dashboard on this device. You stay signed in for 30 days.' }),
      err,
      btn,
    ]);
  }

  function oneStepLeft() {
    shell([
      el('h1', { text: 'One step left' }),
      el('p', { text: 'The dashboard needs the latest Code.gs in Apps Script. Paste it and save, then Deploy > Manage deployments > the Client page deployment > Edit > Version: New version > Deploy.' }),
      el('a', { class: 'btn wide', href: '?demo=1', text: 'See the layout with sample data' }),
    ]);
  }

  function problem(title, text) {
    shell([
      el('h1', { text: title }),
      el('p', { class: 'muted', text: text }),
      el('button', { class: 'btn primary wide', type: 'button', text: 'Try again', onclick: function () { loading(); load(true); } }),
    ]);
  }

  function signOut() {
    clearCache();
    api({ action: 'dashSignOut' }).then(function () { D = null; signInScreen('You are signed out.'); });
  }

  // ---------------------------------------------------------------- dashboard
  function currentRound() { return D.rounds.filter(function (r) { return r.name === state.round; })[0] || null; }

  /** What the page shows: the chosen round and field officer. Open cases from earlier rounds stay in view. */
  function view() {
    var inFo = function (x) { return !state.fo || (x.fo || 'No FO') === state.fo; };
    return {
      sites: D.sites.filter(function (s) { return s.r === state.round && inFo(s); }),
      answers: D.answers.filter(function (a) { return a.r === state.round && inFo(a); }),
      cases: D.cases.filter(function (c) { return (c.r === state.round || isActive(c) || c.status === 'Fixed') && inFo(c); }),
    };
  }

  function render() {
    redraws = [];
    app.textContent = '';
    var v = view();
    app.appendChild(topbar());
    var main = el('main', { class: 'wrap' });
    app.appendChild(main);
    main.appendChild(titleRow());
    if (demo) {
      main.appendChild(el('div', { class: 'banner info', role: 'note' }, [icon('info'), el('div', null, [
        el('b', { text: 'Sample data. ' }), 'Made-up sites, to show the layout. ',
        el('a', { href: location.pathname, text: 'Sign in to see your real numbers' }), '.',
      ])]));
    } else if (D.test) {
      main.appendChild(el('div', { class: 'banner', role: 'note' }, [icon('warn'), el('div', null, [
        el('b', { text: 'Test mode is on. ' }),
        'This page shows test data only, and no email goes to real clients. Untick Test mode in the Settings tab to go live.',
      ])]));
    }
    if (!D.rounds.length) {
      main.appendChild(el('div', { class: 'banner info', role: 'note' }, [icon('info'), el('div', null, [
        el('b', { text: 'No round has started yet. ' }),
        D.test ? 'In the sheet, choose Client feedback > Start a new round. The emails go to the Test clients tab, and the numbers fill in here as they answer.' :
          'In the sheet, choose Client feedback > Start a new round. The numbers fill in here as clients answer.',
      ])]));
    }
    main.appendChild(kpis(v));
    main.appendChild(grid([areasCard(v), resolutionCard(v)], 'cols'));
    main.appendChild(grid([followCard(v)]));
    main.appendChild(el('h2', { class: 'section-title', text: 'Details' }));
    main.appendChild(grid([trendCard(v), ratingsCard(v)], 'cols'));
    main.appendChild(grid([foCard(v), commentsCard(v)], 'cols'));
    main.appendChild(grid([sitesCard(v)]));
    if (D.list && (D.list.noEmail || D.list.error)) main.appendChild(grid([missingCard()]));
    if (D.rounds.length > 1) main.appendChild(grid([roundsCard()]));
    main.appendChild(footer());
    afterLayout();
  }

  function topbar() {
    var right = demo ? el('span', { class: 'tag', text: 'Preview · sample data' }) :
      el('div', { class: 'who' }, [
        el('span', { class: 'email', text: D.viewer || '' }),
        el('button', { class: 'link-btn', type: 'button', text: 'Sign out', onclick: signOut }),
      ]);
    return el('header', { class: 'topbar' }, [el('div', { class: 'topbar-in' }, [
      el('a', { class: 'brand', href: location.pathname + (demo ? '?demo=1' : '') }, [
        el('img', { src: '/logo.png', alt: 'Stalwart' }),
        el('span', { class: 'brand-name', text: 'Client feedback' }),
      ]),
      right,
    ])]);
  }

  function titleRow() {
    var round = currentRound();
    var sub = el('p', { class: 'sub' }, [
      'Bengaluru Z1 pilot',
      round ? ' · Round ' + round.name + (round.started ? ', started ' + day(round.started) : '') : ' · No round yet',
      round ? el('span', { class: 'pill', text: round.status || 'Closed' }) : null,
      el('span', { text: '· Updated ' + (day(NOW) === day(Date.now()) ? time(NOW) : dayTime(NOW)) }),
    ]);
    var controls = [];
    var fos = {};
    D.sites.forEach(function (s) { if (s.r === state.round) fos[s.fo || 'No FO'] = true; });
    var foNames = Object.keys(fos).sort();
    if (foNames.length > 1) {
      var foSel = el('select', { 'aria-label': 'Field officer' }, [el('option', { value: '', text: 'All field officers' })].concat(foNames.map(function (f) {
        var o = el('option', { value: f, text: f });
        if (f === state.fo) o.selected = true;
        return o;
      })));
      foSel.addEventListener('change', function () { state.fo = foSel.value; state.filter = 'all'; render(); });
      controls.push(foSel);
    }
    if (D.rounds.length > 1) {
      var rSel = el('select', { 'aria-label': 'Round' }, D.rounds.map(function (r) {
        var o = el('option', { value: r.name, text: 'Round ' + r.name + (r.current ? ' (current)' : '') });
        if (r.name === state.round) o.selected = true;
        return o;
      }));
      rSel.addEventListener('change', function () { state.round = rSel.value; state.fo = ''; state.filter = 'all'; state.q = ''; render(); });
      controls.push(rSel);
    }
    if (!demo) {
      var rb = el('button', { class: 'btn', type: 'button', title: 'Get the latest numbers' }, [icon('refresh', 16), 'Refresh']);
      rb.addEventListener('click', function () {
        rb.disabled = true;
        rb.classList.add('spin');
        load(true).then(function (ok) { if (ok) toast('Up to date'); rb.disabled = false; rb.classList.remove('spin'); });
      });
      controls.push(rb);
    }
    if (D.sheetUrl) controls.push(el('a', { class: 'btn primary', href: D.sheetUrl, target: '_blank', rel: 'noopener' }, [icon('sheet', 16), 'Open the sheet']));
    else if (demo) controls.push(el('a', { class: 'btn primary', href: location.pathname, text: 'Sign in' }));
    return el('div', { class: 'title-row' }, [el('div', null, [el('h1', { text: 'Client feedback' }), sub]), el('div', { class: 'controls' }, controls)]);
  }

  function kpis(v) {
    var asked = v.sites.length;
    var answered = count(v.sites, function (s) { return s.ans; });
    var rated = count(v.sites, function (s) { return s.rating; });
    var happy = count(v.sites, function (s) { return s.rating === 'Excellent' || s.rating === 'Good'; });
    var open = v.cases.filter(isActive);
    var late = open.filter(isLate);
    var raised = v.cases.length;
    var resolved = count(v.cases, function (c) { return c.status === 'Closed'; });
    var mark = Math.round(D.passMark * 100);
    var need = Math.max(0, Math.ceil(D.passMark * asked) - answered);
    var rate = pct(answered, asked);

    function kpi(ic, tone, label, value, sub, foot) {
      return el('section', { class: 'card kpi' }, [
        el('div', { class: 'kpi-icon ' + (tone || '') }, [icon(ic, 22)]),
        el('div', { class: 'kpi-label', text: label }),
        el('div', { class: 'kpi-value' }, value),
        el('div', { class: 'kpi-sub', text: sub }),
        foot ? el('div', { class: 'kpi-foot' }, foot) : null,
      ]);
    }
    var meter = el('div', { class: 'meter', role: 'img', 'aria-label': 'Response rate ' + rate + '%, pass mark ' + mark + '%',
      'data-tip': 'pass mark ' + mark + '%', 'data-val': rate + '% answered' }, [
      el('div', { class: 'fill', style: 'width:' + Math.min(100, rate) + '%' }),
      el('div', { class: 'target', style: 'left:' + mark + '%' }),
    ]);
    var passLine = !asked ? el('div', { class: 'line muted', text: 'Pass mark ' + mark + '% of sites' }) :
      need === 0 ? el('div', { class: 'line' }, [icon('good'), el('span', { text: 'Pass mark reached (' + mark + '%)' })]) :
        el('div', { class: 'line muted', text: plural(need, 'more site') + ' for the ' + mark + '% pass mark' });

    return el('div', { class: 'kpis' }, [
      kpi('sites', '', 'Sites responded', [String(answered), el('span', { class: 'of', text: ' / ' + asked })],
        asked ? rate + '% response rate' : 'No round yet', [meter, passLine]),
      kpi('thumb', 'good', 'Positive ratings', [rated ? pct(happy, rated) + '%' : '–'],
        rated ? happy + ' of ' + plural(rated, 'answer') + ' Excellent or Good' : 'No answers yet'),
      kpi('alert', 'warn', 'Open concerns', [String(open.length)],
        raised ? raised + ' raised · ' + resolved + ' resolved' : 'None raised yet'),
      kpi('clock', late.length ? 'crit' : '', 'Overdue follow-ups', [String(late.length)],
        late.length ? 'Past the ' + D.caseHours + '-hour deadline' : open.length ? 'All within the deadline' : 'Nothing waiting'),
    ]);
  }

  function areasCard(v) {
    var rows = AREAS.map(function (a) {
      return { name: a, n: count(v.answers, function (x) { return x.areas.indexOf(a) >= 0; }) };
    }).filter(function (x) { return x.n; }).sort(function (a, b) { return b.n - a.n; });
    var hint = 'Areas ticked by clients who rated Average or Poor';
    if (!rows.length) return card('What clients raised', hint, null, [el('p', { class: 'empty', text: 'Nothing raised yet.' })]);
    var max = rows[0].n;
    var chart = el('div', { class: 'bars' }, rows.map(function (r) {
      return el('div', { class: 'brow' }, [
        el('div', { class: 'bname', text: r.name }),
        el('div', { class: 'btrack' }, [
          el('div', { class: 'bfill', tabindex: '0', style: 'width:calc((100% - 34px) * ' + (r.n / max).toFixed(4) + ')',
            'data-tip': r.name, 'data-val': plural(r.n, 'time') }),
          el('span', { class: 'bval', text: r.n }),
        ]),
      ]);
    }));
    var tbl = table(['Area', 'Times'], rows.map(function (r) { return [r.name, r.n]; }));
    return card('What clients raised', hint, withTable(chart, tbl), [chart, tbl]);
  }

  function resolutionCard(v) {
    var cs = v.cases;
    var groups = [
      { label: 'Resolved', cls: 's-good', dot: 'var(--good)', ic: 'good', n: count(cs, function (c) { return c.status === 'Closed'; }) },
      { label: 'Fixed, client to confirm', cls: 's-info', dot: 'var(--info)', ic: 'info', n: count(cs, function (c) { return c.status === 'Fixed'; }) },
      { label: 'Open, within the deadline', cls: 's-warn', dot: 'var(--warning)', ic: 'warn', n: count(cs, function (c) { return isActive(c) && !isLate(c); }) },
      { label: 'Open, past the deadline', cls: 's-crit', dot: 'var(--critical)', ic: 'critical', n: count(cs, isLate) },
    ];
    var total = groups.reduce(function (a, g) { return a + g.n; }, 0);
    var hint = 'Every Average or Poor rating, call request and urgent report';
    var link = D.casesUrl ? el('a', { class: 'small', href: D.casesUrl, target: '_blank', rel: 'noopener', text: 'Open the Cases tab' }) : null;
    if (!total) return card('Concern resolution', hint, link, [el('p', { class: 'empty', text: 'No concerns raised yet.' })]);
    var bar = el('div', { class: 'seg', role: 'img', 'aria-label': groups.map(function (g) { return g.label + ' ' + g.n; }).join(', ') });
    groups.forEach(function (g) {
      if (!g.n) return;
      bar.appendChild(el('div', { class: 'blk ' + g.cls, style: 'flex:' + g.n + ' 1 0', tabindex: '0', 'data-tip': g.label, 'data-val': plural(g.n, 'concern') },
        [el('span', { text: g.n })]));
    });
    var due = cs.filter(function (c) { return c.opened && (c.acted || c.opened + hoursFor(c) * HOUR < NOW); });
    var onTime = count(due, function (c) { return c.acted && c.acted <= c.opened + hoursFor(c) * HOUR; });
    var closed = cs.filter(function (c) { return c.status === 'Closed' && c.closed && c.opened; });
    var avg = closed.length ? closed.reduce(function (a, c) { return a + c.closed - c.opened; }, 0) / closed.length : 0;
    var notFixed = count(cs, function (c) { return c.says === 'No'; });
    return card('Concern resolution', hint, link, [
      el('div', { class: 'seg-row' }, [bar, el('span', { class: 'seg-total', text: 'of ' + total })]),
      el('ul', { class: 'states' }, groups.map(function (g) {
        return el('li', null, [el('i', { class: 'dot', style: 'background:' + g.dot }), g.label, el('span', { class: 'n', text: g.n })]);
      })),
      el('p', { class: 'small muted', text: [
        due.length ? 'Acted on within the deadline: ' + onTime + ' of ' + due.length + ' (' + pct(onTime, due.length) + '%).' : '',
        closed.length ? 'Average time to close: ' + span(avg) + '.' : '',
        notFixed ? plural(notFixed, 'client') + ' said a fix did not work.' : '',
      ].filter(Boolean).join(' ') }),
    ]);
  }

  function nextAction(c) {
    if (c.status === 'Fixed') return c.asked ? 'Wait for the client to confirm the fix' : 'Client will be asked to confirm';
    if (c.type === 'Urgent') return 'Call the client now';
    if (c.status === 'Reopened') return 'Client says not fixed: call again';
    if (c.status === 'In progress') return 'Finish the fix and update the sheet';
    return 'Call the client and agree the fix';
  }
  function dueChip(c) {
    if (c.status === 'Fixed') return chip('info', c.asked ? 'Client asked ' + day(c.asked) : 'Client to be asked');
    if (!c.due) return chip('', 'No deadline');
    var left = c.due - NOW;
    if (left < 0) return chip('crit', span(-left) + ' overdue');
    if (left < 12 * HOUR) return chip('warn', 'Due in ' + span(left));
    return chip('', 'Due ' + (left < 36 * HOUR ? 'in ' + span(left) : day(c.due)));
  }

  function followCard(v) {
    var rank = function (c) { return isLate(c) ? 0 : isActive(c) ? 1 : 2; };
    var list = v.cases.filter(function (c) { return isActive(c) || c.status === 'Fixed'; }).sort(function (a, b) {
      return rank(a) - rank(b) || (a.due || a.fix || 0) - (b.due || b.fix || 0);
    });
    var hint = 'Open concerns, most urgent first, with their owner and deadline';
    if (!list.length) return card('Follow-up priorities', hint, null, [el('p', { class: 'empty', text: 'Nothing to follow up right now.' })]);
    var limit = state.allFollow ? list.length : 5;
    var more = null;
    if (list.length > 5) {
      more = el('button', { class: 'btn small', type: 'button', text: state.allFollow ? 'Show fewer' : 'View all ' + list.length });
      more.addEventListener('click', function () { state.allFollow = !state.allFollow; render(); });
    }
    var rows = list.slice(0, limit).map(function (c) {
      var href = caseLink(c);
      var concern = c.type === 'Urgent' ? el('span', { class: 'rating' }, [icon('critical'), 'Urgent report']) :
        c.rating ? ratingChip(c.rating) : el('span', { class: 'rating', text: c.type || 'Call request' });
      return el('tr', null, [
        el('td', { class: 'first', 'data-label': 'Site' }, [el('div', null, [
          el('div', { class: 'cell-main', text: c.unit }),
          el('div', { class: 'cell-sub' }, [href ? el('a', { href: href, target: '_blank', rel: 'noopener', text: c.no }) : c.no,
            ' · ' + c.code + (c.fo ? ' · FO ' + c.fo : '')]),
        ])]),
        el('td', { 'data-label': 'Concern' }, [el('div', null, [concern, c.said ? el('div', { class: 'said', text: clip(c.said, 110) }) : null])]),
        el('td', { 'data-label': 'Owner', text: person(c.owner) || 'Not set' }),
        el('td', { 'data-label': 'Next action', text: nextAction(c) }),
        el('td', { 'data-label': 'Due' }, [dueChip(c)]),
      ]);
    });
    return card('Follow-up priorities', hint, more, [el('div', { class: 'tbl-wrap' }, [el('table', { class: 'cards' }, [
      el('thead', null, [el('tr', null, ['Site', 'Concern', 'Owner', 'Next action', 'Due'].map(function (h) { return el('th', { text: h }); }))]),
      el('tbody', null, rows),
    ])])]);
  }

  /** Share of sites answered by the end of each day of the round, against the pass mark. */
  function trendCard(v) {
    var round = currentRound();
    var asked = v.sites.length;
    var title = 'Responses over time';
    var hint = 'Share of sites that have answered, day by day';
    if (!round || !asked) return card(title, hint, null, [el('p', { class: 'empty', text: 'The line starts when the first round goes out.' })]);
    var firstSent = v.sites.reduce(function (m, s) { return s.sent && (!m || s.sent < m) ? s.sent : m; }, 0);
    var start = dayStart(round.started || firstSent || NOW);
    var lastAns = v.sites.reduce(function (m, s) { return Math.max(m, s.ans || 0); }, 0);
    var end = dayStart(round.status === 'Closed' && lastAns ? lastAns : NOW);
    var pts = [];
    for (var d = start; d <= end && pts.length < 60; d += DAYMS) {
      var by = d + DAYMS;
      var n = count(v.sites, function (s) { return s.ans && s.ans < by; });
      pts.push({ t: d, n: n, p: n / asked });
    }
    var box = el('div', { class: 'chart' });
    var tbl = table(['Day', 'Answered', 'Share'], pts.map(function (p) { return [day(p.t), p.n, Math.round(p.p * 100) + '%']; }));
    redraws.push(function () { drawTrend(box, pts, asked); });
    return card(title, hint, withTable(box, tbl), [box, tbl]);
  }

  function drawTrend(box, pts, asked) {
    var W = box.clientWidth;
    if (!W) return;
    box.textContent = '';
    var H = 210;
    var m = { l: 40, r: 14, t: 14, b: 28 };
    var iw = W - m.l - m.r;
    var ih = H - m.t - m.b;
    var mark = D.passMark;
    var top = Math.max(mark * 1.6, pts.reduce(function (a, p) { return Math.max(a, p.p); }, 0) * 1.15);
    top = Math.min(1, Math.ceil(top * 10) / 10);
    var x = function (i) { return m.l + (pts.length < 2 ? iw / 2 : i * iw / (pts.length - 1)); };
    var y = function (p) { return m.t + ih - p / top * ih; };
    var svg = sv('svg', { width: W, height: H, role: 'img', 'aria-label': 'Share of sites answered by day. Latest ' +
      Math.round(pts[pts.length - 1].p * 100) + '%, pass mark ' + Math.round(mark * 100) + '%' });
    [0, top / 2, top].forEach(function (g) {
      svg.appendChild(sv('line', { class: g ? 'grid-l' : 'base-l', x1: m.l, x2: W - m.r, y1: y(g), y2: y(g) }));
      var t = sv('text', { x: m.l - 8, y: y(g) + 4, 'text-anchor': 'end' });
      t.textContent = Math.round(g * 100) + '%';
      svg.appendChild(t);
    });
    var step = Math.max(1, Math.ceil(pts.length / Math.max(2, Math.floor(iw / 70))));
    pts.forEach(function (p, i) {
      if (i % step && i !== pts.length - 1) return;
      if (i !== pts.length - 1 && pts.length - 1 - i < step) return;
      var t = sv('text', { x: x(i), y: H - 8, 'text-anchor': pts.length < 2 ? 'middle' : i === 0 ? 'start' : i === pts.length - 1 ? 'end' : 'middle' });
      t.textContent = day(p.t);
      svg.appendChild(t);
    });
    svg.appendChild(sv('line', { class: 'target-l', x1: m.l, x2: W - m.r, y1: y(mark), y2: y(mark) }));
    var tl = sv('text', { class: 'target-t', x: m.l + 6, y: y(mark) - 6 });
    tl.textContent = 'Pass mark ' + Math.round(mark * 100) + '%';
    svg.appendChild(tl);
    var dPath = pts.map(function (p, i) { return (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(p.p).toFixed(1); }).join(' ');
    if (pts.length > 1) {
      svg.appendChild(sv('path', { class: 'tarea', d: dPath + ' L' + x(pts.length - 1).toFixed(1) + ' ' + y(0) + ' L' + x(0).toFixed(1) + ' ' + y(0) + ' Z' }));
      svg.appendChild(sv('path', { class: 'tline', d: dPath }));
    }
    var last = pts[pts.length - 1];
    svg.appendChild(sv('circle', { class: 'pt', cx: x(pts.length - 1), cy: y(last.p), r: 5 }));
    var cross = sv('line', { class: 'cross', y1: m.t, y2: m.t + ih, visibility: 'hidden' });
    var dot = sv('circle', { class: 'pt', r: 5, visibility: 'hidden' });
    svg.appendChild(cross);
    svg.appendChild(dot);
    var hit = sv('rect', { x: m.l, y: 0, width: iw, height: H, fill: 'transparent' });
    svg.appendChild(hit);
    function at(clientX) {
      var r = svg.getBoundingClientRect();
      var i = pts.length < 2 ? 0 : Math.round((clientX - r.left - m.l) / iw * (pts.length - 1));
      return Math.max(0, Math.min(pts.length - 1, i));
    }
    function show(i) {
      var p = pts[i];
      cross.setAttribute('x1', x(i));
      cross.setAttribute('x2', x(i));
      cross.setAttribute('visibility', 'visible');
      dot.setAttribute('cx', x(i));
      dot.setAttribute('cy', y(p.p));
      dot.setAttribute('visibility', 'visible');
      var r = svg.getBoundingClientRect();
      showTip(Math.round(p.p * 100) + '% answered', day(p.t) + ': ' + p.n + ' of ' + plural(asked, 'site'), r.left + x(i), r.top + y(p.p));
    }
    function hide() { cross.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); tip.hidden = true; }
    hit.addEventListener('pointermove', function (e) { show(at(e.clientX)); });
    hit.addEventListener('pointerleave', hide);
    box.appendChild(svg);
    var legend = el('ul', { class: 'legend' }, [
      el('li', null, [el('i', { class: 'sw', style: 'background:var(--accent);height:3px;width:14px;border-radius:2px' }), 'Sites answered']),
      el('li', null, [el('i', { class: 'sw', style: 'height:0;width:14px;border-top:2px dashed var(--navy);border-radius:0' }), 'Pass mark']),
    ]);
    box.appendChild(legend);
  }

  function ratingsCard(v) {
    var counts = RATINGS.map(function (r) { return count(v.sites, function (s) { return s.rating === r; }); });
    var total = counts.reduce(function (a, b) { return a + b; }, 0);
    if (!total) return card('How clients rated us', null, null, [el('p', { class: 'empty', text: 'No answers yet.' })]);
    var bar = el('div', { class: 'seg', role: 'img', 'aria-label': RATINGS.map(function (r, i) {
      return r + ' ' + counts[i] + ' (' + pct(counts[i], total) + '%)';
    }).join(', ') });
    RATINGS.forEach(function (r, i) {
      if (!counts[i]) return;
      bar.appendChild(el('div', {
        class: 'blk ' + RKEY[r], style: 'flex:' + counts[i] + ' 1 0', tabindex: '0',
        'data-tip': r, 'data-val': plural(counts[i], 'site') + ', ' + pct(counts[i], total) + '%',
      }, [el('span', { text: pct(counts[i], total) + '%' })]));
    });
    var chart = el('div', null, [
      el('div', { class: 'seg-row' }, [bar]),
      el('ul', { class: 'legend' }, RATINGS.map(function (r, i) { return el('li', null, [el('i', { class: 'sw ' + RKEY[r] }), r + ' ' + counts[i]]); })),
    ]);
    var tbl = table(['Rating', 'Sites', 'Share'], RATINGS.map(function (r, i) { return [r, counts[i], pct(counts[i], total) + '%']; }));
    var score = 0;
    RATINGS.forEach(function (r, i) { score += SCORE[r] * counts[i]; });
    var calls = count(v.answers, function (a) { return a.call; });
    return card('How clients rated us', plural(total, 'site') + ' answered', withTable(chart, tbl), [
      chart, tbl,
      el('p', { class: 'small muted', text: 'Average ' + (score / total).toFixed(1) + ' out of 4' +
        (calls ? ' · ' + plural(calls, 'client') + ' asked for a call' : '') }),
    ]);
  }

  function foCard(v) {
    var groups = {};
    v.sites.forEach(function (s) {
      var k = s.fo || 'No FO';
      var g = groups[k] = groups[k] || { fo: k, asked: 0, answered: 0, low: 0, open: 0 };
      g.asked++;
      if (s.ans) g.answered++;
      if (s.rating === 'Average' || s.rating === 'Poor') g.low++;
    });
    v.cases.forEach(function (c) { var g = groups[c.fo || 'No FO']; if (g && isActive(c)) g.open++; });
    var rows = Object.keys(groups).map(function (k) { return groups[k]; }).sort(function (a, b) {
      return (b.answered / b.asked) - (a.answered / a.asked) || b.asked - a.asked || (a.fo < b.fo ? -1 : 1);
    });
    var mark = Math.round(D.passMark * 100);
    var hint = 'Share of their sites that answered · the line marks the ' + mark + '% pass mark';
    if (!rows.length) return card('Response by field officer', hint, null, [el('p', { class: 'empty', text: 'No sites in this round yet.' })]);
    var chart = el('div', null, rows.map(function (g) {
      var p = pct(g.answered, g.asked);
      return el('div', { class: 'mrow' }, [
        el('div', { class: 'bname', text: g.fo }),
        el('div', { class: 'meter', tabindex: '0', 'data-tip': g.fo, 'data-val': p + '% answered, ' + g.answered + ' of ' + g.asked }, [
          el('div', { class: 'fill', style: 'width:' + p + '%' }),
          el('div', { class: 'target', style: 'left:' + mark + '%' }),
        ]),
        el('div', { class: 'fig', text: g.answered + ' of ' + g.asked + ' · ' + p + '%' }),
        g.low || g.open ? el('div', { class: 'note', text: [g.low ? g.low + ' Average or Poor' : '', g.open ? plural(g.open, 'open concern') : ''].filter(Boolean).join(' · ') }) : null,
      ]);
    }));
    var tbl = table(['Field officer', 'Asked', 'Answered', 'Rate', 'Average or Poor', 'Open concerns'],
      rows.map(function (g) { return [g.fo, g.asked, g.answered, pct(g.answered, g.asked) + '%', g.low, g.open]; }), 'cards');
    return card('Response by field officer', hint, withTable(chart, tbl), [chart, tbl]);
  }

  function commentsCard(v) {
    var list = v.answers.filter(function (a) { return a.comment; }).sort(function (a, b) { return (b.time || 0) - (a.time || 0); });
    if (!list.length) return card('What clients wrote', null, null, [el('p', { class: 'empty', text: 'No comments yet.' })]);
    var box = el('div');
    function item(a) {
      return el('div', { class: 'cmt' }, [
        el('div', { class: 'meta' }, [ratingChip(a.rating), el('b', { text: a.unit }), el('span', { text: (a.fo ? 'FO ' + a.fo + ' · ' : '') + dayTime(a.time) })]),
        el('p', { text: a.comment }),
        a.areas.length ? el('div', { class: 'small muted', text: a.areas.join(', ') }) : null,
      ]);
    }
    list.slice(0, 5).forEach(function (a) { box.appendChild(item(a)); });
    var kids = [box];
    if (list.length > 5) {
      var more = el('button', { class: 'btn small more', type: 'button', text: 'Show all ' + list.length + ' comments' });
      more.addEventListener('click', function () { list.slice(5).forEach(function (a) { box.appendChild(item(a)); }); more.remove(); });
      kids.push(more);
    }
    return card('What clients wrote', 'Newest first', null, kids);
  }

  function sitesCard(v) {
    var sites = v.sites;
    var lastCase = {};
    v.cases.forEach(function (c) { if (!lastCase[c.code] || (c.opened || 0) > (lastCase[c.code].opened || 0)) lastCase[c.code] = c; });
    var filters = [
      ['all', 'All', function () { return true; }],
      ['answered', 'Answered', function (s) { return s.ans; }],
      ['waiting', 'Not answered', function (s) { return !s.ans; }],
      ['low', 'Average or Poor', function (s) { return s.rating === 'Average' || s.rating === 'Poor'; }],
      ['email', 'Email not sent', function (s) { return s.email !== 'Sent'; }],
    ];
    var body = el('tbody');
    var shown = el('p', { class: 'small muted' });
    var all = false;
    var moreBtn = el('button', { class: 'btn small more', type: 'button' });
    moreBtn.addEventListener('click', function () { all = true; draw(); });
    function emailText(s) {
      if (s.email === 'Sent') return 'Sent ' + day(s.sent) + (s.rem ? ', reminded ' + day(s.rem) : '');
      if (s.email === 'Queued') return 'Waiting to send';
      return s.email || '-';
    }
    function draw() {
      var f = filters.filter(function (x) { return x[0] === state.filter; })[0] || filters[0];
      var q = state.q.trim().toLowerCase();
      var rows = sites.filter(f[2]).filter(function (s) {
        return !q || (s.unit + ' ' + s.code + ' ' + s.fo + ' ' + s.client).toLowerCase().indexOf(q) >= 0;
      });
      body.textContent = '';
      var limit = all || q ? rows.length : (window.matchMedia('(max-width: 640px)').matches ? 8 : 15);
      rows.slice(0, limit).forEach(function (s) {
        var c = lastCase[s.code];
        var href = c && caseLink(c);
        body.appendChild(el('tr', null, [
          el('td', { class: 'first', 'data-label': 'Site' }, [el('div', null, [el('div', { class: 'cell-main', text: s.unit }), el('div', { class: 'cell-sub', text: s.code })])]),
          el('td', { 'data-label': 'Field officer', text: s.fo || '-' }),
          el('td', { 'data-label': 'Client', text: s.client || '-' }),
          el('td', { 'data-label': 'Email', text: emailText(s) }),
          el('td', { 'data-label': 'Answered', text: s.ans ? dayTime(s.ans) : '-' }),
          el('td', { 'data-label': 'Rating' }, [ratingChip(s.rating)]),
          el('td', { 'data-label': 'Concern' }, [c ? (href ? el('a', { href: href, target: '_blank', rel: 'noopener', text: c.no + ', ' + c.status }) : el('span', { text: c.no + ', ' + c.status })) :
            el('span', { class: 'muted', text: '-' })]),
        ]));
      });
      if (!rows.length) body.appendChild(el('tr', null, [el('td', { colspan: '7', class: 'empty', text: sites.length ? 'No site matches.' : 'No sites in this round yet.' })]));
      shown.textContent = 'Showing ' + Math.min(limit, rows.length) + ' of ' + plural(sites.length, 'site') +
        (rows.length !== sites.length ? ' (' + rows.length + ' match)' : '');
      moreBtn.hidden = rows.length <= limit;
      moreBtn.textContent = 'Show all ' + rows.length;
    }
    var chips = filters.map(function (f) {
      var b = el('button', { class: 'fchip', type: 'button', 'aria-pressed': String(state.filter === f[0]), text: f[1] + ' ' + count(sites, f[2]) });
      b.addEventListener('click', function () {
        state.filter = f[0];
        chips.forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
        draw();
      });
      return b;
    });
    var search = el('input', { class: 'search', type: 'search', placeholder: 'Search site, field officer or client', 'aria-label': 'Search sites' });
    search.value = state.q;
    search.addEventListener('input', function () { state.q = search.value; draw(); });
    draw();
    return card('All sites in this round', null, null, [
      el('div', { class: 'filters' }, chips.concat([search])),
      el('div', { class: 'tbl-wrap' }, [el('table', { class: 'cards' }, [
        el('thead', null, [el('tr', null, ['Site', 'Field officer', 'Client', 'Email', 'Answered', 'Rating', 'Concern'].map(function (h) { return el('th', { text: h }); }))]),
        body,
      ])]),
      shown,
      moreBtn,
    ]);
  }

  function missingCard() {
    if (D.list.error) return card('Sites not reached', null, null, [el('p', { class: 'empty', text: 'The client list could not be read: ' + D.list.error })]);
    var groups = {};
    D.list.missing.forEach(function (u) { (groups[u.fo || 'No FO'] = groups[u.fo || 'No FO'] || []).push(u); });
    var names = Object.keys(groups).sort(function (a, b) { return groups[b].length - groups[a].length || (a < b ? -1 : 1); });
    var details = el('details', null, [el('summary', { text: 'Show the ' + plural(D.list.noEmail, 'site') + ' by field officer' })].concat(names.map(function (fo) {
      return el('div', { class: 'cmt' }, [
        el('div', { class: 'meta' }, [el('b', { text: fo }), el('span', { text: plural(groups[fo].length, 'site') })]),
        el('p', { class: 'small', text: groups[fo].map(function (u) { return u.unit + ' (' + u.code + ')'; }).join(', ') }),
      ]);
    })));
    return card('Sites not reached', D.test ? 'Test sites with no dummy address in the Test clients tab' :
      'No client email yet. Field officers add them in the Missing emails tab of the client list; the next round picks them up.', null, [details]);
  }

  function roundsCard() {
    var rows = D.rounds.map(function (r) {
      var s = D.sites.filter(function (x) { return x.r === r.name; });
      var answered = count(s, function (x) { return x.ans; });
      var rated = count(s, function (x) { return x.rating; });
      var happy = count(s, function (x) { return x.rating === 'Excellent' || x.rating === 'Good'; });
      var cs = count(D.cases, function (c) { return c.r === r.name; });
      return [r.name, day(r.started), r.status, s.length, answered, pct(answered, s.length) + '%', rated ? pct(happy, rated) + '%' : '-', cs];
    });
    return card('Rounds', 'Newest first', null, [table(['Round', 'Started', 'Status', 'Asked', 'Answered', 'Rate', 'Positive', 'Concerns'], rows, 'cards')]);
  }

  function footer() {
    return el('p', { class: 'foot-note', text: demo ? 'Sample data with made-up sites and people, only to show the layout.' :
      'Only you and the people in Settings > Dashboard users can sign in. Client phone numbers and email addresses stay in the sheet. ' +
      'The numbers refresh every 5 minutes while this page is open.' });
  }

  /** Charts drawn to their real width, and share labels hidden where they do not fit. */
  function afterLayout() {
    window.requestAnimationFrame(function () {
      redraws.forEach(function (f) { f(); });
      Array.prototype.forEach.call(document.querySelectorAll('.blk'), function (b) {
        var s = b.querySelector('span');
        if (!s) return;
        s.classList.remove('off');
        if (s.offsetWidth + 10 > b.clientWidth) s.classList.add('off');
      });
    });
  }
  var resizeTimer;
  window.addEventListener('resize', function () { clearTimeout(resizeTimer); resizeTimer = setTimeout(afterLayout, 120); });

  setInterval(function () {
    if (D && !demo && document.visibilityState === 'visible') load(false);
  }, 5 * 60000);

  // ---------------------------------------------------------------- start
  if (params.get('demo') === '1') loadDemo();
  else if (/^[0-9a-f]{64}$/.test(params.get('k') || '')) linkScreen(params.get('k'));
  else {
    var cached = readCache();
    if (cached) { setData(cached); render(); }
    var waiting = true;
    load(false).then(function () { waiting = false; });
    // Signed out is answered at once; only a real wait for the numbers shows the loading shapes.
    if (!cached) setTimeout(function () { if (waiting && !D) loading(); }, 600);
  }
})();
