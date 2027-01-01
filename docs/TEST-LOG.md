# Test log

The first runs were on 28 December 2026 against local stand-ins for Supabase, Claude and Resend, with a real Postgres database. **The stand-in for Claude returns fixed text.** So the results below prove that the app handles inputs, approval, sending and failures correctly. They do not show how well Claude writes, spots vague notes or finds disagreements. Cases 1 to 4 must be run again with the live services before they go in the evidence table.

Results on the current version, 1 January 2027: 530 database, approval, text, email, log, notes, price, alert, push, dashboard, PDF and file tests, 535 browser checks and 8 webhook checks, all passing.

## First live run

On 28 December 2026 from 21:11 to 21:23, on the deployed app with the live Claude and Resend keys and four made-up proposals. This was the version before the second review's fixes, so the seven cases still have to be run on the final version.

| What | Result |
| --- | --- |
| Full draft | About 8 seconds and $0.015 each. Every figure matched the form, and the price and timeline were untouched |
| Rewrite one section | 1.7 seconds and $0.006. Only the Introduction changed |
| PDF as supporting material | Read correctly. The input check found that it disagreed with the form about WhatsApp and about which clinic goes first |
| Approval by a second person, and the PDF | Worked |
| Email to a Gmail inbox | Arrived in the inbox, and was confirmed as delivered 8 seconds after sending |
| Bounce, using Resend's test address | Shown as Delivery failed within 10 seconds, with one alert email |
| Spam complaint, using Resend's test address | In Activity, but the Email page kept saying "Checking". Fixed below |
| Client link | Opened without signing in |
| A message from the database ("already on the list") | Reached the page as written |
| Errors in the server log | None |

It also found that the approver was told "The salesperson confirmed these are right" about disagreements the salesperson had never been asked to confirm. Fixed below.

## The seven required cases

| Test case | Expected | Actual on the stand-ins | Passed? | Notes |
| --- | --- | --- | --- | --- |
| 1. Normal proposal | Six sections, with the price, timeline, names and date exactly as typed | As expected | Yes, repeat live | The app prints these details itself, so Claude cannot change them |
| 2. Missing information | Gaps are marked and approval is blocked | "To confirm: price" and "To confirm: timeline" shown, Send for approval off | Yes, repeat live | Whether notes are too vague is Claude's judgement, so it needs the live run |
| 3. Supporting material | Text from files is used, and the printed price comes from the form | As expected for Word, PDF and text files. A scan, a locked PDF, a damaged PDF, an image and a file over 4 MB are refused with a reason | Yes, repeat live | Relevant use of the material needs the live run |
| 4. Regenerate one section | Only that section changes | The other five stayed identical | Yes, repeat live | Old versions can be restored |
| 5. Approval | Nothing is sent without approval from someone else | Send is off until approved, and the database refuses it too | Yes | Any edit removes the approval |
| 6. Delivery and log | One email with link and PDF, and every step logged | As expected | Yes, repeat live | The email matched its preview, and the link opened signed out |
| 7. Failures | The step that failed is named, work is kept, and a retry works | As expected for Claude, the PDF, the email and the logging | Yes | A Claude call that never answers stops with a message after 206 seconds. The alert email was checked for a refused email and a bounce |

## Found by our own tests

| What happened | Fix |
| --- | --- |
| In a PDF, the ₦ and the ọ moved to the end of the line, so a price lost its currency | Lines drawn out of order are put back by position |
| The same bounce reported twice sent two alerts | Repeated reports do not alert |
| The reason for a refused email was hidden behind the open window | The window closes when a send fails |
| A new account became a salesperson | New accounts start with no role |
| In our PDF, headings were left alone and the footer was missing | Sections and footers rebuilt |

## Found by an independent review

A second agent, which had not seen the app being built, reviewed the code and ran it on its own copy. It found no way around the access or approval rules. The main problems it found, all fixed and tested:

| What happened | Fix |
| --- | --- |
| Adding notes or a file wiped a price that was typed but not saved | Unsaved typing is kept across the page and between pages, and Claude will not start from unsaved inputs |
| A Claude run cut off by the server left no trace | Shorter time limits, and a cut-off run shows as failed |
| When the input check failed, the page still said nothing was wrong | It says the check has not run, with a button to run it |
| The link to an old version could not be turned off | The Email page lists earlier links |
| Nobody told the salesperson that changes were requested | The list says so and counts it |
| A late bounce of an old version marked the new version as failed | Only the newest version's reports change its status |
| An unfinished send older than 23 hours could not be recorded as sent | A "It went out" choice, after checking in Resend |
| "$3,200,000" and "6 months" passed when the inputs said naira and weeks | Numbers are compared with their currency and unit, and more sales phrases are flagged |
| The Approve button pushed the page wider than a phone | Buttons get their own row on phones |

It also showed that nine rules could be broken without a test noticing. Tests now cover all nine, and each was checked by breaking the rule on purpose.

## Found by the second review and the first live run

The same second agent reviewed the app again, with the plan for filling the form from notes, before that was built. It found no way around the access or approval rules, no old version sent and no duplicate email. Fixed and tested:

| What happened | Fix |
| --- | --- |
| An old Claude error stayed on a proposal after it was sent | It only counts while the proposal is a draft, and is cleared by an edit or by sending it for approval |
| When the stored PDF was lost, the message named a button that was not on the page | The button is there after a refused send |
| "We can go down to ₦2.8m" in the notes made ₦2.8m a known price, so the check let it through | An amount that is only in the notes is flagged |
| Disagreements between form and files were not in the list the salesperson ticks | They are, and the approver sees the same list |
| A spam complaint never showed on the Email page | It does, and counts as delivered |
| Text typed on an old version could replace a newer one on the second try | The page keeps both and asks which to keep |
| Sign out did nothing while Claude was writing | It works at once |
| After a session ended, the next person on that tab could see typed text. The message said the connection dropped | Typed text belongs to one person. The page says they are signed out, and keeps the text for them |
| Sending had no time limit | 20 seconds, then it counts as unclear and can be finished safely |
| "Rewrite all six" ignored unsaved text | It asks to save or discard first |
| A long paste was cut without a word | It is kept whole and counted |
| "N750k", "4 hrs", "sixteen" and "for life" were missed or wrongly flagged | The check reads them |
| Short pasted notes were refused with a message about scans | Only files need eight words |
| The check for bounces looked only at the five newest emails | It takes the ones not looked at for longest |
| The same bounce could be recorded twice, once from Resend and once from our own check | The same news about an email counts once |

Tests that failed first while building the notes feature:

