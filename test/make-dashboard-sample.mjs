// Writes public/dashboard/sample.json, the made-up pilot round behind the dashboard's
// "See the layout with sample data" view (/dashboard/?demo=1). Nothing in it is real client data.
// Usage: node test/make-dashboard-sample.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sampleEnv } from './sample-data.mjs';

const env = sampleEnv();
const data = env.eval('dashboardData_(settings_())');
const ROLES = ['Operations lead', 'Regional manager', 'Client care', 'Training lead'];
data.viewer = '';
data.sheetUrl = '';
data.casesUrl = '';
data.cases.forEach((c, i) => { c.owner = ROLES[i % ROLES.length]; delete c.row; });
const text = JSON.stringify(data);
if (/@|example\.com|98450/.test(text)) throw new Error('the sample must carry no addresses or phone numbers');
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'dashboard', 'sample.json');
fs.writeFileSync(out, text + '\n');
console.log('wrote', out, text.length, 'bytes:', data.sites.length, 'sites,', data.answers.length, 'answers,', data.cases.length, 'cases');
