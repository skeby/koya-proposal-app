# Koya proposal app

Live at https://proposals.koya.checkmeout.me. To run it yourself, start at [Run it on your computer](#run-it-on-your-computer).

Week 3 project for the Koya AI Automation Developer Program. A salesperson fills in notes from a client call, Claude writes a six-section proposal, a different person approves it, and the app emails it to the client as a private link with a PDF.

Next.js, Supabase (sign-in, database, private files), Claude, Resend, Vercel.

## Run it on your computer

This needs [Node](https://nodejs.org) 22 or newer and Git, and no account, key or database. On Windows, use WSL.

```bash
git clone https://github.com/skeby/koya-proposal-app.git
cd koya-proposal-app
bash test/local/preview.sh
```

The script installs the packages, starts its own Postgres with made-up proposals, builds the app and starts it at http://localhost:3000. The first time takes a few minutes. Ctrl+C stops it.

| Role | Email | Password |
| --- | --- | --- |
| Salesperson | sales@koya.test | sales-local |
| Approver | approver@koya.test | approver-local |
| Sales manager | manager@koya.test | manager-local |
| Admin | admin@koya.test | admin-local |

These accounts exist only on your computer. Supabase, Claude and Resend are replaced by local stand-ins: the proposal text is fixed, no email is sent, and the terminal prints an address that shows each email. It cannot reach the live app, whatever is in `.env.local`. To judge what Claude writes, use the live app, or read the results in [docs/TEST-LOG.md](docs/TEST-LOG.md).

To run it with your own Supabase, Claude and Resend, see [Set it up with your own keys](#set-it-up-with-your-own-keys).

### Read the log

The app writes one line for each step to `logs/app.log`, and the same line to the console. `tail -f logs/app.log` follows it.

```
2026-12-31T12:30:35.917Z ERROR pdf.failed id=ce1640fe ms=2 reason="failure drill"
```

That is the time in UTC, the level (`INFO`, `WARN` for something refused, `ERROR` for a failure), the step, and what is known about it. `id` is the start of the proposal's id, which is also in the address of its page, `by` is the person, `ms` is how long it took, and `reason` is the technical reason. The first line of each run says what the app is connected to.

| Steps | What they are |
| --- | --- |
| `app.started`, `page.failed`, `action.failed` | The server starting, and errors that nothing else caught |
| `sign_in.done`, `sign_in.refused` | Signing in |
| `ai.input_check`, `ai.draft`, `ai.section:…`, `ai.fill` | Calls to Claude, with tokens, cost and tries |
| `database.…` | Every change to data, by the name of its function in `supabase/migrations` |
| `pdf.created`, `email.sent`, `alert.posted`, and the same with `failed` | The PDF, emails and alerts |

Notes, names, email addresses, private links and keys are never in it. What people did, in words, is on the Activity page. On Vercel files do not last, so there the lines go to Vercel's own log.

Two runs are kept as samples, both made with the stand-ins:

- [logs/sample-normal-run.log](logs/sample-normal-run.log): a proposal is written, approved and sent.
- [logs/sample-failed-run.log](logs/sample-failed-run.log): Claude is overloaded, the PDF fails and the email is refused. Each step is tried again and works, and the proposal is sent.

## Try the seven tests

These are the tests from [the brief](docs/brief/PRD.md), on your computer. Sign in as the Salesperson, and in a private window as the Approver.

| Test | Do this | What you see |
| --- | --- | --- |
| 1. Normal proposal | **New proposal**, **Fill with a made-up client**, **Save and continue**, **Generate proposal** | Six sections. Names, date, timeline and price are exactly those in the form |
| 2. Missing information | The same, but clear the price boxes before you save | Pricing says "To confirm", and **Send for approval** is refused until there is a price |
| 3. Supporting material | On the first proposal, open **Inputs**, choose **Paste text**, add "The client's budget is 2,000,000", then choose **Rewrite all six** on the Proposal tab | The introduction uses the notes, and the app warns that the two prices differ |
| 4. One section again | Open **Timeline**, type an instruction, choose **Regenerate** | Only that section changes. The old text is under History |
| 5. Human approval | Look at the **Email** tab, then choose **Send for approval**. Open the proposal as the Approver and choose **Approve** | **Send to client** stays off until someone else has approved |
| 6. Delivery and log | As the Salesperson, choose **Send to client** on the Email tab | The terminal prints an address that shows the email. The Activity tab has every step, with who did it and when |
| 7. Failure | As the Admin, open **Activity**, **Failure drill**, and tick a step. Then do that step with another proposal | The page says what failed and offers to try again. The reason is in Activity and in `logs/app.log`, and an alert email goes out |

What happened when each test was first run on the live app, and what was fixed, is in [docs/TEST-LOG.md](docs/TEST-LOG.md).

## Where things are

| Place | What it holds |
| --- | --- |
| [docs/SPEC.md](docs/SPEC.md) | Decisions, screens, data and every edge case |
| [docs/TEST-LOG.md](docs/TEST-LOG.md) | What was tested, what failed first, and the known limits |
| `src/app` | Pages, and `actions.ts` with everything a person can do |
| `src/lib/ai` | The instructions for Claude, the calls and the choice of models |
| `src/lib/proposal` | Placing the facts, checking the text, reading prices |
| `src/lib/email`, `src/lib/pdf` | The emails and the PDF |
| `src/lib/log.ts` | The log |
| `supabase/migrations` | Tables, permissions and every function that changes data |
| `test` | The tests, and `test/local` with the stand-ins |

## How it works

1. **Inputs.** The salesperson fills in the form, chooses a saved client to start with, or chooses **Fill from notes** and pastes whatever they have: notes, an email, a call transcript, or files (PDF, Word, text, .vtt or .srt, up to 4 MB). Claude Haiku 5.5 sorts it into the form and the salesperson checks it. Names, price and timeline are copied from the notes by code, with an amount such as "₦1.6m" written out as ₦1,600,000, and anything unclear is left empty with the choices shown.
2. **Check.** Claude Haiku 5.5 looks for gaps, disagreements between the form and the files, and hidden instructions.
3. **Draft.** Claude Sonnet 5.6 writes the six sections. The app itself prints names, dates, the timeline and the price from the form. If Claude is not available, or someone would rather write, **Write it yourself** puts the words of the form into the six sections, with the standard sentences from Koya's template. Sections that nobody edited are pointed out before approval.
4. **Edit.** Each section can be edited, regenerated on its own, or restored from its history. If a name changes in the form, the text follows. If the scope, the price or anything else changes, the sections about it say so. Numbers, dates and common promises that are not in the inputs are flagged for a person to check. The check compares words and numbers, so it does not replace reading the text.
5. **Approve.** The app asks one person who can approve. They read the proposal beside the notes it was written from, then approve it or ask for changes. An admin can add stages on the Approval flow page, for example a second approval from a certain price; each stage needs a different person. The first time a client is approved, the last approver confirms their address and the client is saved. Nobody can approve their own proposal, and any edit removes the approval.
6. **Send.** The email goes only to saved clients. Every step and failure is in the activity log.

People hear about what concerns them under the bell in the app, as a push notification in browsers that agreed, and by email at the address they sign in with. My settings has a switch for push and one for email.

If Claude, the approval, the PDF, the email or the logging fails, the page says which step failed and what to do next, the reason is in Activity, and the person at `ALERT_EMAIL` gets an email. With `ALERT_WEBHOOK_URL` set, the same alert goes to a Slack or Discord channel, which also works when the email service is the thing that failed. Repeated failures of the same step on one proposal send one alert in ten minutes, because alerts and client emails share Resend's daily limit. An admin can make each step fail once with **Failure drill** on the Activity page, to show this.

## Set it up with your own keys

1. **Install.** `git clone` as above, then `pnpm install`. Without pnpm: `npx pnpm@10 install`.
2. **Database.** Make a Supabase project and run the files in `supabase/migrations` in order, in its SQL editor, or all at once with `for f in supabase/migrations/*.sql; do psql "<connection string>" -v ON_ERROR_STOP=1 -f "$f"; done`. In Authentication settings, turn off public sign-ups. For an update, run new files there before deploying the code that needs them, unless the file says otherwise at the top.
3. **Settings.** Copy `.env.example` to `.env.local` and fill it in. Never commit that file. On Vercel, add the same names as environment variables.
4. **Start.** `pnpm dev`, then open http://localhost:3000. The log is in `logs/app.log`.
5. **First account.** See [Accounts](#accounts).

| Setting | Needed | What it is |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Yes | The project's address and public key |
| `SUPABASE_SECRET_KEY` | Yes | Can read and change everything. Used only on the server |
| `ANTHROPIC_API_KEY` | Yes | Claude |
| `RESEND_API_KEY` | Yes | A key with full access. The app asks Resend whether each email was delivered, and a sending-only key cannot do that |
| `EMAIL_FROM` | Yes | The sender, on a domain that is verified in Resend |
| `APP_URL` | On Vercel | The address of the app, for the links in emails |
| `REPLY_TO` | No | Where client replies go. Without it, to the salesperson |
| `ALERT_EMAIL` | No | Who gets an email when a step fails |
| `ALERT_WEBHOOK_URL` | No | An incoming webhook of Slack or Discord, for the same alerts in a channel. Anyone who has the address can post there, so treat it like a password. Any other address gets the parts of the alert as JSON |
| `CRON_SECRET` | No | Any random text of at least 16 characters, for the daily check. Without it the check stays off |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | No | For push notifications. Make a pair with `npx web-push generate-vapid-keys` and keep it: a browser that agreed belongs to one pair. Without it, notifications only pop up while a tab is open |
| `RESEND_WEBHOOK_SECRET` | No | For faster delivery reports: the signing secret of a Resend webhook to `/api/resend/webhook`, for the delivered, delivery delayed, bounced, complained, failed and suppressed events |
| `LOG_FILE` | No | Another place for the log |

**The daily check.** Vercel calls `/api/daily` once a day (`vercel.json`, between 08:00 and 09:00 in Lagos) with the text in `CRON_SECRET`. It reminds whoever was asked of proposals that have waited for more than a day, and asks one more person. Each person gets one email and one push for everything that waits for them. It also reads the database every day, which keeps Supabase's free plan from pausing the project. If it has not run for two days, whoever runs the app gets an alert email.

### Accounts

The first admin is made in Supabase: Authentication, Add user, with Auto Confirm User ticked, and then a role in the SQL editor:

```sql
update public.profiles set role = 'admin', full_name = 'Kemi Ojo' where email = 'kemi@example.com';
```

That person adds everyone else on the Team page. Each one gets an email with a link to choose a password, and has no access until they have done that. An admin can also send a new link to someone who forgot their password. The app sends at most 20 of these links a day.

Client replies go to `REPLY_TO`, or to the salesperson's sign-in address if that is empty. The roles are `salesperson`, `approver`, `sales_manager` and `admin`. The Team page, which only admins see, shows what each one can do. To change that, or to add a role, change the `permissions` in the `roles` table. You need at least one person who writes and another who approves.

Notifications are emailed to the address a person signs in with, so give each account an address that its person reads. Each person can switch the emails off under My settings. The app sends at most 40 of these a day.

### When someone leaves

On the Team page, choose Edit next to their name and set the role to No access. It works at once, their proposals and their name in the log stay, and what waited for their approval goes to someone else. If a stage has nobody left, the page says so, and so does the Approval flow page. An account with proposals cannot be deleted. To let someone else finish a proposal, give it a new owner who did not approve it: `update public.proposals set owner_id = (select id from public.profiles where email = '...') where id = '...'`.

## How access is protected

Signed-in people can only read, and only what the row rules allow: people see their own proposals, or all of them if their role allows it. Every change goes through a database function that only the server can call. The functions a person sets off check that person's permission and the proposal's state. The few that only record a result, such as a finished Claude call, are called by the server after such a check. The checks ask for a permission, such as `approve_proposals`, and never for a role's name. Hiding a button is never what protects a rule. A proposal that was sent cannot be deleted by anyone, and deleting one that was not leaves its history in Activity. The session cookie cannot be read by scripts in the page, and no other site can show the app in a frame.

The app says "AI" and never names the model. To change it, edit `src/lib/ai/models.ts`, the only file that names one, and run the notes in `test/live-notes.md` again. A model from another company also needs a new `src/lib/ai/client.ts`, the only file that calls it.

## Limits

| What | Limit |
| --- | --- |
| Claude calls | 120 per person and 200 in total a day, or $5 a day |
| Client emails | 25 a day |
| Notification emails | 40 a day. The free Resend plan has 100 a day for everything |
| Notes and supporting material | 5 pieces, 60,000 characters in total, about an hour of talk |
| Files | 4 MB, 100 pages, no scans |
| One Claude run | Stops with a clear message after about 3.5 minutes |

## Tests

```bash
pnpm typecheck
pnpm test                         # database rules, roles, stages, clients, text rules, notes, dashboard, the PDF and file reading
bash test/browser.sh              # all nine browser suites
bash test/browser.sh e2e          # the full flow, and delivery reports from Resend
bash test/browser.sh e2e_more     # review fixes, filling from notes and the dashboard
bash test/browser.sh e2e_roles    # clients, the team page and each role
bash test/browser.sh e2e_review   # fixes from the full review, deleting, Arabic and Chinese
bash test/browser.sh e2e_feedback # text that follows the form, form rules, errors, notifications, quick pages, the daily check
bash test/browser.sh e2e_flow     # the stages of approval, amounts in each currency, who is asked, and one client saved once
bash test/browser.sh e2e_team     # adding people, choosing a password, changing a role and taking access away
bash test/browser.sh e2e_log      # the log: a normal run, failures with their reason, and nothing private in it
bash test/browser.sh e2e_push     # push notifications
```

GitHub runs all of this on every push (`.github/workflows/tests.yml`), except when only documents changed. The result is under Actions, and next to the commit. If a browser test fails, its screenshots are attached to the run. Vercel deploys `main` without waiting for the tests, so run them before pushing.

All of them need Postgres on port 54329. The browser tests also need Python with Playwright, and `pdftotext`. They build the app with the settings in `test/local/env.example` and never with `.env.local`, on local stand-ins for Supabase, Claude, Resend and the push services, so nothing is sent and no key is used. `test/local/scale.sql` fills a database with 500 people, 20,000 clients and 50,000 proposals, to time the lists. `test/live-notes.md` has six sample notes for checking the live app by hand. Results are in [docs/TEST-LOG.md](docs/TEST-LOG.md).