| What happened | Fix |
| --- | --- |
| An amount followed by a comma kept the comma, so the choice read "₦2,400,000," | A trailing comma is not part of an amount |
| The date button was centred instead of aligned with the other fields | The field's own style no longer replaces the button's |
| A failed fill said "Your inputs are saved" although nothing is saved yet | It says the notes are still there |
| "An old unfinished send can be marked as sent" failed once | The test looked before the page had refreshed; it now waits |

## Found when filling from notes first ran with live Claude

On 28 December 2026 at 22:00, with the six notes in `test/live-notes.md` and one PDF. Each fill took 2 to 4 seconds and cost about $0.0004. Names, companies, dates and addresses were right in all of them. The private price in note 2 reached no field, and the hidden instructions in note 6 were flagged and ignored. Fixed:

| What happened | Fix |
| --- | --- |
| A price written down plainly was left empty, because Claude was asked whether it was "agreed" | Claude is asked whether the notes put it in doubt. A plain price is filled |
| A correct timeline or price asked for a look whenever anything else stood on the same line | It asks only if the same sentence says more, or the next one sets a condition. The line is still shown |
| "Three million naira is considered too high" ended up in the project scope | Claude is told more firmly, and code flags any amount of money in the scope, goals and services |
| "Three million naira" was called a price that could not be copied | A price in words is offered as a choice |
| "Good morning" was taken for the date of the call | Greetings are skipped |
| With ₦1,200,000 and ₦1 in the notes, only the first was offered | Amounts are compared by value, not by their letters |

All six notes were run again on the deployed fix the same evening, and each fix held. In notes 5 and 6 the scope came back empty, because the client only said what they want. Claude is now told that this counts as scope, and it filled both when they ran again at 23:15. That run found two more: the example in Claude's instructions was a sentence from note 6, so Claude repeated it in the scope, and note 5 gave the price as "We agree ₦700k". The example is gone, and code starts the price at the amount. Both held live on 29 December at 02:10. Four new notes, with the expected answers written down first, also came out right: a short note, one in Pidgin, an email with only a price range (left empty), and a transcript where the price was agreed at the end. What is left is small and already marked for a look: a Pidgin timeline is copied as it was said, and a loss the client mentions is offered as one of the possible prices.

## Sample proposals, run through the live app

On 28 December 2026 from 22:26 to 22:33: Kora Schools, Harbour Foods, Bluewave Logistics, Tee's Kitchen and Stride House Gym were made from notes, and Adire House from a PDF. The companies are made up, and nothing was backdated.

| What | Result |
| --- | --- |
| Drafts | 7 to 12 seconds each. No figure in the text was missing from the notes |
| Client asked if ₦3m would cover it, with no answer given | Price left empty and marked "To confirm" in the draft |
| Email in the form changed after the notes gave another one | The input check found it. The salesperson had to tick it, and the approver saw it |
| Approver asked for changes | Back to Draft, with the comment first on the salesperson's dashboard |
| Two emails to Resend's test addresses | Each sent once, and confirmed as delivered within 15 seconds |
| Errors in the server log | None |

Noticed on the way and fixed: "4 weeks after they give us access" would have been printed for the client as it stands, so the form now points out words like "they"; and the Request changes box now has the cursor in it when it opens.

## The seven tests, on the live app

On 29 December 2026 from 02:41 to 02:52, on commit 794c637, with live Claude and Resend.

| Test | What was done | Result |
| --- | --- | --- |
| Normal generation | Lantern Books, typed in full by hand | All six sections in 7 seconds. Names, date, timeline and price match the form. No figure was flagged |
| Missing information | Oakfield Events, without a timeline or price | Both sections say "To confirm". Sending for approval is refused: "Still to confirm: timeline, price" |
| Supporting material | A PDF with facts that are not in the form: no internet most afternoons, 6,500 titles, busy in late August | None of them in the draft before the upload, all of them in the draft after it, each in the section it belongs to |
| Section regeneration | Rewrote the Lantern Books timeline with an instruction | Only the timeline changed. The other five sections have the same checksum before and after |
| Human approval | Opened an approved proposal in one tab, reopened it for editing in a second, then pressed Send in the first | "This proposal is not approved, so it was not sent." Recorded in Activity, nothing went out. The database gave the same answer when it was asked directly for three proposals that were never approved |
| Delivery and logging | Lantern Books approved and sent to a Gmail inbox | In the inbox with the PDF, and confirmed as delivered after 8 seconds. The private link opens without signing in. Activity has all 11 steps with person and time |
| Failure handling | Each of the four steps made to fail once | See below |

| Step made to fail | What the person sees | Recovery |
| --- | --- | --- |
| Claude | "Claude could not be reached", at the top of the proposal. The old text and the typed instruction are still there | Regenerate worked |
| PDF | "The PDF could not be created." The approval is kept and Send is off | Create the PDF again worked |
| Email | "Resend refused the email, so nothing was sent." | Send again worked, and it was delivered |
| Logging | "The email went out, but saving the record failed. The client will not get a second email." | Finish sending worked after a minute, with the same key. One email |

Each failure also sent an alert email with the step, the reason and a link. All four arrived.

Sign-out was checked as well: it goes to the sign-in page, and a link to a proposal then asks for sign-in first.

Known gap: when saving the record fails, Activity has no entry for that failure, because writing the entry is what failed. The Email page, the alert email and the server log do show it.

## Sonnet or Haiku as the writer

On 29 December 2026 at 02:20, the live app wrote three sample proposals with Sonnet 5.6, then the same three with Haiku 5.5. The prompt and the inputs were the same, apart from a full stop.

| | Sonnet 5.6 | Haiku 5.5 |
| --- | --- | --- |
| Cost per draft | $0.0124 to $0.0142 | $0.0005 to $0.0006 |
| Time per draft | 6.4 to 7.4 seconds | 3.5 to 5.1 seconds |
| Claims that were not in the notes | None found | In all three: "Tenants already use WhatsApp", a report by "branch or product lines", "costs you time and material" |
| Left something out | Nothing found | "About half" of the reports became "many", and one greeting had no name |
| Rules | Kept | Wrote the price in the text once, after being told not to |
| Style | The scope as a list, and a different opening each time | "A good outcome is simple" in all three, and the scope as a block of text |

Sonnet stays as the writer. A cent more for each proposal is little beside a claim the client can hold the company to. Haiku stays for the input check and for sorting notes, where code copies the facts or a person sees the result first.

It also showed the input check saying "the form says estimated_pricing is null". It now says "nothing", and uses the form's own labels.

Tests that failed first while adding pages to Activity:

| What happened | Fix |
| --- | --- |
| "A page that does not exist goes to the first one" failed | The app was right. The test looked while the loading screen was still showing; it now waits |

