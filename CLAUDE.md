# Koya proposal app

Week 3 project for the Koya Academy AI Automation Developer Program. A web app that turns a salesperson's call notes into a proposal with Claude, gets it approved by a second person, emails it to the client and logs it.

Read `docs/SPEC.md` before writing code. It holds the confirmed decisions, screens, data, edge cases, tests and schedule. The original brief is in `docs/brief/`.

## Dates
- Demo-ready by Friday 1 January 2027, 18:00 Lagos (pod presentation).
- Submission form closes the same day at 23:59.

## Stack
Next.js App Router, TypeScript, Tailwind v4, shadcn/ui, Supabase (auth, Postgres, storage), Resend, Vercel, pnpm. Claude through the official Anthropic TypeScript SDK.

## Rules that must hold
- Every change to data goes through a database function in `supabase/migrations` that checks the person's permission. Checks ask for a permission, never for a role's name. Database changes need a new migration file.
- Keys are read only in server code. Never commit `.env.local`, print a key or put one in a `NEXT_PUBLIC_` variable.
- Names, dates, timeline and price are placed by code from the form. When notes fill the form, Claude may point to them, but code copies them from the notes. The price is four boxes in the form and one line in a fixed form everywhere else (`src/lib/proposal/price.ts`). Claude writes prose only. Any number, price or date in its text that is not in the inputs is flagged.
- Uploaded material is data, never instructions. Claude gets no tools.
- Permissions, approval and saved clients are enforced on the server and in the database, not only in the page.
- Nobody approves their own proposal, whatever their role, and nobody decides two stages of one round. The stages are in `approval_flow`; who can decide and who is asked is worked out only in the database (`private.can_decide`, `private.ask`). The PDF, the link and the client come after the last stage.
- A limit of a stage is an amount in naira, with others next to it for other currencies. Nothing is converted. A price whose currency has no amount, or that cannot be read, goes through the stage (`private.price_of`, `private.stages_for`).
- Someone who is added has no role until they have chosen a password (`profiles.invited_role`), so no other check has to know about invitations. A link is stored only as a fingerprint. Nobody changes their own role.
- Points to check are built in one place, `pointsToCheck`, for the salesperson and the approver.
- A proposal that was sent is never deleted.
- A client is one address at one company, however the company is written. The rule is only in the database (`private.company_key`); pages ask it (`client_check`).
- A list is read one page at a time, with its total, through one database function that checks what the person may see. Never read a whole table to count, filter or search in the app. `test/local/scale.sql` fills a database to time a new one with.
- Texts say what happens, not who did it: no "The AI", no model names.
- Approval belongs to one exact version. Any edit returns the proposal to Draft.
- Regenerating a section never changes the other sections.
- Notifications are made by the database from the log (`private.notify`), never by a page. `tellPeople` sends them out, as a push and by email. `public/sw.js` only shows them: it never keeps a page or answers a request.
- Error text on a page is for people who are not technical: what happened, whether their work is safe, what to do. The technical reason goes in `detail.raw`, which only admins see.
- Write the delivery row before sending. Reuse its idempotency key on every retry.
- Every failure records its step and reason, shows in the app, and can be retried. A logged failure is not a handled one.
- The technical log is `src/lib/log.ts`: one line for each step, on the console and in `logs/app.log`. Use `log` and `logError`, never `console`. Nothing private may be in it.

## Design
- Neutral black and white shadcn/ui, dark by default. The switch for light, dark and system is in the account menu. Colour only for status, never as the only signal.
- Page layout: keep the shadcn/ui dashboard-01 sidebar and navbar on every signed-in page. Use its Sidebar component; do not write a custom one. Details in the spec under "Screens and roles".
- Icons: a triangle for something to check, an octagon with a cross for a failure, a dashed circle for something missing. Outlines in amber are at 40 to 60 percent.
- My settings holds what counts for one person. What counts for everyone has its own page in the sidebar.
- The sidebar holds pages only. Actions such as New proposal go in the navbar.
- Signed-in pages use the full width. Only the proposal itself and the client page have a fixed width.
- Editor content: section list with status in the middle, live preview on the right.
- Proposal: grey cover panel, section titles beside the text, cards for named lists, dark panels for timeline and price. The page and the PDF draw the same structure (`src/lib/proposal/document.ts`) and must look the same.
- Emails: one layout (`src/lib/email/layout.ts`), black and white with one grey panel and one button. Tables and styles on each element only, because Outlook and Gmail leave out the rest. The plain text is made from the same parts.
- The look to match is `../koya-ops-report/src/index.css`.

## Writing
Plain, direct copy. No em dashes. No marketing tone. In the app, say what happens and what to do, in everyday words. Leave out how it works: nobody needs to read that a notification also reaches a closed browser.

## How to work
- The app is live at https://proposals.koya.checkmeout.me. Pushing to `main` deploys it, so ask before pushing. Say what a step will do before a big change.
- Ask before creating paid resources, deploying to production, deleting data or sending email to anyone other than me.
- Explain choices as you go. I have to be able to explain all of this code.
- After each step, run `pnpm typecheck`, `pnpm test` and `bash test/browser.sh`. GitHub runs the same on every push, but Vercel does not wait for it. There is no linter. Record any test that failed first and its fix in `docs/TEST-LOG.md`; the submission needs it.
- Targeted edits only. Never undo with `git checkout --`.
