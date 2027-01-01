# Week 3 spec: AI proposal app

Dec 28, 2026 · @Adeyinka Akinsanya

A web app where a salesperson turns call notes into a proposal with Claude, a second person approves it, and only then can it reach the client. The decisions below were confirmed on 28 December 2026.

## Decisions

| Topic | Decision | Why |
| --- | --- | --- |
| Stack | Next.js, TypeScript, Tailwind and shadcn/ui on Vercel, with Supabase for sign-in, database and file storage | Keeps the Claude and email keys on the server in one codebase |
| Approval | Always by someone who may approve and did not write the proposal. Nobody approves their own, whatever their role | The brief asks for internal approval; one person approving their own work is not a check |
| Delivery | The app sends the email with Resend from checkmeout.me, with a private proposal link and a PDF | Tests 6 and 7 cover email and logging failures, which need a live send |
| Roles | Each person has one role. A role is a named set of permissions, kept in the database, and every check asks for the permission, not the role's name | People hold one job title but do several things. Someone with two jobs gets a role that covers both, and a new role is a new row, not new code |
| Clients | Email goes only to saved clients. A client is saved when the last approver approves the first proposal for them and confirms the address, and can then be chosen for the next proposal. The server checks again at each send | Keeps emails away from strangers without a separate list to look after, and a checked address is never typed again |
| Steps of approval | An admin sets the stages: a name, from which price it applies (in naira, and in any of the other seven currencies if wanted), and who decides it. It starts with one stage for every proposal, decided by anyone who can approve. Each stage needs a different person, and any change starts again at the first one | Companies want a second look at large amounts, and each one draws the line somewhere else. A small company never has to open the page |
| Limits in other currencies | An admin can add an amount for each currency to a stage. A currency without an amount always goes through it. Nothing is converted | With only a naira amount, a proposal for $100 needed every approval. Converting would let a rate that changes every day decide who has to approve |
| Who gets a proposal to approve | The app asks one person in the stage: whoever decided it before, then whoever has the fewest waiting, then whoever was asked longest ago. Each working day without an answer it also asks the next one. Others in the stage can step in | Telling everyone means many emails and nobody who feels it is theirs. Letting the salesperson choose means they can choose the easiest approver |
| Settings for one person or for everyone | My settings, in the menu under a person's name, holds only what counts for them. What counts for the whole company, the approval flow, has its own page in the sidebar for admins | Nobody should change something for everyone while they think it is for themselves |
| Supporting material | Paste text, or upload PDF, DOCX or TXT up to 4 MB each | Salespeople have files; 4 MB stays under Vercel’s default 4.5 MB request limit |
| Editor content | Layout of [AI Proposal & Quote Generator](https://dribbble.com/shots/27375341-AI-Proposal-Quote-Generator): section list with status in the middle, live preview on the right. Neutral black and white shadcn/ui, dark by default, colour only for status | Shows progress by section and the result side by side |
| Filling the form from notes | A button on New proposal opens a panel beside the form. The salesperson pastes anything or adds files, and Claude sorts it into the form. Nothing is saved until they save the form | Typing eleven fields after a call is slow. Keeping the notes beside the form makes checking quick |
| Video and audio | Not accepted. People paste the transcript that Zoom, Meet, Teams or Granola already makes | Claude's API takes no audio, so this needs a second paid service, large uploads and background jobs. The brief does not ask for it |
| Naming the model | The app says what happens and not who does it: "Generated the full draft", "Writing is not available". No page, message, log entry or data sent to the browser names a model or its company. A section says "Drafted" until a person saves it, and then it says who, so the two can be told apart. The models are named in one file, `src/lib/ai/models.ts`, and which one answered is kept in `ai_calls`, for whoever runs the app | Another model can take over without changing what people read, and staff do not need to know which one it is |
| Text that follows the form | When a name changes, code swaps it in the text in the same step. When anything else changes, each section says what changed since it was written, and only the sections that are about it. The person rewrites the section or confirms that it still fits | A name can be swapped safely. A changed scope cannot: the sentences around it were written for the old one. Tags in the text were tried and dropped: they hit other names such as "Kora Pay", and a private name would still be in the notes |
| Keeping pages quick | A page someone just left is remembered for 30 seconds, tabs and filters answer at once with a skeleton, and an open page asks whether anything changed: once a minute while someone can see it, when they come back to it or go to another page, and at once when a push notification arrives | A second cache in the browser (TanStack Query) would need its own copy of every read and of who may see it. The one in Next.js already has the pages |
| Lists that grow | Every list is read one page at a time, 20 rows and the total, by one database function that also checks what the person may see. Searching, counting and adding up happen in the database, on indexes. Tried with 500 people, 20,000 clients, 50,000 proposals and 505,000 log entries: every page is read in about a tenth of a second or less | Reading everything and filtering it in the app works with ten clients. With thousands it gets slow, and a limit on the number of rows silently leaves some out |
| Amounts in other currencies | Added up for each currency on its own and never converted. The large number is the currency that most proposals use; the others stand below it. Of a range the lower amount counts, and a proposal without a clear price is counted as that, not as zero | A rate changes every day and nobody agreed on one. The stages of approval do not convert either |
| Notifications | Made by the database from the log, in the same step as the decision. Shown under the bell, as a push notification in each browser that agreed, and by email to the address the person signs in with. Push and email can be switched off under My settings | Nothing can be decided without its notification, and no page has to remember to send one. Every account has an address its person reads, the demo accounts too |
| Asking for push notifications | Offered inside the bell with Turn on and Not now. The browser's own question comes only after Turn on | A browser asks once. People who open the bell to read would press Block, and the app could never ask again |
| Editing a section | A small editor with bold, subheading, list, undo and redo (Tiptap). The text is still saved with the three marks `### `, `- ` and `**`, and `src/lib/proposal/rich.ts` turns one into the other | Salespeople should not need to know the symbols. The AI, the checks, the history, the approval and the PDF did not have to change. There is no button for anything the proposal cannot show |
| Push notifications | The server sends them in the same step as the emails (`src/lib/push.ts`), encrypted for each browser, through the service of the browser's maker. `public/sw.js` shows them, also while every tab is closed. Someone who is looking at the app reads it there instead. A browser belongs to whoever signed in there last, and signing out stops it. The service worker keeps no pages, so it cannot show an old version of the app | A page that asks again and again costs the same whether something happened or not, and hidden tabs only asked in order to notify. A push cannot replace the open page's own look: some people block it, and a browser wants every push to be seen |
| A live connection (Supabase Realtime) | Not used. The page looks once a minute, and a push makes it look at once | It would tell open pages within a second, but it needs its own way in, because scripts in the page cannot read the session. It becomes worth it when several people work on the same proposal at once |
| The PDF of a sent proposal | Made once at approval and kept. A later change of the design does not touch it | The client always downloads the same file that was emailed |
| Templates | Koya's proposal and email templates stay in the code. Editable ones are later work | The brief offers them as references. Approval covers the form and sections, not the email wording, so editable wording would first need a change to approval |
| Proposal design | A grey cover panel with the title and the names, each section title beside its text, deliverables as small cards, timeline and price in dark panels. No stock photos or decoration. The page and the PDF look the same | It has to feel like a proposal, not a web page, and the two things a client looks for, when and how much, stand out |

## How a proposal moves

- Draft → In review → Approved → Sending → Sent, logged
- In review → Draft: changes requested
- Approved → Draft: edited after approval
- Sending → Delivery failed: a step fails
- Delivery failed → Sending: retry from that step

Approval belongs to one exact version. To change an approved or sent proposal, the salesperson chooses Edit proposal or New version, which returns it to Draft and removes the approval. The server checks the version again at the moment of sending.

## Screens and roles

The client never signs in and sees only the final proposal page. Everyone else has one of four roles:

| Permission | Salesperson | Approver | Sales manager | Admin |
| --- | --- | --- | --- | --- |
| Write and send their own proposals | Yes | | Yes | Yes |
| See everyone's proposals and activity | | Yes | Yes | Yes |
| Approve other people's proposals | | Yes | Yes | Yes |
| Add and remove clients | | | Yes | Yes |
| Delete other people's proposals | | | | Yes |
| See the team | | | | Yes |
| Set the stages that approval goes through | | | | Yes |
| Add people, change roles and take access away | | | | Yes |
| Run failure drills | | | | Yes |

Only a proposal that was never sent can be deleted. Whoever writes proposals can delete their own.

Everyone can see the clients. Below, "writes", "approves" and so on mean anyone whose role has that permission.

Signed-in pages keep the page layout of the shadcn/ui dashboard template (dashboard-01): sidebar on the left, navbar across the top.

- **Sidebar:** Dashboard, Proposals, Clients and Activity for everyone, and Team and Approval flow for admins. It holds pages only; New proposal is a button in the navbar. Proposals shows a count of what is waiting for that person. Account menu at the bottom, with the theme (light, dark or the same as the device), My settings and sign out.
- **Navbar:** sidebar toggle, page title or client name, status, the page's main action and the bell with notifications. Inside a proposal, the tabs stay under it while the page scrolls.
- **Editor:** the sidebar starts collapsed to icons so the section list and preview have room. Below desktop width, the preview becomes a tab.
- **Phones:** the sidebar opens as a drawer.
- **Without the layout:** sign-in, a card in the middle of the page as in the operations report, and the client page.

| Screen | Who | What it does |
| --- | --- | --- |
| Dashboard | Everyone | The page people land on. On top the steps a proposal goes through (draft, in review, approved, sent in the last 30 days), each with how many, what they are worth and a link to them. Below it one card with up to three lists as tabs: what needs this person, their own proposals with an approver, and other people's failures for who sees everything. Each shows five, with the price and how long it waits, and opens on the first list that is not empty. Beside it the five latest entries of the log, and under them what was sent each day and how long each step takes. All of it stands on one grid of cards. Everything is about the proposals this person may see |
| Proposals | Everyone | List with client, status, owner, last change and any failure, 20 to a page; what is waiting for this person comes first. The search looks for words from the company, client, address or salesperson. The filters show how many match under each, and the filter, text and page are in the address |
| New proposal | Who writes | The 11 intake fields, with a date picker. Saved clients searches the database while a person types and fills in the name, email and company; it lists 20, and more on request. Fill from notes opens a panel for pasted notes, files and call transcripts, which fill the empty fields for the person to check, so a saved client is never replaced by a name misheard in a transcript |
| Editor | The owner | Before the first draft: Generate proposal, or Write it yourself, which fills the six sections from the form without Claude. Both are in the navbar on every tab, and Generate proposal stays there while all the text is written by hand. After that six sections, each with edit, regenerate with an instruction, and version history; open gaps listed at the side; live preview. Send for approval shows the stages this price goes through and who can decide each one. While it waits, the page names the person who has it |
| Review | Who approves | Read-only proposal beside what is needed to decide: the stages if there is more than one,  points to check, whether this is a saved client, changes asked for last time, open questions, and the notes it was written from. The full form and the email stay in their own tabs. Approve or Request changes (comment required). For a new client, Approve needs one tick that names the address |
| Send | The owner | Exact preview of the client email (from, to, subject, body, link, PDF), recipient check, Send button with a confirmation |
| Clients | Everyone | Company, name, email, who saved them and when, 20 to a page. The search looks through all of them by words from the company, name or address, in any order, and is kept in the address. Who writes can start a proposal from a client. Who manages clients can add or remove one |
| Team | Who sees the team (admins) | Who has which role, 10 people to a page, with a search by name, address or role, and what each role allows, read from the table the database checks. Everyone else is sent to the Dashboard, and the database gives them only their own account and role. Names still show on proposals and in Activity. An admin can add a person, change a role, take access away, and send a link to someone who has not joined or forgot their password. Who has not joined yet is marked, and so is an email that did not go out |
| Choose a password | Whoever has the link from the email | Shows who the link is for and takes a password of at least 10 characters, then signs the person in. Opening the page changes nothing, because some mail programs open every link |
| Activity | Everyone | Every generation, edit, decision, send, change to the clients and failure, with time, person and reason. 20 to a page, newest first, with a filter for failures and a search by client, person or what happened. The page is in the address. Admins see what writing cost in the last 24 hours, and have a Failure drill button: it makes the next Claude, approval, PDF, email or logging step fail once, to show how failures are handled |
| My settings | Everyone | Where this person's notifications go: in-app (always on), push (on this device, also while the app is closed, set in each browser) and email, each of the last two with a switch. Opened from the account menu and from the bell |
| Approval flow | Who may set it (admins) | The stages in order, each with a name, the price it starts from, in one or more currencies, and who decides. They are moved by dragging, with the keyboard on the same handle, or with the arrows. The people for a stage are chosen from a list that searches by name, 20 at a time, like the one for saved clients. Try a price shows which stages a proposal would go through, in any currency. The page says who gets a proposal and what happens after a day |
| Client page | Client | The approved version at a private link, with a PDF download |

**Width:** signed-in pages use the full width. On very wide screens the long boxes of the form stand side by side, so lines stay readable. Only the proposal itself and the client page have a fixed width.

**Email preview:** the preview and the sent email come from the same code, so they cannot differ. The wording comes from the template and is not editable at the Send step, so nothing unapproved reaches the client.

**How the emails look:** all of them share one layout (`src/lib/email/layout.ts`), black and white with one grey panel and one button. The client's email starts with the cover of the proposal: title, who it is for, who wrote it and the date. Emails to colleagues show where the proposal stands, the client and the price. Each email also goes out as plain text with the same words.

**Accounts:** public sign-up is off. An admin adds people on the Team page with their name, address and role. The app makes the account without a password and emails a link that works once, within 7 days. The role only counts once the person has chosen a password, so until then they see nothing and no proposal is given to them. The database keeps a fingerprint of the link, never the link. The same page sends a link to someone who forgot their password, which works for 24 hours; their old password works until then, and a new one ends every other session. The app sends at most 20 such links a day, because these emails share Resend's limit with the ones to clients. The first admin is still made in Supabase.

## Data and Claude calls

Claude writes the prose. Names, dates, timeline and price come from the form and are placed by code, so Claude cannot change them. When notes fill the form, Claude only points at the words for these. Code finds those words in the notes and copies the notes themselves, email addresses are found by code alone, and code works out dates such as "yesterday".

| Table | Holds |
| --- | --- |
| profiles | User, name, email, role, and whether they want notifications by email |
| roles | Name and permissions of each role |
| proposals | Intake fields, status, owner, current version |
| materials | Pasted text or file, extracted text, extraction status |
| section\_versions | One row per section per change: text, author (AI or person), instruction used, and the form it was written from |
| approvals | Version approved or returned, by whom, when, comment, and at which stage of which round |
| approval_flow | The stages an admin has set, in one row with a version number |
| approval_asks | Who was asked to decide which stage, and when |
| clients | Name, company, email in lowercase, who saved them and when. A client is there once, however the company is written. One address can belong to several companies |
| deliveries | Frozen version, PDF, private link, email ID, status, attempts |
| events | Activity log, including every error |
| notifications | Who should hear about what, made from the log. Each person reads only their own |
| private.push\_browsers | The browsers that agreed to push notifications, and whose they are. Nobody can read it from a browser. At most ten for one person |
| ai_calls | Each Claude call: model, tokens, cost, result. Signed-in people can read what it cost, not the model or the error |
| failure_drills | Steps an admin has set to fail once |

| Claude call | Model | Why |
| --- | --- | --- |
| Write the full draft | Sonnet 5.6 | Client-facing writing, few calls a day |
| Rewrite one section | Sonnet 5.6 | Has to match the tone of the sections around it |
| Find gaps and contradictions in the inputs | Haiku 5.5 | A short classification task |
| Sort notes into the form | Haiku 5.5 | Code checks every quote, so the small model is enough |

At $2 per million input tokens and $10 per million output, a draft with 4,000 tokens in and 2,500 out costs about $0.033 on Sonnet 5.6. The same draft on Haiku 5.5 is about $0.002. In the first live run, four drafts cost 1.5 cents each and took about 8 seconds. Both models then wrote the same three sample proposals. Haiku added claims that were not in the notes in all three, so Sonnet stays.

## Edge cases

Must = in the build for Friday. Later = named in the one-pager as future work.

### Inputs

| Case | What the app does | When |
| --- | --- | --- |
| Client name, company or email missing or invalid | Blocks generation and marks the field. An address with a comma, a full stop or brackets around it is refused here, not after approval | Must |
| Names or text in Arabic or Chinese | Printed in the PDF with their own fonts, Arabic from right to left | Must |
| Text in a script the PDF has no font for, such as Hebrew, Korean or Hindi | Named under Points to check before approval, and on the Email page. The PDF shows □ there; the web page shows the letters | Must |
| Half an emoji or an invisible character in a file or a cut-off name | Removed before saving, so it cannot make a save fail | Must |
| Price, timeline or scope missing | Generates, prints a visible “To confirm” marker in that section, and blocks submission until it is filled | Must |
| Vague notes such as “they want a website” | Lists the questions to ask the client instead of guessing | Must |
| Notes and supporting material disagree, for example on price | Form value wins. The salesperson and the approver see both, with the name of the material it is in. The name opens that text on the Inputs page with the words marked | Must |
| The words were not quoted exactly, or are in two pieces of material | It goes by the amounts. If it is still not clear which one, it says "the material" and names none | Must |
| Scanned PDF, password-protected or empty file | Says no text could be read and asks for a paste; never silently ignores the file | Must |
| File too large, or very long material | Size limit before upload; long text is refused with its length, not cut without notice | Must |
| Instructions hidden in an uploaded file | Material is passed as data, Claude has no tools, and code still controls price, recipient and approval | Must |
| The price is unclear because it is free text | Four boxes: currency, price, an optional "up to" for a range, and payment terms. The amount boxes take only numbers. Code writes them as one line, such as "₦2,000,000 to ₦3,000,000, half upfront", which is what is saved and printed | Must |
| A price typed or pasted in another way, such as "1.6m", "N1,600,000" or "₦1.6m, half upfront" | Written out in full and sorted into the boxes. What cannot be read is not taken, with the reason | Must |
| A price in another currency | Chosen from a list of eight. Nothing is converted | Must |
| A price saved before there were boxes | Read into the boxes when the form opens. Saving it again writes the amount out and does not call the price changed. A sent proposal stays as it is | Must |
| Date of call in the future | Refused, and those days cannot be picked. A date more than a year ago is pointed out | Must |
| A price or timeline that cannot be right, such as -500, -3 weeks, an "up to" below the price, or payment terms without an amount | Refused, with the reason under the field, again on the server, and once more when it is sent for approval | Must |
| A price or timeline that looks unusual: zero, a few zeros too many or too few, payment terms with a higher amount or another currency, no unit, more than three years, a date that has passed | Pointed out in the form, marked on its section instead of "Ready", and listed for the salesperson and the approver | Must |
| Second proposal for the same client | The form links to the one that exists, and does not block a new project. If it belongs to a colleague, the page says only that there is one | Must |
| Discard | Asks first, and clears the notes and files too, so they cannot end up with the next client | Must |
| A name changes after the text was written | Swapped everywhere in the text, "Ltd" and "'s" included, and the old text stays in the history. A different company such as "Kora Pay", or a word such as "Sunday" that may only look like the name, is left alone and flagged | Must |
| Scope, needs, services, timeline, price or files change after the text was written | The sections about it say so, for example "Scope changed". Rewrite, edit, or It still fits | Must |

### Filling from notes

| Case | What the app does | When |
| --- | --- | --- |
| Client name, email or company not in the notes | The field stays empty, is marked, and blocks saving. Other fields can wait | Must |
| Two clients, addresses or amounts | None is chosen. The choices are shown under the field, one click each | Must |
| A price that was only discussed, or words left out such as "before VAT" | Left empty, or filled with the line it came from and a request to check it | Must |
| A range in the notes, such as "between ₦2m and ₦3m" | One price: it fills both amounts. Two separate prices are still offered as a choice | Must |
| Words that make a price less than firm, such as "about ₦2m" or "from ₦500,000" | Not filled in. The amount is offered as a choice | Must |
| A price without a currency in the notes | Taken as naira, with a request to check it | Must |
| Needs, scope or goals of one or two words | Pointed out, because the AI writes from them. A single letter is refused | Must |
| Claude changes a name, price or timeline | It is not found in the notes, so it never reaches the form | Must |
| Our own name, company or email address in the notes | Never used as the client's | Must |
| An address that is not complete, such as "ada at example dot com" | Shown, but not turned into an address | Must |
| A figure Claude added to the scope or needs | Flagged next to the field | Must |
| Call transcripts | Time codes and cue numbers are removed first, and speakers are kept | Must |
| Something already typed or corrected | Kept. Filling again and Undo only touch what the last fill wrote | Must |
| Claude is down, slow or cut off | The app tries again by itself, up to three times for a draft. If that fails, the notes stay, the reason is shown and the failure is in Activity. The form works by hand, and Write it yourself fills the sections from the form, so the proposal can go on without Claude. What nobody edited is a point to check for the salesperson and the approver | Must |
| One of several files cannot be read | It is named with the reason; the others are used | Must |
| Notes that are not about a client, or contain instructions for an AI | Nothing is filled, or a warning is shown | Must |
| Names or prices misheard in a transcript | Cannot be detected. The page asks people to read the fields before saving | Known limit |

### Deleting

| Case | What the app does | When |
| --- | --- | --- |
| A proposal that was sent, or whose send was started | Cannot be deleted, by anyone. It is the record of what the client got. Its link can be turned off | Must |
| Claude is writing it | Refused until the run is done | Must |
| It is waiting for approval, or was just approved | Can be deleted. The approver who has it open is told that it is gone | Must |
| Delete and Send at the same moment | The database does one after the other: either it is sent and stays, or it is gone and nothing goes out | Must |
| The history | Activity keeps every entry with the company's name, and says who deleted it. Claude's cost still counts | Must |
| Files | Removed from private storage. If that fails, the delete still counts and Activity says which files are left | Must |

### Claude

| Case | What the app does | When |
| --- | --- | --- |
| Invents a client result, case study, discount or guarantee | Prompt forbids it; code flags any number, price or date not found in the inputs | Must |
| Timeout, rate limit or overload | Up to two retries with a wait, then a clear failure within about 3.5 minutes; inputs stay saved and Retry works | Must |
| Answer cut off, refused or not in the expected format | Checks the stop reason and the shape; never saves a partial draft as complete | Must |
| One section is regenerated | Only that section gets a new version; the rest are untouched and the old text can be restored | Must |
| Regenerating over a manual edit | Warns first and keeps the edit as a version | Must |
| Double click on Generate | One run at a time per proposal | Must |
| A price or promise typed into "Rewrite this section" | Flagged as coming from the request and not from the form | Must |
| The key is wrong or out of credit, or the model is gone | Said once, before a draft is started: trying again will not help yet, and who to ask. The team is alerted with the technical reason | Must |
| The text is written, but the connection drops while saving it | Saved again up to three times. The database stores the same answer once | Must |
| Email addresses and phone numbers in the notes | Those in a usual form are replaced by labels before anything is sent to the AI, and put back in its answer. Code finds the client's address by itself | Must |
| A private price in the notes, such as how low we would go | An amount that is in the notes but not in the form is flagged and must be ticked | Must |
| Someone saves a newer version while text is being typed | Both texts are kept and the person chooses | Must |
| Someone runs up the API bill | Sign-in required, a daily limit per user and for the app, and cost logged on each call | Must |

### Approval

| Case | What the app does | When |
| --- | --- | --- |
| Someone approves their own proposal | Refused by the server for every role, admins too, not only hidden in the page | Must |
| Someone's role changes or is taken away | Every read and every change asks the database what the role allows now | Must |
| The proposal is large and one approval is not enough | An admin adds a stage from a set price. For a range, the higher amount counts. Exactly the amount counts too | Must |
| The price is in another currency, cannot be read, or has a higher amount in its payment terms | In another currency, the amount that a stage has for that currency counts, and a stage without one always applies. A price that cannot be read, or that names two currencies, goes through every stage, because nobody can say what the total is. What comes on top in the terms, such as "plus ₦300,000 for training", is added. The box that sends a proposal says why each stage is there | Must |
| The price is for one month, branch or other part | The stages go by the amount as it is written. The salesperson and the approver are told | Must |
| A flow that no proposal could finish, because a stage has nobody or two stages have only one person between them | Refused when it is saved, and again when a proposal is sent | Must |
| No stage for a price | Cannot happen: the first stage always covers every proposal | Must |
| Someone is the only one for a later stage | They are kept for it, and the page tells them why they cannot decide the earlier one | Must |
| The same person approves two stages | Refused. It then waits for someone else | Must |
| The flow changes while a proposal waits | It keeps the stages it was sent with | Must |
| The flow changes between opening Send for approval and pressing it | Refused once, and the box shows the new stages | Must |
| Two admins change the flow at the same time | The second one cannot save. The page says why, and shows the new stages once they discard their own changes | Must |
| Changes requested, withdrawn or edited after the first stage | It starts again at the first stage, with the person who knows it | Must |
| An approval from an old page, after it was withdrawn and sent again | Refused. Each time it is sent has its own number | Must |
| A new version of a sent proposal gets its first approval | The PDF and the link the client has do not change. Both are made after the last approval | Must |
| The person who was asked leaves or loses the role | The next one is asked at once when an admin changes it on the Team page, and gets an email. Others in the stage can decide too | Must |
| An invitation goes to a wrong address | The admin takes it back. The link stops working at once and the account is deleted | Must |
| The email with an invitation fails | The person stays in the list, marked, and the admin sends it again. The reason is in Activity | Must |
| Someone who left comes back | Adding the same address takes up their old account, with a new link | Must |
| An admin takes away their own role, or two admins take away each other's in the same moment | Refused, so someone can always change the team | Must |
| Taking a role away leaves too few people to approve | Allowed, with a warning that points to the Approval flow page | Must |
| Nobody is left for a stage | The salesperson and the admins hear it, at once if it happens when an earlier stage is approved, or else on the next working morning. An admin chooses someone else, then the salesperson withdraws it and sends it again | Must |
| Someone leaves, and the flow no longer has enough people | The Approval flow page says so, and at which stage. A proposal that nobody could finish cannot be sent | Must |
| A deal split into two smaller proposals to stay below the amount | Not prevented. The approver sees the client's other proposals | Known limit |
| Text changes after approval | Approval is tied to a version, so any edit returns it to Draft | Must |
| Text changes while the approver is reading | Proposal is locked in review; the salesperson withdraws it to edit | Must |
| Two approvers act at once | First decision counts; the second sees what happened | Must |
| The decision cannot be saved, for example because the database is down | The dialog says so and stays open with the comment and tick. The proposal stays in review, the reason is in Activity, an alert goes out, and the same button tries again | Must |
| Approver never responds | They get one reminder each working day for everything that waits for them, by email and as a push, and one more person is asked each time. The list and the page say who has it and for how long | Must |
| Nobody else can approve | The app says so, and does not let it be sent for approval into nothing | Must |
| Reminder to the approver | A check runs every working morning. What has waited for more than a day is under the bell of whoever was asked, and in one email | Must |
| The daily check does not run for two days | Whoever runs the app gets an alert email, once a day. No page mentions the check, because nobody who works on proposals can do anything about it | Must |
| Someone approves or asks for changes while the salesperson has the page open | The page says so, with the reason, and unlocks by itself | Must |

### Delivery and logging

| Case | What the app does | When |
| --- | --- | --- |
| Send is called without approval | Refused by the server and logged | Must |
| Double click or retry on Send | Same idempotency key, so the client gets one email | Must |
| PDF fails | Email is not sent; status shows the failed step and Retry resumes there | Must |
| Email is rejected or bounces | Status becomes Delivery failed with the reason; the approved version is kept. The app asks Resend about bounces after a send and whenever someone opens the list, because the free plan's one webhook is used by another app | Must |
| Email goes out but logging fails | The delivery row is written before sending, so an unfinished send is visible. A retry with the same key settles it without a second email. After 23 hours, a person checks Resend and records what happened. If it never went out, it can be sent again or edited | Must |
| The client marks the email as spam | Shown on the Email page and in Activity | Must |
| The stored PDF is lost | It can be made again without a second approval | Must |
| A newer version is sent, but the client opens the old link | The old page says that a newer version was sent, so an old price is not taken for the current one | Must |
| Someone presses Retry again and again while a service is down | Every failure is logged, but only one alert goes out in ten minutes, so alerts cannot use up the emails clients need | Must |
| Client link is guessed or shared | Long random link, hidden from search engines, and can be switched off | Must |
| Someone signs in where a colleague was signed in | The browser is theirs from then on. The colleague's notifications no longer go there | Must |
| A push notification cannot be sent | Tried twice, then noted in the log. The bell and the email do not depend on it. A browser that is gone is forgotten | Should |
| Someone makes the server send to an address of their own | Only addresses of the browser makers' services are accepted | Must |
| The technical reason is needed later | One line for each step in `logs/app.log` and on the console, with the step, the proposal, how long it took and the reason of a failure. No notes, names, addresses, links or keys. On Vercel only on the console, because files do not last there | Must |
| Nobody notices a failure | Alert email to the person who runs the app (`ALERT_EMAIL`), a message in the team's Slack or Discord channel (`ALERT_WEBHOOK_URL`), and the failure is on the dashboard and in the list of the salesperson and of everyone who oversees proposals | Must |
| The alert email fails too | The channel does not go through the email service, so it still gets the message. If that fails as well, the failure still shows in the app | Must |
| Someone who is not technical reads an error | It says what happened, whether their work is safe and what to do, without codes or names of services. Activity gives everyone the step and a reference, and only admins the technical reason | Must |

### Clients

| Case | What the app does | When |
| --- | --- | --- |
| The address in the notes is not the one in the form | Both are shown to the salesperson before approval and to the approver, and have to be ticked | Must |
| First proposal for a client | The last approver cannot approve until they tick that this address may be emailed. That saves the client | Must |
| A new address for a company that is already saved | The saved address is shown beside it in the form, before approval and to the approver, in case this one is a typing mistake | Must |
| The same client typed in another way, such as "Palmgrove Dental" and "PALMGROVE DENTAL LTD." | One client, if the address is the same. Capitals, spaces and signs make no difference, nor does Ltd, Limited, PLC, Inc, LLC, Nig or Nigeria at the end | Must |
| The same address for two companies | Two clients. Removing one leaves the other | Must |
| Capital letters or spaces in an address or company | Ignored when comparing | Must |
| Enter is pressed while the client list still searches | Nothing is chosen until the list answers what was typed, so it cannot be the wrong client | Must |
| The client search gets no answer | It says so and what to do. The form can still be filled by hand | Must |
| A search finds nothing under the filter that is open | It says so, and how many match under All | Must |
| Client removed after approval | Send is refused, because the clients are read at the moment of sending | Must |
| A client is removed or their details change | Old proposals keep their own copy | Must |
| New proposal is chosen for a client while another one is not saved yet | Nothing is filled in, so one client's name never lands on another client's notes | Must |
| A login is misused to email many addresses | A daily send limit for the whole app, and each change is in Activity | Must |
| Editing a client, their past proposals, several contacts per company | | Later |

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
| Failure handling | Claude, approval, PDF, email and logging are each made to fail in turn; each shows its step, reason and a working Retry |

## Schedule

The form closes on Friday at 23:59, but the pod presentation is at 18:00, so the app has to be ready for the presentation.

1. **Monday 28 December:** spec and design confirmed; app built, reviewed twice by a second agent and deployed; Week 2 retro at 18:00; first live run with Claude and Resend passed; review fixes, filling from notes and the dashboard built.
2. **Tuesday 29 December:** those deployed; sample notes run live; Sonnet and Haiku compared on three sample proposals; all seven tests, four failure drills and sign-out passed live.
3. **Wednesday 30 December:** changes from the retro and from using the app as three people: text that follows the form, form rules, plain errors, notifications, the daily check, quicker pages and the proposal design; office hours at 18:30.
4. **Thursday 31 December:** evidence table and draft one-pager; office hours at 18:00. No more changes to the app after the evening.
5. **Friday 1 January:** one-pager (one page), video with one failure shown live and future improvements, reflection sheet, link check in a private window, then present at 18:00 and submit.

## Sources

- [Week 3 starter repo](https://github.com/quadri40/aat-c3-week-3-proposal-app): brief, intake fields, proposal and email templates
- [Claude pricing](https://platform.claude.com/docs/en/about-claude/pricing): model prices used in the estimate
- [Claude structured outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs): fixed response format and stop reasons
- [Resend idempotency keys](https://resend.com/docs/dashboard/emails/idempotency-keys): a repeated key within 24 hours does not send a second email
- [Vercel function limits](https://vercel.com/docs/functions/limitations): request size and run time
- [OWASP prompt injection cheat sheet](https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html): instructions hidden in uploaded material
- [Rework on AI quotes and proposals](https://resources.rework.com/libraries/ai-for-sales-operations/ai-generated-quotes-and-proposals): fixed prices by code, prose by AI, human review before sending