## The approver's screen, 29 December

The panel beside the proposal repeated the Inputs and Email tabs. It now holds only what is needed to decide: points to check, whether this is a saved client, changes asked for last time, questions still open, and the notes the proposal was written from.

| What we noticed | Fix |
| --- | --- |
| An approver could approve a proposal that could not be sent, because the client's address was not on the allowed list. Nothing on the screen said so | The list is gone. The approver confirms a new client's address in the approve box, which saves the client |
| On a phone, what to check came after the whole proposal | It now comes first |

## Clients and roles, 29 December

Saved clients replaced the list of allowed addresses, and roles became sets of permissions. The database now has a test that tries every action with every role, one that lets a manager and an admin try to approve their own proposals, and one that checks that a changed role takes effect at once. The move from the old list was tried on a copy with old data: two companies with the same address became two clients, and addresses that were never approved were left out.

Tests that failed first:

| What happened | Fix |
| --- | --- |
| Two approval tests were refused: "is a new client" and "already saved" | The new rule was right. The tests now confirm the address, and do not add a client who is already saved |
| The browser test found "Kora Schools" twice in the table | The second is the hidden name of the New proposal button. The test now looks for the exact text |
| "The notes are open beside the proposal" failed | The app was right. The test looked before the page had finished loading; it now waits |
| "The salesperson's total counts only what they may see" failed | The test relied on an entry from the old Settings page. It now adds a client by hand, which only people who see everything are shown |

## Found while preparing the live tests, 29 December

| What we noticed | Fix |
| --- | --- |
| Signing out ended every session of that account. People who test the app share one salesperson account, so one person signing out would have signed out the others | Signing out ends only that session. The local test failed before the fix and passes now |

## The seven tests again, with clients and roles

On 29 December 2026 from 04:25 to 04:33, on commit d64fc41, with live Claude and Resend. One new sample client, Coral Bay Hotel, went through all of it. Tunde Bakare wrote and sent it, and an Admin approved it from another browser.

| Test | What was done | Result |
| --- | --- | --- |
| Normal generation | Call notes pasted, sorted into ten fields, saved and written | Six sections in 6.5 seconds. Names, date, timeline and price match the notes. No figure was flagged |
| Missing information | Oakfield Events, still without a timeline or price | Both sections say "To confirm". "Still to confirm: timeline, price", and Send for approval is off |
| Supporting material | A PDF of a site visit added after the first draft | The six sections were marked as older than the inputs. After the rewrite, the weak Wi-Fi on the fourth floor, the two evening staff and the busy nights are in the text. None of them were in the first draft |
| Section regeneration | Rewrote the proposed solution with an instruction | Only that section changed. The other five have the same checksum before and after |
| Human approval | The first approval of a new client, then Send from a tab that was out of date | Approve stayed off until the address was confirmed, which saved the client. Send was refused: "This proposal is not approved, so it was not sent." The second approval needed no tick |
| Delivery and logging | Sent to a Gmail inbox | One email with the PDF, although two of the drills hit this send. Delivered, and the private link opens signed out with the right price and timeline. 23 entries in Activity |
| Failure handling | Claude, the PDF, the email and saving the record, each made to fail once | Each said what failed and what to do, nothing was lost, and each retry worked. Four alert emails arrived |

Also checked: New proposal on the Clients page fills in the saved name, email and company. Signing out in one browser left the other one signed in. The server log holds only the drills.

False alarms seen, not wrong text. Both are fixed in Claude's instructions and in the code, so it does not depend on Claude alone:

| What it said | Why it is wrong | Fix |
| --- | --- | --- |
| "three things" is a number that is not in the inputs | Claude counted its own list of three | A count of "things", "parts" or similar is accepted above a list of exactly that many. "Three branches" or a wrong count is still flagged |
| The form and the material disagree about "client location and contact" | Only the PDF gives the number of rooms | A side that only leaves something out is not a disagreement. "Payments are not included" against "they want to take payments" still is |

Checked on the live app at 04:45 with a new sample, Hibiscus Court Hotel (draft, nothing sent). Site notes with seven facts the form does not have gave no disagreement; the useful ones came back as questions. A client email with ₦1,100,000 against ₦1,400,000 in the form gave one disagreement, the price. Claude now writes "We will build:" without a count, so the counting rule in the code is covered by the code tests only.

## Full review, 29 December

The whole project was checked against the brief again, line by line, by the builder and by a second agent that worked alone on its own copy. Neither found a way to approve your own proposal, send an unapproved or old version, or read someone else's proposal. What was found, fixed and tested. Every row failed a test or a probe before the fix:

| What we found | Fix |
| --- | --- |
| **Test 7 in the brief names approval among the failures.** If saving a decision failed, a short message appeared and went away. Nothing was logged and nobody was told | The dialog stays open with the reason, the step and the technical detail are in Activity, an alert goes out, and the same button tries again. There is a failure drill for it. Tested with the drill and with a database function taken away |
| The approver's tick for one address stayed on when the salesperson changed the address. The same with "I checked these points" when the points changed | Both ticks are cleared when the version changes |
| A link to the sign-in page could lead to another site: `/sign-in?next=/.//evil.example` | Refused, with a test of eleven ways to write it |
| After a bounce, the second email kept the dates of the first: "sent 9 days ago, delivered" | A new attempt starts without dates |
| Breaking the access rules on purpose was often not noticed by the tests, although the rules were right | New tests. 18 rules were then broken one at a time, and each one was noticed |
| Restoring an old section hid that it was written from old inputs | It is marked as old again |
| Correcting only the client's address marked all six sections as old | It no longer does, because Claude is no longer given the address |
| An address in the notes that differs from the form was only noticed if Claude noticed it | Code compares them and shows both people |
| The PDF left out ©, ® and ™, printed "元" as "C", and lost lines of a very long price | The signs print, a letter the font does not have shows as □ and is a point to check before approval, and long prices continue on the next page |
| With the database down, people and clients saw the framework's own error page, and Try again did nothing | Our own pages, and Try again asks the server again |
| The proposals list held 200 and dropped older ones without a word, also if they were waiting for approval | 20 to a page, and a proposal that is not sent yet is never cut off |
| A proposal whose PDF failed was listed as ready to send | Listed as failed, with the reason |
| An old link still showed the old price without a hint | It says that a newer version was sent |
| An unclear send that never went out could only be sent again, not edited | "It did not go out" allows both |
| An address with a comma after it was accepted and failed only at the send. Invisible characters were kept | Refused or removed in the form |
| The daily limits could be passed by starting many drafts, or two sends, at the same moment | Runs that are still going count, and sends wait for each other |
| Pressing Retry again and again sent an alert each time, from the same daily limit that client emails use | One alert in ten minutes for the same step |
| A 281 KB Word file could unpack to 94 MB and stop the server | Its unpacked size is read first |
| "US$" and "KES" counted as the same as "₦", and invented web addresses were not flagged | Both are flagged, and so are "in a week" and "tomorrow" |
| "Last week Tuesday" was read as this Tuesday | Left for the person |
| A slow or fast computer clock blocked Finish sending | The server works out the time |
| Scripts in the page could read the session cookie, and there was no Content-Security-Policy | The cookie is closed to scripts and only sent over https, and other sites cannot frame the app or take over its forms |

