# Client feedback, Bengaluru Z1 pilot

Clients get one email with a one-minute feedback link. Every Average or Poor rating,
call request or urgent report opens a case with an owner and a deadline. Late cases
escalate on their own. Once a case is marked Fixed, the client is asked to confirm.
A dashboard shows everything, live.

Everything is free: Google Apps Script (your work Gmail sends the emails) and a
Cloudflare Worker on a free `workers.dev` address (the page clients see).

**Test mode is on from the start.** While it is on, emails go only to you and to the
dummy addresses in the Test clients tab. Nothing reaches a real client until you
untick Test mode yourself.

## How the pieces fit

| Piece | Where | What it does |
|---|---|---|
| `apps-script/Code.gs` and `apps-script/Dashboard.html` | Apps Script of the private sheet "Client feedback Z1 pilot" | Sends emails and reminders, keeps answers and cases in tabs, alerts and escalates, serves the dashboard |
| `public/` and `src/worker.js` | Cloudflare Workers, free `workers.dev` address | The feedback page clients open, and the dashboard at `/dashboard` (email-link sign-in). Both talk to the script |
| "Z1 pilot client list" sheet | Google Drive, shared with FOs | Units and client emails. FOs fill missing emails there. It never holds ratings |

FOs never see ratings: answers live only in the private sheet, which you do not share with them.

## Setup (about 20 minutes, on a laptop)

### 1. The script (Google)

1. Open the private sheet **Client feedback Z1 pilot** (Claude created it in your Drive; do not share it with FOs).
2. **Extensions > Apps Script.**
3. In `Code.gs`, select everything and delete it. Paste the whole of
   [`apps-script/Code.gs`](apps-script/Code.gs) (on GitHub, open the file, click **Copy raw file**).
4. Click **+** next to Files > **HTML**, name it `Dashboard` (Apps Script adds `.html`), delete what is in it,
   and paste the whole of [`apps-script/Dashboard.html`](apps-script/Dashboard.html).
5. Click **Save** (the disk icon).
6. In the function list at the top, pick **setup** and click **Run** (or, in the sheet, **Client feedback >
   Set up or repair**). Google asks for permission: **Review permissions**, pick your work account, tick
   **Select all**, then **Continue**. Setup builds all the tabs and the 10-minute timer. If you left a box
   unticked, the script stops and Google asks again; tick **Select all** and run it once more.

### 2. Two web app links (Google)

The script needs one public link that only the Cloudflare page uses. A second, Google-hosted dashboard
link is optional: the main dashboard is on our own address (see "The dashboard" below).

1. **Deploy > New deployment**, click the gear, pick **Web app**.
   - Description: `Client page`
   - Execute as: **Me**
   - Who has access: **Anyone**
   - **Deploy**, then copy the **Web app URL** and send it to Claude. It is not a password, and it
     does nothing without a client's personal link.
2. Optional, the older Google-hosted dashboard: **Deploy > New deployment** again, **Web app**,
   Description `Dashboard`, Execute as **Me**, Who has access **Anyone within** your company.
3. In **Settings > Dashboard users**, type ma'am's and the third person's company emails, separated by commas.
   You can always open it yourself.

### The dashboard

Open https://client-feedback.stalwartgroup.workers.dev/dashboard (it is also in **Settings > Dashboard link**,
and case alert emails link to it). Type your work email and press **Email me a sign-in link**. Open the
email on the same device and press **Continue to the dashboard**. You stay signed in there for 30 days.

- Only you and the emails in **Settings > Dashboard users** get a sign-in link. Anyone else sees the same
  "Check your email" screen and gets nothing.
- A link works once, for 15 minutes. **Sign out** ends the session at once.
- The dashboard shows no client phone numbers or email addresses; those stay in the sheet.
- https://client-feedback.stalwartgroup.workers.dev/dashboard/?demo=1 shows the layout with made-up data.

### 3. The page (Cloudflare)

1. Cloudflare dashboard > **Workers & Pages > Create > Import a repository**.
2. Connect GitHub if asked, and pick **abhiihek/client-feedback**.
3. Project name: `client-feedback`. Leave the build command empty; the deploy command stays `npx wrangler deploy`.
4. **Deploy.** Copy the address it shows, like `https://client-feedback.<your-name>.workers.dev`, and send it to Claude.

