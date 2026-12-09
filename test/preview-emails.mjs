// Renders the client emails as a person sees them, at phone and laptop width (not a test; for pictures).
import { createRequire } from 'node:module';
import { createEnv, seedClientList } from './gas-mock.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const out = process.argv[2] || '/tmp/email-preview';
const env = createEnv({ owner: process.env.PREVIEW_OWNER || 'abhi@example.com' });
seedClientList(env, 'LIST1');
const data = env.addBook('DATA1', 'Client feedback Z1 pilot');
data.insertSheet('Sheet1');
env.setActive(data);
env.run('setup');
env.setSetting('Client list file', 'LIST1');
env.setSetting('Form link', 'https://client-feedback.example.workers.dev/');
if (process.argv[3]) env.setSetting('Signed by', process.argv[3]);
env.run('menuSendTest');
// A client with two sites, from a live round on the sample client list.
env.setSetting('Test mode', false);
env.uiAnswers.prompt = 'Preview';
env.uiAnswers.alert = 'YES';
env.run('menuStartRound');
const mails = [env.outbox[0], env.outbox.find((m) => /2 sites/.test(m.subject))];
const fs = await import('node:fs');
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch();
for (const m of mails) {
  const name = /2 sites/.test(m.subject) ? 'multi' : 'single';
  const html = m.htmlBody.replace(/cid:([a-z0-9]+)/g, (_, id) => 'data:image/png;base64,' +
    Buffer.from(m.inlineImages[id].getBytes()).toString('base64'));
  for (const [w, tag] of [[390, 'phone'], [1100, 'laptop']]) {
    const p = await b.newPage({ viewport: { width: w, height: 900 }, deviceScaleFactor: 2 });
    await p.setContent(`<!DOCTYPE html><meta name="viewport" content="width=device-width"><body style="margin:0;background:#fff;font-family:Arial,sans-serif">
      <div style="padding:16px ${w > 600 ? 40 : 16}px 10px;border-bottom:1px solid #e0e0e0"><div style="font-size:${w > 600 ? 22 : 18}px;color:#1f1f1f">${m.subject}</div>
      <div style="font-size:14px;color:#555;margin-top:6px"><b>Stalwart Client Feedback</b> &lt;your work Gmail&gt; to me</div></div>
      <div style="padding:4px ${w > 600 ? 40 : 0}px 24px;max-width:900px">${html}</div></body>`);
    await p.screenshot({ path: `${out}/${name}-${tag}.png`, fullPage: true });
    await p.close();
  }
}
await b.close();
