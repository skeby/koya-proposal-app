# Koya proposal app

Week 3 project for the Koya AI Automation Developer Program. A salesperson fills in notes from a client call, Claude writes a six-section proposal, a different person approves it, and the app emails it to the client as a private link with a PDF.

Next.js, Supabase (sign-in, database, private files), Claude, Resend, Vercel.

## How it works

1. **Inputs.** The salesperson fills in the form, chooses a saved client to start with, or chooses **Fill from notes** and pastes whatever they have: notes, an email, a call transcript, or files (PDF, Word, text, .vtt or .srt, up to 4 MB). Claude Haiku 5.5 sorts it into the form and the salesperson checks it. Names, price and timeline are copied from the notes by code, word for word, and anything unclear is left empty with the choices shown.
2. **Check.** Claude Haiku 5.5 looks for gaps, disagreements between the form and the files, and hidden instructions.
3. **Draft.** Claude Sonnet 5.6 writes the six sections. The app itself prints names, dates, the timeline and the price, exactly as typed.
4. **Edit.** Each section can be edited, regenerated on its own, or restored from its history. Numbers, dates and common promises that are not in the inputs are flagged for a person to check. The check compares words and numbers, so it does not replace reading the text.
5. **Approve.** Someone else reads the proposal beside the notes it was written from, then approves it or asks for changes. The first time a client is approved, the approver confirms their address and the client is saved. Nobody can approve their own proposal, and any edit removes the approval.
6. **Send.** The email goes only to saved clients. Every step and failure is in the activity log.

If Claude, the PDF, the email or the logging fails, the page says which step failed and what to do next, and the person at `ALERT_EMAIL` gets an email. An admin can make each step fail once with **Failure drill** on the Activity page, to show this.

## Set it up

1. Run the files in `supabase/migrations` in order on a new Supabase project. For an update, run new files there before deploying the code that needs them. In Authentication settings, turn off public sign-ups.
2. Copy `.env.example` to `.env.local` and fill it in. Never commit that file. On Vercel, add the same names as environment variables, with `APP_URL` set to the address of the deployed app.
3. `pnpm install`, then `pnpm dev`.
4. Use a Resend key with full access. The app asks Resend whether each email was delivered, and a sending-only key cannot do that. It asks on the Email page after a send, and about recent emails when someone opens the dashboard or the list.
5. Optional: for faster reports, add a Resend webhook to `https://<your app>/api/resend/webhook` for the delivered, delivery delayed, bounced, complained, failed and suppressed events, and put its signing secret in `RESEND_WEBHOOK_SECRET`. The webhook stays off until that is set.

### Accounts

Create people in Supabase (Authentication, Add user) and tick Auto Confirm User. Client replies go to `REPLY_TO`, or to the salesperson's sign-in address if that is empty. A new account can see nothing until it is given a role in the SQL editor:

```sql
update public.profiles set role = 'salesperson', full_name = 'Tunde Bakare' where email = 'tunde@example.com';
update public.profiles set role = 'approver', full_name = 'Ngozi Eze' where email = 'ngozi@example.com';
```

The roles are `salesperson`, `approver`, `sales_manager` and `admin`. The Team page shows what each one can do. To change that, or to add a role, change the `permissions` in the `roles` table. You need at least one person who writes and another who approves.

## How access is protected

Signed-in people can only read, and only what the row rules allow: people see their own proposals, or all of them if their role allows it. Every change goes through a database function that only the server can call, and the function checks the person's permission and the proposal's state. The checks ask for a permission, such as `approve_proposals`, and never for a role's name. Hiding a button is never what protects a rule.

## Limits

| What | Limit |
| --- | --- |
| Claude calls | 120 per person and 200 in total a day, or $5 a day |
| Client emails | 25 a day |
| Notes and supporting material | 5 pieces, 60,000 characters in total, about an hour of talk |
| Files | 4 MB, 100 pages, no scans |
| One Claude run | Stops with a clear message after about 3.5 minutes |

## Tests

```bash
pnpm typecheck
pnpm test                       # database rules, roles, clients, text rules, notes, dashboard and file reading
python3 test/e2e.py             # the full flow in a browser
python3 test/webhook.py         # delivery reports from Resend, after e2e.py
python3 test/e2e_more.py        # review fixes, filling from notes and the dashboard, after a fresh start
python3 test/e2e_roles.py       # clients, the team page and each role, after a fresh start
```

`pnpm test` needs Postgres on port 54329. The Python tests need the app running through `test/local/run.sh`, which uses local stand-ins for Supabase, Claude and Resend, so nothing is sent and no key is used. `test/live-notes.md` has six sample notes for checking the live app by hand. Results are in [docs/TEST-LOG.md](docs/TEST-LOG.md).
