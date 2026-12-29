# Week 3 spec: AI proposal app

Dec 28, 2026 · @Adeyinka Akinsanya

A web app where a salesperson turns call notes into a proposal with Claude, a second person approves it, and only then can it reach the client. The decisions below were confirmed on 28 December 2026.

## Decisions

| Topic | Decision | Why |
| --- | --- | --- |
| Stack | Next.js, TypeScript, Tailwind and shadcn/ui on Vercel, with Supabase for sign-in, database and file storage | Keeps the Claude and email keys on the server in one codebase |
| Approval | A separate approver role with its own sign-in; nobody approves their own proposal | The brief asks for internal approval; one person approving their own work is not a check |
| Delivery | The app sends the email with Resend from checkmeout.me, with a private proposal link and a PDF | Tests 6 and 7 cover email and logging failures, which need a live send |
| Allowed recipients | Email goes only to listed addresses. The list is on the Settings page, saved in the database; only approvers can change it, and it is checked again on the server at each send | Keeps test emails away from strangers, and the list can change without a new deployment |
| Supporting material | Paste text, or upload PDF, DOCX or TXT up to 4 MB each | Salespeople have files; 4 MB stays under Vercel’s default 4.5 MB request limit |
| Editor content | Layout of [AI Proposal & Quote Generator](https://dribbble.com/shots/27375341-AI-Proposal-Quote-Generator): section list with status in the middle, live preview on the right. Neutral black and white shadcn/ui, dark by default, colour only for status | Shows progress by section and the result side by side |
| Filling the form from notes | A button on New proposal opens a panel beside the form. The salesperson pastes anything or adds files, and Claude sorts it into the form. Nothing is saved until they save the form | Typing eleven fields after a call is slow. Keeping the notes beside the form makes checking quick |
| Video and audio | Not accepted. People paste the transcript that Zoom, Meet, Teams or Granola already makes | Claude's API takes no audio, so this needs a second paid service, large uploads and background jobs. The brief does not ask for it |
| Templates | Koya's proposal and email templates stay in the code. Editable ones are later work | The brief offers them as references. Approval covers the form and sections, not the email wording, so editable wording would first need a change to approval |
| Client page design | A plain version of the [Qwilr proposal page](https://templates.qwilr.com/qZZ9AHQRruOL): title, client, date, sections in one readable column, PDF download; no stock photos or decoration | The client only needs to read it |

## How a proposal moves

- Draft → In review → Approved → Sending → Sent, logged
- In review → Draft: changes requested
- Approved → Draft: edited after approval
- Sending → Delivery failed: a step fails
- Delivery failed → Sending: retry from that step

Approval belongs to one exact version. To change an approved or sent proposal, the salesperson chooses Edit proposal or New version, which returns it to Draft and removes the approval. The server checks the version again at the moment of sending.

## Screens and roles

Two roles sign in: salesperson and approver. The client never signs in and sees only the final proposal page.

Signed-in pages keep the page layout of the shadcn/ui dashboard template (dashboard-01): sidebar on the left, navbar across the top.

- **Sidebar:** Dashboard, Proposals, Activity and, for approvers, Settings. It holds pages only; New proposal is a button in the navbar. Proposals shows a count of what is waiting for that person. Account menu at the bottom.
- **Navbar:** sidebar toggle, page title or client name, status, the page's main action and the theme toggle.
- **Editor:** the sidebar starts collapsed to icons so the section list and preview have room. Below desktop width, the preview becomes a tab.
- **Phones:** the sidebar opens as a drawer.
- **Without the layout:** sign-in and the client page.

| Screen | Who | What it does |
| --- | --- | --- |
| Dashboard | Both | The page people land on. Salesperson: what needs them now, what is waiting for approval, what was sent in the last 30 days. Approver: decisions waiting, open failures, sent, and Claude cost in the last 24 hours against the limit. Both: a list of what to act on, and proposals by stage |
| Proposals | Both | List with client, status, owner, last change and any failure; approvers see what is waiting for them first |
| New proposal | Salesperson | The 11 intake fields, with a date picker. Fill from notes opens a panel for pasted notes, files and call transcripts, which fill the form for the salesperson to check |
| Editor | Salesperson | Six sections, each with edit, regenerate with an instruction, and version history; open gaps listed at the side; live preview |
| Review | Approver | Read-only proposal beside what is needed to decide: points to check, whether the client's address is allowed, changes asked for last time, open questions, and the notes it was written from. The full form and the email stay in their own tabs. Approve or Request changes (comment required) |
| Send | Salesperson | Exact preview of the client email (from, to, subject, body, link, PDF), recipient check, Send button with a confirmation |
| Settings | Approver | Allowed recipients: add or remove an exact email address, with who added it and when. Failure drill: make the next Claude, PDF, email or logging step fail once, to show how failures are handled |
| Activity | Both | Every generation, edit, decision, send, settings change and failure, with time, person and reason. 20 to a page, newest first, with a filter for failures. The page is in the address |
| Client page | Client | The approved version at a private link, with a PDF download |

**Width:** signed-in pages use the full width. On very wide screens the long boxes of the form stand side by side, so lines stay readable. Only the proposal itself and the client page have a fixed width.

**Email preview:** the preview and the sent email come from the same code, so they cannot differ. The wording comes from the template and is not editable at the Send step, so nothing unapproved reaches the client.

**Accounts:** created by hand in Supabase, with public sign-up off. A new account sees nothing until it is given a role. A Team page to invite people and manage roles is later work, considered only once everything else works.

## Data and Claude calls

Claude writes the prose. Names, dates, timeline and price come from the form and are placed by code, so Claude cannot change them. When notes fill the form, Claude only points at the words for these. Code finds those words in the notes and copies the notes themselves, email addresses are found by code alone, and code works out dates such as "yesterday".

| Table | Holds |
| --- | --- |
| profiles | User, name, role |
| proposals | Intake fields, status, owner, current version |
| materials | Pasted text or file, extracted text, extraction status |
| section\_versions | One row per section per change: text, author (Claude or person), instruction used |
| approvals | Version approved or returned, by whom, when, comment |
| allowed\_recipients | Email address in lowercase, added by, added at |
| deliveries | Frozen version, PDF, private link, email ID, status, attempts |
| events | Activity log, including every error |
| ai_calls | Each Claude call: model, tokens, cost, result |
| failure_drills | Steps an approver has set to fail once |

| Claude call | Model | Why |
| --- | --- | --- |
| Write the full draft | Sonnet 5.6 | Client-facing writing, few calls a day |
| Rewrite one section | Sonnet 5.6 | Has to match the tone of the sections around it |
| Find gaps and contradictions in the inputs | Haiku 5.5 | A short classification task |
| Sort notes into the form | Haiku 5.5 | Code checks every quote, so the small model is enough |

At $2 per million input tokens and $10 per million output, a draft with 4,000 tokens in and 2,500 out costs about $0.033 on Sonnet 5.6. The same draft on Haiku 5.5 is about $0.002. In the first live run, four drafts cost 1.5 cents each and took about 8 seconds. Both models will write the same three sample proposals before the choice is final, so the reflection sheet has evidence.

## Edge cases

Must = in the build for Friday. Later = named in the one-pager as future work.

### Inputs

| Case | What the app does | When |
| --- | --- | --- |
| Client name, company or email missing or invalid | Blocks generation and marks the field | Must |
| Price, timeline or scope missing | Generates, prints a visible “To confirm” marker in that section, and blocks submission until it is filled | Must |
| Vague notes such as “they want a website” | Lists the questions to ask the client instead of guessing | Must |
| Notes and supporting material disagree, for example on price | Form value wins; the conflict is shown to the salesperson | Must |
| Scanned PDF, password-protected or empty file | Says no text could be read and asks for a paste; never silently ignores the file | Must |
| File too large, or very long material | Size limit before upload; long text is refused with its length, not cut without notice | Must |
| Instructions hidden in an uploaded file | Material is passed as data, Claude has no tools, and code still controls price, recipient and approval | Must |
| Price as a range, in naira or in several currencies | Kept exactly as typed; no conversion or arithmetic by Claude | Must |
| Date of call in the future | Warning, not a block | Must |
| Second proposal for the same client and company | Shows the existing one before creating another | Later |

### Filling from notes

| Case | What the app does | When |
| --- | --- | --- |
| Client name, email or company not in the notes | The field stays empty, is marked, and blocks saving. Other fields can wait | Must |
| Two clients, addresses or amounts | None is chosen. The choices are shown under the field, one click each | Must |
| A price that was only discussed, or words left out such as "before VAT" | Left empty, or filled with the line it came from and a request to check it | Must |
| Claude changes a name, price or timeline | It is not found in the notes, so it never reaches the form | Must |
| Our own name, company or email address in the notes | Never used as the client's | Must |
| An address that is not complete, such as "ada at example dot com" | Shown, but not turned into an address | Must |
| A figure Claude added to the scope or needs | Flagged next to the field | Must |
| Call transcripts | Time codes and cue numbers are removed first, and speakers are kept | Must |
| Something already typed or corrected | Kept. Filling again and Undo only touch what the last fill wrote | Must |
| Claude is down, slow or cut off | The notes stay, the reason is shown, the form still works by hand, and the failure is in Activity | Must |
| One of several files cannot be read | It is named with the reason; the others are used | Must |
| Notes that are not about a client, or contain instructions for an AI | Nothing is filled, or a warning is shown | Must |
| Names or prices misheard in a transcript | Cannot be detected. The page asks people to read the fields before saving | Known limit |

### Claude

| Case | What the app does | When |
| --- | --- | --- |
| Invents a client result, case study, discount or guarantee | Prompt forbids it; code flags any number, price or date not found in the inputs | Must |
| Timeout, rate limit or overload | Up to two retries with a wait, then a clear failure within about 3.5 minutes; inputs stay saved and Retry works | Must |
| Answer cut off, refused or not in the expected format | Checks the stop reason and the shape; never saves a partial draft as complete | Must |
| One section is regenerated | Only that section gets a new version; the rest are untouched and the old text can be restored | Must |
| Regenerating over a manual edit | Warns first and keeps the edit as a version | Must |
| Double click on Generate | One run at a time per proposal | Must |
| A private price in the notes, such as how low we would go | An amount that is in the notes but not in the form is flagged and must be ticked | Must |
| Someone saves a newer version while text is being typed | Both texts are kept and the person chooses | Must |
| Someone runs up the API bill | Sign-in required, a daily limit per user and for the app, and cost logged on each call | Must |

### Approval

| Case | What the app does | When |
| --- | --- | --- |
| Salesperson approves their own proposal | Refused by the server, not only hidden in the page | Must |
| Text changes after approval | Approval is tied to a version, so any edit returns it to Draft | Must |
| Text changes while the approver is reading | Proposal is locked in review; the salesperson withdraws it to edit | Must |
| Two approvers act at once | First decision counts; the second sees what happened | Must |
| Approver never responds | List shows how long it has waited | Must |
| Reminder email to the approver | Sent after a set number of hours | Later |

### Delivery and logging

| Case | What the app does | When |
| --- | --- | --- |
| Send is called without approval | Refused by the server and logged | Must |
| Double click or retry on Send | Same idempotency key, so the client gets one email | Must |
| PDF fails | Email is not sent; status shows the failed step and Retry resumes there | Must |
| Email is rejected or bounces | Status becomes Delivery failed with the reason; the approved version is kept. The app asks Resend about bounces after a send and whenever someone opens the list, because the free plan's one webhook is used by another app | Must |
| Email goes out but logging fails | The delivery row is written before sending, so an unfinished send is visible. A retry with the same key settles it without a second email. After 23 hours, a person checks Resend and records what happened | Must |
| The client marks the email as spam | Shown on the Email page and in Activity | Must |
| The stored PDF is lost | It can be made again without a second approval | Must |
| Client link is guessed or shared | Long random link, hidden from search engines, and can be switched off | Must |
| Nobody notices a failure | Alert email to the owner and a failure count on the list | Must |
| The alert email fails too | The failure still shows in the app, which does not depend on email | Must |

### Allowed recipients

| Case | What the app does | When |
| --- | --- | --- |
| Client email is not on the list | A warning on the intake form; Send is refused and logged until an approver adds it | Must |
| The list is empty | Nothing can be sent, and Send says why | Must |
| Capital letters or spaces in an address | Trimmed and lowercased before comparing | Must |
| Address removed after approval | Send is refused, because the list is read at the moment of sending | Must |
| An approver login is misused to add many addresses | A daily send limit for the whole app, and each change is in Activity | Must |

### Email preview

| Case | What the app does | When |
| --- | --- | --- |
| Something changes between opening the preview and pressing Send | Send is refused and the new preview is shown | Must |
| A template field has no value | Send is blocked and the field is named; the client never sees a blank or {{client_name}} | Must |
| PDF is not ready | The preview says so, and Send stays off until it is | Must |
| Long names, or symbols such as < and & in a name | Shown as plain text in the preview and the email | Must |

## Tests

The seven rows match the evidence table on the Week 3 submission page.

| Test | How it is shown |
| --- | --- |
| Normal proposal generation | Full intake produces all six sections; every name, date and price matches the form |
| Missing information | Price and timeline left out: both sections show “To confirm” and submission is blocked |
| Supporting material used | A fact that appears only in the file shows up in the proposal; removing the file removes it |
| Section regeneration | Timeline is regenerated; the other five sections are compared before and after and are identical |
| Human approval before sending | Send is called directly on an unapproved proposal and refused |
| Final delivery and logging | Email arrives, private link opens in a private window, activity shows each step |
| Failure handling | Claude, PDF, email and logging are each made to fail in turn; each shows its step, reason and a working Retry |

## Schedule

The form closes on Friday at 23:59, but the pod presentation is at 18:00, so the app has to be ready for the presentation.

1. **Monday 28 December:** spec and design confirmed; app built, reviewed twice by a second agent and deployed; Week 2 retro at 18:00; first live run with Claude and Resend passed; review fixes, filling from notes and the dashboard built.
2. **Tuesday 29 December:** those deployed; sample notes run live; Sonnet and Haiku compared on three sample proposals; all seven tests, four failure drills and sign-out passed live.
3. **Wednesday 30 December:** seven tests again only if the app changes; evidence and one-pager started; office hours at 18:30.
4. **Thursday 31 December:** evidence table and draft one-pager; office hours at 18:00. No more changes to the app after the evening.
5. **Friday 1 January:** one-pager (a page and a half at most), video with one failure shown live and future improvements, reflection sheet, link check in a private window, then present at 18:00 and submit.

## Sources

- [Week 3 starter repo](https://github.com/quadri40/aat-c3-week-3-proposal-app): brief, intake fields, proposal and email templates
- [Claude pricing](https://platform.claude.com/docs/en/about-claude/pricing): model prices used in the estimate
- [Claude structured outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs): fixed response format and stop reasons
- [Resend idempotency keys](https://resend.com/docs/dashboard/emails/idempotency-keys): a repeated key within 24 hours does not send a second email
- [Vercel function limits](https://vercel.com/docs/functions/limitations): request size and run time
- [OWASP prompt injection cheat sheet](https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html): instructions hidden in uploaded material
- [Rework on AI quotes and proposals](https://resources.rework.com/libraries/ai-for-sales-operations/ai-generated-quotes-and-proposals): fixed prices by code, prose by AI, human review before sending
