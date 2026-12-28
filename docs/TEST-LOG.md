# Test log

Everything below ran on 28 December 2026 against local stand-ins for Supabase, Claude and Resend, on a real Postgres database. The live run, with the real services, is still to do and gets its own table.

Results: 47 database, text and file tests, 59 browser checks and 8 webhook checks, all passing.

## The seven required cases

| Test case | Expected | Actual | Passed? | Notes or fix made |
| --- | --- | --- | --- | --- |
| 1. Normal proposal | Six sections, with the price, timeline, names and date exactly as typed | As expected | Yes | The app prints these details itself, so Claude cannot change them |
| 2. Missing information | Gaps are marked and approval is blocked | "To confirm: price" and "To confirm: timeline" shown, Send for approval off | Yes | Very thin notes get questions first, and the salesperson can choose to go ahead |
| 3. Supporting material | Text from files is used, and the form wins if they disagree | As expected for Word, PDF and text files. A scan, a locked PDF, a damaged PDF, an image and a file over 4 MB are refused with a reason | Yes | Failed first on PDFs: see below |
| 4. Regenerate one section | Only that section changes | The other five stayed identical | Yes | Regenerating over manual edits warns first, and old versions can be restored |
| 5. Approval | Nothing is sent without approval from someone else | Send is off until approved, and the database refuses it too | Yes | Any edit removes the approval |
| 6. Delivery and log | One email with link and PDF, and every step logged | As expected | Yes | The email matched its preview, and the link opened signed out |
| 7. Failures | The step that failed is named, work is kept, and a retry works | As expected for Claude, the PDF, the email and the logging | Yes | Each one also sends an alert email. The alert was checked for a refused email and a bounce |

## What failed first, and the fix

| Test case | Expected | Actual | Fix |
| --- | --- | --- | --- |
| PDF with ₦ and Yoruba letters | "₦3,200,000" and "Adéọlá" | The ₦ and the ọ moved to the end of the line, so the price lost its currency | Lines drawn out of order are put back by position |
| Same bounce reported twice by Resend | One alert | Two alerts | The database says when a report is a repeat, and repeats do not alert |
| Email refused while the send window was open | The reason is visible | The reason was hidden behind the open window | The window closes when a send fails |
| New account | No access until given a role | It became a salesperson | New accounts start with no role |
| PDF layout | Headings stay with their text, footer on each page | A heading was left alone at the bottom of a page, and the footer was missing | Sections and footers rebuilt |
| Emoji in the PDF | Nothing odd | A wrong character was printed | Emoji are removed from the PDF |

## Known limits

- Scans are refused. Reading them would need a separate text recognition step.
- Some combined Yoruba tone marks, such as ọ̀, sit slightly off in the PDF.
