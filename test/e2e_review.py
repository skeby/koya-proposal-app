"""Browser checks for what the full review of 29 December found, on the local stand-ins. Run after a fresh start."""
import json, re, subprocess, sys, urllib.request
from playwright.sync_api import sync_playwright, expect
from ready import wait_until_loaded
B = "http://localhost:3000"; S = "/tmp/shots/"
def state(**kw):
    r = urllib.request.Request("http://localhost:54402/state", data=json.dumps(kw).encode() if kw else None, method="POST" if kw else "GET")
    return json.load(urllib.request.urlopen(r))
sql = lambda q: subprocess.run(["psql", "-h", "localhost", "-p", "54329", "-U", "postgres", "-d", "koya", "-Atqc", q], capture_output=True, text=True, check=True).stdout.strip()
results, errors = [], []
def ok(name, cond=True, note=""):
    results.append((name, bool(cond))); print(("PASS " if cond else "FAIL ") + name + (f"  [{note}]" if note else ""), flush=True)
with sync_playwright() as pw:
    br = pw.chromium.launch()
    def person(email, pw_):
        p = wait_until_loaded(br.new_context(viewport={"width": 1440, "height": 900}).new_page()); p.set_default_timeout(15000)
        p.on("pageerror", lambda e: errors.append("UNCAUGHT " + str(e)[:300])); p.on("console", lambda m: errors.append(m.text[:300]) if m.type == "error" else None)
        p.goto(B + "/sign-in"); p.fill("#email", email); p.fill("#password", pw_); p.click("button[type=submit]"); p.wait_for_url(lambda u: "/sign-in" not in u); return p
    s, a, m = person("sales@koya.test", "sales-local"), person("approver@koya.test", "approver-local"), person("admin@koya.test", "admin-local")
    toast = lambda p, t: expect(p.locator("[data-sonner-toast]").filter(has_text=re.compile(t)).first).to_be_visible(timeout=30000)
    btn = lambda p, n: p.get_by_role("button", name=n, exact=True)
    dialog = lambda p: p.get_by_role("alertdialog")
    alerts = lambda what: sum(what in e["subject"] for e in state()["emails"])
    def new(**over):
        s.goto(B + "/proposals/new"); btn(s, "Fill with a made-up client").click()
        for k, v in over.items(): s.fill("#" + k, v); k == "estimated_pricing" and s.fill("#estimated_pricing-terms", "")
        btn(s, "Save and continue").click(); s.wait_for_url(re.compile(r"/proposals/[0-9a-f-]{36}/inputs")); return s.url.split("/")[-2]
    def generate(): btn(s, "Generate proposal").first.click(); s.wait_for_url(re.compile(r"/proposals/[0-9a-f-]{36}$"), timeout=30000); expect(btn(s, "Send for approval")).to_be_visible(timeout=30000)
    def submit():
        btn(s, "Send for approval").click()
        if dialog(s).get_by_role("checkbox").count(): dialog(s).get_by_role("checkbox").click()
        dialog(s).get_by_role("button", name="Send for approval").click()
    def press_approve():
        btn(a, "Approve").click()
        if dialog(a).get_by_role("checkbox").count(): dialog(a).get_by_role("checkbox").click()
        dialog(a).get_by_role("button", name="Approve").click()
    def send(i, label="Send to client"): s.goto(f"{B}/proposals/{i}/email"); btn(s, label).first.click(); dialog(s).get_by_role("button", name=label).click()
    status = lambda i: sql(f"select status from proposals where id='{i}'")
    log = lambda i: sql(f"select string_agg(type || ': ' || summary || ' (' || coalesce(detail->>'raw','') || ')', E'\\n' order by id) from events where proposal_id='{i}' and level='error'")
    drill = lambda step: (m.goto(B + "/activity"), m.get_by_role("button", name=re.compile("^Failure drill")).click(), m.locator(f"#{step}").click(), expect(m.locator(f"#{step}")).to_be_checked(), m.wait_for_timeout(500))

    # the brief: "If ... approval ... fails, the system should make the failure clear enough to debug"
    i = new(company_name="Approval Ltd"); generate()
    sql("alter function submit_proposal(uuid, uuid, integer, integer, integer) rename to submit_proposal_off"); submit(); expect(s.get_by_text("could not be sent for approval").first).to_be_visible(); sql("alter function submit_proposal_off(uuid, uuid, integer, integer, integer) rename to submit_proposal")
    ok("a database error while sending for approval is explained and logged with its reason", status(i) == "draft" and "approval.error" in log(i) and "submit_proposal" in log(i), log(i))
    s.goto(f"{B}/proposals/{i}"); submit(); toast(s, "Sent for approval"); ok("sending for approval again works", status(i) == "in_review")
    drill("approval"); m.screenshot(path=S + "80-drill-approval.png")
    a.goto(f"{B}/proposals/{i}"); press_approve(); expect(dialog(a).get_by_text("Your decision could not be saved")).to_be_visible(); a.wait_for_timeout(300); a.screenshot(path=S + "81-approval-failed.png")
    ok("a failed approval says so in the dialog, and nothing is approved", status(i) == "in_review" and sql(f"select count(*) from approvals where proposal_id='{i}'") == "0" and dialog(a).get_by_role("checkbox").is_checked())
    ok("it is in Activity with the step and the reason, and an alert went out", "approval.error: Your decision could not be saved" in log(i) and "failure drill" in log(i) and alerts("Approval failed for Approval Ltd") == 1)
    dialog(a).get_by_role("button", name="Approve").click(); toast(a, "Approved"); ok("pressing Approve again works", status(i) == "approved")
    m.goto(f"{B}/activity?show=failures"); m.wait_for_timeout(300); m.screenshot(path=S + "82-approval-log.png"); ok("the failures list names the step", m.get_by_text("Step: approval").count() == 2)

    # repeated failures do not use up the emails that clients need
    i2 = new(company_name="Retry Ltd"); state(claude="badkey")
    for n in range(3): btn(s, "Generate proposal").first.click() if n == 0 else btn(s, "Try again").click(); expect(s.get_by_text("Writing is not available").first).to_be_visible(timeout=30000); s.wait_for_timeout(800); s.goto(f"{B}/proposals/{i2}")
    state(claude="ok"); ok("three failures in a row are logged three times and send one alert", log(i2).count("ai.failed") == 3 and alerts("Writing failed for Retry Ltd") == 1, f"{log(i2).count('ai.failed')} logged, {alerts('AI writing failed for Retry Ltd')} alerts")

    # starting a send breaks
    sql("alter function begin_send(uuid, uuid, uuid) rename to begin_send_off"); send(i); expect(s.get_by_text("The send could not be started").first).to_be_visible(); sql("alter function begin_send_off(uuid, uuid, uuid) rename to begin_send")
    ok("a database error while starting a send is logged, and nothing went out", "email.error" in log(i) and status(i) == "approved" and not [e for e in state()["emails"] if "delivered@resend.dev" in str(e["to"])])
    send(i); expect(s.get_by_text("Sent to delivered@resend.dev").first).to_be_visible(timeout=30000)

    # an old link says that there is a newer version
    token = lambda n: sql(f"select token from deliveries where proposal_id='{i}' order by created_at offset {n} limit 1")
    c = br.new_context(viewport={"width": 1100, "height": 800}); q = wait_until_loaded(c.new_page()); newer = "We have sent you a newer version of this proposal"
    q.goto(f"{B}/p/{token(0)}"); before = q.get_by_text(newer).count()
    s.goto(f"{B}/proposals/{i}"); btn(s, "New version").click(); dialog(s).get_by_role("button", name="Start new version").click(); expect(btn(s, "Send for approval")).to_be_visible(); submit(); toast(s, "Sent for approval"); a.goto(f"{B}/proposals/{i}"); press_approve(); toast(a, "Approved")
    q.reload(); waiting = q.get_by_text(newer).count(); send(i); expect(s.get_by_text("Sent to delivered@resend.dev").first).to_be_visible(timeout=30000)
    q.reload(); after = q.get_by_text(newer).count(); q.screenshot(path=S + "83-older-version.png"); q.goto(f"{B}/p/{token(1)}")
    ok("an old link says so once a newer version is sent, and not before", [before, waiting, after, q.get_by_text(newer).count()] == [0, 0, 1, 0])

    # ticks do not carry over to something else
    i = new(company_name="Ticks Ltd"); generate(); s.locator("#section-pricing > button").click(); s.fill("#text-pricing", "There is a warranty."); btn(s, "Save").click(); toast(s, "Pricing saved"); s.wait_for_timeout(400)
    btn(s, "Send for approval").click(); dialog(s).get_by_role("checkbox").click(); btn(s, "Cancel").click(); s.wait_for_timeout(200)
    s.fill("#text-pricing", "There is a warranty, a discount and a refund."); btn(s, "Save").click(); toast(s, "Pricing saved"); s.wait_for_timeout(600)
    btn(s, "Send for approval").click(); ok("the tick for one point does not count for three", dialog(s).get_by_text("I checked these 3 points").count() == 1 and not dialog(s).get_by_role("checkbox").is_checked() and dialog(s).get_by_role("button", name="Send for approval").is_disabled())
    dialog(s).get_by_role("checkbox").click(); dialog(s).get_by_role("button", name="Send for approval").click(); toast(s, "Sent for approval")
    a.goto(f"{B}/proposals/{i}"); btn(a, "Approve").click(); dialog(a).get_by_role("checkbox").click()
    s.goto(f"{B}/proposals/{i}"); btn(s, "Withdraw").click(); dialog(s).get_by_role("button", name="Withdraw").click(); toast(s, "Withdrawn"); s.goto(f"{B}/proposals/{i}/inputs"); s.fill("#client_email", "delivered+other@resend.dev"); btn(s, "Save changes").click(); toast(s, "Inputs saved")
    s.goto(f"{B}/proposals/{i}"); s.wait_for_timeout(400); ok("correcting the address does not mark the text as old", s.get_by_text("Changed since the text was written").count() == 0); submit(); toast(s, "Sent for approval")
    dialog(a).get_by_role("button", name="Approve").click(); toast(a, "changed since you opened it"); a.wait_for_timeout(800); closed = dialog(a).count() == 0; btn(a, "Approve").click(); a.wait_for_timeout(300)
    ok("the approver's tick for one address does not count for another", closed and dialog(a).get_by_text("delivered+other@resend.dev").count() >= 1 and not dialog(a).get_by_role("checkbox").is_checked() and status(i) == "in_review"); btn(a, "Cancel").click()

    # an unclear send that never went out can be edited
    i = new(company_name="Unclear Ltd"); generate(); submit(); toast(s, "Sent for approval"); a.goto(f"{B}/proposals/{i}"); press_approve(); toast(a, "Approved"); state(resend="down"); send(i); expect(s.get_by_text("We cannot tell yet whether").first).to_be_visible(timeout=30000); state(resend="ok")
    sql(f"update deliveries set first_attempt_at=now()-interval '2 days', last_attempt_at=now()-interval '2 days' where proposal_id='{i}'"); s.reload(); btn(s, "It did not go out").click(); dialog(s).get_by_role("button", name="It did not go out").click(); toast(s, "Marked as not sent"); s.wait_for_timeout(500); s.screenshot(path=S + "86-not-sent.png")
    ok("after 'It did not go out' it can be sent again or edited", btn(s, "Send again").is_enabled() and btn(s, "Edit proposal").count() == 1 and status(i) == "delivery_failed")

    # a wrong clock on this computer changes nothing about an unfinished send
    slow = br.new_context(viewport={"width": 1440, "height": 900}, storage_state=s.context.storage_state()); slow.add_init_script("const real = Date.now; Date.now = () => real() - 1800e3"); t = wait_until_loaded(slow.new_page())
    sql(f"update proposals set status='sending' where id='{i}'; update deliveries set outcome='unknown', first_attempt_at=now()-interval '2 minutes', last_attempt_at=now()-interval '2 minutes' where proposal_id='{i}'")
    t.goto(f"{B}/proposals/{i}/email"); t.wait_for_timeout(600); ok("a clock that is 30 minutes slow does not block Finish sending", btn(t, "Finish sending").is_enabled())
    btn(t, "Finish sending").click(); ok("Finish sending says that the client does not get it twice", dialog(t).get_by_text("the client does not get it twice").count() == 1); slow.close()
    s.goto(B + "/proposals?show=failed"); ok("the list says why, in the same words as the dashboard", s.locator("table tr").filter(has_text="Unclear Ltd").get_by_text("The app stopped before it could save how the send ended.").count() == 1)
    sql(f"update proposals set status='approved' where id='{i}'; update deliveries set outcome=null, pdf_path=null, pdf_error='x' where proposal_id='{i}'"); s.goto(B + "/proposals?show=failed"); ok("a PDF that failed is listed as a failure, not as ready to send", s.locator("table tr").filter(has_text="Unclear Ltd").get_by_text("The PDF could not be created").count() == 1)

    # deleting a proposal that was never sent
    stored = lambda i: [f for f in json.load(urllib.request.urlopen("http://localhost:54402/files")) if i in f]
    trash = lambda p: p.get_by_role("button", name="Delete this proposal")
    i = new(company_name="Mistake Ltd"); s.set_input_files("input[type=file]", {"name": "brief.txt", "mimeType": "text/plain", "buffer": b"The front desk opens at seven and the Lekki clinic goes first in the pilot."}); toast(s, "Added"); generate(); had = len(stored(i))
    s.locator("#section-pricing > button").click(); s.fill("#text-pricing", "Typed but never saved."); s.wait_for_timeout(200); s.screenshot(path=S + "90-delete-button.png")
    trash(s).click(); s.wait_for_timeout(300); s.screenshot(path=S + "91-delete-confirm.png"); btn(s, "Cancel").click(); s.wait_for_timeout(200); kept = status(i) == "draft"
    trash(s).click(); dialog(s).get_by_role("button", name="Delete").click(); toast(s, "Deleted the proposal for Mistake Ltd"); s.wait_for_url("**/proposals"); s.wait_for_timeout(500)
    ok("a draft can be deleted after a confirmation, with its files", kept and had == 1 and status(i) == "" and stored(i) == [] and s.locator("table tr").filter(has_text="Mistake Ltd").count() == 0, f"{had} file before, {len(stored(i))} after")
    asks = s.evaluate("() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented }"); ok("text that was typed there and not saved is forgotten", asks is False)
    s.goto(f"{B}/proposals/{i}"); ok("its page is gone", s.get_by_text("Nothing to show here").count() == 1)
    s.goto(B + "/activity"); s.wait_for_timeout(300); s.screenshot(path=S + "92-delete-log.png"); ok("Activity keeps its history, with the name", s.get_by_text("Deleted the proposal for Mistake Ltd. It was a draft and had never been sent").count() == 1 and s.get_by_text("Mistake Ltd (deleted)").count() >= 3)
    i = new(company_name="Waiting Ltd"); generate(); submit(); toast(s, "Sent for approval"); a.goto(f"{B}/proposals/{i}"); expect(btn(a, "Approve")).to_be_visible(); ok("an approver cannot delete it", trash(a).count() == 0)
    m.goto(f"{B}/proposals/{i}"); expect(trash(m)).to_be_visible(); trash(m).click(); m.wait_for_timeout(300); m.screenshot(path=S + "93-delete-other.png"); whose = dialog(m).get_by_text("This is Tunde Bakare's proposal").count(); dialog(m).get_by_role("button", name="Delete").click(); toast(m, "Deleted the proposal for Waiting Ltd")
    btn(a, "Approve").click(); dialog(a).get_by_role("checkbox").click(); dialog(a).get_by_role("button", name="Approve").click(); toast(a, "does not exist any more. It may have been deleted"); expect(a.get_by_text("Nothing to show here")).to_be_visible(); ok("an admin can delete someone else's, and the approver who had it open is told", whose == 1 and status(i) == "")
    s.goto(B + "/activity"); ok("the salesperson sees who deleted it", s.locator("li").filter(has_text="Deleted the proposal for Waiting Ltd").get_by_text("Kemi Ojo").count() >= 1)
    sent = sql("select id from proposals where status='sent' limit 1"); s.goto(f"{B}/proposals/{sent}"); s.wait_for_timeout(300); ok("a proposal that was sent has no delete button", trash(s).count() == 0)

    # Arabic and Chinese, on the page and in the PDF
    i = new(company_name="شركة النور", client_name="王小明"); generate(); s.locator("#section-introduction > button").click(); s.fill("#text-introduction", "شكرا لكم على وقتكم. نريد أن تصل كل الطلبات إلى المطبخ.\n\n- صفحة الطلب\n- تقرير يومي\n\n感谢您抽出时间与我们交谈。"); btn(s, "Save").click(); toast(s, "Introduction saved"); s.wait_for_timeout(500); s.screenshot(path=S + "94-arabic.png")
    ok("Arabic and Chinese raise no warning", s.get_by_text("Left out of the PDF").count() == 0); submit(); toast(s, "Sent for approval"); a.goto(f"{B}/proposals/{i}"); press_approve(); toast(a, "Approved"); r = s.context.request.get(f"{B}/proposals/{i}/pdf"); open("/tmp/shots/arabic.pdf", "wb").write(r.body()); words = subprocess.run(["pdftotext", "/tmp/shots/arabic.pdf", "-"], capture_output=True, text=True).stdout
    ok("the PDF prints both", "王小明" in words and "感谢您抽出时间与我们交谈" in words and "□" not in words and len(r.body()) < 100_000, f"{len(r.body())} bytes")

    # a sign-in link cannot lead to another site
    r = s.context.request.get(B + "/sign-in?next=/.//evil.example/login", max_redirects=0); ok("a sign-in link cannot lead to another site", r.headers.get("location", "").endswith("/dashboard") and "evil" not in r.headers.get("location", ""), r.headers.get("location"))

    # Claude sometimes lists two sides that agree, as it did live on 29 December: "five branches", and "4 in Kano and one in Kaduna"
    new(company_name="Kano Ltd"); btn(s, "Paste text").click(); s.fill("#paste-text", "They have 4 branches in Kano and one in Kaduna, and a budget of ₦2,000,000."); btn(s, "Add notes").click(); toast(s, "Notes added"); s.wait_for_timeout(400); generate()
    expect(s.get_by_text("The form and the material disagree")).to_be_visible(); ok("only a disagreement that cannot be true on both sides is listed", s.get_by_text("Price:", exact=True).count() == 1 and s.get_by_text("Number of branches").count() == 0)

    # the address in the notes is not the one in the form
    i = new(company_name="Address Ltd"); btn(s, "Paste text").click(); s.fill("#paste-text", "Call with Amara at Address Ltd. Write to amara@addressltd.example with the proposal. Tunde is sales@koya.test."); btn(s, "Add notes").click(); toast(s, "Notes added"); s.wait_for_timeout(400); generate()
    shown = s.get_by_text("The notes have another email address").count() == 1 and s.get_by_text("the notes say amara@addressltd.example.").count() == 1; s.screenshot(path=S + "89-address.png"); submit(); toast(s, "Sent for approval"); a.goto(f"{B}/proposals/{i}"); panel = a.get_by_role("complementary", name="For your decision").get_by_text("the notes say amara@addressltd.example").count()
    asked = json.dumps(state()["asked"][-2:]); ok("an address in the notes that differs from the form is pointed out to both people", shown and panel == 1); ok("Claude is not given the address in the form", "delivered@resend.dev" not in asked and "Address Ltd" in asked)

    # a name the PDF cannot print
    i = new(company_name="Letters Ltd", client_name="김민수"); generate(); ok("the salesperson is told before approval what the PDF cannot print", s.get_by_text("Left out of the PDF").count() == 1); btn(s, "Send for approval").click(); ok("and it is one of the points to tick", dialog(s).get_by_text("The PDF cannot print “김민수”").count() == 1); btn(s, "Cancel").click(); s.goto(f"{B}/proposals/{i}/email"); s.wait_for_timeout(300); s.screenshot(path=S + "84-letters.png"); ok("the Email page names what the PDF cannot print", s.get_by_text("The PDF cannot print “김민수”").count() == 1)

    # half an emoji at the end of a name that is cut to length
    i = new(company_name="Emoji Ltd"); s.set_input_files("input[type=file]", {"name": "x" * 119 + "😀.txt", "mimeType": "text/plain", "buffer": b"The front desk opens at seven and the Lekki clinic goes first in the pilot."}); toast(s, "Added"); ok("a file name cut in the middle of an emoji is saved", sql(f"select count(*) from materials where proposal_id='{i}'") == "1")
    # an address with a comma after it
    s.goto(B + "/proposals/new"); btn(s, "Fill with a made-up client").click(); s.fill("#client_email", "ada@example.com,"); btn(s, "Save and continue").click(); ok("an address with a comma after it is refused in the form", s.get_by_text("Enter a full email address").count() == 1); btn(s, "Discard").click()

    # the session cookie and the headers
    r = s.context.request.get(B + "/dashboard"); session = [x for x in s.context.cookies() if "auth-token" in x["name"]]
    ok("scripts in the page cannot read the session", len(session) > 0 and all(x["httpOnly"] and x["sameSite"] == "Lax" for x in session) and "auth-token" not in s.evaluate("document.cookie"))
    ok("other sites cannot frame the app or take over its forms", "frame-ancestors 'none'" in r.headers.get("content-security-policy", "") and "form-action 'self'" in r.headers["content-security-policy"])

    # many proposals: pages, and the filter and page stay in the address
    owner = sql("select id from profiles where email='sales@koya.test'")
    sql(f"insert into proposals (owner_id, intake, updated_at) select '{owner}', jsonb_build_object('company_name', 'Bulk ' || n, 'client_name', 'Someone', 'client_email', 'x@example.com'), now() - n * interval '1 minute' - interval '1 day' from generate_series(1, 45) n")
    total = int(sql(f"select count(*) from proposals where owner_id='{owner}'")); s.goto(B + "/proposals"); rows = lambda: s.locator("table tbody tr").count()
    ok("the list shows 20 at a time", rows() == 20 and s.get_by_text(f"1 to 20 of {total}").count() == 1); s.wait_for_timeout(300); s.screenshot(path=S + "85-list-pages.png", full_page=True)
    s.get_by_role("link", name="Page 2", exact=True).click(); expect(s.get_by_text(f"21 to 40 of {total}")).to_be_visible(); second = "page=2" in s.url
    s.get_by_role("tab", name=re.compile("^Drafts")).click(); expect(s.get_by_text(re.compile("^1 to 20 of"))).to_be_visible(); drafts = "show=draft" in s.url and "page" not in s.url
    s.get_by_role("tab", name=re.compile("^Sent")).click(); s.wait_for_url("**/proposals?show=sent"); expect(s.locator("table tbody tr")).to_have_count(1); one = rows() == 1; s.go_back(); s.wait_for_url("**/proposals?show=draft"); expect(s.locator("table tbody tr")).to_have_count(20)
    ok("the page and the filter are in the address, and Back works", second and drafts and one and "show=draft" in s.url and rows() == 20)
    s.goto(B + "/proposals?show=nonsense&page=999"); expect(s.locator("table tbody tr")).to_have_count(total - (total - 1) // 20 * 20); ok("a page that does not exist shows the last one", rows() == total - (total - 1) // 20 * 20, f"{rows()} rows")
    # searching keeps the filter, and the filters count what matches
    tr = s.locator("table tbody tr"); box = s.get_by_role("textbox", name="Search the proposals"); tab = lambda n: s.get_by_role("tab", name=re.compile("^" + n)); s.goto(B + "/proposals?page=2"); box.fill("bulk 4"); s.wait_for_url("**/proposals?q=bulk+4"); expect(tr).to_have_count(10); s.wait_for_timeout(300); s.screenshot(path=S + "86-proposal-search.png")
    ok("a search from page 2 looks through all proposals, and the filters count what matches", tab("All").inner_text().endswith("10") and tab("Drafts").inner_text().endswith("10") and tab("Sent").inner_text().endswith("0") and box.evaluate("(e) => e === document.activeElement"), tab("All").inner_text())
    tab("Sent").click(); s.wait_for_url("**/proposals?show=sent&q=bulk+4"); expect(s.get_by_text("Nothing under this filter matches. All has 10.")).to_be_visible(); kept = box.input_value() == "bulk 4"; tab("Drafts").click(); s.wait_for_url("**/proposals?show=draft&q=bulk+4"); expect(tr).to_have_count(10); box.fill("bulk"); s.wait_for_url("**/proposals?show=draft&q=bulk"); expect(s.get_by_text("1 to 20 of 45")).to_be_visible(); s.get_by_role("link", name="Next", exact=True).click(); s.wait_for_url("**/proposals?show=draft&q=bulk&page=2"); expect(s.get_by_text("21 to 40 of 45")).to_be_visible(); ok("the filter, the text and the page stay together in the address", kept and box.input_value() == "bulk")
    box.fill("nobody at all"); expect(s.get_by_text(re.compile("^No proposal matches"))).to_be_visible(); s.screenshot(path=S + "86-proposal-none.png"); s.get_by_role("button", name="Clear the search").click(); s.wait_for_url("**/proposals?show=draft"); expect(tr).to_have_count(20); ok("a search without a match says what to try, and clearing it keeps the filter", True); s.goto(B + "/proposals?page=3")
    s.set_viewport_size({"width": 390, "height": 844}); s.wait_for_timeout(300); ok("the list with pages fits a phone", s.evaluate("document.documentElement.scrollWidth - innerWidth") <= 0); s.screenshot(path=S + "m-list-pages.png", full_page=True)

    # ---------- the bar to save ends the page ----------
    BAR = """() => { scrollTo(0, document.documentElement.scrollHeight); const bar = document.querySelector('[data-slot=save-bar]'), page = document.querySelector('main'), b = bar.getBoundingClientRect(), m = page.getBoundingClientRect()
        const below = [...page.querySelectorAll('h2, p, button, label')].filter((e) => e.offsetParent && !bar.contains(e) && e.getBoundingClientRect().bottom > b.top + 1).length; return [b.left === m.left, b.right === m.right, Math.round(m.bottom - b.bottom), below] }"""
    s.set_viewport_size({"width": 1440, "height": 900}); d = new(company_name="Save Bar Ltd"); ends = {}
    s.fill("#proposed_timeline", "5 weeks from signing"); btn(s, "Paste text").click(); s.fill("#paste-text", "Half a note that took me ten minutes")
    for w, h in ((1190, 660), (1440, 900), (390, 780)): s.set_viewport_size({"width": w, "height": h}); s.wait_for_timeout(300); ends[w] = s.evaluate(BAR); s.screenshot(path=S + f"m-save-bar-{w}.png")
    ok("the bar to save reaches from edge to edge, and nothing shows below it, with the supporting material above it on a phone", all(e == [True, True, 0, 0] for e in ends.values()), str(ends))
    btn(s, "Save changes").click(); toast(s, "Inputs saved"); s.wait_for_timeout(500); ok("saving the form keeps a note that is still being typed beside it", s.input_value("#paste-text") == "Half a note that took me ten minutes" and s.locator("[data-slot=save-bar]").count() == 0 and s.input_value("#proposed_timeline") == "5 weeks from signing"); s.goto(B + "/proposals")
    # the theme switch in the account menu. The device is light, and a person who never chose starts dark
    t = person("sales@koya.test", "sales-local"); dark = lambda page=t: page.evaluate("document.documentElement.classList.contains('dark') && getComputedStyle(document.documentElement).colorScheme === 'dark'")
    menu = lambda: t.get_by_role("button", name="Account menu").click(); item = lambda name, page=t: page.get_by_role("menuitemradio", name=name); on = lambda name: item(name).get_attribute("aria-checked") == "true"
    first = dark(); menu(); ok("without a choice the app is dark, and the switch says so", first and on("Dark") and t.get_by_role("banner").get_by_role("button", name=re.compile("light|dark", re.I)).count() == 0); t.wait_for_timeout(300); t.screenshot(path=S + "95-theme-dark.png")
    item("Light").click(); t.wait_for_timeout(180); t.screenshot(path=S + "96-theme-circle.png"); t.wait_for_timeout(800); ok("Light changes the page and the menu stays open", not dark() and on("Light")); t.screenshot(path=S + "97-theme-light.png")
    t.emulate_media(color_scheme="dark"); t.wait_for_timeout(200); still = not dark(); item("System").click(); t.wait_for_timeout(900); follows = dark() and on("System"); t.emulate_media(color_scheme="light"); t.wait_for_timeout(200); ok("System follows the device, also when it changes, and Light does not", still and follows and not dark())
    t.reload(wait_until="commit"); t.wait_for_selector("main"); early = dark(); t.emulate_media(color_scheme="dark"); t.reload(); ok("a reload keeps System, from the first paint", not early and dark())
    t2 = wait_until_loaded(t.context.new_page()); t2.emulate_media(color_scheme="dark"); t2.goto(B + "/dashboard"); t2.get_by_role("button", name="Account menu").click(); item("Light", t2).click(); t.wait_for_timeout(400); ok("another tab follows", not dark()); t2.close()
    t.get_by_role("button", name="Account menu").focus(); t.keyboard.press("Enter"); t.wait_for_timeout(300); here = t.evaluate("document.activeElement.ariaLabel"); t.keyboard.press("ArrowRight"); there = t.evaluate("document.activeElement.ariaLabel"); t.screenshot(path=S + "98-theme-keyboard.png"); t.keyboard.press("Enter"); t.wait_for_timeout(900); ok("the switch works with the keyboard", here == "Light" and there == "Dark" and dark(), f"{here} {there}")
    t.context.close(); private = br.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True, storage_state=s.context.storage_state(), reduced_motion="reduce"); private.add_init_script("for (const f of ['getItem', 'setItem']) Storage.prototype[f] = () => { throw new Error('refused') }"); t = wait_until_loaded(private.new_page()); t.goto(B + "/dashboard")
    btn(t, "Toggle Sidebar").tap(); t.wait_for_timeout(600); t.get_by_role("button", name="Account menu").tap(); t.wait_for_timeout(400); t.screenshot(path=S + "99-theme-phone.png"); wide = item("Light", t).bounding_box()["width"]; item("Light", t).tap(); t.wait_for_timeout(300); ok("on a phone in a private window it still works, with buttons big enough for a finger", not dark(t) and wide >= 40, f"{wide}"); private.close()

    # the database is down
    s.set_viewport_size({"width": 1440, "height": 900}); link = f"{B}/p/{sql('select token from deliveries where link_enabled and first_attempt_at is not null limit 1')}"; known = len(errors)
    sql("alter function client_page(text) rename to client_page_off; alter table proposals rename to proposals_off"); s.goto(B + "/proposals"); s.wait_for_timeout(500); mine = s.get_by_text("This page could not load").count(); s.screenshot(path=S + "87-database-down.png")
    q.goto(link); q.wait_for_timeout(500); theirs = q.get_by_text("The proposal could not be opened").count(); q.screenshot(path=S + "88-client-database-down.png"); sql("alter table proposals_off rename to proposals; alter function client_page_off(text) rename to client_page")
    s.get_by_role("button", name="Try again").click(); s.wait_for_timeout(1500); q.get_by_role("button", name="Try again").click(); q.wait_for_timeout(1500)
    ok("with the database down, people and clients see our own page, and Try again works once it is back", mine == 1 and theirs == 1 and rows() > 0 and q.get_by_text("Prepared for").count() == 1, f"{mine} {theirs} {rows()}"); del errors[known:]

    # writing is down the whole time, and the proposal still reaches the client
    h = new(company_name="By Hand Ltd", client_email="delivered@resend.dev", client_needs_summary="Orders are written on paper.\n# 10 tickets a week go missing.", recommended_services="One page for orders\n- Training for 6 staff"); s.goto(f"{B}/proposals/{h}"); s.wait_for_timeout(300); s.screenshot(path=S + "83-no-draft.png"); state(claude="overloaded")
    btn(s, "Generate proposal").first.click(); expect(s.get_by_text("Writing is not working right now").first).to_be_visible(timeout=60000); s.goto(f"{B}/proposals/{h}"); s.wait_for_timeout(300); s.screenshot(path=S + "84-by-hand-offer.png")
    s.set_viewport_size({"width": 390, "height": 844}); s.goto(f"{B}/proposals/{h}/inputs"); s.wait_for_timeout(300); s.screenshot(path=S + "86-by-hand-phone.png"); narrow = s.evaluate("document.documentElement.scrollWidth <= innerWidth") and btn(s, "Write it yourself").is_visible(); s.set_viewport_size({"width": 1440, "height": 900}); s.screenshot(path=S + "86-by-hand-inputs.png")
    ok("it is in the navbar on the Inputs tab, where people are after saving, also on a phone", narrow and s.locator("header").get_by_role("button", name="Write it yourself").is_visible())
    btn(s, "Write it yourself").click(); s.wait_for_url(f"{B}/proposals/{h}"); expect(btn(s, "Send for approval")).to_be_visible(timeout=15000); page = s.locator("article").inner_text(); s.screenshot(path=S + "85-by-hand.png")
    ok("without the AI, the sections start with the words of the form", all(t in page for t in ("Orders are written on paper.", "10 tickets a week go missing.", "One page for orders", "Training for 6 staff", "Thank you for taking the time")) and "#" not in page and s.get_by_text("The last run failed").count() == 0 and sql(f"select count(*) from section_versions where proposal_id='{h}' and source='form'") == "6")
    ok("and the page says which ones nobody has edited", s.get_by_role("heading", name="Not edited yet").count() == 1 and s.get_by_text("From the form, not edited yet").count() == 3)
    s.get_by_role("button", name=re.compile("^1. Introduction")).click(); s.fill("#text-introduction", "You told us that orders get lost. We will fix that."); btn(s, "Save").click(); toast(s, "Introduction saved")
    expect(s.get_by_text("From the form, not edited yet")).to_have_count(2); btn(s, "Send for approval").click(); asked = dialog(s).get_by_text("Proposed solution and Deliverables: taken straight from the form").count(); dialog(s).get_by_role("checkbox").click(); dialog(s).get_by_role("button", name="Send for approval").click(); toast(s, "Sent for approval")
    a.goto(f"{B}/proposals/{h}"); told = a.get_by_text("taken straight from the form and not edited yet").count(); press_approve(); toast(a, "Approved"); send(h); expect(s.get_by_text("Sent to delivered@resend.dev").first).to_be_visible(timeout=30000); state(claude="ok")
    ok("the salesperson and the approver are told, and it is approved and sent while writing is down", asked == 1 and told == 1 and status(h) == "sent", f"{asked} {told} {status(h)}")
    # someone who began by hand can still have it written, until it goes for approval
    k = new(company_name="Changed My Mind Ltd"); btn(s, "Write it yourself").click(); s.wait_for_url(f"{B}/proposals/{k}"); expect(btn(s, "Send for approval")).to_be_visible(); s.wait_for_timeout(300); s.screenshot(path=S + "89-by-hand-header.png"); top = s.locator("header"); both = top.get_by_role("button", name="Generate proposal").is_visible() and top.get_by_role("button", name="Send for approval").is_visible()
    s.goto(f"{B}/proposals/{k}/activity"); free = s.get_by_text("Writing this proposal cost nothing.").count(); s.set_viewport_size({"width": 390, "height": 844}); fits = s.evaluate("document.documentElement.scrollWidth <= innerWidth"); s.goto(f"{B}/proposals/{k}"); s.wait_for_timeout(300); s.screenshot(path=S + "89-by-hand-header-phone.png"); fits = fits and top.get_by_role("button", name="Generate proposal").is_visible() and s.evaluate("document.documentElement.scrollWidth <= innerWidth"); s.set_viewport_size({"width": 1440, "height": 900})
    s.get_by_role("button", name=re.compile("^5. Pricing")).click(); btn(s, "Regenerate").click(); dialog(s).get_by_role("button", name="Rewrite").click(); toast(s, "Pricing rewritten"); s.wait_for_timeout(500); both = both and top.get_by_role("button", name="Generate proposal").is_visible()
    btn(s, "Generate proposal").click(); asked = dialog(s).get_by_text("stays in each section's history").count(); dialog(s).get_by_role("button", name="Generate proposal").click(); expect(s.get_by_text("Drafted, just now")).to_have_count(6, timeout=30000)
    ok("after writing by hand, the header still offers to generate it, and keeps the text in the history", both and free == 1 and fits and asked == 1 and btn(s, "Generate proposal").count() == 0 and sql(f"select count(*) from section_versions where proposal_id='{k}' and source='form'") == "6", f"{both} {free} {fits} {asked}")
    print("console errors:", json.dumps(sorted(set(errors)), indent=1))
bad = [n for n, c in results if not c]; print(f"\n{len(results) - len(bad)} of {len(results)} passed"); sys.exit(f"FAILED: {bad}" if bad else 0)
