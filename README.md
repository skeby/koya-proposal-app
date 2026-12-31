# Koya proposal app

Live at https://proposals.koya.checkmeout.me

Week 3 project for the Koya AI Automation Developer Program. A salesperson fills in notes from a client call, Claude writes a six-section proposal, a different person approves it, and the app emails it to the client as a private link with a PDF.

Next.js, Supabase (sign-in, database, private files), Claude, Resend, Vercel.

## How it works

1. **Inputs.** The salesperson fills in the form, chooses a saved client to start with, or chooses **Fill from notes** and pastes whatever they have: notes, an email, a call transcript, or files (PDF, Word, text, .vtt or .srt, up to 4 MB). Claude Haiku 5.5 sorts it into the form and the salesperson checks it. Names, price and timeline are copied from the notes by code, with an amount such as "₦1.6m" written out as ₦1,600,000, and anything unclear is left empty with the choices shown.
2. **Check.** Claude Haiku 5.5 looks for gaps, disagreements between the form and the files, and hidden instructions.
3. **Draft.** Claude Sonnet 5.6 writes the six sections. The app itself prints names, dates, the timeline and the price from the form.
4. **Edit.** Each section can be edited, regenerated on its own, or restored from its history. If a name changes in the form, the text follows. If the scope, the price or anything else changes, the sections about it say so. Numbers, dates and common promises that are not in the inputs are flagged for a person to check. The check compares words and numbers, so it does not replace reading the text.
5. **Approve.** The app asks one person who can approve. They read the proposal beside the notes it was written from, then approve it or ask for changes. An admin can add stages on the Approval flow page, for example a second approval from a certain price; each stage needs a different person. The first time a client is approved, the last approver confirms their address and the client is saved. Nobody can approve their own proposal, and any edit removes the approval.
6. **Send.** The email goes only to saved clients. Every step and failure is in the activity log.

People hear about what concerns them under the bell in the app, from the browser while a tab is open, and by email at the address they sign in with. My settings has a switch for the browser and one for email.

If Claude, the approval, the PDF, the email or the logging fails, the page says which step failed and what to do next, the reason is in Activity, and the person at `ALERT_EMAIL` gets an email. With `ALERT_WEBHOOK_URL` set, the same alert goes to a Slack or Discord channel, which also works when the email service is the thing that failed. Repeated failures of the same step on one proposal send one alert in ten minutes, because alerts and client emails share Resend's daily limit. An admin can make each step fail once with **Failure drill** on the Activity page, to show this.

## Set it up

1. Run the files in `supabase/migrations` in order on a new Supabase project. For an update, run new files there before deploying the code that needs them, unless the file says otherwise at the top. In Authentication settings, turn off public sign-ups.
2. Copy `.env.example` to `.env.local` and fill it in. Never commit that file. On Vercel, add the same names as environment variables, with `APP_URL` set to the address of the deployed app.
3. `pnpm install`, then `pnpm dev`.
4. Use a Resend key with full access. The app asks Resend whether each email was delivered, and a sending-only key cannot do that. It asks on the Email page after a send, and about recent emails when someone opens the dashboard or the list.
5. Optional: for faster reports, add a Resend webhook to `https://<your app>/api/resend/webhook` for the delivered, delivery delayed, bounced, complained, failed and suppressed events, and put its signing secret in `RESEND_WEBHOOK_SECRET`. The webhook stays off until that is set.
6. Optional: to have alerts in a channel, create an incoming webhook in Slack or Discord and put its address in `ALERT_WEBHOOK_URL`. Anyone who has that address can post there, so treat it like a password. Any other address gets the parts of the alert as JSON.
7. For the daily check, put a random text of at least 16 characters in `CRON_SECRET`. Vercel calls `/api/daily` once a day (`vercel.json`, between 08:00 and 09:00 in Lagos) and sends that text with it. It reminds whoever was asked of proposals that have waited for more than a day, and asks one more person. It also reads the database every day, which keeps Supabase's free plan from pausing the project. Without the secret the check stays off. It runs on its own and no page mentions it. If it has not run for two days, whoever runs the app gets an alert email.
8. Optional: for push notifications, make a key pair with `npx web-push generate-vapid-keys` and put it in `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`. Keep the private one secret, and keep both the same later: a browser that agreed belongs to one pair. Without them, notifications only pop up while a tab is open.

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

## Look at it on your own computer

```bash
bash test/local/preview.sh
```

This needs Node 22 or newer and no account, key or database. It starts its own Postgres with made-up proposals and stand-ins for Supabase, Claude and Resend, and prints the address and four accounts, one for each role. It cannot reach the live app, whatever is in `.env.local`, and no email is sent. If you turn on push notifications there, the made-up ones travel through the service of your browser's maker, encrypted, as they do in the live app.

## Tests

```bash
pnpm typecheck
pnpm test                         # database rules, roles, stages, clients, text rules, notes, dashboard, the PDF and file reading
bash test/browser.sh              # all eight browser suites
bash test/browser.sh e2e          # the full flow, and delivery reports from Resend
bash test/browser.sh e2e_more     # review fixes, filling from notes and the dashboard
bash test/browser.sh e2e_roles    # clients, the team page and each role
bash test/browser.sh e2e_review   # fixes from the full review, deleting, Arabic and Chinese
bash test/browser.sh e2e_feedback # text that follows the form, form rules, errors, notifications, quick pages, the daily check
bash test/browser.sh e2e_flow     # the stages of approval, amounts in each currency, who is asked, and one client saved once
bash test/browser.sh e2e_team     # adding people, choosing a password, changing a role and taking access away
```

GitHub runs all of this on every push (`.github/workflows/tests.yml`), except when only documents changed. The result is under Actions, and next to the commit. If a browser test fails, its screenshots are attached to the run. Vercel deploys `main` without waiting for the tests, so run them before pushing.

All of them need Postgres on port 54329. The browser tests also need Python with Playwright, and `pdftotext`. They build the app with the settings in `test/local/env.example` and never with `.env.local`, on local stand-ins for Supabase, Claude, Resend and the push services, so nothing is sent and no key is used. `test/local/scale.sql` fills a database with 500 people, 20,000 clients and 50,000 proposals, to time the lists. `test/live-notes.md` has six sample notes for checking the live app by hand. Results are in [docs/TEST-LOG.md](docs/TEST-LOG.md).
