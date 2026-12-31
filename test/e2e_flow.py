"""Browser checks for the approval flow: the page where an admin sets the stages, who is asked, every stage with its own
page, and one client saved once. On the local stand-ins. Run after a fresh start."""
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
    results.append((name, bool(cond))); print(("PASS " if cond else "FAIL ") + name + (f"  [{note}]" if note and not cond else ""), flush=True)
with sync_playwright() as pw:
    br = pw.chromium.launch()
    # The flow the app starts with, which the other suites replace.
    sql("""update approval_flow set version = 1, stages = '[{"name": "Review", "from": null, "people": null}]'""")
    def person(email, pw_, **size):
        c = br.new_context(viewport=size or {"width": 1440, "height": 900}); p = wait_until_loaded(c.new_page()); p.set_default_timeout(15000)
        p.on("pageerror", lambda e: errors.append("UNCAUGHT " + str(e)[:300])); p.on("console", lambda m: errors.append(m.text[:300]) if m.type == "error" else None)
        p.goto(B + "/sign-in"); p.fill("#email", email); p.fill("#password", pw_); p.click("button[type=submit]"); p.wait_for_url(lambda u: "/sign-in" not in u); return p
    s = person("sales@koya.test", "sales-local"); people = {n: person(f"{k}@koya.test", f"{k}-local") for n, k in (("Ngozi Eze", "approver"), ("Femi Cole", "manager"), ("Kemi Ojo", "admin"))}; m = people["Kemi Ojo"]
    toast = lambda p, t: expect(p.locator("[data-sonner-toast]").filter(has_text=re.compile(t)).first).to_be_visible(timeout=30000)
    btn = lambda p, n: p.get_by_role("button", name=n, exact=True)
    dialog = lambda p: p.get_by_role("alertdialog")
    page = lambda p: p.inner_text("#content")
    bell = lambda p: p.get_by_role("button", name=re.compile("^Notifications")).get_attribute("aria-label")
    def new(price="", **over):
        s.goto(B + "/proposals/new"); btn(s, "Fill with a made-up client").click()
        if price: s.fill("#estimated_pricing-terms", ""); s.fill("#estimated_pricing", price)
        for k, v in over.items(): s.fill("#" + k, v)
        btn(s, "Save and continue").click(); s.wait_for_url(re.compile(r"/proposals/[0-9a-f-]{36}/inputs")); i = s.url.split("/")[-2]
        btn(s, "Generate proposal").first.click(); s.wait_for_url(re.compile(r"/proposals/[0-9a-f-]{36}$"), timeout=30000); expect(btn(s, "Send for approval")).to_be_visible(timeout=30000); return i
    def ask(): btn(s, "Send for approval").click(); expect(dialog(s)).to_be_visible(); return dialog(s)
    def cancel(p=None): btn(p or s, "Cancel").click(); expect(dialog(p or s)).to_have_count(0)
    def submit():
        d = ask()
        if d.get_by_role("checkbox").count(): d.get_by_role("checkbox").click()
        d.get_by_role("button", name="Send for approval").click(); toast(s, "Sent for approval"); expect(btn(s, "Withdraw")).to_be_visible()
    def withdraw(): btn(s, "Withdraw").click(); dialog(s).get_by_role("button", name="Withdraw").click(); expect(btn(s, "Send for approval")).to_be_visible(timeout=30000)
    asked = lambda i: sql(f"select p.full_name from approval_asks a join profiles p on p.id = a.user_id join proposals o on o.id = a.proposal_id and o.round = a.round and o.stage = a.stage where o.id = '{i}' order by a.asked_at").split("\n")
    status = lambda i: sql(f"select status from proposals where id='{i}'")
    def approve(p, says="Approved"):
        btn(p, "Approve").click()
        if dialog(p).get_by_role("checkbox").count(): dialog(p).get_by_role("checkbox").click()
        dialog(p).get_by_role("button", name="Approve").click(); toast(p, says)
    stage = lambda n: m.locator("form ol > li").nth(n - 1)

    # ---------- the page where an admin sets the stages ----------
    ok("only admins see the page in the sidebar", [p.get_by_role("link", name="Approval flow").count() for p in (s, *people.values())] == [0, 0, 0, 1])
    for p in (s, people["Ngozi Eze"], people["Femi Cole"]): p.goto(B + "/approval-flow"); p.wait_for_url("**/dashboard")
    ok("and nobody else can open it")
    m.get_by_role("link", name="Approval flow").click(); m.wait_for_url("**/approval-flow"); m.wait_for_timeout(300); m.screenshot(path=S + "a01-first-flow.png")
    ok("it starts with one stage for every proposal, decided by anyone who can approve", m.locator("form ol > li").count() == 1 and stage(1).get_by_label("Name").input_value() == "Review" and "Every proposal" in stage(1).inner_text() and "Femi Cole, Kemi Ojo and Ngozi Eze" in stage(1).inner_text() and btn(m, "Save changes").count() == 0)
    btn(m, "Add a stage").click(); m.wait_for_timeout(200); ok("a new stage starts at its name", stage(2).get_by_label("Name").evaluate("e => e === document.activeElement"))
    btn(m, "Save changes").click(); m.wait_for_timeout(200); ok("what is missing is said where it is missing", "Give this stage a name." in stage(2).inner_text() and "Enter the amount this stage starts from." in stage(2).inner_text())
    stage(2).get_by_label("Name").fill("review"); amount = stage(2).get_by_label("Lowest price"); amount.fill("abc"); ok("the amount takes only numbers, and says so", "Only numbers here" in stage(2).inner_text() and amount.input_value() == "" and "Stage 1 has this name too." in stage(2).inner_text())
    stage(2).get_by_label("Name").fill("Management"); amount.fill("5m"); ok("5m is written out", amount.input_value() == "5,000,000")
    stage(2).get_by_label("Who approves").click(); m.get_by_role("option", name="People you choose").click(); btn(m, "Save changes").click(); m.wait_for_timeout(200); ok("choosing people needs at least one", "Choose at least one person." in stage(2).inner_text()); m.screenshot(path=S + "a02-missing.png")
    # Choosing people is a search list, like the one for saved clients. It stays open, so more than one can be chosen.
    def choose(n, *who):
        stage(n).get_by_role("button", name=re.compile("^Choose who approves")).click(); find = m.get_by_placeholder("Search by name or email"); expect(find).to_be_focused()
        for w in who: find.fill(w); expect(m.get_by_text("1 person", exact=True)).to_be_visible(); m.keyboard.press("Enter")
        m.keyboard.press("Escape"); expect(find).to_have_count(0)
    chosen = lambda n: [x.split("\n")[0] for x in stage(n).get_by_role("list", name=re.compile("^Who approves")).get_by_role("listitem").all_inner_texts()]
    stage(2).get_by_role("button", name=re.compile("^Choose who approves")).click(); expect(m.get_by_text("3 people", exact=True)).to_be_visible(); m.get_by_role("option", name="Femi Cole").click(); m.get_by_role("option", name="Kemi Ojo").click(); m.wait_for_timeout(200); m.screenshot(path=S + "a02b-choose.png")
    ok("several people can be chosen at once, with a tick", chosen(2) == ["Femi Cole", "Kemi Ojo"] and m.get_by_role("option").filter(has=m.get_by_label("Chosen")).count() == 2, str(chosen(2))); m.get_by_placeholder("Search by name or email").fill("koya.test ngo"); expect(m.get_by_text("1 person", exact=True)).to_be_visible(); m.get_by_placeholder("Search by name or email").fill("tunde"); expect(m.get_by_text("Nobody who can approve matches.")).to_be_visible(); ok("someone who cannot approve is not found", m.get_by_role("option").count() == 0); m.keyboard.press("Escape")
    btn(m, "Take Femi Cole out of Management").click(); ok("one can be taken out again", chosen(2) == ["Kemi Ojo"])
    m.get_by_role("link", name="Team").click(); m.wait_for_url("**/team"); m.get_by_role("link", name="Approval flow").click(); m.wait_for_url("**/approval-flow"); ok("changes that are not saved survive a visit to another page", stage(2).get_by_label("Name").input_value() == "Management" and btn(m, "Save changes").count() == 1)
    tries = lambda v: (m.fill("#try-price", v), m.wait_for_timeout(100), m.locator("p[role=status]").inner_text())[2]
    ok("a price can be tried before saving", tries("4999999") == "₦4,999,999 goes through 1. Review." and tries("5000000") == "₦5,000,000 goes through 1. Review and 2. Management.", tries("5000000"))
    m.get_by_role("button", name="Move Management up").click(); m.wait_for_timeout(100); first = stage(1).inner_text(); ok("a stage that becomes the first covers every proposal", stage(1).get_by_label("Name").input_value() == "Management" and "Every proposal" in first and "Prices from" not in first)
    btn(m, "Discard").click(); dialog(m).get_by_role("button", name="Discard").click(); expect(dialog(m)).to_have_count(0); ok("Discard goes back to what was saved", m.locator("form ol > li").count() == 1 and stage(1).get_by_label("Name").input_value() == "Review")
    def add(name, price=None, who=()):
        btn(m, "Add a stage").click(); n = m.locator("form ol > li").count(); stage(n).get_by_label("Name").fill(name)
        if price: stage(n).get_by_label("Lowest price").fill(price)
        else: stage(n).get_by_label("Applies to").click(); m.get_by_role("option", name="Every proposal").click()
        if who:
            stage(n).get_by_label("Who approves").click(); m.get_by_role("option", name="People you choose").click()
            choose(n, *who)
    for n in ("Two", "Three", "Four"): add(n)
    btn(m, "Save changes").click(); expect(m.get_by_role("alert").filter(has_text="there are not enough people for these stages")).to_be_visible(); ok("a flow that no proposal could finish is refused, and what was typed stays", m.locator("form ol > li").count() == 4 and sql("select version from approval_flow") == "1")
    btn(m, "Discard").click(); dialog(m).get_by_role("button", name="Discard").click(); expect(dialog(m)).to_have_count(0)
    add("Management", "5,000,000", ["Kemi Ojo"]); m.screenshot(path=S + "a03-two-stages.png"); btn(m, "Save changes").click(); toast(m, "Approval flow saved"); m.wait_for_timeout(600); m.reload(); m.wait_for_timeout(300)
    ok("it is saved and opens again the same", stage(2).get_by_label("Name").input_value() == "Management" and stage(2).get_by_label("Lowest price").input_value() == "5,000,000" and chosen(2) == ["Kemi Ojo"] and btn(m, "Save changes").count() == 0)
    m.goto(B + "/activity"); ok("Activity says in words what it is now", "Changed the approval flow to 1. Review (every proposal, anyone who can approve); 2. Management (from ₦5,000,000, Kemi Ojo)" in page(m))

    # ---------- a small proposal: one stage, one person ----------
    small = new("3200000", company_name="Small Ltd"); text = ask().inner_text(); ok("below the amount there is one stage", "Femi Cole, Kemi Ojo or Ngozi Eze will be asked to approve it." in text, text); cancel()
    mails = len(state()["emails"]); submit(); who = asked(small); s.wait_for_timeout(1500); told = [e["to"] if isinstance(e["to"], str) else e["to"][0] for e in state()["emails"][mails:]]
    ok("one person is asked, and only they get an email", len(who) == 1 and told == [sql(f"select email from profiles where full_name='{who[0]}'")], str((who, told)))
    ok("the salesperson sees who has it", f"Waiting for {who[0]}." in page(s)); s.goto(B + "/proposals"); ok("the list says so too", f"With {who[0]}, sent" in page(s))
    for p in people.values(): p.goto(B + "/dashboard"); p.wait_for_timeout(300)
    ok("it is in the to-do list and under the bell of that person only", {n: ("Small Ltd" in p.locator("section").filter(has=p.get_by_role("heading", name="Your work")).inner_text(), "unread" in bell(p)) for n, p in people.items()} == {n: (n == who[0], n == who[0]) for n in people}, str({n: bell(p) for n, p in people.items()}))
    helper = next(p for n, p in people.items() if n != who[0]); helper.goto(f"{B}/proposals/{small}"); ok("someone else in the stage can step in, and is told who was asked", f"The app asked {who[0]} to decide this. You can decide it too." in page(helper) and btn(helper, "Approve").count() == 1); helper.screenshot(path=S + "a04-step-in.png")
    approve(helper, "The salesperson can send it now"); ok("with one stage, one approval is enough", status(small) == "approved")

    # ---------- a large one: two stages ----------
    big = new("6000000", company_name="Big Ltd"); d = ask(); text = d.inner_text(); ok("from the amount on there are two stages, with who decides each", "It goes through 2 stages" in text and re.search(r"1\. Review\s+Femi Cole or Ngozi Eze\s+2\. Management from ₦5,000,000\s+Kemi Ojo", text), text); s.wait_for_timeout(300); s.screenshot(path=S + "a05-send-box.png"); cancel(); submit()
    one = asked(big)[0]; a = people[one]; ok("whoever is needed for the second stage is not asked for the first", one in ("Femi Cole", "Ngozi Eze"), one); s.screenshot(path=S + "a06-stage-1.png"); ok("the salesperson sees the stages", f"1. Review\nWaiting for {one}" in page(s) and "2. Management\nNot started" in page(s))
    m.goto(f"{B}/proposals/{big}"); ok("and that person cannot decide it early, and reads why", btn(m, "Approve").count() == 0 and "You are needed for a later stage, so someone else decides this one." in page(m))
    a.goto(f"{B}/proposals/{big}"); ok("the first approver sees that it is their turn, and what comes next", "1. Review\nWaiting for you" in page(a) and "Whoever decides the last stage confirms it." in page(a)); mails = len(state()["emails"]); btn(a, "Approve").click(); text = dialog(a).inner_text(); a.wait_for_timeout(300); a.screenshot(path=S + "a07-first-approval.png")
    ok("the first approval says that someone else decides next, and does not ask to confirm the address", "Next comes 2. Management, which someone else decides." in text and dialog(a).get_by_role("checkbox").count() == 0); cancel(a); approve(a, "It goes to 2. Management now")
    ok("after one of two approvals nothing is approved, and there is no PDF or link", [status(big), sql(f"select count(*) from deliveries where proposal_id='{big}'")] == ["in_review", "0"] and asked(big) == ["Kemi Ojo"]); a.wait_for_timeout(1500)
    ok("the next person gets an email that names the stage", [(e["to"], "You decide stage 2 of 2, Management." in e["text"]) for e in state()["emails"][mails:]] in ([("admin@koya.test", True)], [(["admin@koya.test"], True)]), str(state()["emails"][mails:])[:300])
    a.reload(); a.wait_for_timeout(300); ok("the first approver sees their approval, and no buttons", "You approved 1. Review." in page(a) and f"Approved by {one}" in page(a) and btn(a, "Approve").count() == 0); a.screenshot(path=S + "a08-after-first.png")
    s.goto(f"{B}/proposals/{big}/email"); ok("the salesperson cannot send it yet", "Waiting for approval" in page(s) and btn(s, "Send to client").count() == 0 or btn(s, "Send to client").first.is_disabled()); s.goto(B + "/dashboard"); s.get_by_role("tab", name="With an approver").click(); ok("their dashboard says who has it, and at which stage", "With Kemi Ojo, stage 2 of 2, Management" in page(s)); s.screenshot(path=S + "a09-dashboard.png")
    m.goto(B + "/dashboard"); ok("the admin finds it in their to-do list", "From Tunde Bakare, stage 2 of 2, Management" in page(m)); old = m.context.new_page(); wait_until_loaded(old).goto(f"{B}/proposals/{big}"); m.goto(f"{B}/proposals/{big}"); m.wait_for_timeout(300); m.screenshot(path=S + "a10-stage-2.png")

    # ---------- changes, a new round and old pages ----------
    btn(m, "Request changes").click(); m.fill("#comment", "The price is too low for three clinics."); btn(m, "Send back").click(); toast(m, "Sent back"); ok("changes at the last stage send it back to the salesperson", status(big) == "draft")
    s.goto(f"{B}/proposals/{big}/inputs"); s.fill("#estimated_pricing", "7000000"); btn(s, "Save changes").click(); toast(s, "Inputs saved"); s.goto(f"{B}/proposals/{big}"); expect(btn(s, "Send for approval")).to_be_visible(); submit()
    ok("it starts again at the first stage, with the person who knows it", asked(big) == [one] and sql(f"select round || '/' || stage from proposals where id='{big}'") == "2/1", str(asked(big)))
    a.goto(f"{B}/proposals/{big}"); ok("the approver sees the old price and what was asked for", "It was ₦6,000,000." in page(a) and "The price is too low for three clinics." in page(a)); a.wait_for_timeout(200); a.screenshot(path=S + "a11-second-round.png"); approve(a, "It goes to 2. Management now")
    btn(old, "Approve").click(); dialog(old).get_by_role("checkbox").click(); dialog(old).get_by_role("button", name="Approve").click(); expect(dialog(old).get_by_text("This proposal changed since you opened it.")).to_be_visible(timeout=30000); ok("an approval from a page of the round before is refused", status(big) == "in_review"); old.close()
    m.goto(f"{B}/proposals/{big}"); btn(m, "Approve").click(); d = dialog(m); text = d.inner_text(); d.get_by_role("checkbox").click(); m.wait_for_timeout(200); m.screenshot(path=S + "a12-last-approval.png"); d.get_by_role("button", name="Approve").dblclick(); toast(m, "The salesperson can send it now")
    ok("the last approver confirms the new client, and a double click counts once", "delivered@resend.dev" in text and [status(big), sql(f"select count(*) from deliveries where proposal_id='{big}'"), sql(f"select count(*) from approvals where proposal_id='{big}' and round=2")] == ["approved", "1", "2"])
    s.goto(f"{B}/proposals/{big}/email"); ok("the Email page names everyone who approved it, and the PDF is ready", f"Approved by {one} and Kemi Ojo" in page(s) and "PDF ready" in page(s), page(s)[:400]); s.screenshot(path=S + "a13-approved-by-two.png"); btn(s, "Send to client").first.click(); dialog(s).get_by_role("button", name="Send to client").click(); expect(s.get_by_text("Sent to delivered@resend.dev").first).to_be_visible(timeout=30000); ok("and it can be sent", status(big) == "sent")
    s.goto(f"{B}/proposals/{big}"); s.wait_for_timeout(300); wide = s.evaluate("document.querySelector('.paper').getBoundingClientRect().width"); s.screenshot(path=S + "a13h-sent.png"); ok("the version the client gets is shown at its full width, however short the line above it is", 760 <= wide <= 768, str(wide))

    # ---------- the flow changes, or people do ----------
    late = new("6500000", company_name="Late Ltd"); d = ask(); m.goto(B + "/approval-flow"); add("Director", "20,000,000", ["Ngozi Eze"]); btn(m, "Save changes").click(); toast(m, "Approval flow saved")
    d.get_by_role("button", name="Send for approval").click(); expect(d.get_by_text("The approval stages changed while this page was open.")).to_be_visible(timeout=30000); s.wait_for_timeout(1000); s.screenshot(path=S + "a13b-changed.png")
    ok("sending with an old view of the stages is refused, and the box stays open with the reason", status(late) == "draft" and "The approval stages changed while this page was open." in d.inner_text()); d.get_by_role("button", name="Send for approval").click(); toast(s, "Sent for approval"); ok("a second click then sends it", status(late) == "in_review")
    dollars = new(company_name="Dollar Ltd"); s.goto(f"{B}/proposals/{dollars}/inputs"); s.locator("#estimated_pricing-currency").click(); s.get_by_role("option", name="US dollar").click(); s.fill("#estimated_pricing", "2000"); btn(s, "Save changes").click(); toast(s, "Inputs saved"); s.goto(f"{B}/proposals/{dollars}"); text = ask().inner_text(); ok("a price in another currency goes through every stage", "It goes through 3 stages" in text and "3. Director" in text, text); ok("and the box says why, not a naira amount that has nothing to do with it", "2. Management for every US dollar price" in text and "₦" not in text, text); s.wait_for_timeout(300); s.screenshot(path=S + "a13c-dollars.png"); cancel()

    # ---------- amounts in other currencies ----------
    m.goto(B + "/approval-flow"); more = lambda n: stage(n).get_by_role("button", name=re.compile("^Add an amount in another currency")); usd = lambda n: stage(n).get_by_label(re.compile("in US dollar$"))
    ok("each stage says that other currencies go through it", "Prices in any other currency always go through this stage." in stage(2).inner_text() and more(1).count() == 0)
    def dollars_from(n, amount): more(n).click(); m.get_by_role("menuitem", name="US dollar").click(); expect(usd(n)).to_be_focused(); m.keyboard.type(amount)
    dollars_from(2, "3000"); ok("an amount in dollars can be added, and the cursor is in its box", usd(2).input_value() == "3,000")
    m.screenshot(path=S + "a13d-dollar-amount.png"); more(3).click(); m.wait_for_timeout(200); m.screenshot(path=S + "a13e-currencies.png"); m.get_by_role("menuitem", name="Ghana cedi").click(); btn(m, "Save changes").click(); m.wait_for_timeout(200)
    ok("an amount that is still empty is pointed out, and gets the cursor", "Enter the amount this stage starts from." in stage(3).inner_text() and stage(3).get_by_label(re.compile("in Ghana cedi$")).evaluate("e => e === document.activeElement"))
    stage(3).get_by_role("button", name=re.compile("^Remove the Ghana cedi amount")).click(); ok("it can be taken out again", stage(3).get_by_label(re.compile("in Ghana cedi$")).count() == 0); dollars_from(3, "9000")
    def tries_in(currency, v): m.locator("#try-currency").click(); m.get_by_role("option", name=currency).click(); return tries(v)
    said = [tries_in("US dollar", "2999"), tries_in("US dollar", "3000"), tries_in("Pound", "10")]
    ok("a price in another currency can be tried", said == ["$2,999 goes through 1. Review.", "$3,000 goes through 1. Review and 2. Management.", "£10 goes through 1. Review, 2. Management and 3. Director. Management and Director have no pound amount, so every price in that currency goes through them."], str(said)); m.screenshot(path=S + "a13f-tried.png", full_page=True)
    btn(m, "Save changes").click(); toast(m, "Approval flow saved"); m.wait_for_timeout(600); m.reload(); m.wait_for_timeout(300); ok("they are saved and open again the same", [usd(2).input_value(), usd(3).input_value()] == ["3,000", "9,000"] and btn(m, "Save changes").count() == 0)
    m.set_viewport_size({"width": 390, "height": 844}); m.wait_for_timeout(300); m.screenshot(path=S + "a13g-phone.png", full_page=True); ok("the page fits a phone", m.evaluate("document.documentElement.scrollWidth <= innerWidth")); m.set_viewport_size({"width": 1440, "height": 900})
    m.goto(B + "/activity"); ok("Activity names every amount", "2. Management (from ₦5,000,000 or $3,000, Kemi Ojo)" in page(m))
    s.goto(f"{B}/proposals/{dollars}"); text = ask().inner_text(); ok("a proposal below the dollar amount now needs one approval", "will be asked to approve it." in text and "Management" not in text, text); cancel()
    s.goto(f"{B}/proposals/{dollars}/inputs"); s.fill("#estimated_pricing", "3000"); btn(s, "Save changes").click(); toast(s, "Inputs saved"); s.goto(f"{B}/proposals/{dollars}"); text = ask().inner_text(); ok("from the dollar amount on it needs two, and the box says from which amount", "It goes through 2 stages" in text and "2. Management from $3,000" in text, text); cancel()
    m.goto(B + "/approval-flow")
    for n in (2, 3): stage(n).get_by_role("button", name=re.compile("^Remove the US dollar amount")).click()
    btn(m, "Save changes").click(); toast(m, "Approval flow saved"); ok("without them the flow is as it was before", sql("select stages::text like '%also%' from approval_flow") == "f")
    monthly = new("300000", company_name="Monthly Ltd", **{"estimated_pricing-terms": "a month"}); text = ask().inner_text(); ok("a monthly price is pointed out", "This price may be for one part, such as a month or a branch. The stages go by the amount as it is written." in text, text); cancel()
    had = sql("select string_agg(id::text || '=' || role, ',') from profiles where role in ('approver', 'sales_manager')"); s.goto(f"{B}/proposals/{late}")
    sql("update profiles set role = 'salesperson' where role in ('approver', 'sales_manager')"); s.reload(); s.wait_for_timeout(300); text = page(s); s.screenshot(path=S + "a14-nobody-left.png"); ok("when nobody is left for a stage, the page says so and what to do", "Nobody can decide on this at the moment" in text and "Ask whoever runs the app to choose someone else. Then withdraw it and send it again." in text and btn(s, "Withdraw").count() == 1, text[:300])
    for pair in had.split(","): sql("update profiles set role = '%s' where id = '%s'" % tuple(pair.split("=")[::-1]))
    daily = lambda: json.load(urllib.request.urlopen(urllib.request.Request(B + "/api/daily", headers={"authorization": "Bearer local-daily-check-secret"})))
    if sql("select extract(isodow from now() at time zone 'Africa/Lagos') < 6") == "t":
        before = asked(late); sql(f"update proposals set stage_since = now() - interval '30 hours' where id = '{late}'"); mails = len(state()["emails"]); answer = daily(); after = asked(late); s.reload(); s.wait_for_timeout(300)
        ok("after a day without an answer the next person is asked too, and both hear about it", len(before) == 1 and len(after) == 2 and answer["emails"] == 2 and sorted("still waiting" in e["subject"] for e in state()["emails"][mails:]) == [False, True] and f"Waiting for {after[0]} or {after[1]}" in page(s), str((before, after, answer)))

    # ---------- one client, once ----------
    again = new("1000000", company_name="BIG  LTD."); submit(); p = people[asked(again)[0]]; p.goto(f"{B}/proposals/{again}"); ok("the same client written in another way is not a new client", "belongs to a saved client" in page(p)); approve(p); m.goto(B + "/clients"); ok("and is not saved a second time", sql("select count(*) from clients where email = 'delivered@resend.dev' and company_name ilike 'big%'") == "1")
    btn(m, "Add client").click(); m.fill("#add-company_name", "Big Limited"); m.fill("#add-client_name", "Amara"); m.fill("#add-client_email", "Delivered@resend.dev"); dialog_ = m.get_by_role("dialog"); dialog_.get_by_role("button", name="Add client").click(); expect(dialog_.get_by_text("delivered@resend.dev is already saved for Big Ltd.")).to_be_visible(); ok("adding it by hand is refused, with the name it is saved under"); m.keyboard.press("Escape")

    # ---------- two admins, and people who left ----------
    second = person("admin@koya.test", "admin-local"); second.goto(B + "/approval-flow"); m.goto(B + "/approval-flow"); flow = lambda: sql("select string_agg(e ->> 'name', ', ') from approval_flow, jsonb_array_elements(stages) e")
    add("Mine"); second.locator("form ol > li").nth(2).get_by_label("Name").fill("Legal"); btn(second, "Save changes").click(); toast(second, "Approval flow saved"); btn(m, "Save changes").click(); expect(m.get_by_text("Someone else changed the approval flow, so these changes cannot be saved.")).to_be_visible(timeout=30000); m.wait_for_timeout(500); m.screenshot(path=S + "a16-overtaken.png")
    ok("the second of two admins cannot undo what the first one saved", btn(m, "Save changes").is_disabled() and flow() == "Review, Management, Legal", flow()); m.reload(); m.wait_for_timeout(300)
    add("Mine too"); m.get_by_role("link", name="Team").click(); m.wait_for_url("**/team"); second.locator("form ol > li").nth(2).get_by_label("Name").fill("Board"); btn(second, "Save changes").click(); toast(second, "Approval flow saved"); m.get_by_role("link", name="Approval flow").click(); m.wait_for_url("**/approval-flow"); expect(m.get_by_text("so these changes cannot be saved")).to_be_visible(timeout=30000)
    ok("also when they come back to the page later", btn(m, "Save changes").is_disabled() and flow() == "Review, Management, Board", flow()); btn(m, "Discard").click(); dialog(m).get_by_role("button", name="Discard").click(); expect(dialog(m)).to_have_count(0)
    ok("after that they see the stages as they are now", stage(3).get_by_label("Name").input_value() == "Board" and m.locator("form ol > li").count() == 3 and btn(m, "Save changes").count() == 0); second.close()
    choose(3, "Femi Cole")
    btn(m, "Save changes").click(); toast(m, "Approval flow saved"); expect(btn(m, "Save changes")).to_have_count(0); first_of = chosen(3)[0]; btn(m, f"Take {first_of} out of Board").click(); expect(btn(m, "Save changes")).to_have_count(1); choose(3, first_of); m.wait_for_timeout(100); ok("the same people chosen in another order are not a change", btn(m, "Save changes").count() == 0)
    for way in ("up", "up", "down", "down"): m.get_by_role("button", name=f"Move Board {way}").click()
    m.wait_for_timeout(100); ok("a stage that was moved up and down again keeps its amount", stage(3).get_by_label("Lowest price").input_value() == "20,000,000" and btn(m, "Save changes").count() == 0)
    # moving a stage by its handle: with the mouse, a finger and the keyboard
    order = lambda p=m: [x.input_value() for x in p.locator("form ol > li").get_by_label("Name").all()]
    handle = lambda name, p=m: p.get_by_role("button", name=f"Move {name}", exact=True)
    def middle(name, p=m): handle(name, p).scroll_into_view_if_needed(); b = handle(name, p).bounding_box(); return b["x"] + b["width"] / 2, b["y"] + b["height"] / 2
    m.evaluate("scrollTo(0, 0)"); x, y = middle("Management"); m.mouse.move(x, y); m.mouse.down(); m.mouse.move(x + 60, y + 30, steps=4); m.mouse.move(x + 60, y + 290, steps=12); m.wait_for_timeout(300); m.screenshot(path=S + "a18-dragging.png"); card = m.locator("form ol > li").filter(has=handle("Management")).bounding_box(); numbers = [m.locator("form ol > li").filter(has=handle(n)).locator("span.tabular-nums").inner_text() for n in ("Review", "Board", "Management")]; m.mouse.up(); m.wait_for_timeout(400)
    ok("a stage can be dragged down by its handle", order() == ["Review", "Board", "Management"] and btn(m, "Save changes").count() == 1, str(order())); ok("while it moves it stays in its column, and the numbers follow", numbers == ["1", "2", "3"] and abs(card["x"] - m.locator("form ol > li").first.bounding_box()["x"]) < 1, str(numbers))
    x, y = middle("Board"); m.mouse.move(x, y); m.mouse.down(); m.mouse.move(x, y + 400, steps=8); m.keyboard.press("Escape"); m.mouse.up(); m.wait_for_timeout(300); m.mouse.move(x, y); m.mouse.down(); m.mouse.up(); ok("escape puts it back, and a click moves nothing", order() == ["Review", "Board", "Management"], str(order()))
    said = lambda: m.locator("[id^=DndLiveRegion]").inner_text(); handle("Management").focus(); m.keyboard.press("Space"); m.wait_for_timeout(300); up = said(); m.keyboard.press("ArrowUp"); m.wait_for_timeout(400); over = said(); m.keyboard.press("Space"); m.wait_for_timeout(400)
    ok("the handle works with the keyboard, and a screen reader hears what happens", order() == ["Review", "Management", "Board"] and up == "Picked up Management, stage 3 of 3." and over == "Management would be stage 2 of 3." and said() == "Management is now stage 2 of 3." and btn(m, "Save changes").count() == 0, str((order(), up, over, said())))
    x, y = middle("Review"); m.mouse.move(x, y); m.mouse.down(); m.mouse.move(x, y + 330, steps=12); m.wait_for_timeout(300); m.mouse.up(); m.wait_for_timeout(400); ok("whatever is dragged to the top covers every proposal", order()[0] == "Management" and "Every proposal" in stage(1).inner_text() and "Prices from" not in stage(1).inner_text(), str(order()))
    m.reload(); m.wait_for_timeout(300); btn(m, "Discard").click() if btn(m, "Discard").count() else None
    if dialog(m).count(): dialog(m).get_by_role("button", name="Discard").click(); expect(dialog(m)).to_have_count(0)
    phone = br.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True, storage_state=m.context.storage_state()); f = wait_until_loaded(phone.new_page()); f.goto(B + "/approval-flow"); f.wait_for_timeout(500); x, y = middle("Management", f); cdp = phone.new_cdp_session(f)
    touch = lambda kind, yy: cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [] if kind == "touchEnd" else [{"x": x, "y": yy}]}); touch("touchStart", y)
    for n in range(1, 16): touch("touchMove", y - n * 22); f.wait_for_timeout(20)
    f.wait_for_timeout(300); f.screenshot(path=S + "a19-dragging-phone.png"); touch("touchEnd", 0); f.wait_for_timeout(400); ok("and with a finger on a phone", order(f)[0] == "Management", str(order(f))); phone.close()
    sql("update approval_flow set version = version + 1, stages = jsonb_build_array(stages -> 0, jsonb_set(stages -> 1, '{people}', (select jsonb_agg(id) from profiles where full_name = 'Ngozi Eze')))")
    stuck = new("6100000", company_name="Stuck Ltd"); submit(); one = asked(stuck)[0]; a = people[one]; a.goto(f"{B}/proposals/{stuck}"); role = lambda r: sql(f"update profiles set role = {r} where full_name = 'Ngozi Eze'"); role("null"); mails = len(state()["emails"]); approve(a, "nobody can decide 2. Management at the moment"); a.wait_for_timeout(1500)
    told = sorted(e["to"] if isinstance(e["to"], str) else e["to"][0] for e in state()["emails"][mails:]); ok("if the next stage has nobody, the salesperson and the admin hear it at once", told == ["admin@koya.test", "sales@koya.test"], str(told)); s.goto(B + "/proposals"); ok("and the list does not say that someone has it", "Nobody can decide it now" in s.locator("table tr").filter(has_text="Stuck Ltd").inner_text(), s.locator("table tr").filter(has_text="Stuck Ltd").inner_text())
    m.goto(B + "/approval-flow"); m.wait_for_timeout(300); m.screenshot(path=S + "a17-flow-nobody.png"); ok("the Approval flow page shows which stage has nobody", "Some proposals cannot be approved at the moment." in page(m) and "Nobody who was chosen can still approve. Choose someone else." in stage(2).inner_text() and btn(m, "Save changes").count() == 0); role("'approver'")

    # ---------- on a phone ----------
    m.set_viewport_size({"width": 390, "height": 844}); m.goto(B + "/approval-flow"); m.wait_for_timeout(400); m.screenshot(path=S + "a15-phone.png", full_page=True); ok("the page fits on a phone", m.evaluate("document.documentElement.scrollWidth <= innerWidth"))
    unexpected = [e for e in errors if "Failed to load resource" not in e]; print("console errors:", unexpected); ok("no errors in the browser", not unexpected, str(unexpected))
passed = sum(r for _, r in results); print(f"\n{passed} of {len(results)} passed")
if passed < len(results): print("FAILED:", [n for n, r in results if not r]); sys.exit(1)