## Deleting, Arabic and Chinese, and tests on every push, 29 December

Tested on the local stand-ins:

| What was done | Result |
| --- | --- |
| Deleted a draft, a proposal waiting for approval and an approved one | Gone from the list, the dashboard and storage. Activity keeps the history with the company's name and who deleted it |
| Tried to delete a sent one, one whose send was started, someone else's, and one Claude was writing | Refused by the database each time, and the button is not shown |
| Approver had it open when it was deleted | "This proposal does not exist any more. It may have been deleted." |
| Arabic and Chinese names and text | Print in the PDF, Arabic from right to left. No warning before approval. Hebrew still raises one |
| The GitHub steps on a clean copy, with wrong keys and addresses in `.env.local` | Everything passed, and nothing used that file |
| A check made to fail on purpose, and code that does not compile | The run fails, as it should |

What failed first:

| What happened | Fix |
| --- | --- |
| **The browser tests read `.env.local`.** With the live keys in that file, a local test run could have reached the live app | Every setting now comes from `test/local/env.example`. |
| The Python tests ended without an error when a check failed, so GitHub would have shown them as passed | They now end with an error |
| The dots of some Arabic letters were in the wrong place with the first font | Another font, IBM Plex Sans Arabic, checked letter by letter |
| A long web address got a hyphen where the line broke, which is not part of the address | It breaks without one |
| Deleting proposals would have made room under the limit of 50 new ones a day | The limit counts what was created, not what is left |
| The second browser suite did not start, because the first one's server was still running | The script stops the server itself, not the command that started it |

## The seven tests again, after the full review

On 29 December 2026 from 12:27 to 12:42, on commit 9e36726, with live Claude and Resend. One new sample client, Sunbird Pharmacy, went through all of it with every failure drill on. Tunde Bakare wrote and sent it, and an Admin approved it from another browser.

| Test | What was done | Result |
| --- | --- | --- |
| Normal generation | Call notes pasted, sorted into ten fields, saved and written | Six sections in 9 seconds. Names, date, timeline and price match the notes word for word. One false alarm, see below |
| Missing information | A second proposal without goals and deliverables | Both sections are marked, and Send for approval is off: "Still to confirm: goals, services or deliverables" |
| Supporting material | A PDF of a branch visit added after the first draft | The six sections were marked as older than the inputs. After the rewrite, four facts that only the PDF has are in the text: one phone in each branch, offline entry in Kaduna, orders until noon on Tuesday, and the separate book for insulin |
| Section regeneration | Rewrote Deliverables with an instruction | Only that section changed. The other five have the same checksum before and after |
| Human approval | Opened the Email page before the approval, and asked the database directly for the seven proposals that are not approved | Send is off, with what is missing. The database answered "This proposal is not approved, so it was not sent" seven times |
| Delivery and logging | Sent to a Gmail inbox | One email with the PDF after three attempts, two of them drills. Delivered, and the private link opens signed out. 19 entries in Activity |
| Failure handling | Claude, the approval, the PDF, the email and saving the record, each made to fail once | Each said what failed and what to do, nothing was half saved, and each retry worked. Five alert emails arrived |

Also checked live: an Arabic company name, a Chinese client name and both scripts in the text print in the PDF. The session cookie cannot be read by scripts in the page. The database is the same as the tested one, function by function, and all 15 earlier proposals and 11 approvals were unchanged by the update. The server log holds only the drills. The round cost $0.08. The Arabic proposal was then deleted by the Admin while the salesperson had its Email page open: its PDF is gone from storage, Activity keeps its nine entries, and Send in the open page was refused.

| What we noticed | Fix |
| --- | --- |
| A disagreement about the number of branches, twice: "five branches" against "4 branches in Kano and one in Kaduna, which is five in total, so the two agree" | Claude now writes both sides down first and then says whether both can be true. The code drops those that can |
| **The first run on GitHub failed**, on a check that passes here: the different address in the notes. The tests counted things right after opening a page, while the loading screen was still there, and GitHub's machines are slower | Opening a page in the tests now waits for its content. To confirm it, the tests were run in a browser slowed down six times: the old ones failed, the new ones pass |
| The second run on GitHub failed as well, at the first sign-in, and only in one of the four suites. The script waited for the app but not for the stand-in for Supabase, which can start later | It waits for all of them. With a stand-in that starts six seconds late, the old script fails with the same error and the new one passes. The sign-in form itself was tried 54 times on slow browsers and networks, and before its script had loaded, without a problem |
| The box for Finish sending said "The client gets the email exactly as shown here", which sounds like a second email | It says that the client does not get it twice |

## The theme switch, 29 December

The button in the navbar became a switch in the account menu: light, dark, or the same as the device. Someone who never chose still starts in dark, and choices made before the change are kept. Seven new checks: the start without a choice, Light, System while the device changes, a reload from its first paint, a second tab, the keyboard, and a phone in a private window that refuses to save anything.

## The Team page is for admins only, 29 December

Everyone could open the Team page, and the database gave every role everyone's email address and role. Hiding the page alone would have left that open to anyone signed in who asked the database directly. Now a permission, `see_team`, decides both, and only the Admin role has it. Without it there is no Team in the menu, the address leads to the Dashboard, and the database returns only the person's own account and role. Names still show on proposals and in Activity: the server reads those, and only the names.

A new database test asks for accounts and roles as each role. With the old read rule put back on purpose, it failed, as it should. Four new browser checks cover the address and the names, and the check on the menu changed.

## Who can approve, 29 December

Two things were left over from the change above, found by checking the live app as the salesperson:

- With the Team page gone, a salesperson could not find out who can approve. A waiting proposal said only "Waiting for an approver". The box that sends it for approval and the waiting page now name those people, never the author, and say so when there is nobody.
- The draft page was sent the full name of everyone with an account, although it showed only those who had written a version. It now gets the names it shows and no others.

One new code test and six new browser checks cover both. With the old list of names put back on purpose, the check on the page's data failed, as it should.

