"""Browser checks for the feedback of 30 December: text that follows the form, form rules, plain errors, notifications,
instant switching, the daily check, the proposal design and the section editor. On the local stand-ins. Run after a fresh start."""
import json, re, subprocess, sys, time, urllib.error, urllib.request
from playwright.sync_api import sync_playwright, expect
from ready import wait_until_loaded
B = "http://localhost:3000"; S = "/tmp/shots/"
def state(**kw):
    r = urllib.request.Request("http://localhost:54402/state", data=json.dumps(kw).encode() if kw else None, method="POST" if kw else "GET")
    return json.load(urllib.request.urlopen(r))
sql = lambda q: subprocess.run(["psql", "-h", "localhost", "-p", "54329", "-U", "postgres", "-d", "koya", "-Atqc", q], capture_output=True, text=True, check=True).stdout.strip()
results, errors = [], []
def ok(name, cond=True, note=""):
    results.append((name, bool(cond))); print(("PASS " if cond else "FAIL ") + name + (f"  [{note}]" if note and not cond else ""), flush=True)
with sync_playwright() as pw:
    br = pw.chromium.launch()
    # As if the daily check had stopped three days ago. The first person to open the dashboard sets off the alert.
    sql("update private.daily_watch set since = now() - interval '3 days'")
    # Notes what the browser would have shown, and lets a test say that nobody is looking at the page.
    SHOWN = "window.shown = []; window.Notification = class { constructor(title, o) { window.shown.push([title, o.body, o.tag]) } close() {} static permission = 'granted'; static requestPermission() { return Promise.resolve('granted') } }"
    def person(email, pw_, script=""):
        c = br.new_context(viewport={"width": 1440, "height": 900})
        if script: c.add_init_script(script)
        p = wait_until_loaded(c.new_page()); p.set_default_timeout(15000)
        p.on("pageerror", lambda e: errors.append("UNCAUGHT " + str(e)[:300])); p.on("console", lambda m: errors.append(m.text[:300]) if m.type == "error" else None)
        p.goto(B + "/sign-in"); p.fill("#email", email); p.fill("#password", pw_); p.click("button[type=submit]"); p.wait_for_url(lambda u: "/sign-in" not in u); return p
    s, a, m = person("sales@koya.test", "sales-local"), person("approver@koya.test", "approver-local", SHOWN), person("admin@koya.test", "admin-local")
    toast = lambda p, t: expect(p.locator("[data-sonner-toast]").filter(has_text=re.compile(t)).first).to_be_visible(timeout=30000)
    btn = lambda p, n: p.get_by_role("button", name=n, exact=True)
    dialog = lambda p: p.get_by_role("alertdialog")
    alerts = lambda what: sum(what in e["subject"] for e in state()["emails"])
    bell = lambda p: p.get_by_role("button", name=re.compile("^Notifications"))
    look = lambda p: (p.wait_for_timeout(2100), p.evaluate("window.dispatchEvent(new Event('focus'))"))
    val = lambda k: s.input_value("#" + k)
    def new(**over):
        s.goto(B + "/proposals/new"); btn(s, "Fill with a made-up client").click()
        for k, v in over.items(): s.fill("#" + k, v); k == "estimated_pricing" and s.fill("#estimated_pricing-terms", "")
        btn(s, "Save and continue").click(); s.wait_for_url(re.compile(r"/proposals/[0-9a-f-]{36}/inputs")); return s.url.split("/")[-2]
    def generate(): btn(s, "Generate proposal").first.click(); s.wait_for_url(re.compile(r"/proposals/[0-9a-f-]{36}$"), timeout=30000); expect(btn(s, "Send for approval")).to_be_visible(timeout=30000)
    def inputs(i, **over):
        s.goto(f"{B}/proposals/{i}/inputs")
        for k, v in over.items(): s.fill("#" + k, v); k == "estimated_pricing" and s.fill("#estimated_pricing-terms", "")
        btn(s, "Save changes").click(); toast(s, "Inputs saved")
    def submit():
        btn(s, "Send for approval").click()
        if dialog(s).get_by_role("checkbox").count(): dialog(s).get_by_role("checkbox").click()
        dialog(s).get_by_role("button", name="Send for approval").click(); toast(s, "Sent for approval")
    def approve(p=None):
        p = p or a; btn(p, "Approve").click()
        if dialog(p).get_by_role("checkbox").count(): dialog(p).get_by_role("checkbox").click()
        dialog(p).get_by_role("button", name="Approve").click(); toast(p, "Approved")
    def send(i): s.goto(f"{B}/proposals/{i}/email"); btn(s, "Send to client").first.click(); dialog(s).get_by_role("button", name="Send to client").click()
    text = lambda p: p.locator("article").inner_text()

    # ---------- the section editor ----------
    i = new(company_name="Editor Ltd", client_name="Ada Obi"); generate(); stored = lambda k: sql(f"select content from section_versions where proposal_id='{i}' and section='{k}' order by version desc limit 1")
    box = lambda k: s.locator(f"#text-{k}"); tool = lambda n: s.get_by_role("toolbar").get_by_role("button", name=n, exact=True); row = lambda k: s.locator(f"#section-{k}")
    was = stored("proposed_solution"); s.locator("#section-proposed_solution > button").click(); expect(box("proposed_solution")).to_be_visible(); s.wait_for_timeout(300); s.screenshot(path=S + "f32-editor.png")
    ok("a section opens as formatted text, without symbols and without unsaved changes", "###" in was and "#" not in box("proposed_solution").inner_text() and box("proposed_solution").locator("h3").count() == was.count("### ") and "unsaved" not in row("proposed_solution").inner_text() and btn(s, "Save").count() == 0)
    # A new section text, only with the keyboard and the buttons.
    s.locator("#section-next_steps > button").click(); e = box("next_steps"); expect(e).to_be_visible(); e.click(); s.keyboard.press("ControlOrMeta+a"); s.keyboard.press("Backspace")
    tool("Subheading").click(); s.keyboard.type("Before we start"); s.keyboard.press("Enter"); s.keyboard.type("Please reply to "); tool("Bold").click(); s.keyboard.type("this email"); pressed = tool("Bold").get_attribute("aria-pressed"); s.keyboard.press("ControlOrMeta+b"); s.keyboard.type(" by Friday."); s.keyboard.press("Enter")
    tool("List").click(); s.keyboard.type("Choose the first shop"); s.keyboard.press("Enter"); s.keyboard.type("Name one contact"); s.wait_for_timeout(200); s.screenshot(path=S + "f33-editor-typed.png")
    want = "### Before we start\nPlease reply to **this email** by Friday.\n\n- Choose the first shop\n- Name one contact"; shown = s.locator("#doc-next_steps")
    ok("the preview follows, and shows the subheading, bold words and list", shown.locator("h3", has_text="Before we start").count() == 1 and shown.locator("strong", has_text="this email").count() == 1 and shown.locator("li").count() == 2 and pressed == "true")
    btn(s, "Save").click(); toast(s, "Next steps saved"); ok("it is saved with the same three marks as before", stored("next_steps") == want, repr(stored("next_steps")))
    s.reload(); s.locator("#section-next_steps > button").click(); expect(e).to_be_visible(); ok("and opens again the same, with nothing to save", e.locator("li").count() == 2 and btn(s, "Save").count() == 0)
    # Typing the symbols still works, for people who know them.
    e.click(); s.keyboard.press("ControlOrMeta+a"); s.keyboard.press("Backspace"); s.keyboard.type("### Old way"); s.keyboard.press("Enter"); s.keyboard.type("- one"); s.wait_for_timeout(200); ok("typed symbols turn into formatting", e.locator("h3").inner_text() == "Old way" and e.locator("li").inner_text() == "one")
    for _ in range(12):
        if tool("Undo").is_disabled(): break
        tool("Undo").click()
    s.wait_for_timeout(200); ok("undoing everything leaves nothing to save", btn(s, "Save").count() == 0 and e.locator("strong").inner_text() == "this email")
    paste = lambda kind, data: e.evaluate("(el, [k, d]) => { const t = new DataTransfer(); t.setData(k, d); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: t, bubbles: true, cancelable: true })) }", [kind, data])
    def clear(): e.click(); s.keyboard.press("ControlOrMeta+a"); s.keyboard.press("Backspace")
    clear(); paste("text/html", "<h1>Plan</h1><p>Some <i>slanted</i> <a href='https://x.example'>linked</a> <b>bold</b> text<img src=x onerror='window.hacked=1'></p><ol><li>First<ul><li>Inside</li></ul></li><li>Second</li></ol><table><tr><td>Cell</td></tr></table><script>window.hacked=1</script>"); btn(s, "Save").click(); toast(s, "Next steps saved"); s.wait_for_timeout(500)
    got = stored("next_steps"); ok("text pasted from Word or a page keeps its words, and only the looks a proposal can show", got.startswith("### Plan\nSome slanted linked **bold** text") and all(w in got for w in ("- First", "Inside", "- Second", "Cell")) and "http" not in got and "<" not in got and s.evaluate("window.hacked") is None, repr(got))
    clear(); paste("text/plain", "### Copied\nfrom a **history**\n- a\n- b"); s.wait_for_timeout(200); ok("pasted plain text with symbols is formatted too", e.locator("h3").inner_text() == "Copied" and e.locator("strong").inner_text() == "history" and e.locator("li").count() == 2)
    btn(s, "Discard").click(); dialog(s).get_by_role("button", name="Discard").click(); s.wait_for_timeout(300); ok("discarding puts the saved text back in the editor", e.locator("h3").inner_text() == "Plan")
    s.get_by_role("button", name=re.compile("^History")).click(); s.wait_for_timeout(400); s.screenshot(path=S + "f34-history.png"); old = s.get_by_role("dialog"); ok("the history shows formatted text", "###" not in old.inner_text() and old.locator("strong", has_text="this email").count() == 1)
    old.get_by_role("button", name="Restore").first.click(); toast(s, "Version 2 restored"); s.wait_for_timeout(500); ok("a restored version appears in the open editor", e.locator("h3").inner_text() == "Before we start" and stored("next_steps") == want)
    s.fill("#ask-next_steps", "Shorter"); btn(s, "Regenerate").click(); dialog(s).get_by_role("button", name="Rewrite").click(); toast(s, "Next steps rewritten"); s.wait_for_timeout(500); ok("so does a rewrite", "Before we start" not in e.inner_text() and btn(s, "Save").count() == 0)
    s.set_viewport_size({"width": 390, "height": 844}); s.wait_for_timeout(300); e.scroll_into_view_if_needed(); s.screenshot(path=S + "f35-editor-phone.png"); ok("the editor fits on a phone", s.evaluate("document.documentElement.scrollWidth <= innerWidth")); s.set_viewport_size({"width": 1440, "height": 900})

    # ---------- the text follows the form ----------
    i = new(company_name="Palmgrove Dental", client_name="Amara Nwosu"); generate(); before = text(s).count("Palmgrove")
    inputs(i, company_name="Kora Clinics"); ok("the message says where the name was updated", s.locator("[data-sonner-toast]").filter(has_text="the name updated in Introduction").count() == 1)
    s.goto(f"{B}/proposals/{i}"); ok("a new company name replaces the old one everywhere in the text", before >= 2 and "Palmgrove" not in text(s) and "about Kora Clinics" in text(s) and s.get_by_text("Changed since the text was written").count() == 0, text(s)[:300])
    ok("the old text is still in the history", sql(f"select count(*) from section_versions where proposal_id='{i}' and source='rename'") == "1" and sql(f"select content like '%Palmgrove%' from section_versions where proposal_id='{i}' and section='introduction' and version=1") == "t")
    inputs(i, project_scope="SMS reminders for four clinics, and a dashboard."); s.goto(f"{B}/proposals/{i}")
    marked = [s.locator(f"#section-{k} > button").inner_text() for k in ("introduction", "proposed_solution", "deliverables", "timeline", "pricing", "next_steps")]
    ok("a changed scope marks the sections about it, and no others", ["Scope changed" in x for x in marked] == [False, True, True, True, True, False], str(marked)); s.screenshot(path=S + "f01-scope-changed.png")
    s.locator("#section-deliverables > button").click(); s.wait_for_timeout(200); s.screenshot(path=S + "f02-still-fits.png"); btn(s, "It still fits").click(); s.wait_for_timeout(1500)
    ok("'It still fits' settles one section", "Scope changed" not in s.locator("#section-deliverables > button").inner_text() and "Scope changed" in s.locator("#section-pricing > button").inner_text())
    s.locator("#section-pricing > button").click(); s.fill("#ask-pricing", "Say that it costs ₦999,000 only"); btn(s, "Regenerate").click(); s.wait_for_timeout(1800)
    ok("a price typed into a rewrite request is flagged, for the approver too", s.get_by_text("came from a rewrite request").count() >= 1); s.screenshot(path=S + "f03-price-from-request.png")

    # ---------- what the form accepts ----------
    s.goto(B + "/proposals/new"); btn(s, "Fill with a made-up client").click(); s.fill("#proposed_timeline", "-3 weeks"); price = s.locator("#estimated_pricing"); up = s.locator("#estimated_pricing-upTo"); terms = s.locator("#estimated_pricing-terms")
    for wrong in ("-500", "abc", "1.2.3"): price.fill(wrong); ok(f"the price box does not take {wrong}, and says why", val("estimated_pricing") == "3,200,000" and s.get_by_text("Only numbers here").count() == 1)
    price.fill(""); price.press_sequentially("1600000"); typed = val("estimated_pricing"); price.press("Home"); price.press("ArrowRight"); price.press("2"); ok("commas are added while typing, also in the middle of the amount", typed == "1,600,000" and val("estimated_pricing") == "12,600,000" and price.evaluate("e => e.selectionStart") == 2, val("estimated_pricing"))
    price.fill("$5,000, half now"); terms.fill(""); price.fill("$5,000, half now"); ok("a whole price pasted into the box is sorted into the others", [val("estimated_pricing"), val("estimated_pricing-terms"), s.inner_text("#estimated_pricing-currency").strip()] == ["5,000", "half now", "$ USD"])
    s.locator("#estimated_pricing-currency").click(); s.get_by_role("option", name="Naira").click(); price.fill("2m"); up.fill("1,000,000"); btn(s, "Save and continue").click(); s.wait_for_timeout(400)
    ok("a negative timeline and a range that runs backwards are refused, each with its reason", "/new" in s.url and s.locator("[aria-invalid=true]").count() == 2, str([s.inner_text("#proposed_timeline-note"), s.inner_text("#estimated_pricing-note")])); up.scroll_into_view_if_needed(); s.screenshot(path=S + "f04-negative.png")
    s.fill("#estimated_pricing-upTo", ""); terms.fill("two payments of ₦8,000,000"); s.fill("#proposed_timeline", "6"); s.locator("#project_scope").focus(); s.wait_for_timeout(200)
    ok("payment terms that do not fit the price and a timeline without a unit are pointed out before saving", s.locator("#estimated_pricing-note .text-warning").count() == 1 and s.locator("#proposed_timeline-note .text-warning").count() == 1)
    s.locator("#date_of_call").click(); s.wait_for_timeout(300); tomorrow = sql("select to_char((now() at time zone 'Africa/Lagos')::date + 1, 'FMMM/FMDD/YYYY')")
    ahead = s.locator(f"[data-day='{tomorrow}']"); ok("a day that has not come yet cannot be picked", ahead.count() == 0 or ahead.first.is_disabled(), f"{tomorrow}: {ahead.count()}"); s.screenshot(path=S + "f05-dates.png"); s.keyboard.press("Escape")
    btn(s, "Discard").click(); s.wait_for_timeout(200); s.screenshot(path=S + "f06-discard.png"); btn(s, "Cancel").click(); expect(dialog(s)).to_have_count(0); kept = val("client_name") != ""; btn(s, "Discard").click(); dialog(s).get_by_role("button", name="Discard").click(); s.wait_for_timeout(300)
    ok("Discard asks first, and Cancel keeps everything", kept and val("client_name") == "")
    s.fill("#client_name", "Amara Nwosu"); s.fill("#company_name", "kora clinics ltd"); s.fill("#client_email", "other@kora.example"); s.locator("#project_scope").focus(); s.wait_for_timeout(300)
    note = s.get_by_text("There is already a proposal for this client"); expect(note).to_be_visible(); ok("an open proposal for the same client is pointed out with a link, and saving is not blocked", note.count() == 1 and s.locator(f"a[href='/proposals/{i}']").count() >= 1 and btn(s, "Save and continue").is_enabled()); s.screenshot(path=S + "f07-duplicate.png")
    s.goto(f"{B}/proposals/{i}"); submit(); a.goto(f"{B}/proposals/{i}"); approve(); inputs_email = sql(f"select client_email from proposals where id='{i}'")
    j = new(company_name="Kora Clinics", client_name="Amara Nwosu"); s.fill("#client_email", "someone.else@kora.example"); s.locator("#project_scope").focus(); s.wait_for_timeout(900)
    ok("a changed address shows the saved one next to it", inputs_email in s.inner_text("#client_email-note"), s.inner_text("#client_email-note")); s.screenshot(path=S + "f08-address.png")

    # ---------- the price in its boxes ----------
    i = new(company_name="Range Ltd"); s.fill("#estimated_pricing", "2000000"); s.fill("#estimated_pricing-upTo", "3000000"); s.fill("#estimated_pricing-terms", "half upfront"); btn(s, "Save changes").click(); toast(s, "Inputs saved"); generate()
    ok("a range is printed with both amounts and the terms", "₦2,000,000 to ₦3,000,000, half upfront" in s.locator("article.paper").inner_text())
    sql(f"update proposals set intake = intake || '{{\"estimated_pricing\": \"N2.4m, half upfront\"}}' where id = '{i}'"); sql(f"update section_versions set inputs = inputs || '{{\"estimated_pricing\": \"N2.4m, half upfront\"}}' where proposal_id = '{i}'")
    s.goto(f"{B}/proposals/{i}/inputs"); ok("a price from before the boxes is read into them", [val("estimated_pricing"), val("estimated_pricing-terms")] == ["2,400,000", "half upfront"])
    s.fill("#goals_and_objectives", "Fewer missed visits in every clinic."); btn(s, "Save changes").click(); toast(s, "Inputs saved"); s.goto(f"{B}/proposals/{i}")
    ok("saving it again writes the amount out, and does not call the price changed", "₦2,400,000, half upfront" in s.locator("article.paper").inner_text() and s.get_by_text(re.compile("Goals changed")).count() >= 1 and s.get_by_text(re.compile("[Pp]rice changed|and price")).count() == 0)
    sql(f"update proposals set intake = intake || '{{\"estimated_pricing\": \"To be agreed\"}}' where id = '{i}'"); s.reload(); btn(s, "Send for approval").click(); d = dialog(s); [b.check() for b in d.get_by_role("checkbox").all()]; d.get_by_role("button", name="Send for approval").click(); s.wait_for_timeout(1500)
    ok("a price without an amount cannot go for approval", s.get_by_text("Correct it in Inputs first").count() >= 1 and sql(f"select status from proposals where id = '{i}'") == "draft"); s.screenshot(path=S + "f07-no-amount.png")

    # ---------- errors in plain words ----------
    k = new(company_name="Broken Key Ltd"); state(claude="badkey"); btn(s, "Generate proposal").first.click(); expect(s.get_by_text("Writing is not available").first).to_be_visible(timeout=30000); s.wait_for_timeout(600); s.screenshot(path=S + "f09-bad-key.png")
    seen = s.inner_text("body"); ok("a rejected key is explained without technical words, and nobody is told to keep trying", not re.search(r"key|401|authentication|Anthropic|Claude|token", seen.split("Broken Key Ltd")[-1], re.I) and "trying again will not help" in seen, seen[-500:])
    ok("the check fails first, so no draft is started that would fail the same way", len([x for x in state()["asked"] if "introduction" in x["output_config"]["format"]["schema"]["properties"] and "Broken Key Ltd" in x["messages"][0]["content"]]) == 0)
    s.goto(f"{B}/proposals/{k}/activity"); mine = s.inner_text("#content"); m.goto(f"{B}/proposals/{k}/activity"); theirs = m.inner_text("#content"); m.screenshot(path=S + "f10-detail-admin.png"); s.screenshot(path=S + "f11-detail-sales.png")
    ok("Activity gives everyone the step and a reference, and only admins the technical reason", "Step: writing. Reference:" in mine and "x-api-key" not in mine and "x-api-key" in theirs)
    posted = state()["posted"]; ok("the team's channel is told, with the reason and the link", len([p for p in posted if p["company"] == "Broken Key Ltd" and "x-api-key" in p["detail"] and f"/proposals/{k}/activity" in p["link"]]) == 1, str(posted)[:300])
    s.goto(B + "/proposals/new"); s.get_by_role("button", name=re.compile("[Nn]otes")).first.click(); s.fill("#notes", "Call with Ada Obi, Adire House\norders are slow, call 0803 123 4567 or ada@adire.example"); btn(s, "Fill in the form").click(); expect(s.get_by_text("Reading notes is not available").first).to_be_visible(timeout=30000); s.wait_for_timeout(600); s.screenshot(path=S + "f12-fill-failed.png")
    ok("a failed fill keeps the notes and tells the team too", "orders are slow" in s.input_value("#notes") and any(p["step"] == "Fill from notes" for p in state()["posted"]))
    state(claude="ok"); btn(s, "Fill in the form").click(); expect(s.locator("#company_name")).to_have_value("Adire House", timeout=30000); asked = json.dumps(state()["asked"][-1], ensure_ascii=False)
    ok("the AI gets no phone number or address, and the form still does", "0803" not in asked and "ada@adire.example" not in asked and "[phone number 1]" in asked and val("client_email") == "ada@adire.example", asked[-400:])
    btn(s, "Discard").click(); dialog(s).get_by_role("button", name="Discard").click(); s.wait_for_timeout(300)

    # ---------- notifications ----------
    sql("delete from notifications")
    a.goto(B + "/dashboard"); n = new(company_name="Bell Ltd"); generate(); mails = len(state()["emails"]); submit(); look(a); toast(a, "Bell Ltd is waiting for your decision")
    a.wait_for_timeout(1500); ok("the approver's open page hears about it and updates by itself", "1 unread" in bell(a).get_attribute("aria-label") and a.locator("#content").get_by_text("Bell Ltd").count() >= 1); bell(a).click(); a.wait_for_timeout(300); a.screenshot(path=S + "f13-bell.png"); a.keyboard.press("Escape")
    told = [e for e in state()["emails"][mails:] if "Bell Ltd" in e["subject"]]; to = [x for e in told for x in ([e["to"]] if isinstance(e["to"], str) else e["to"])]; ok("whoever is asked gets one email at the address they sign in with, and nobody else does", to == ["approver@koya.test"] and all(f"/proposals/{n}" in e["text"] for e in told), str(to))
    look_at = a.context.new_page(); look_at.goto(f"http://localhost:54402/look/{told[0]['id']}"); body = look_at.locator("body").inner_text(); ok("the email shows the client, the price and a button to the proposal", "Waiting for you" in body and "Bell Ltd" in body and re.search(r"Price\s+₦[\d,]+", body) and look_at.get_by_role("link", name="Review the proposal").get_attribute("href") == f"{B}/proposals/{n}", body[:400])
    ok("its logo loads without signing in", look_at.context.browser.new_context().request.get(B + "/icon-192.png", max_redirects=0).status == 200); look_at.screenshot(path=S + "f13-email.png", full_page=True); look_at.close(); mails = len(state()["emails"])
    a.goto(f"{B}/proposals/{n}"); a.wait_for_timeout(1500); ok("opening the proposal reads it", bell(a).get_attribute("aria-label") == "Notifications")
    s.goto(f"{B}/proposals/{n}"); btn(a, "Request changes").click(); a.fill("#comment", "Please add VAT to the price."); btn(a, "Send back").click(); toast(a, "Sent back")
    look(s); toast(s, "Changes needed for Bell Ltd"); expect(btn(s, "Send for approval")).to_be_visible(); s.screenshot(path=S + "f14-changes.png"); ok("the salesperson hears the reason, and the open page unlocks by itself", s.locator("[data-sonner-toast]").filter(has_text="Please add VAT").count() == 1)
    s.wait_for_timeout(800); back = [e for e in state()["emails"][mails:] if "Changes needed" in e["subject"]]; ok("the email about it quotes the approver and says it once", len(back) == 1 and back[0]["text"].count("Please add VAT to the price.") == 1 and back[0]["html"].count("Please add VAT to the price.") == 1, str(back)[:300])
    a.goto(B + "/dashboard"); a.evaluate("Object.defineProperty(document, 'visibilityState', { get: () => 'hidden' }); document.hasFocus = () => false; window.shown = []"); s.goto(f"{B}/proposals/{n}"); submit(); a.wait_for_timeout(61000)
    ok("in a browser without push notifications, a page in the background still looks and shows it", a.evaluate("window.shown").__len__() == 1 and "Bell Ltd" in a.evaluate("window.shown")[0][0], str(a.evaluate("window.shown"))); a.reload()
    bell(a).click(); a.get_by_role("link", name="Notification settings").click(); a.wait_for_url(re.compile("/settings")); mail = a.get_by_role("switch", name="Email notifications"); expect(mail).to_be_checked(); mail.click(); a.wait_for_timeout(900)
    ok("the bell leads to My settings, where each person can switch their emails off", sql("select notify_by_email from profiles where email='approver@koya.test'") == "f" and not mail.is_checked()); mail.click(); a.wait_for_timeout(900); a.screenshot(path=S + "f24-settings.png")
    here = a.get_by_role("switch", name="Push notifications"); expect(here).to_be_checked(); here.click(); off = a.evaluate("localStorage.getItem('koya_browser_notices_off')"); a.evaluate("window.shown = []"); here.click(); a.wait_for_function("window.shown.length"); ok("the browser's switch is kept in the browser, and shows a first one when it goes on", off == "1" and a.evaluate("window.shown")[0][0] == "Push notifications are on")

    # ---------- the browser is asked from the bell, and only after a click that says so ----------
    ASKED = lambda answer: "window.shown = []; window.asked = 0; window.Notification = class { constructor(title) { window.shown.push(title) } close() {} static permission = sessionStorage.answer || 'default'; static requestPermission() { window.asked++; sessionStorage.answer = window.Notification.permission = '%s'; return Promise.resolve('%s') } }" % (answer, answer)
    offer = lambda p: p.get_by_text("Get push notifications?")
    def asked(answer):
        p = wait_until_loaded(s.context.new_page()); p.add_init_script(ASKED(answer)); p.goto(B + "/dashboard"); p.evaluate("localStorage.removeItem('koya_browser_notices_later')"); bell(p).click(); expect(offer(p)).to_be_visible(); return p
    q = asked("granted"); q.wait_for_timeout(300); q.screenshot(path=S + "f29-offer.png"); quiet = q.evaluate("window.asked"); btn(q, "Turn on").click(); expect(offer(q)).to_have_count(0); once = q.evaluate("[window.asked, window.shown]"); q.reload(); bell(q).click(); q.wait_for_timeout(300)
    ok("opening the bell offers notifications, and only 'Turn on' makes the browser ask", quiet == 0 and once == [1, ["Push notifications are on"]] and offer(q).count() == 0, str((quiet, once))); q.close()
    q = asked("denied"); btn(q, "Turn on").click(); toast(q, "Notifications are blocked"); ok("after 'Block' the app says where to undo it", offer(q).count() == 0 and q.evaluate("window.shown") == []); q.close()
    q = asked("granted"); btn(q, "Not now").click(); expect(offer(q)).to_have_count(0); q.reload(); bell(q).click(); q.wait_for_timeout(300); ok("'Not now' is remembered, and nothing was asked", offer(q).count() == 0 and q.evaluate("window.asked") == 0); q.close()

    # ---------- Settings from the account menu ----------
    s.get_by_role("button", name="Account menu").click(); s.wait_for_timeout(200); s.screenshot(path=S + "f25-menu.png"); s.get_by_role("menuitem", name="My settings").click(); s.wait_for_url(re.compile("/settings")); expect(s.get_by_text("Sent to sales@koya.test.")).to_be_visible(); s.wait_for_timeout(300); s.screenshot(path=S + "f26-settings-sales.png")
    ok("the account menu leads to My settings, and a browser that never asked shows its switch as off", not s.get_by_role("switch", name="Push notifications").is_checked() and s.get_by_role("switch", name="Email notifications").is_checked())

    a.goto(f"{B}/proposals/{n}"); approve(); look(s); toast(s, "Bell Ltd was approved"); s.goto(B + "/dashboard"); bell(s).click(); s.wait_for_timeout(200); btn(s, "Mark all as read").click(); s.wait_for_timeout(700); ok("everything can be marked as read", sql("select count(*) from notifications n join profiles p on p.id = n.user_id where p.email='sales@koya.test' and read_at is null") == "0" and bell(s).get_attribute("aria-label") == "Notifications"); s.keyboard.press("Escape")

    sql("update approval_flow set stages = '[{\"name\": \"Review\", \"from\": null, \"people\": null}]'")
    two = new(company_name="Two Approvers Ltd"); generate(); submit(); a.goto(f"{B}/proposals/{two}"); btn(a, "Request changes").click(); a.fill("#comment", "Half a comment that took me ten minutes"); m.goto(f"{B}/proposals/{two}"); approve(m); look(a); toast(a, "Half a comment that took me ten minutes")
    a.screenshot(path=S + "f21-second-approver.png"); ok("when someone else decides first, a comment that was being typed is given back", a.locator("[data-sonner-toast]").get_by_role("button", name="Copy it").count() == 1); a.goto(B + "/dashboard"); bell(a).click(); a.wait_for_timeout(200); ok("and nobody is still told that it waits for them", a.get_by_role("dialog").get_by_text("Two Approvers Ltd").count() == 0); a.keyboard.press("Escape")

    # ---------- switching and remembering pages ----------
    slow = {"ms": 0}
    def held(route):
        if route.request.headers.get("rsc") and not route.request.headers.get("next-router-prefetch"): time.sleep(slow["ms"] / 1000)
        route.continue_()
    s.goto(f"{B}/proposals/{n}"); s.route("**/*", held); slow["ms"] = 1200
    tab = lambda p, name: p.get_by_label("Proposal pages").get_by_role("link", name=name, exact=True); now = lambda name: tab(s, name).get_attribute("aria-current") == "page"; bones = lambda p=s: p.locator("[role=status][aria-label=Loading]").count()
    # Playwright's own thread holds the request, so the page is asked from inside it.
    s.evaluate("""() => { window.seen = {}; const link = [...document.querySelectorAll('nav[aria-label="Proposal pages"] a')].find((x) => x.textContent === 'Activity'), t = performance.now(); link.click()
      const look = () => { if (link.ariaCurrent === 'page') seen.marked ??= performance.now() - t; if (document.querySelector('[aria-label=Loading]')) seen.bones ??= performance.now() - t; if (location.pathname.endsWith('/activity')) seen.there ??= performance.now() - t; else requestAnimationFrame(look) }; look() }""")
    s.wait_for_url(re.compile("/activity$")); s.wait_for_timeout(300); seen = s.evaluate("window.seen"); ok("a tab is marked at once and a skeleton shows until the page is there", seen.get("marked", 9e9) < 100 and seen.get("bones", 9e9) < 400 and seen["there"] > 1000, str(seen))
    GO = """(name) => new Promise((done) => { const link = [...document.querySelectorAll('nav[aria-label="Proposal pages"] a')].find((x) => x.textContent === name), t = performance.now(), want = new URL(link.href).pathname; let bones = false; link.click()
      const look = () => { bones ||= Boolean(document.querySelector('[aria-label=Loading]')); if (location.pathname === want) done({ ms: performance.now() - t, bones }); else if (performance.now() - t > 5000) done({ ms: 5000, bones }); else requestAnimationFrame(look) }; look() })"""
    back = s.evaluate(GO, "Proposal"); s.wait_for_timeout(200); again = s.evaluate(GO, "Activity"); ok("a page that was just left comes back without asking the server and without a flash", back["ms"] < 400 and again["ms"] < 400 and not again["bones"], f"{back} {again}")
    slow["ms"] = 0; s.unroute("**/*"); s.goto(f"{B}/proposals/{n}/activity"); s.get_by_role("link", name="Proposals", exact=True).first.click(); s.wait_for_url(re.compile("/proposals$")); s.get_by_role("link", name="Bell Ltd").first.click(); s.wait_for_url(re.compile(n)); ok("moving between the list and a proposal works both ways")
    m.goto(B + "/activity"); m.get_by_role("link", name="Failures").click(); m.wait_for_url(re.compile("show=failures")); ok("a filter in Activity is marked", m.get_by_role("link", name="Failures").get_attribute("aria-current") == "true")
    # The tabs stay in reach at the end of a long proposal, on a computer and on a phone.
    def reach(p): p.evaluate("scrollTo(0, document.documentElement.scrollHeight)"); p.wait_for_timeout(300); bar, head = p.get_by_label("Proposal pages").bounding_box(), p.locator("header").first.bounding_box(); return head["y"] == 0 and abs(bar["y"] - head["height"]) < 2 and p.evaluate("scrollY") > 200
    s.goto(f"{B}/proposals/{n}"); wide = reach(s); s.screenshot(path=S + "f22-tabs.png"); s.set_viewport_size({"width": 390, "height": 844}); s.goto(f"{B}/proposals/{n}"); narrow = reach(s); s.screenshot(path=S + "f23-tabs-phone.png"); s.set_viewport_size({"width": 1440, "height": 900})
    s.goto(f"{B}/proposals/{j}"); s.wait_for_timeout(300); ok("the tabs stay at the top while a proposal scrolls", wide and narrow, f"{wide} {narrow}")
    # Someone else's change must not stay hidden behind a remembered page.
    s.goto(f"{B}/proposals/{n}"); tab(s, "Activity").click(); s.wait_for_url(re.compile("/activity$")); sql(f"update proposals set status='approved' where id='{n}'"); s.wait_for_timeout(300); send(n); expect(s.get_by_text("Sent to").first).to_be_visible(); s.reload(); source = s.content(); ok("the Email page holds no ids, keys or technical reasons", not re.search(r"resend_id|key_no|pdf_error|approval_id", source) and "to_email" in source); s.get_by_label("Proposal pages").get_by_role("link", name="Activity").click(); s.wait_for_url(re.compile("/activity$")); expect(s.get_by_text("Sent the proposal to").first).to_be_visible(); ok("a person's own change is never hidden behind a remembered page")

    # ---------- once a day ----------
    def daily(secret=None):
        try: return json.load(urllib.request.urlopen(urllib.request.Request(B + "/api/daily", headers={"authorization": f"Bearer {secret}"} if secret else {})))
        except urllib.error.HTTPError as e: return e.code
    ok("nobody can start the daily check without its secret", [daily(), daily("wrong"), daily("local-daily-check-secreT")] == [401, 401, 401])
    w = new(company_name="Waiting Ltd"); generate(); submit(); sql(f"update proposals set submitted_at = now() - interval '30 hours', stage_since = now() - interval '30 hours' where id='{w}'"); first = daily("local-daily-check-secret"); m.goto(B + "/dashboard"); shown = m.inner_text("#content"); m.goto(B + "/activity"); shown += m.inner_text("#content")
    ok("no page mentions the daily check", "aily check" not in shown); missed = [p for p in state()["posted"] if p["step"] == "Daily check"]; ok("whoever runs the app is told once that it had stopped", len(missed) == 1 and alerts("Daily check failed") == 1 and "has not run since" in missed[0]["message"], str(missed))
    ok("it finds what has waited for more than a day", first["waiting"] == 1, str(first))

    # ---------- the proposal itself ----------
    link = f"{B}/p/{sql(f'''select token from deliveries where proposal_id='{n}' ''')}"; q = br.new_context(viewport={"width": 1200, "height": 900}).new_page(); q.goto(link); q.wait_for_timeout(400); q.screenshot(path=S + "f16-client.png", full_page=True)
    colour = lambda: q.evaluate("() => { const v = [...document.querySelectorAll('article div')].find((d) => d.textContent === 'Estimated price').parentElement; const c = getComputedStyle(v); return [c.color, c.backgroundColor, c.borderTopWidth] }")
    screen = colour(); q.emulate_media(media="print"); paper = colour(); q.pdf(path=S + "f17-print.pdf", format="A4"); q.emulate_media(media="screen"); ok("the dark price panel turns into a box with dark text on paper, where browsers leave out backgrounds", screen[0] != paper[0] and paper[2] == "1px", f"{screen} {paper}")
    q.set_viewport_size({"width": 360, "height": 780}); q.wait_for_timeout(200); q.screenshot(path=S + "f18-client-phone.png", full_page=True); ok("the client page does not scroll sideways on a phone", q.evaluate("document.documentElement.scrollWidth <= innerWidth") and q.get_by_role("heading", name="Reminder workflow").count() == 1)
    s.goto(f"{B}/proposals/{n}"); s.wait_for_timeout(300); s.screenshot(path=S + "f19-in-app.png"); s.goto(f"{B}/proposals/{j}"); s.wait_for_timeout(300)
    s.set_viewport_size({"width": 390, "height": 844}); s.goto(B + "/dashboard"); bell(s).click(); s.wait_for_timeout(300); s.screenshot(path=S + "f20-bell-phone.png"); ok("the bell fits on a phone", s.evaluate("document.documentElement.scrollWidth <= innerWidth"))
    s.goto(B + "/settings"); s.wait_for_timeout(400); s.screenshot(path=S + "f30-settings-phone.png"); a.goto(B + "/settings"); a.evaluate("document.documentElement.classList.remove('dark')"); a.wait_for_timeout(300); a.screenshot(path=S + "f31-settings-light.png"); ok("so does the settings page", s.evaluate("document.documentElement.scrollWidth <= innerWidth"))
    print("console errors:", json.dumps(sorted(set(errors)), indent=1))
bad = [n for n, c in results if not c]; print(f"\n{len(results) - len(bad)} of {len(results)} passed"); sys.exit(f"FAILED: {bad}" if bad else 0)
