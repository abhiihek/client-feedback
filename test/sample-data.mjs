// Builds a believable pilot round with fictional sites, for previews and screenshots.
// Nothing here is real client data.
import { createEnv } from './gas-mock.mjs';

export const OWNER = 'abhi@example.com';
const DAY = 86400000;
const HOUR = 3600000;

const FOS = ['Ravi K', 'Meena S', 'Imran P', 'Kavya R', 'Suresh N', 'Deepak M'];
const PLACES = ['Lakeview Tech Park T1', 'Orchid Business Bay', 'Sunrise Logistics Hub', 'Maple Software Campus',
  'Riverside Data Centre', 'Cedar Corporate Tower', 'Banyan Mall', 'Silver Oak Residency', 'Greenfield Warehouse',
  'Northgate IT Park B2', 'Lotus Hospital Annexe', 'Harbour Retail Plaza', 'Pinecrest Apartments', 'Skyline Offices',
  'Metro Cold Storage', 'Crescent Labs', 'Willow School', 'Granite Works Plant 2', 'Palm Grove Villas', 'Indigo Hotel',
  'Bluebell Clinic', 'Summit Tower A', 'Summit Tower B', 'Coral Co-working', 'Falcon Auto Showroom', 'Jasmine Foods Unit',
  'Vertex Pharma Store', 'Aster Tech Hub', 'Redwood Mall Parking', 'Echo Studios', 'Amber Textiles', 'Neem Park Society',
  'Opal Fintech Floor 4', 'Quartz Electronics', 'Saffron Kitchens', 'Teak Furniture Depot', 'Ultra Gym Central',
  'Vista Business Park', 'Zenith Logistics Bay 3', 'Kestrel Data Hall'];

