"""Browser checks for what the full review of 29 December found, on the local stand-ins. Run after a fresh start."""
import json, re, subprocess, urllib.request
from playwright.sync_api import sync_playwright, expect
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
        p = br.new_context(viewport={"width": 1440, "height": 900}).new_page(); p.set_default_timeout(15000)
        p.on("pageerror", lambda e: errors.append("UNCAUGHT " + str(e)[:300])); p.on("console", lambda m: errors.append(m.text[:300]) if m.type == "error" else None)
        p.goto(B + "/sign-in"); p.fill("#email", email); p.fill("#password", pw_); p.click("button[type=submit]"); p.wait_for_url(lambda u: "/sign-in" not in u); return p
    s, a, m = person("sales@koya.test", "sales-local"), person("approver@koya.test", "approver-local"), person("admin@koya.test", "admin-local")
    toast = lambda p, t: expect(p.locator("[data-sonner-toast]").filter(has_text=re.compile(t)).first).to_be_visible(timeout=30000)
    btn = lambda p, n: p.get_by_role("button", name=n, exact=True)
    dialog = lambda p: p.get_by_role("alertdialog")
    alerts = lambda what: sum(what in e["subject"] for e in state()["emails"])
    def new(**over):
        s.goto(B + "/proposals/new"); btn(s, "Fill with a made-up client").click()
        for k, v in over.items(): s.fill("#" + k, v)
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
    sql("alter function submit_proposal(uuid, uuid, integer, integer) rename to submit_proposal_off"); submit(); expect(s.get_by_text("could not be sent for approval").first).to_be_visible(); sql("alter function submit_proposal_off(uuid, uuid, integer, integer) rename to submit_proposal")
    ok("a database error while sending for approval is explained and logged with its reason", status(i) == "draft" and "approval.error" in log(i) and "submit_proposal" in log(i), log(i))
    s.goto(f"{B}/proposals/{i}"); submit(); toast(s, "Sent for approval"); ok("sending for approval again works", status(i) == "in_review")
    drill("approval"); m.screenshot(path=S + "80-drill-approval.png")
    a.goto(f"{B}/proposals/{i}"); press_approve(); expect(dialog(a).get_by_text("Your decision could not be saved")).to_be_visible(); a.wait_for_timeout(300); a.screenshot(path=S + "81-approval-failed.png")
    ok("a failed approval says so in the dialog, and nothing is approved", status(i) == "in_review" and sql(f"select count(*) from approvals where proposal_id='{i}'") == "0" and dialog(a).get_by_role("checkbox").is_checked())
    ok("it is in Activity with the step and the reason, and an alert went out", "approval.error: Your decision could not be saved" in log(i) and "failure drill" in log(i) and alerts("Approval failed for Approval Ltd") == 1)
    dialog(a).get_by_role("button", name="Approve").click(); toast(a, "Approved"); ok("pressing Approve again works", status(i) == "approved")
    m.goto(f"{B}/activity?show=failures"); m.wait_for_timeout(300); m.screenshot(path=S + "82-approval-log.png"); ok("the failures list names the step", m.get_by_text("step: approval").count() == 2)

    # repeated failures do not use up the emails that clients need
    i2 = new(company_name="Retry Ltd"); state(claude="badkey")
    for n in range(3): btn(s, "Generate proposal").first.click() if n == 0 else btn(s, "Try again").click(); expect(s.get_by_text("key was rejected").first).to_be_visible(timeout=30000); s.wait_for_timeout(800); s.goto(f"{B}/proposals/{i2}")
    state(claude="ok"); ok("three failures in a row are logged three times and send one alert", log(i2).count("claude.failed") == 3 and alerts("Claude failed for Retry Ltd") == 1, f"{log(i2).count('claude.failed')} logged, {alerts('Claude failed for Retry Ltd')} alerts")

    # starting a send breaks
    sql("alter function begin_send(uuid, uuid, uuid, boolean) rename to begin_send_off"); send(i); expect(s.get_by_text("The send could not be started").first).to_be_visible(); sql("alter function begin_send_off(uuid, uuid, uuid, boolean) rename to begin_send")
    ok("a database error while starting a send is logged, and nothing went out", "email.error" in log(i) and status(i) == "approved" and not [e for e in state()["emails"] if "delivered@resend.dev" in str(e["to"])])
    send(i); expect(s.get_by_text("Sent to delivered@resend.dev").first).to_be_visible(timeout=30000)

    # an old link says that there is a newer version
    token = lambda n: sql(f"select token from deliveries where proposal_id='{i}' order by created_at offset {n} limit 1")
    c = br.new_context(viewport={"width": 1100, "height": 800}); q = c.new_page(); newer = "We have sent you a newer version of this proposal"
    q.goto(f"{B}/p/{token(0)}"); before = q.get_by_text(newer).count()
    s.goto(f"{B}/proposals/{i}"); btn(s, "New version").click(); dialog(s).get_by_role("button", name="Start new version").click(); expect(btn(s, "Send for approval")).to_be_visible(); submit(); toast(s, "Sent for approval"); a.goto(f"{B}/proposals/{i}"); press_approve(); toast(a, "Approved")
    q.reload(); waiting = q.get_by_text(newer).count(); send(i); expect(s.get_by_text("Sent to delivered@resend.dev").first).to_be_visible(timeout=30000)
    q.reload(); after = q.get_by_text(newer).count(); q.screenshot(path=S + "83-older-version.png"); q.goto(f"{B}/p/{token(1)}")
    ok("an old link says so once a newer version is sent, and not before", [before, waiting, after, q.get_by_text(newer).count()] == [0, 0, 1, 0])

    # a name the PDF cannot print
    i = new(company_name="Letters Ltd", client_name="王小明"); generate(); s.goto(f"{B}/proposals/{i}/email"); s.wait_for_timeout(300); s.screenshot(path=S + "84-letters.png"); ok("the Email page names what the PDF cannot print", s.get_by_text("The PDF cannot print “王小明”").count() == 1)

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
    s.get_by_role("tab", name=re.compile("^Sent")).click(); s.wait_for_timeout(200); one = rows() == 1; s.go_back(); s.wait_for_timeout(300)
    ok("the page and the filter are in the address, and Back works", second and drafts and one and "show=draft" in s.url and rows() == 20)
    s.goto(B + "/proposals?show=nonsense&page=999"); ok("a page that does not exist shows the last one", rows() == total - (total - 1) // 20 * 20, f"{rows()} rows")
    s.set_viewport_size({"width": 390, "height": 844}); s.wait_for_timeout(300); ok("the list with pages fits a phone", s.evaluate("document.documentElement.scrollWidth - innerWidth") <= 0); s.screenshot(path=S + "m-list-pages.png", full_page=True)
    print("console errors:", json.dumps(sorted(set(errors)), indent=1))
bad = [n for n, c in results if not c]; print(f"\n{len(results) - len(bad)} of {len(results)} passed"); print("FAILED:", bad) if bad else None