## The app no longer names the model, 30 December

The pages said "Claude is writing", "Ready · Claude" and "Claude cost", about 40 places in all. So did the log, the error messages, the alert emails and the data behind the page, and anyone signed in could ask the database which model had answered. All of it now says "AI". The models are named in one file, and the database keeps the name of the model where only whoever runs the app can read it.

- Technical reasons in Activity stay, because they are needed to trace a failure, but the names in them are replaced, as in "invalid x-api-key for [model]".
- The migration was tried on a database with old entries. It changed the app's own words and left what people typed, such as a client called "Claude Monet Gallery".
- One older browser check failed first: it was still looking for "Inputs changed · Claude".

Two new code tests and two new browser checks cover it. One goes through ten pages as three people, with every script those pages load. With one old label put back on purpose, it failed, as it should.

## Feedback from the retro and from using the app, 30 December

The app was used as a salesperson, an approver and an admin, and compared with what the Week 2 retro asked of everyone. A second agent then tried to break it. Two of its finds were serious:

- **Notes from one client could reach the next one.** Discard emptied the form but kept the pasted notes, which were then saved with the next proposal and used in its text. Discard now asks first and clears both.
- **A price typed into "Ask the AI to rewrite" was not flagged.** The check counted the request as something we were given, so ₦999,000 could reach a client whose form said something else. It is now flagged for the salesperson and the approver.

What changed, and what broke on the way:

| What | Failed first | Fix |
| --- | --- | --- |
| Changing the company name left the old one in the text | A first version with hidden tags also turned "Kora Pay" into the new name, and made an approved proposal impossible to send | No tags. Code swaps the name in plain text, leaves other companies alone, and flags an old name that is still there |
| "-3 weeks" and "-500" were marked Ready | They were accepted anywhere | Refused in the form. Unusual ones, such as a price without a currency, are marked on the section and listed for the approver |
| Error messages for people who are not technical | A rejected key said "key was rejected" and offered Try again, which cannot help. The check failed, and then a draft was started that failed the same way | Plain words, one attempt, and the technical reason only for admins. A failed fill from notes now alerts the team too. Before, nobody was told |
| Phone numbers and addresses hidden from the AI | The first version never put them back, so "add my number to Next steps" would have printed "[phone number]". One with a comma after it was not hidden | Numbered labels, which code replaces with the original in the answer. A label that is left over is flagged |
| Notifications | Marking one as read while the page was still loading made React draw the page twice | It counts as read after a second on the page |
| Changing tabs | A page that was just left was asked for again, and some tabs waited with nothing on the screen | Remembered for 30 seconds, and a skeleton after a tenth of a second. A change by someone else empties the memory |
| The new PDF design | In 60 PDFs with a slightly longer text each time, a title stayed alone at the bottom of a page in 7, and the signature stood alone on the last page in 10 | Both stay with their text. None in 60 now, and a test repeats it |

Older checks also failed because they looked for the old words, and one because it expected that a sales manager is not told about a new proposal. Sales managers can approve, so they are.

### The second review of these changes

The same agent then got the finished build and was asked to break it. It found twelve faults, all in the new code. All are fixed, and each has a test that fails without the fix.

| What it found | Fix |
| --- | --- |
| Changing the name and the scope in one save hid that the scope had changed, so two sections said "Ready" with the old scope in them | The form is always compared field by field |
| A contact called Sunday turned "Friday, Saturday, Sunday" into "Friday, Saturday, Bola", and a company called Access changed "Access to your calendar" | Days, months and ordinary words are left alone unless it is clearly the name, and are flagged |
| An old name could come back unseen after a second change, after "It still fits", or from the notes in a rewrite | The proposal keeps every name it has had, and the text is checked against all of them |
| Two long names were printed over each other on the PDF's cover | Each has its own share of the width. A very long word in a company name gets smaller letters |
| "**Early payment:** -10%" lost its minus sign in the new cards, and "example.com" got a capital | Only a colon or a spaced dash is taken away, and only an ordinary word gets a capital |
| The limit of 40 notification emails a day did not hold, because taken back ones were not counted | Counted apart from the notifications |
| A late bounce of an old version said that the client did not get the new one | Only a bounce that changes the proposal's state is reported |
| The data behind the Email page held ids and a technical reason, though the screen did not | Only what is shown is passed to the browser |
| Phone numbers with other separators, or two after each other, still reached the AI | More forms are recognised. Not every form can be, so this is a precaution and not a promise |
| An approver's half-typed comment disappeared when someone else decided first | It is given back, with a button to copy it |
| An approver who had read "waiting for your decision" kept it after someone else decided | It is taken away |
| The notes on the order of the migrations could be misread | 0013, 0014 and 0015 are run in that order, before the code goes live. The review ran the old code on the new database: writing, editing, approving and sending all worked |

Fifteen rules were then broken on purpose, one at a time. The tests noticed fourteen. The one they missed, a title left alone at the end of a page in the PDF, had a test that was too kind. It now moves the text down line by line over a whole page, and fails as it should.

This round added 95 code tests and 40 browser checks, in `test/inputs.test.ts`, `test/alerts.test.ts`, the older files and `test/e2e_feedback.py`.

### The Settings page

Added on 30 December, after using the live app:

| What came up | What changed |
| --- | --- |
| Where notifications go was a small text at the bottom of the bell | A Settings page |
| Emails went only to an address that was set with SQL, because the demo accounts had addresses nobody reads. The first version of the Settings page kept that and confirmed the address with a code | Emails go to the address a person signs in with, and the demo accounts get addresses that are read. The code was taken out again before it went live: it worked around the test data |
| A person's address was copied once, when the account was made | It follows a change of the sign-in address |
| The dashboard told admins that the daily check had not run yet, which they could do nothing about | No page mentions the check, and it no longer writes in Activity. If it has not run for two days, whoever runs the app gets one alert email a day |
| Nothing asked for permission to show notifications in the browser, unless someone went looking for the switch | The bell offers it. The browser's own question comes only after "Turn on", because it can be asked once |
| The first line of that offer was too long, so its buttons fell onto a second row (seen in a screenshot) | Shorter words |
| The new test for a changed address failed | The app was right. The test before it had used up the 40 emails of the day; the count is now emptied first |

Two new code tests and seven new browser checks cover it: who gets an email and who does not, a changed address, a check that stopped, a browser that says yes, no or nothing, and the page on a phone.

### The section editor, amber and icons

Added on 30 December, after using the live app:

| What came up | What changed |
| --- | --- |
| Editing a section meant typing `###`, `- ` and `**` | An editor with buttons. Four code tests check that a text draws the same proposal after it went through the editor, and thirteen browser checks cover typing, buttons, pasting from Word, undo, discard, history, restoring, a rewrite and a phone |
| The history showed the symbols too | It shows the formatted text |
| Amber was too bright, above all as an outline | A softer amber, and thinner outlines. Contrast with the background is 9.5 in dark and 5.4 in light; 4.5 is the least for text |
| One round sign with "!" stood for warnings, errors and a failed email | A triangle for something to check, an octagon with a cross for a failure, as in the messages in the corner |
| A handshake for clients and small envelopes for sent and failed could not be read at their size (seen in a screenshot) | A contact card, a paper plane and the octagon |

### The price in four boxes, and stricter fields

Added on 30 December. The price was one free text field, so a range, a price per month and a typing mistake all looked the same to the app. Every rule for it had to guess the amount from words.

| What came up | What changed |
| --- | --- |
| The price could be any text | Currency, price, "up to" and payment terms, each with its own checks. They are saved as one line in a fixed form that code can read back exactly, so the proposal, the PDF and old proposals did not have to change |
| The payment terms can contradict the price | An amount in them that is higher, or in another currency, is pointed out to the salesperson and the approver |
| A few zeros too many or too few were not noticed | Pointed out, with limits for each currency |
| One letter was enough for the needs, scope, goals and services | Refused. One or two words are pointed out |
| "600 weeks" or a start date that has passed was not noticed | Pointed out |
| A value saved before a rule existed could still go for approval | Checked again at that moment |
| "₦5,000 or $4" was first read as ₦5,000, and "₦2,400,00" as a price (found by the new tests) | Both are left for a person |
| After a refused save, the box to correct could be behind the bar at the bottom (seen in a screenshot) | The page moves it to the middle |
| The box that was refused had an amber outline instead of a red one (seen in a screenshot) | Red wins over amber |
| A test had the date 18 January 2027 in it, and would have failed from that day on | A date far away |
| 15 older code tests failed | They expected free text to be accepted. They now expect the opposite |

This round added 124 code tests, most of them one line of a table of prices in `test/price.test.ts`, and 11 browser checks. The prices of the 16 proposals on the live app were also run through the new rules: all are read correctly, and none is refused or marked.

### The approval flow, and one client once

Added on 30 December. Until then every proposal had one approval, and everyone who could approve got an email.

| What came up | What changed |
| --- | --- |
| A large proposal should not leave on one person's word, and each company draws that line elsewhere | An admin sets the stages, from which price each one applies, and who decides it |
| "Everyone is told, the first one decides" does not work with twenty approvers | The app asks one person, and one more each working day without an answer |
| If the only person for stage 2 also approved stage 1, nobody would be left (thought of while planning) | Whoever a later stage cannot do without is kept for it. Sixty random flows are played to the end in a test, with random people stepping in, and each one has to finish |
| The first plan made the PDF after each approval. That would have replaced the PDF a client already has (found by the review of the plan) | Only the last approval gives a PDF, a link and a saved client |
| Withdrawing and sending again keeps the version number, so an old page could have approved the new round | Each time it is sent has its own number, and the page sends it along |
| Looking up who can decide took 150 ms instead of 1 (a new test ran out of time) | Postgres expected 1,000 people from each function and compiled the query first. The functions now say to expect 5 |
| The new test for two approvals at the same moment failed | The app was right. The test named version 1, and the proposal was at 2 |
| When the stages changed while the send box was open, the box closed just as it said why (found by the browser test) | It stays open, with the new stages in it |
| 5 older database tests and some checks in three browser suites failed | They expected everyone to be asked, or an admin who can decide on everything. They now expect one person, and only the people in the stage |
| "Palmgrove Dental" and "Palmgrove Dental Ltd" with one address were two clients | One client. The database and the pages have the same rule, and a test compares them |
| "Copied from" said the same line twice when the AI quoted two parts of it (seen on the live app) | Each line is shown once |

A second person's view: a reviewer who had not seen the work being made got a copy and tried to break it. In four minutes of random calls on 14 connections, nobody approved their own proposal, decided two stages or skipped one. What it did find:

| Found by the review | What changed |
| --- | --- |
| Some prices were read too low, so a large proposal could miss a stage: "₦6 000 000" from an old draft, and "₦4,900,000 plus ₦4,900,000 on delivery" | A price counts only if the whole line is in the form the app writes. Otherwise it goes through every stage. What comes on top in the terms is added |
| Two admins at once: the second one saved over the first without noticing | The page remembers which version the changes were made on, and does not let them be saved over a newer one |
| Someone could be told that a proposal waits for them after they had become needed for a later stage | The lists ask the database who can decide now, as the page did already |
| When the next stage had nobody left, the salesperson heard it the next morning, and the admins never | Both hear it at once |
| The Approval flow page did not say that a stage had lost its people | It says so, and at which stage |
| Choosing the same people in another order left "Save changes" on the page for good | The order no longer matters |
| A stage that was moved up and down again lost its amount | It keeps it |
| Clients that were saved twice were merged without a word | Activity says which one was taken out |
| GitHub did not run the new browser suite | It does |
| 17 of 26 rules could be broken without a test noticing | The 11 that needed a database test have one now, and breaking them again was noticed each time. One is covered by a second rule. The five about the pages and the daily emails are in the new browser suite |

One fix was wrong at first: every price with "plus" in the terms went through all stages. An older test failed on "₦1,600,000, plus ₦300,000 a year for hosting", which is a normal price. That is why the amount is added now.

Dragging the stages came last (dnd-kit). A browser check found that a screen reader never got to say "Picked up", because the next message replaced it at once. The numbers of the stages now also follow while one is dragged.

The first save on the live app failed: "UPDATE requires a WHERE clause". Supabase refuses that when the app calls the database, and the local Postgres does not. The page said that something went wrong and kept what was typed, and nothing was changed. A test now looks for this in every database function.

After it: 441 code tests and 380 browser checks, all passing.

## With many people, clients and proposals, 30 December

The question was whether the lists still work when there is a lot in them. They read up to 1,000 or 2,000 rows and counted in the app. So the local database was filled with 500 people, 20,000 clients, 50,000 proposals, 505,000 log entries and 200,000 calls (`test/local/scale.sql`), and each page was timed.

| Found | What changed |
| --- | --- |
| Every page read up to 2,000 proposals for the number in the sidebar | The database counts. 0.5 to 1.5 ms |
| Only the last 1,000 deliveries were read, so an older failure would have been missing without a word. The cost on the dashboard stopped at 1,000 calls | Counted in the database, over everything |
| The list of saved clients in the form came all at once | The database searches while a person types, 20 at a time. 6 to 20 ms with 20,000 clients |
| The first version of the new functions was slow: 2.4 s to see what waits for an approver, 226 ms for a client search | It first looks at who was asked, and only then at who can decide. The search reads the clients once |
| Times after that | List of proposals 16 ms for a salesperson and 90 ms for an approver, dashboard 41 and 103 ms, Activity 5 and 100 ms |