export function sampleEnv({ test = false } = {}) {
  const env = createEnv({ owner: OWNER });
  const list = env.addBook('LIST1', 'Z1 pilot client list');
  const sh = list.insertSheet('Pilot list');
  sh.appendRow(['Site code', 'Unit', 'FO / manager', 'Strength', 'Client name', 'Client email', 'Other emails', 'Phone', 'Email check', 'Notes']);
  PLACES.forEach((p, i) => {
    const code = 'Z1-' + String(i + 1).padStart(3, '0');
    const fo = FOS[i % FOS.length];
    const noEmail = [4, 9, 13, 18, 23, 27, 31, 36].includes(i);
    const shared = i >= 21 && i <= 22 ? 'facilities@summit.example' : 'admin' + (i + 1) + '@client.example';
    sh.appendRow([code, p.toUpperCase(), fo, 4 + (i % 9), 'Client ' + (i + 1), noEmail ? '' : shared, '', "'98450" + String(10000 + i * 37).slice(-5), noEmail ? 'Missing' : 'OK', '']);
  });
  const data = env.addBook('DATA1', 'Client feedback Z1 pilot');
  data.insertSheet('Sheet1');
  env.setActive(data);
  env.run('setup');
  env.setSetting('Client list file', 'LIST1');
  env.setSetting('Form link', 'https://client-feedback.example.workers.dev/');
  env.setSetting('Office phone', '080 4000 0000');
  env.setSetting('Urgent phone', '98450 00000');
  env.setSetting('Emails per run', 100);
  if (!test) env.setSetting('Test mode', false);
  if (test) {
    env.setCell('Test clients', 0, 'Client email', 'dummy1@example.org');
    env.setCell('Test clients', 1, 'Client email', 'dummy2@example.org');
    env.setCell('Test clients', 2, 'Client email', 'dummy2@example.org');
  }
  env.uiAnswers.prompt = test ? 'Test 9 Dec' : 'Dec 2026';
  env.uiAnswers.alert = 'YES';
  env.run('menuStartRound');
  if (test) return env;

  const now = Date.now();
  const start = new Date(now - 5 * DAY - 3 * HOUR);
  env.setSetting('Round started', start);
  env.rows('Round units').forEach((u, i) => {
    env.setCell('Round units', i, 'Added', start);
    env.setCell('Round units', i, 'Sent', new Date(start.getTime() + 20 * 60000 * (i % 3)));
  });
  const tokens = {};
  env.outbox.forEach((m) => {
    const t = /\?t=(L[0-9a-f]{32})/.exec(m.htmlBody)[1];
    env.rows('Round units').filter((u) => u['Link id'] === t).forEach((u) => { tokens[u['Site code']] = t; });
  });
  const answers = [
    ['Z1-001', 4, [], 'Guards are alert and polite. Thank you.'],
    ['Z1-002', 3, [], ''],
    ['Z1-003', 4, [], 'Very happy with the night supervisor.'],
    ['Z1-006', 2, ['vacancies', 'night'], 'Night shift guard missing twice this week.'],
    ['Z1-007', 4, [], ''],
    ['Z1-008', 3, [], 'Good overall. Uniforms could be cleaner.'],
    ['Z1-011', 1, ['guards', 'incidents', 'night'], 'Gate guard was asleep at 2 am and a delivery van got in without a pass.', true],
    ['Z1-012', 4, [], ''],
    ['Z1-015', 3, [], ''],
    ['Z1-016', 2, ['documentation', 'operations'], 'Visitor register not maintained. No reply from the area officer.'],
    ['Z1-020', 4, [], 'Excellent team at our site.'],
    ['Z1-022', 3, [], ''],
    ['Z1-023', 3, [], ''],
    ['Z1-025', 4, [], ''],
    ['Z1-026', 2, ['training', 'guards', 'night'], 'New guards do not know the fire drill.'],
    ['Z1-030', 3, [], ''],
  ];
  answers.forEach(([code, rating, areas, comment, callMe]) => {
    const res = env.post({ action: 'submit', t: tokens[code], callMe: Boolean(callMe), answers: [{ code, rating, areas, comment }] });
    if (!res.ok) throw new Error(code + ' ' + JSON.stringify(res));
  });
  const urgent = env.post({ action: 'urgent', t: tokens['Z1-033'], code: 'Z1-033', text: 'Main gate barrier broken, guard alone at night.', phone: '' });
  if (!urgent.ok) throw new Error('urgent ' + JSON.stringify(urgent));

  // Spread the answer times over the last five days.
  const units = env.rows('Round units');
  const answeredAt = {};
  env.rows('Responses').forEach((r, i) => {
    const at = new Date(start.getTime() + (5 + i * 6.5) * HOUR);
    env.setCell('Responses', i, 'Time', at);
    answeredAt[r['Site code']] = at;
  });
  units.forEach((u, i) => {
    if (u.Answered) env.setCell('Round units', i, 'Answered', answeredAt[u['Site code']]);
    else if (i % 2 === 0) env.setCell('Round units', i, 'Reminded', new Date(now - 26 * HOUR));
  });

  const caseRow = (no) => env.rows('Cases').findIndex((c) => c.Case === no);
  const edit = (no, col, value) => {
    const sh2 = env.tab('Cases');
    const i = caseRow(no);
    const head = sh2.data[0].map((h) => sh2.cell(h));
    const c = head.indexOf(col) + 1;
    const old = env.rows('Cases')[i][col];
    sh2.set(i + 2, c, value);
    env.run('onEdit', { range: sh2.getRange(i + 2, c), oldValue: old, value });
  };
  const set = (no, col, value) => env.setCell('Cases', caseRow(no), col, value);
  const times = { 'C-0001': 4.2, 'C-0002': 3.1, 'C-0003': 2.6, 'C-0004': 1.7, 'C-0005': 0.15 };
  Object.keys(times).forEach((no) => {
    const opened = new Date(now - times[no] * DAY);
    set(no, 'Opened', opened);
    set(no, 'Due by', new Date(opened.getTime() + (no === 'C-0005' ? 4 : 48) * HOUR));
  });
  // C-0001 (Average, night shift): fixed and confirmed by the client.
  edit('C-0001', 'Cause', 'Relief guard not posted on two nights');
  edit('C-0001', 'Action taken', 'Posted a standby guard; FO checks nightly');
  edit('C-0001', 'Status', 'Fixed');
  set('C-0001', 'Fix date', new Date(now - 3 * DAY));
  env.run('tick');
  const k1 = env.rows('Cases')[caseRow('C-0001')]['Confirm id'];
  env.post({ action: 'confirm', c: k1, answer: 'yes' });
  set('C-0001', 'Closed', new Date(now - 2.5 * DAY));
  // C-0002 (Poor, guard asleep): client said it is still not fixed, so it is reopened.
  edit('C-0002', 'Status', 'In progress');
  edit('C-0002', 'Action taken', 'Guard replaced; surprise night checks started');
  edit('C-0002', 'Status', 'Fixed');
  set('C-0002', 'Fix date', new Date(now - 2 * DAY));
  env.run('tick');
  const k2 = env.rows('Cases')[caseRow('C-0002')]['Confirm id'];
  env.post({ action: 'confirm', c: k2, answer: 'no', comment: 'Still seeing the same guard at night.' });
  set('C-0002', 'Due by', new Date(now + 20 * HOUR));
  // C-0003 (Average, register): nobody has acted and it is past its deadline.
  // C-0004 (Average, training): in progress, due within hours.
  edit('C-0004', 'Status', 'In progress');
  // C-0005 (Urgent): fixed, waiting for the client.
  edit('C-0005', 'Status', 'Fixed');
  env.run('tick');
  env.setViewer(OWNER);
  return env;
}

export function dashboardHtml(env) {
  return env.run('doGet', { parameter: {} }).getContent();
}