Claude then puts your script link into `wrangler.jsonc` (Cloudflare redeploys by itself) and fills
**Settings > Form link** with the page address.

Cloudflare deploys the `main` branch. If the code is on another branch, set it under the Worker's
**Settings > Build > Branch control**.

## Testing (nothing goes to clients)

1. **Client feedback > Send me a sample email.** A sample email for one test site comes to you.
   Tap a face, try a Poor rating, and see the case alert arrive and the case appear in the Cases tab.
   To show someone else, for example your manager, put their email in **Settings > Sample email also to**
   first: they get their own sample, once.
2. Put dummy addresses in the **Test clients** tab (or send them to Claude).
3. **Client feedback > Start a new round.** In Test mode it goes only to those dummy addresses.
   Answer from the dummy inboxes and watch the dashboard and the Cases tab.
4. In the Cases tab, set a case to **Fixed**. Within 10 minutes the dummy client gets "Is it fixed?".
   Answering No reopens the case and escalates it.
5. When you are done, **Client feedback > Close this round**.

## Going live (only when you say go)

1. **Client feedback > Close this round** (the test round).
2. In **Settings**, untick **Test mode**.
3. **Client feedback > Start a new round.** Emails go to the client list, 20 every 10 minutes.

## Day to day

- The case owner works only in the **Cases** tab: set Owner, Status, Cause, Action taken and Fix date.
  Every change is logged in **Case log**.
- FOs add missing client emails in the **Missing emails** tab of the client list. The next round picks them up.
- The sheet's **Dashboard** tab is a quick summary; the dashboard at `/dashboard` has every detail.
- Clients who tap **Unsubscribe** in an email are listed in the **Unsubscribed** tab and get no more feedback
  emails or reminders. If a client asks by phone or by reply, type their email on a new row there.

## After a code change

1. Paste the changed file into Apps Script and **Save**.
2. **Deploy > Manage deployments**, then for the **Client page** deployment (and the optional Dashboard one):
   pencil icon, Version: **New version**, **Deploy**. The links stay the same.

Cloudflare picks up page changes from GitHub by itself.

## Settings tab

| Setting | What it does |
|---|---|
| Form link | Address of the Cloudflare page. Every email links here |
| Client list file | The Z1 pilot client list sheet (file id or link) |
| Sender name | Name clients see on the email |
| Email subject | Subject of client emails ("Your feedback on our security service"). Add {site} to name the site. Reminders start with "Reminder: " |
| Signed by | Name and designation at the end of client emails, comma separated. Blank means Client Care Team |
| Reply-to email | Where client replies go. Blank means you |
| Case owner emails | Who gets new case alerts. Blank means you |
| Escalation emails | Who hears about late cases and "not fixed" answers. Blank means the case owners |
| Dashboard users | Who may sign in to the dashboard besides you (a sign-in link is emailed to them) |
| Dashboard link | The dashboard address (…workers.dev/dashboard), linked from alert emails |
| Office phone, Urgent phone | Shown to clients. Office phone also goes under the signature |
| Test mode | Ticked: only you and the Test clients get email |
| Test email | Where sample emails and test alerts go. Blank means you |
| Sample email also to | Others who get the sample email once, for example your manager |
| Sample site name | Site name in sample emails ("Test Client Site"). Real emails use the site names from the client list |
| Company address | Office address in the small print of client emails. Blank leaves it out |
| Emails per run | Emails sent every 10 minutes while a round is sending |
| Reminder after days | One reminder after this many days, only to sites that have not answered |
| Close round after days | The round closes by itself after this |
| Hours to act on a case, on an urgent case | Deadlines (48 and 4) |
| Pass mark | 0.25 means one site in four must answer |
| Keep data for days | Older answers, closed cases and log rows are deleted every night (90) |

## For developers

- `npm test` runs the script's tests against an in-memory stand-in for Google's services (`test/gas-mock.mjs`).
- `node test/e2e.mjs /tmp/e2e` runs the real Worker under `wrangler dev` against that stand-in and clicks
  through the pages in Chrome, saving screenshots.
- `npm run dev` serves the page locally; set `APPS_SCRIPT_URL` with `--var` to point it at a script.
- `node test/make-dashboard-sample.mjs` rebuilds `public/dashboard/sample.json`, the made-up data behind `/dashboard/?demo=1`.