| Failed first | Fix |
| --- | --- |
| The grey blocks shown while a page loads stood 24 px further in than the page, and there was no navbar (seen on the live app) | They take the exact place of the list. A test compares both positions |
| A warning named an amount that nobody could find: "the material says ₦1,100,000" (seen on the live app) | It names the material, for example the email it is in, and links to it with the words marked |
| 15 would have been found in "2015" when looking for the place of a quote (found while writing the test) | Only whole numbers count |
| Texts that began with "The AI" did not read well (seen on the live app) | They say what happens: "Generated the full draft", "Writing is not available" . One text was missed, because the database put "AI" together itself (found in the live log before going online). A test now looks through every database function |
| 6 checks in three browser suites failed | They expected an answer about a client at once, or the old texts. They now wait for the answer of the database |
| A new check expected 4 clients for "company 2" and got 6 | The search was right: it looks for both words, so Company 02 and Company 12 count too |

After it: 452 code tests and 400 browser checks, all passing.

GitHub found one more, after this was online. The grey navbar shown while a page loads has the bell too. On a slow machine a click on it opened the list, and the list closed when the page came. Whether it is open is now kept outside the bell, and a test clicks the bell while three pages load.

## Search on every list, and a new dashboard, 30 December

The dashboard said things twice, left out the price and had numbers that led nowhere. Three designs were drawn with the live data and one was chosen: the steps of a proposal with what they are worth.

| Failed first | Fix |
| --- | --- |
| The first version of the search took up to 3.6 s in 505,000 log entries and 0.9 s in 50,000 proposals | The words were worked out again for every row. Now once: 0.8 s and 0.14 s. A salesperson's own log takes 0.01 s |
| The list of proposals was too wide for a phone once the search box stood beside the filters | The filters scroll on their own again |
| The dashboard was 23 px too wide on a phone | A table for screen readers took up space. It no longer does |
| A check of the bell failed once | It clicked before the page answered to clicks, which takes up to a quarter of a second. The list never closed by itself in 120 tries. All browser tests wait for the page now |
| A check for a page that does not exist failed once in four runs | It counted the rows before the page had moved on. It waits now |

The amounts, the days in Lagos (also just before and after midnight), a proposal that is sent twice and the time of each step are covered by tests, and so is that nobody finds or counts what they may not see. The first look at a filled preview showed "Ready to send" on an approved proposal without a PDF, and a chart that was half empty with two proposals a day. Both are fixed.

The layout was then measured at twice its size. The columns of the upper row did not stand above the ones below, prices moved with the width of the button beside them, one card began 4 px lower than its neighbour, and the counts in the tabs of the proposals page sat higher than their labels. Every part is now a card on one grid, and a check compares the edges of all eight cards, also with the grey shapes shown while the page loads. The card with the work held three lists under each other, with a button in every row. They are tabs now, the whole row is the link, and a check compares its lines with those of the card beside it. The search waits half a second after the last key instead of a quarter.

After it: 465 code tests and 413 browser checks, all passing.

## Push notifications, 31 December

An open page used to ask every 20 seconds, hidden ones too. The server now sends a push to each browser that agreed, a page asks once a minute while someone can see it, and a hidden one does not ask.

| Failed first | Fix |
| --- | --- |
| With the push and the email handed out at the same moment, the push reached nobody | Both mark the same notification, and one skipped it because the other was marking it. They are handed out one after the other, and the push waits instead of skipping. A test that holds the email open fails when the mistake is put back |
| With the slower look, a page that comes back from memory could stay old for a minute | The app also looks when someone goes to another page |
| The reduced browser that the other tests use never shows a notification | The new suite, `e2e_push`, uses the full one |

The message is encrypted by the app, opened by the stand-in the way a browser does it, and handed to the real service worker. Only the address that the browser's maker gives out is made up, because it cannot be reached from the tests. Also covered: signing out, another person in the same browser, several browsers, a service that is down, a browser that is gone, and addresses that belong to nobody's browser.

After it: 472 code tests and 440 browser checks, all passing.

Texts that explained the inside of the app were then shortened, such as how a notification reaches a closed browser, how many calls a draft took or that the email comes from a template. A text says what happens and what to do. How it works is in the spec.

The bar with Save changes ended the form and not the page: its line stopped halfway, it stood above the bottom edge, and on a phone the supporting material showed below it. It is one part now (`src/components/save-bar.tsx`) that ends the page, on the inputs, New proposal and the approval flow. A failed save says so in the bar, where it can be seen. Two checks were added, one of them that a note someone is typing in the supporting material is still there after saving the form.

After it: 472 code tests and 442 browser checks, all passing.

## The data on the live app was replaced

On 31 December 2026 at 09:05, for the video and for reviewers. The live app now holds one proposal each for 19 made-up companies, with at least one at every main status. The app wrote their text, but their dates, approvals, sends and most of the log are made up, so the numbers on the Dashboard are not results. Sunbird Pharmacy kept its own log, so the run of 29 December can still be read there. The other runs in this file describe the app on their own dates.

## Limits in other currencies, and adding people, 31 December

A stage of the approval could only start from an amount in naira. A price in any other currency went through every stage, so a proposal for $100 needed Management. Each stage can now have an amount for each currency, and only a currency without one always goes through it. In the same update an admin can add people on the Team page, change a role, take access away and send a link for a new password. Before that, accounts were made by hand in Supabase.

| Failed first | Fix |
| --- | --- |
| "₦4,000,000 plus $3,000 for licences" counted as ₦4,003,000, which is below ₦5,000,000 | A price that names two currencies goes through every stage |
| Finding the stages of a price took 90 ms instead of 1 ms, and two older tests ran out of time | The database expected a thousand rows from a rule that gives one, and prepared for them. It is told now, and a new test fails if it gets slow again. The live database does not prepare queries that way, so nobody would have noticed it there |
| The box that sends a proposal showed "Management from ₦5,000,000" for a price in dollars | It says why each stage is there: "from $3,000", "for every US dollar price" or "because of the payment terms" |
| The stand-in for Supabase did not answer when the app deleted an account | It does now. The app was right |
| Two checks looked for sentences that were rewritten | They look for the new ones |
| A sent proposal was only as wide as the sentence above it. The bar with Save changes had made the area under the tabs a column that morning, and a centred part shrinks in a column. No check had measured it | Each part gets the full width, in the one place that all four tabs share. The first try hit the wrong element, which showed on a picture. A check now measures the width |
| The page of a proposal got the name of everyone who can approve, to show at most three | The database gives the first three and the number |

