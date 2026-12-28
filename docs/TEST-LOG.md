# Test log

These runs were on 28 December 2026 against local stand-ins for Supabase, Claude and Resend, with a real Postgres database. **The stand-in for Claude returns fixed text.** So the results below prove that the app handles inputs, approval, sending and failures correctly. They do not show how well Claude writes, spots vague notes or finds disagreements. Cases 1 to 4 must be run again with the live services before they go in the evidence table.

Results: 63 database, text and file tests, 76 browser checks and 8 delivery report checks, all passing.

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

## Known limits

- Scans are refused. Reading them would need a separate text recognition step.
- Some combined Yoruba tone marks, such as ọ̀, sit slightly off in the PDF, and Chinese characters do not print.
- The check for unsupported claims finds numbers, dates and common phrases. It cannot tell whether a sentence is true.
