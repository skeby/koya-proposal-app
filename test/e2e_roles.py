"""Clients, the team page and what each role can do, through the browser. Run on a fresh start."""
import json, re, subprocess, sys, urllib.request
from playwright.sync_api import sync_playwright, expect
from ready import wait_until_loaded
B = "http://localhost:3000"; S = "/tmp/shots/"
sql = lambda q: subprocess.run(["psql", "-h", "localhost", "-p", "54329", "-U", "postgres", "-d", "koya", "-Atc", q], capture_output=True, text=True, check=True).stdout.strip()
results, errors = [], []
def ok(name, cond=True, note=""):
    results.append((name, bool(cond))); print(("PASS " if cond else "FAIL ") + name + (f"  [{note}]" if note else ""), flush=True)
with sync_playwright() as pw:
    br = pw.chromium.launch()
    def person(name):
        p = wait_until_loaded(br.new_context(viewport={"width": 1440, "height": 900}).new_page()); p.set_default_timeout(15000)
        p.on("pageerror", lambda e: errors.append(f"{name}: {str(e)[:300]}")); p.on("dialog", lambda d: d.accept())
        p.goto(B + "/sign-in"); p.fill("#email", f"{name}@koya.test"); p.fill("#password", f"{name}-local"); p.click("button[type=submit]"); p.wait_for_url(lambda u: "/sign-in" not in u); return p
    sales, approver, manager, admin = (person(n) for n in ("sales", "approver", "manager", "admin")); everyone = {"sales": sales, "approver": approver, "manager": manager, "admin": admin}
    toast = lambda p, t: expect(p.locator("[data-sonner-toast]").filter(has_text=re.compile(t)).first).to_be_visible(timeout=30000)
    btn = lambda p, n: p.get_by_role("button", name=n, exact=True)
    dialog = lambda p: p.get_by_role("alertdialog")
    def new(p, **over):
        p.goto(B + "/proposals/new"); btn(p, "Fill with a made-up client").click()
        for k, v in over.items(): p.fill("#" + k, v)
        btn(p, "Save and continue").click(); p.wait_for_url(re.compile(r"/proposals/[0-9a-f-]{36}/inputs")); return p.url.split("/")[-2]
    def submit(p):
        btn(p, "Generate proposal").first.click(); p.wait_for_url(re.compile(r"/proposals/[0-9a-f-]{36}$"), timeout=30000); expect(btn(p, "Send for approval")).to_be_visible(timeout=30000)
        btn(p, "Send for approval").click(); dialog(p).get_by_role("button", name="Send for approval").click(); toast(p, "Sent for approval")
    def fits(p): return p.evaluate("document.documentElement.scrollWidth - innerWidth") <= 0

    # pages and buttons, by role
    seen = {}
    for name, p in everyone.items():
        p.goto(B + "/clients"); p.wait_for_timeout(300)
        seen[name] = (p.locator("[data-slot=sidebar] nav a, [data-slot=sidebar-content] a").all_inner_texts(), btn(p, "Add client").count() == 1)
    ok("the menu has the same four pages for everyone, and Team and Approval flow only for an admin", [v[0] for v in seen.values()] == [["Dashboard", "Proposals", "Clients", "Activity"]] * 3 + [["Dashboard", "Proposals", "Clients", "Team", "Approval flow", "Activity"]], str([v[0] for v in seen.values()]))
    ok("only a manager and an admin can add clients", [v[1] for v in seen.values()] == [False, False, True, True]); sales.screenshot(path=S + "70-clients-empty.png")
    for name, p in everyone.items(): p.goto(B + "/proposals"); p.wait_for_timeout(200)
    ok("everyone except the approver can start a proposal", [p.get_by_role("link", name="New proposal").count() > 0 for p in everyone.values()] == [True, False, True, True])
    approver.goto(B + "/proposals/new"); approver.wait_for_url("**/dashboard"); ok("and the approver is sent away from the form")
    for p in everyone.values(): p.goto(B + "/activity"); p.wait_for_timeout(200)
    drill = lambda p: p.get_by_role("button", name=re.compile("^Failure drill"))
    ok("only an admin can run a failure drill", [drill(p).count() for p in everyone.values()] == [0, 0, 0, 1])
    drill(admin).click(); admin.locator("#ai").click(); expect(admin.locator("#ai")).to_be_checked(); admin.keyboard.press("Escape"); admin.wait_for_timeout(300); ok("the button says when a drill is on", admin.get_by_role("button", name="Failure drill: 1 on").count() == 1); admin.screenshot(path=S + "71-drill-on.png")
    drill(admin).click(); admin.locator("#ai").click(); expect(admin.locator("#ai")).not_to_be_checked(); admin.keyboard.press("Escape")

    # accounts are shared, so signing out must end one session and not everyone's
    twin = person("sales"); btn(twin, "Account menu").click(); twin.get_by_role("menuitem", name="Sign out").click(); twin.wait_for_url("**/sign-in"); twin.goto(B + "/proposals"); out = "/sign-in" in twin.url
    sales.goto(B + "/proposals"); ok("signing out does not sign out someone else on the same account", out and "/sign-in" not in sales.url)

    # the team page, for admins only
    for name in ("sales", "approver", "manager"): p = everyone[name]; p.goto(B + "/team"); p.wait_for_url("**/dashboard"); ok(f"{name} is sent away from the team page", "Kemi Ojo" not in p.content())
    admin.goto(B + "/team"); admin.wait_for_timeout(300); admin.screenshot(path=S + "72-team.png", full_page=True); body = admin.inner_text("#content")
    ok("the team page names each person's role, and who has none", all(x in body for x in ["Tunde Bakare", "Salesperson", "Femi Cole", "Sales manager", "Ngozi Eze", "Kemi Ojo (you)", "No role, so no access"]))
    ticks = lambda label: [c.get_by_role("img", name="Yes").count() for c in admin.locator("table tr").filter(has_text=label).locator("td").all()[1:]]
    ok("and shows what the database allows", ticks("Approve other people") == [0, 1, 1, 1] and ticks("Write and send") == [1, 0, 1, 1] and ticks("Run failure drills") == [0, 0, 0, 1] and ticks("Delete other people") == [0, 0, 0, 1] and ticks("See the team") == [0, 0, 0, 1] and ticks("Set the stages") == [0, 0, 0, 1])

    # who can approve, for people who cannot open the team page
    flow = lambda who="null": sql(f"update approval_flow set stages = jsonb_build_array(jsonb_build_object('name', 'Review', 'from', null, 'people', {who}))"); flow()
    who = "Femi Cole, Kemi Ojo or Ngozi Eze"; first = new(sales, company_name="Asks Ltd"); btn(sales, "Generate proposal").first.click(); sales.wait_for_url(re.compile(r"/proposals/[0-9a-f-]{36}$"), timeout=30000); expect(btn(sales, "Send for approval")).to_be_visible(timeout=30000)
    page = sales.request.get(f"{B}/proposals/{first}").text(); ok("a draft page is sent no name it does not show", "Tunde Bakare" in page and "Sam Obi" not in page and not re.search(r"(approver|manager|admin|other)@koya\.test", page))
    btn(sales, "Send for approval").click(); d = dialog(sales); ok("the salesperson sees who can approve before sending", f"The app asks one person to approve this exact version: {who}." in d.inner_text(), d.inner_text()[:160]); sales.wait_for_timeout(300); sales.screenshot(path=S + "72b-who-can-approve.png")
    d.get_by_role("button", name="Send for approval").click(); toast(sales, "Sent for approval"); expect(sales.get_by_text(re.compile("Waiting for (Femi Cole|Kemi Ojo|Ngozi Eze)\\."))).to_be_visible(); ok("and the one person it is waiting for afterwards"); sales.wait_for_timeout(5000); sales.screenshot(path=S + "72c-waiting-for.png")
    had = sql("select string_agg(quote_literal(key), ',') from roles where 'approve_proposals' = any(permissions)"); sql("update roles set permissions = array_remove(permissions, 'approve_proposals')")
    sales.reload(); ok("when nobody else can approve, it says so instead of waiting in silence", sales.get_by_text("Nobody can decide on this at the moment").count() == 1)
    btn(sales, "Withdraw").click(); sales.wait_for_timeout(300)
    if dialog(sales).count(): dialog(sales).get_by_role("button", name="Withdraw").click()
    expect(btn(sales, "Send for approval")).to_be_visible(timeout=30000); btn(sales, "Send for approval").click(); ok("and it cannot be sent then", "Nobody else can approve this proposal at the moment" in dialog(sales).inner_text() and dialog(sales).get_by_role("button", name="Send for approval").is_disabled()); btn(sales, "Cancel").click()
    sql(f"update roles set permissions = array_append(permissions, 'approve_proposals') where key in ({had})")

    # someone who writes and approves
    mine = new(manager, company_name="Manager Ltd"); submit(manager); expect(manager.get_by_text(re.compile("Waiting for (Kemi Ojo|Ngozi Eze)\\."))).to_be_visible(); ok("nobody is named as the approver of their own proposal"); flow("(select jsonb_agg(id) from profiles where email = 'manager@koya.test')"); theirs = new(sales, company_name="Kora Schools", client_name="Bisi Ade", client_email="delivered+kora@resend.dev"); submit(sales)
    manager.goto(B + "/dashboard"); manager.wait_for_timeout(400); manager.screenshot(path=S + "73-dashboard-manager.png", full_page=True); box = lambda title: manager.locator("section").filter(has=manager.get_by_role("heading", name=title, exact=True))
    ok("a manager's dashboard separates what to decide from their own proposals", "Kora Schools" in box("Waiting for your decision").inner_text() and "Manager Ltd" not in box("Waiting for your decision").inner_text() and "Manager Ltd" in box("Waiting for approval").inner_text() and "Kora Schools" not in box("Waiting for approval").inner_text())
    ok("the sidebar counts only what they can act on", manager.get_by_label("1 waiting for you").count() == 1)
    manager.goto(f"{B}/proposals/{mine}"); manager.wait_for_timeout(300); ok("a manager cannot approve their own proposal", btn(manager, "Approve").count() == 0 and btn(manager, "Withdraw").count() == 1)
    manager.goto(f"{B}/proposals/{theirs}"); expect(btn(manager, "Approve")).to_be_visible(); ok("but can decide on someone else's", btn(manager, "Approve").count() == 1 and btn(manager, "Request changes").count() == 1)
    admin.goto(f"{B}/proposals/{mine}"); btn(admin, "Approve").click(); dialog(admin).get_by_role("checkbox").click(); dialog(admin).get_by_role("button", name="Approve").click(); toast(admin, "Approved"); ok("another person can approve the manager's")

    # saving a client while approving, and using them again
    btn(manager, "Approve").click(); manager.wait_for_timeout(300); d = dialog(manager)
    ok("approving a new client needs one tick that names the address", d.get_by_role("button", name="Approve").is_disabled() and "Save Bisi Ade at Kora Schools as a client, and allow emails to delivered+kora@resend.dev" in d.inner_text()); d.get_by_role("checkbox").click(); manager.wait_for_timeout(200); manager.screenshot(path=S + "74-approve.png")
    d.get_by_role("button", name="Approve").click(); toast(manager, "Approved"); sales.goto(B + "/clients"); expect(sales.locator("table").get_by_text("Kora Schools", exact=True)).to_be_visible(); sales.wait_for_timeout(300); sales.screenshot(path=S + "75-clients.png"); ok("the client is on the Clients page, for the salesperson too", sales.get_by_role("button", name=re.compile("^Remove ")).count() == 0)
    sales.goto(f"{B}/proposals/{theirs}/activity"); expect(sales.get_by_text("Femi Cole").first).to_be_visible(); ok("other people's names still show in Activity", sales.get_by_text("Someone", exact=True).count() == 0); sales.goto(B + "/clients")
    sales.get_by_role("link", name="New proposal for Kora Schools").click(); sales.wait_for_url("**/proposals/new"); val = lambda k: sales.input_value("#" + k)
    ok("New proposal on a client fills in their details", [val("client_name"), val("client_email"), val("company_name")] == ["Bisi Ade", "delivered+kora@resend.dev", "Kora Schools"] and sales.get_by_text("A saved client.").count() == 1); sales.wait_for_timeout(300); sales.screenshot(path=S + "76-new-from-client.png")
    sales.fill("#client_needs_summary", "Notes for Kora."); sales.get_by_role("link", name="Clients").click(); sales.wait_for_url("**/clients"); sales.get_by_role("link", name="New proposal for Manager Ltd").click(); toast(sales, "not saved yet"); ok("it never puts one client's name on another client's notes", val("company_name") == "Kora Schools" and val("client_needs_summary") == "Notes for Kora.")
    btn(sales, "Saved clients").click(); sales.wait_for_timeout(300); sales.screenshot(path=S + "77-picker.png"); sales.get_by_placeholder("Search by company, name or email").fill("amara"); sales.wait_for_timeout(200); found = sales.get_by_role("option"); names = found.all_inner_texts(); sales.keyboard.press("Enter")
    ok("the picker finds a client by name and works with the keyboard", len(names) == 1 and "Manager Ltd" in names[0] and val("company_name") == "Manager Ltd" and val("client_name") == "Amara Nwosu" and val("client_needs_summary") == "Notes for Kora.", str(names))
    sales.fill("#client_email", "someone@else.example"); ok("a changed address shows the saved one", sales.get_by_text(re.compile("^Manager Ltd is saved with .*Check that this address is right too")).count() == 1)

    # notes never replace a saved client
    sales.reload(); sales.wait_for_timeout(300); btn(sales, "Saved clients").click(); sales.get_by_role("option").filter(has_text="Kora Schools").click(); btn(sales, "Fill from notes").click(); sales.locator("#notes-panel textarea").fill("Call with Bissy Addey of Cora Skools, bissy@cora.example. They need a school portal in 6 weeks for ₦2,000,000."); btn(sales, "Fill in the form").click(); expect(sales.get_by_text(re.compile("filled from your notes")).first).to_be_visible(timeout=30000)
    ok("a name misheard in the notes does not replace the saved client", [val("client_name"), val("client_email"), val("company_name")] == ["Bisi Ade", "delivered+kora@resend.dev", "Kora Schools"])

    # the second proposal for a client, and a likely typing mistake
    flow("(select jsonb_agg(id) from profiles where email = 'approver@koya.test')"); sales.reload(); again = new(sales, company_name="Kora Schools", client_name="Bisi Ade", client_email="delivered+kora@resend.dev"); submit(sales); approver.goto(f"{B}/proposals/{again}"); btn(approver, "Approve").click(); ok("a saved client needs no tick", dialog(approver).get_by_role("checkbox").count() == 0 and dialog(approver).get_by_role("button", name="Approve").is_enabled()); btn(approver, "Cancel").click()
    typo = new(sales, company_name="Kora Schools", client_name="Bisi Ade", client_email="delivered+cora@resend.dev"); submit(sales); approver.goto(f"{B}/proposals/{typo}"); expect(btn(approver, "Approve")).to_be_visible(); approver.wait_for_timeout(300); said = approver.get_by_text("delivered+cora@resend.dev is new. Kora Schools is saved with delivered+kora@resend.dev.").count() == 1; btn(approver, "Approve").click(); approver.wait_for_timeout(300); approver.screenshot(path=S + "78-typo.png"); ok("a different address for a known company is pointed out", said and dialog(approver).get_by_text("Kora Schools is already saved with delivered+kora@resend.dev. Check that this address is right too.").count() == 1); btn(approver, "Cancel").click()

    # the app never says which model it uses: not on a page, in a page's data, in a script or in the log
    state = lambda **k: json.loads(urllib.request.urlopen(urllib.request.Request("http://localhost:54402/state", data=json.dumps(k).encode() if k else None)).read())
    broken = new(sales, company_name="Names Ltd"); state(claude="badkey"); btn(sales, "Generate proposal").first.click(); expect(sales.get_by_text("The AI is not available").first).to_be_visible(timeout=30000); state(claude="ok")
    admin.goto(B + "/activity"); reason = admin.locator("li").filter(has_text="The AI is not available").first.inner_text(); ok("a failure keeps its technical reason, without the model or the company", "401" in reason and "[model]" in reason and "[provider]" in reason, reason[:220])
    names = re.compile(r"claude|anthropic|sonnet|haiku", re.I); told, scripts = [], set()
    for who, p in (("sales", sales), ("approver", approver), ("admin", admin)):
        for path in ["/dashboard", "/proposals", "/proposals/new", "/clients", "/activity", f"/proposals/{first}", f"/proposals/{theirs}", f"/proposals/{theirs}/activity", f"/proposals/{theirs}/inputs", f"/proposals/{broken}/activity"]:
            r = p.request.get(B + path); html = r.text(); scripts |= set(re.findall(r'/_next/static/[^"\\\\ ]+?\.js', html)); told += [f"{who} {path}: {m}" for m in set(names.findall(html))]
    told += [f"{u}: {m}" for u in scripts for m in set(names.findall(admin.request.get(B + u).text()))]
    ok("no page, page data or script names the model", not told and len(scripts) > 5, f"{len(scripts)} scripts, {told[:6]}")

    # the list with many clients, and on a phone
    sql("insert into clients (client_name, company_name, email, saved_by) select 'Person '||n, 'Company '||lpad(n::text,2,'0'), 'p'||n||'@x.example', (select id from profiles where email='admin@koya.test') from generate_series(1,23) n")
    admin.goto(B + "/clients"); admin.wait_for_timeout(300); ok("the list holds 20 a page", admin.locator("tbody tr").count() == 20 and admin.get_by_text("1 to 20 of 25").count() == 1); admin.goto(B + "/clients?page=9"); admin.wait_for_url(re.compile("/clients$")); ok("a page that does not exist goes to the first one")
    for p, path in ((admin, "clients"), (admin, "team"), (sales, "proposals/new"), (manager, "dashboard")): p.set_viewport_size({"width": 390, "height": 844}); p.goto(f"{B}/{path}"); p.wait_for_timeout(400); p.screenshot(path=S + f"m-roles-{path.replace('/', '-')}.png"); ok(f"/{path} fits a phone", fits(p))
    print("page errors:", json.dumps(sorted(set(errors)), indent=1))
bad = [n for n, c in results if not c]; print(f"\n{len(results) - len(bad)} of {len(results)} passed"); sys.exit(f"FAILED: {bad}" if bad else 0)