The Team page has a search now, by name, address or role. The people for a stage are chosen from a list that searches in the database, the same one as for the saved clients. The page shows 10 at a time and the list 20.

Fourteen of the new rules were broken one at a time, such as a link that is too old, two admins who take each other's role away in the same moment, or a proposal that waits for someone who left. The tests noticed each one.

After it: 496 code tests and 507 browser checks, all passing.

## Designed emails, 31 December

Every email except the one to the client was plain text, and that one had no design. They now share one layout (`src/lib/email/layout.ts`). The client's email starts with the cover of the proposal. Emails to colleagues show where the proposal stands, the client, the price and one button. The plain text that goes with each email is made from the same parts.

| What was wrong first | Fix |
|---|---|
| On a phone, three facts beside each other cut a long name in two: "Chukwueme / ka" | They stand under each other on a phone |
| "Tunde Bakare, Koya Talent" broke over two lines on a computer, because all columns were equally wide | A column is as wide as its text needs |
| The small print at the end was black like the rest: a rule for paragraphs won over the grey around them | Only table cells get the dark colour from that rule |
| The preview on the Email page showed the cover and hid the letter below it | The frame is as high as a usual email, on a computer and on a phone. A test compares the two |

The layout uses tables and styles on each element, because Outlook on Windows and Gmail leave out much of what browsers know. A test looks for anything they cannot draw. How each mail program shows the emails was not tried one by one.

After it: 504 code tests and 512 browser checks, all passing.

## A log file, 31 December

Tofunmi asked everyone for an app that writes its log to a file, with a README that says how to start it, and if possible one log of a normal run and one of a failed run. The app kept its log only in the database, and technical errors went to the console in different forms. Now one function (`src/lib/log.ts`) writes a line for every step to `logs/app.log` and to the console. The samples are in `logs/`, made by `SAVE_SAMPLES=1 bash test/browser.sh e2e_log`.

| What was wrong first | Fix |
|---|---|
| Each failed step was in the log two or three times as an error: when it failed, and when the failure was saved | Saving the end of a step is a normal line. The step itself has the reason |
| A line for every look at the notifications hid the steps that matter | What only looks something up is logged only when it fails |
| A new proposal had no id in its first line, so its steps could not be followed from the start | The id comes from the answer of the database |
| The start of a private link or an address in an error text would have ended up in the file | Links, addresses, keys and what the AI wrote are taken out of every line. A test looks for them in both runs |
| Eight refusals named a person or a client, such as "Tunde Bakare is already on the team". Found by reading the log of all the suites | The name is left out of the line. A test reads every such text in the migrations, and `test/browser.sh` looks through the log of each suite |
| The local copy could stop with only "undefined" when its database did not start, for example because another Postgres had left a lock file | It is reached by its port only, so that file no longer matters, and any other failure shows what the database said |
| `process.version` in the file that Next.js calls first gave a warning in the build | It is in a file of its own, loaded only by the Node server |

The README was followed word for word from a fresh copy by another user of the computer, up to the running app. This was on Linux. The script has run on a Mac before; Windows was not tried, so the README says to use WSL there.

After it: 515 code tests and 523 browser checks, all passing.

## One reminder a morning, 1 January

Each proposal that waited sent its own reminder, so on 1 January the demo approver got two emails and two pushes at 08:24. With ten proposals it would have been ten of each, and a quarter of the 40 notification emails a day. Now each person gets one email and one push for everything that waits for them, with the longest wait first. What nobody can decide is a message of its own. The bell still has each proposal. New: migration 0028 (`take_reminders`).

| What was wrong first | Fix |
|---|---|
| Someone who was asked less than an hour before the morning round had the same proposal in the list twice | One line for each proposal |
| The stand-in for Resend counted the browser's request for a page icon as an email, so a test saw one too many | It counts only what is sent |

After it: 521 code tests and 530 browser checks, all passing.

## A proposal without Claude, 1 January

The six sections only existed once Claude had written a draft. So while Claude was not available, a new proposal could not go on, although everything after the draft works without it. **Write it yourself** now fills the sections from the form, with the sentences of Koya's template around it, and the salesperson goes on in the same editor. New: migration 0029 (`start_by_hand`) and `src/lib/proposal/by-hand.ts`. A browser test keeps Claude down the whole time and takes a proposal to the client.

| What was wrong first | Fix |
|---|---|
| The form is written for colleagues, and its words could reach the client unread | Sections that nobody edited are a point to check, for the salesperson and the approver |
| A section had an empty line after its heading, which the editor takes out, so opening it would have counted as a change | It is written the way the editor writes it |
| After a failed run the page had the same two buttons twice | Once, in the message that says what failed |
| **Write it yourself** was only on the Proposal tab, and after saving the form people are on Inputs (found by the first person who tried it) | It is in the navbar on every tab. A proposal started by hand keeps **Generate proposal** there, also after one section was rewritten, until a full draft was generated or it goes for approval |
| Activity said that nothing had been written for a proposal that was written by hand | It says that writing it cost nothing |
| On a phone, the navbar left out a second button beside Send for approval | It shows it |

After it: 530 code tests and 535 browser checks, all passing.

## Known limits

- Vercel puts `main` online without waiting for the tests. Run them before pushing.
- Scripts in the page are not limited by the Content-Security-Policy yet.
- Someone who has a shared password could change it through Supabase's own address. Accounts should belong to one person.
- The app cannot tell who reads a link in an email. Whoever opens an invitation first chooses the password, so an admin should check the address before adding someone, and can take the invitation back.
- A push notification needs the browser to be running, and on an iPhone the app has to be on the Home Screen. A browser that blocks push falls back to an open tab. The email arrives either way.
- An open page notices someone else's change within a minute, or at once with push notifications on. Decisions and sends are checked on the server, so an old page can show an old state but not act on it.
- A deal can be split into two proposals to stay below the price of a stage. The approver sees the client's other proposals.
- Names and prices misheard in a call transcript cannot be detected. People have to read the fields before saving.
- Scans are refused. Reading them would need a separate text recognition step.
- Some combined Yoruba tone marks, such as ọ̀, sit slightly off in the PDF, and Arabic vowel signs are left out of it. Hebrew, Korean, Hindi, Amharic and other scripts do not print there. The app says so before approval, and the web page shows them.
- The check for unsupported claims finds numbers, dates and common phrases. It cannot tell whether a sentence is true.
