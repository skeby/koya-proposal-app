"""Browser checks for adding people: the form, the email, the page where someone chooses a password, changing a role and
taking access away. On the local stand-ins. Run after a fresh start."""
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
    def window(**size):
        c = br.new_context(viewport=size or {"width": 1440, "height": 900}); p = wait_until_loaded(c.new_page()); p.set_default_timeout(15000)
        p.on("pageerror", lambda e: errors.append("UNCAUGHT " + str(e)[:300])); p.on("console", lambda m: errors.append(m.text[:300]) if m.type == "error" else None); return p
    def sign_in(p, email, pw_): p.goto(B + "/sign-in"); p.fill("#email", email); p.fill("#password", pw_); p.click("button[type=submit]")
    def person(name):
        p = window(); sign_in(p, f"{name}@koya.test", f"{name}-local"); p.wait_for_url(lambda u: "/sign-in" not in u); return p
    a, s = person("admin"), person("sales")
    toast = lambda p, t: expect(p.locator("[data-sonner-toast]").filter(has_text=re.compile(t)).first).to_be_visible(timeout=30000)
    btn = lambda p, n: p.get_by_role("button", name=n, exact=True)
    box = lambda p: p.get_by_role("dialog")
    row = lambda name: a.locator("section").first.locator("li").filter(has_text=name)
    def role(p, name): box(p).get_by_label("Role").click(); p.get_by_role("option", name=name, exact=True).click()
    def fill(name, email, r=None):
        btn(a, "Add person").click(); expect(box(a)).to_be_visible(); a.fill("#add-name", name); a.fill("#add-email", email)
        if r: role(a, r)
        box(a).get_by_role("button", name="Add person").click()
    # The box stays open while something is being saved.
    def close(): expect(box(a).get_by_role("button", name="Add person")).to_be_enabled(); a.keyboard.press("Escape"); expect(box(a)).to_have_count(0)
    link = lambda mail: re.search(r"http://localhost:3000(/join/[\w-]{43})(?=\s)", mail["text"]).group(1)
    fits = lambda p: p.evaluate("document.documentElement.scrollWidth <= innerWidth")

    # ---------- the form ----------
    s.goto(B + "/team"); s.wait_for_url("**/dashboard"); a.goto(B + "/team"); ok("only admins can open the page, and adding is in its bar", a.locator("header").get_by_role("button", name="Add person").count() == 1)
    ok("nobody can change their own role", row("Kemi Ojo").get_by_role("button").count() == 0 and row("Tunde Bakare").get_by_role("button", name="Edit Tunde Bakare").count() == 1); a.screenshot(path=S + "t01-team.png")
    btn(a, "Add person").click(); submit = box(a).get_by_role("button", name="Add person"); says = lambda: box(a).get_by_role("alert").inner_text()
    submit.click(); expect(box(a).get_by_role("alert")).to_have_text("Enter their name."); a.fill("#add-name", "Bisi Ade"); submit.click(); expect(box(a).get_by_role("alert")).to_have_text("Enter their email address.")
    a.fill("#add-email", "bisi@koya"); submit.click(); expect(box(a).get_by_role("alert")).to_contain_text("full email address"); a.fill("#add-email", "bisi@gmial.com"); ok("a likely typing mistake is pointed out", "Did you mean bisi@gmail.com?" in box(a).inner_text())
    a.fill("#add-email", " Bisi@Koya.test "); submit.click(); expect(box(a).get_by_role("alert")).to_have_text("Choose a role."); ok("what is missing is said, one thing at a time, and nothing typed is lost", a.input_value("#add-name") == "Bisi Ade")
    role(a, "Approver"); ok("a role says what it allows", "Approve other people's proposals" in box(a).inner_text() and "Add people" not in box(a).inner_text()); a.wait_for_timeout(300); a.screenshot(path=S + "t02-add.png")
    submit.dblclick(); toast(a, "Added Bisi Ade. The email is on its way."); expect(box(a)).to_have_count(0); mails = [e for e in state()["emails"]]
    ok("they get one email, with a link and the role, to the address in small letters", len(mails) == 1 and mails[0]["to"] in ("bisi@koya.test", ["bisi@koya.test"]) and mails[0]["subject"] == "Kemi Ojo added you to Koya Proposals" and "as Approver" in mails[0]["text"], str(mails)[:400])
    look = a.context.new_page(); look.goto(f"http://localhost:54402/look/{mails[0]['id']}"); ok("its button is the link", look.get_by_role("link", name="Choose a password").get_attribute("href") == B + link(mails[0])); look.screenshot(path=S + "t03-email.png", full_page=True); look.close()
    expect(row("Bisi Ade")).to_contain_text("Not joined yet, emailed just now"); ok("the list says that they have not joined yet", "Approver" in row("Bisi Ade").inner_text()); a.wait_for_timeout(300); a.screenshot(path=S + "t03-invited.png")
    fill("Bisi", "bisi@koya.test", "Admin"); expect(box(a).get_by_role("alert")).to_contain_text("Bisi Ade was already added with this address"); fill_again = a.input_value("#add-email"); ok("the same address cannot be added twice", fill_again == "bisi@koya.test"); close()
    fill("Tunde", "sales@koya.test", "Admin"); expect(box(a).get_by_role("alert")).to_contain_text("Tunde Bakare is already on the team"); ok("nor one of somebody on the team"); close()

    # ---------- choosing a password ----------
    first = link(mails[0]); b = window(); sign_in(b, "bisi@koya.test", "a guess"); expect(b.get_by_role("alert").first).to_contain_text("do not match an account"); ok("before that there is no way in")
    a.goto(B + "/approval-flow"); a.get_by_label("Who approves").first.click(); a.get_by_role("option", name="Anyone who can approve").click(); a.wait_for_timeout(200); ok("and nobody can choose them as an approver", "Bisi Ade" not in a.inner_text("#content")); btn(a, "Discard").click(); a.get_by_role("alertdialog").get_by_role("button", name="Discard").click()
    b.goto(B + first); expect(b.get_by_text("Welcome, Bisi Ade")).to_be_visible(); b.wait_for_timeout(300); b.screenshot(path=S + "t04-join.png"); r = b.request.get(B + first); ok("the page shows who it is for, and its address stays private", b.input_value("#email") == "bisi@koya.test" and r.headers["referrer-policy"] == "no-referrer" and "noindex" in r.headers["x-robots-tag"])
    b.reload(); ok("opening the link does not use it up", b.locator("#password").count() == 1)
    b.locator("#password").evaluate("e => e.removeAttribute('minlength')"); b.fill("#password", "short"); btn(b, "Save and sign in").click(); expect(b.get_by_role("alert").first).to_contain_text("Use at least 10 characters."); b.fill("#password", "aaaaaaaaaaaa"); btn(b, "Save and sign in").click(); expect(b.get_by_role("alert").first).to_contain_text("easy to guess"); ok("a short or simple password is refused, and stays to be corrected", b.input_value("#password") == "aaaaaaaaaaaa")
    btn(b, "Show the password").click(); ok("it can be shown", b.locator("#password").get_attribute("type") == "text"); state(auth="down"); b.fill("#password", "kettle orange 9"); btn(b, "Save and sign in").click(); expect(b.get_by_role("alert").first).to_contain_text("Something went wrong"); state(auth="ok")
    btn(b, "Save and sign in").click(); b.wait_for_url("**/dashboard"); ok("after a failure the same link still works, and they are signed in", "Bisi Ade" in b.locator("[data-slot=sidebar]").first.inner_text()); b.wait_for_timeout(300); b.screenshot(path=S + "t05-joined.png")
    c = window(width=390, height=844); c.goto(B + first); expect(c.get_by_text("This link does not work any more")).to_be_visible(); c.wait_for_timeout(200); c.screenshot(path=S + "t06-used.png"); ok("the link works once", c.locator("#password").count() == 0 and fits(c)); c.goto(B + "/join/nonsense"); expect(c.get_by_text("This link does not work any more")).to_be_visible(); ok("a made-up link says the same")
    a.goto(B + "/team"); ok("the list shows them as an approver now", "Not joined" not in row("Bisi Ade").inner_text() and "Approver" in row("Bisi Ade").inner_text()); a.goto(B + "/activity"); ok("Activity has both steps", "Added Bisi Ade to the team as Approver" in a.inner_text("#content") and "Bisi Ade joined the team as Approver" in a.inner_text("#content"))

    # ---------- when the email fails ----------
    a.goto(B + "/team"); state(resend="refuse"); fill("Chidi Obi", "chidi@koya.test", "Salesperson"); toast(a, "Chidi Obi was added, but the email did not go out"); expect(row("Chidi Obi")).to_contain_text("The email was not sent"); a.wait_for_timeout(300); a.screenshot(path=S + "t07-not-sent.png"); ok("a failed email is said, in the list too"); edit = lambda name: (btn(a, f"Edit {name}").click(), expect(box(a)).to_be_visible())
    edit("Chidi Obi"); box(a).get_by_role("button", name="Send the invitation again").click(); expect(box(a).get_by_role("alert")).to_contain_text("The email did not go out"); state(resend="ok"); sent = len(state()["emails"]); a.wait_for_timeout(200); a.screenshot(path=S + "t08-edit-invited.png")
    box(a).get_by_role("button", name="Send the invitation again").click(); toast(a, "Sent a link to chidi@koya.test"); expect(row("Chidi Obi")).to_contain_text("emailed just now"); chidi = state()["emails"][sent:]; ok("it can be sent again from there", len(chidi) == 1); a.goto(B + "/activity?show=failures"); ok("the failure and its reason are in Activity", "The email with a link for Chidi Obi did not go out" in a.inner_text("#content") and "The to address is not valid." in a.inner_text("#content"))
    a.goto(B + "/team"); edit("Chidi Obi"); role(a, "No access"); ok("taking an invitation back says what happens", "The link in their email stops working." in box(a).inner_text()); box(a).get_by_role("button", name="Take back the invitation").click(); toast(a, "Took back the invitation of Chidi Obi"); expect(row("Chidi Obi")).to_have_count(0); c.goto(B + link(chidi[0])); expect(c.get_by_text("This link does not work any more")).to_be_visible(); ok("then the link does nothing and the account is gone", sql("select count(*) from auth.users where email='chidi@koya.test'") == "0")

    # ---------- another role, a forgotten password, no access ----------
    old = a.context.new_page(); wait_until_loaded(old).goto(B + "/team"); edit("Bisi Ade"); ok("nothing to save without a change", box(a).get_by_role("button", name="Save").is_disabled()); role(a, "Sales manager"); a.wait_for_timeout(300); a.screenshot(path=S + "t09-edit.png"); box(a).get_by_role("button", name="Save").click(); toast(a, "Bisi Ade is Sales manager now"); expect(row("Bisi Ade")).to_contain_text("Sales manager")
    b.goto(B + "/dashboard"); ok("the new role counts at once", b.get_by_role("link", name="New proposal").count() >= 1)
    btn(old, "Edit Bisi Ade").click(); role(old, "Admin"); box(old).get_by_role("button", name="Save").click(); expect(box(old).get_by_role("alert")).to_contain_text("Someone else changed Bisi Ade while this page was open"); ok("a page from before the change is refused", sql("select role from profiles where email='bisi@koya.test'") == "sales_manager"); old.close()
    sent = len(state()["emails"]); edit("Bisi Ade"); box(a).get_by_role("button", name="Send a password link").click(); toast(a, "Sent a link to bisi@koya.test"); mail = state()["emails"][sent]; ok("someone who forgot their password gets a link", mail["subject"] == "Choose a new password for Koya Proposals"); b.reload(); ok("until they use it nothing changes for them", "/dashboard" in b.url)
    c.goto(B + link(mail)); expect(c.get_by_text("Choose a new password", exact=True)).to_be_visible(); c.fill("#password", "a new kettle 10"); btn(c, "Save and sign in").click(); c.wait_for_url("**/dashboard"); b.goto(B + "/clients"); b.wait_for_url("**/sign-in**"); ok("the new password ends the sessions with the old one"); sign_in(b, "bisi@koya.test", "kettle orange 9"); expect(b.get_by_role("alert").first).to_contain_text("do not match an account"); ok("and the old password stops working")
    edit("Bisi Ade"); role(a, "No access"); a.wait_for_timeout(300); a.screenshot(path=S + "t10-no-access.png"); box(a).get_by_role("button", name="Take access away").click(); toast(a, "Bisi Ade has no access now"); expect(row("Bisi Ade")).to_contain_text("No access"); c.goto(B + "/clients"); c.wait_for_url("**/sign-in**"); ok("without access they are out at once")
    sign_in(c, "bisi@koya.test", "a new kettle 10"); expect(c.get_by_role("alert").first).to_contain_text("This account has no access"); ok("and cannot come back in"); sent = len(state()["emails"]); fill("Bisi Ade-Cole", "bisi@koya.test", "Salesperson"); toast(a, "Added Bisi Ade-Cole"); expect(row("Bisi Ade-Cole")).to_contain_text("Not joined yet"); ok("adding the address again takes up the same account", sql("select count(*) from auth.users where email='bisi@koya.test'") == "1" and len(state()["emails"]) == sent + 1)

    # ---------- a proposal that waits for someone who leaves ----------
    sql("""update approval_flow set version = version + 1, stages = '[{"name": "Review", "from": null, "people": null}]'""")
    s.goto(B + "/proposals/new"); btn(s, "Fill with a made-up client").click(); btn(s, "Save and continue").click(); s.wait_for_url(re.compile(r"/proposals/[0-9a-f-]{36}/inputs")); i = s.url.split("/")[-2]; btn(s, "Generate proposal").first.click(); s.wait_for_url(re.compile(r"/proposals/[0-9a-f-]{36}$"), timeout=30000)
    btn(s, "Send for approval").click(); d = s.get_by_role("alertdialog"); expect(d).to_be_visible()
    if d.get_by_role("checkbox").count(): d.get_by_role("checkbox").click()
    d.get_by_role("button", name="Send for approval").click(); toast(s, "Sent for approval"); asked = lambda: sql(f"select string_agg(p.full_name, ',' order by k.asked_at) from approval_asks k join profiles p on p.id = k.user_id where k.proposal_id = '{i}'").split(",")
    # Whoever was asked is moved out of the way, unless it is the admin, who then hands it to the next person.
    if asked() == ["Kemi Ojo"]: sql(f"update approval_asks set user_id = (select id from profiles where full_name = 'Femi Cole') where proposal_id = '{i}'")
    who = asked()[0]; a.goto(B + "/team"); s.wait_for_timeout(1500); sent = len(state()["emails"]); edit(who); role(a, "No access"); box(a).get_by_role("button", name="Take access away").click(); toast(a, f"{who} has no access now"); a.wait_for_timeout(2000); now = asked()
    ok("what waited for them goes to the next person, who gets an email", len(now) == 2 and [e["to"] if isinstance(e["to"], str) else e["to"][0] for e in state()["emails"][sent:]] == [sql(f"select email from profiles where full_name = '{now[1]}'")], str(now)); s.reload(); ok("the salesperson sees who has it now", f"Waiting for {now[1]}." in s.inner_text("#content"), s.inner_text("#content")[:300])
    left = [n for n in ("Ngozi Eze", "Femi Cole") if n != who][0]; edit(left); role(a, "Salesperson"); box(a).get_by_role("button", name="Save").click(); toast(a, f"{left} is Salesperson now"); sql("""update approval_flow set version = version + 1, stages = jsonb_build_array(jsonb_build_object('name', 'Review', 'from', null, 'people', (select jsonb_agg(id) from profiles where full_name = 'Sam Obi')))""")
    edit("Sam Obi"); role(a, "Approver"); box(a).get_by_role("button", name="Save").click(); toast(a, "Sam Obi is Approver now"); edit("Sam Obi"); role(a, "Salesperson"); box(a).get_by_role("button", name="Save").click(); toast(a, "There are not enough people left to approve every proposal"); a.wait_for_timeout(300); a.screenshot(path=S + "t11-too-few.png"); ok("taking the last approver out is allowed, with a warning")
    a.set_viewport_size({"width": 390, "height": 844}); a.goto(B + "/team"); a.wait_for_timeout(400); a.screenshot(path=S + "t12-phone.png"); ok("the page fits a phone", fits(a)); btn(a, "Add person").first.click(); a.wait_for_timeout(300); a.screenshot(path=S + "t13-phone-add.png"); ok("so does the form", fits(a))
    br.close()
# Refusals and failures are part of the test. A browser logs those answers itself.
errors = [e for e in errors if "status of 4" not in e and "status of 5" not in e]
ok("no errors in the browser console", not errors, str(errors[:3])); failed = [n for n, c in results if not c]
print(f"{len(results) - len(failed)} of {len(results)} passed"); sys.exit(1 if failed else 0)
