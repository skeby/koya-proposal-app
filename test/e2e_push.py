"""Browser checks for push notifications, on the local stand-ins. Run after a fresh start. The app encrypts and sends a message, the
stand-in for the browser's maker opens it, and the real service worker shows it. Only the address the maker would give out is made up."""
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
known = lambda: sql("select string_agg(p.email || ' ' || split_part(b.endpoint, '/push/', 2), ', ' order by p.email, b.endpoint) from private.push_browsers b join profiles p on p.id = b.user_id")
with sync_playwright() as pw:
    # The reduced browser of the other tests never shows a notification.
    br = pw.chromium.launch(channel="chromium"); keys = json.dumps(state()["browser"])
    def device(name):
        c = br.new_context(viewport={"width": 1440, "height": 900}); c.grant_permissions(["notifications"], origin=B)
        c.add_init_script("""if (window.PushManager) { const given = { endpoint: 'http://localhost:54402/push/%s', options: {}, unsubscribe: async () => { localStorage.removeItem('given'); return true }, toJSON: () => ({ endpoint: given.endpoint, keys: %s }) }
            PushManager.prototype.subscribe = async (o) => { localStorage.given = o.userVisibleOnly && o.applicationServerKey.length; return given }; PushManager.prototype.getSubscription = async () => localStorage.given ? given : null }""" % (name, keys)); return c
    def page(c):
        p = wait_until_loaded(c.new_page()); p.set_default_timeout(15000); p.on("pageerror", lambda e: errors.append("UNCAUGHT " + str(e)[:300])); p.on("console", lambda m: errors.append(m.text[:300]) if m.type == "error" else None); return p
    def sign_in(p, who): p.goto(B + "/sign-in"); p.fill("#email", who + "@koya.test"); p.fill("#password", who + "-local"); p.click("button[type=submit]"); p.wait_for_url(lambda u: "/sign-in" not in u); p.wait_for_timeout(1000)
    btn = lambda p, n: p.get_by_role("button", name=n, exact=True); toast = lambda p, t: expect(p.locator("[data-sonner-toast]").filter(has_text=re.compile(t)).first).to_be_visible(timeout=8000)
    shown = lambda p: p.evaluate("navigator.serviceWorker.getRegistration().then((r) => r.getNotifications()).then((all) => all.map((n) => [n.title, n.body, n.tag, n.data?.href]))")
    def arrive(p, message):
        """What the browser does when its maker passes a message on."""
        cdp = p.context.new_cdp_session(p); found = []; cdp.on("ServiceWorker.workerRegistrationUpdated", lambda e: found.extend(e["registrations"])); cdp.send("ServiceWorker.enable"); p.wait_for_timeout(300)
        cdp.send("ServiceWorker.deliverPushMessage", {"origin": B, "registrationId": found[-1]["registrationId"], "data": message}); p.wait_for_timeout(700); cdp.detach()

    sales, laptop = br.new_context(viewport={"width": 1440, "height": 900}), device("laptop")
    s, a = page(sales), page(laptop); sign_in(s, "sales"); sign_in(a, "approver")
    ok("a browser that agreed is remembered for the person who is signed in", known() == "approver@koya.test laptop" and a.evaluate("localStorage.given") == "65", known()); ok("scripts in the page cannot read which one it is", "koya_push" not in a.evaluate("document.cookie") and any(k["name"] == "koya_push" and k["httpOnly"] for k in laptop.cookies()))
    sql("update approval_flow set stages = jsonb_build_array(jsonb_build_object('name', 'Review', 'from', null, 'people', (select jsonb_agg(id) from profiles where email = 'approver@koya.test')))")
    def ask(company):
        s.goto(B + "/proposals/new"); btn(s, "Fill with a made-up client").click(); s.fill("#company_name", company); btn(s, "Save and continue").click(); s.wait_for_url(re.compile(r"/proposals/[0-9a-f-]{36}/inputs")); i = s.url.split("/")[-2]
        btn(s, "Generate proposal").first.click(); s.wait_for_url(re.compile(r"/proposals/[0-9a-f-]{36}$"), timeout=30000); expect(btn(s, "Send for approval")).to_be_visible(timeout=30000); again(i); return i
    def again(i):
        s.goto(f"{B}/proposals/{i}"); btn(s, "Send for approval").click(); d = s.get_by_role("alertdialog")
        if d.get_by_role("checkbox").count(): d.get_by_role("checkbox").click()
        btn(d, "Send for approval").click(); expect(btn(s, "Withdraw")).to_be_visible(timeout=15000); s.wait_for_timeout(1500)

    # ---------- the app is closed ----------
    a.goto("about:blank"); one = ask("Push Ltd"); got = state()["pushed"]
    ok("with every tab closed, the message is sent to that browser once, signed and kept for a day", len(got) == 1 and [got[0]["to"], got[0]["ttl"], got[0]["signed"]] == ["laptop", "86400", True], str(got)); ok("it says what the bell and the email say", [got[0]["title"], got[0]["href"]] == ["Push Ltd is waiting for your decision", f"/proposals/{one}"] and "Tunde Bakare" in got[0]["body"], str(got)); ok("and the email goes out too", any("Push Ltd" in e["subject"] for e in state()["emails"]))
    arrive(a, json.dumps(got[0])); a.goto(B + "/settings"); ok("the browser shows it although no tab was open", shown(a) == [[got[0]["title"], got[0]["body"], got[0]["tag"], got[0]["href"]]], str(shown(a)))
    a.goto("about:blank"); arrive(a, "not what we send"); a.goto(B + "/settings"); ok("a message that cannot be read still says something", len(shown(a)) == 2 and ["Koya Proposals", "Something changed. Open the app to see it."] in [n[:2] for n in shown(a)], str(shown(a)))
    a.wait_for_timeout(500); a.screenshot(path=S + "p1-settings.png"); ok("My settings says that it also works while the app is closed", a.get_by_role("switch", name="Push notifications").is_checked() and a.get_by_text("also while the app is closed").count() == 1)

    # ---------- the app is open ----------
    before = len(shown(a)); a.goto(B + "/dashboard"); a.bring_to_front(); two = ask("Open Tab Ltd"); a.bring_to_front(); a.wait_for_timeout(300); arrive(a, json.dumps(state()["pushed"][-1])); toast(a, "Open Tab Ltd is waiting for your decision")
    ok("someone who is looking at the app reads it there at once, and not twice", len(shown(a)) == before, str(shown(a))); expect(a.locator("#content").get_by_text("Open Tab Ltd").first).to_be_visible(); ok("and the page behind it is up to date")
    worker = laptop.service_workers[0]
    click = """async (href) => { self.opened = []; self.clients.openWindow = async (to) => { self.opened.push(to) }; const n = { data: { href }, close() {} }, e = new Event('notificationclick'); let work; Object.assign(e, { waitUntil: (p) => { work = p } }); Object.defineProperty(e, 'notification', { value: n }); self.dispatchEvent(e); await work; return self.opened }"""
    worker.evaluate(click, f"/proposals/{two}"); a.wait_for_url(f"**/proposals/{two}", timeout=8000); ok("clicking it opens the proposal in the tab that is open")
    a.goto("about:blank"); ok("without a tab it opens one, and never another site", [worker.evaluate(click, f"/proposals/{two}"), worker.evaluate(click, "//evil.example/x"), worker.evaluate(click, "https://evil.example")] == [[f"/proposals/{two}"], ["/dashboard"], ["/dashboard"]])

    # ---------- how often an open page asks ----------
    a.clock.install(); asked = []; a.on("request", lambda r: asked.append(r.url) if r.url.endswith("/pulse") else None); a.goto(B + "/dashboard"); a.wait_for_timeout(800); asked.clear(); a.clock.run_for(185_000); a.wait_for_timeout(500); ok("a page someone can see asks once a minute", len(asked) == 3, str(len(asked)))
    a.evaluate("Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })"); asked.clear(); a.clock.run_for(600_000); a.wait_for_timeout(500); ok("a hidden page does not ask at all", asked == [], str(len(asked)))
    a.evaluate("delete document.visibilityState; document.dispatchEvent(new Event('visibilitychange'))"); a.wait_for_timeout(700); ok("and asks as soon as the person is back", len(asked) == 1, str(len(asked)))

    # ---------- switching off, signing out and another person ----------
    a = page(laptop); a.goto(B + "/settings"); here = a.get_by_role("switch", name="Push notifications"); expect(here).to_be_checked(); here.click(); expect(here).not_to_be_checked(); a.wait_for_timeout(500); ok("switched off, the browser is forgotten", known() == "" and a.evaluate("localStorage.given ?? null") is None, known())
    a.reload(); a.wait_for_timeout(600); ok("and it stays off", known() == "" and not here.is_checked()); here.click(); expect(here).to_be_checked(); a.wait_for_timeout(500); ok("switched on again, it shows a first one", known() == "approver@koya.test laptop" and "Push notifications are on" in [n[0] for n in shown(a)], str(shown(a)))
    a.get_by_role("button", name="Account menu").click(); a.get_by_role("menuitem", name="Sign out").click(); a.wait_for_url("**/sign-in**"); a.wait_for_timeout(500); sent = len(state()["pushed"]); mails = len(state()["emails"]); btn(s, "Withdraw").click(); btn(s.get_by_role("alertdialog"), "Withdraw").click(); expect(btn(s, "Send for approval")).to_be_visible(); again(two)
    ok("after signing out nothing is sent to that browser, and the email still is", known() == "" and len(state()["pushed"]) == sent and len(state()["emails"]) > mails, known())
    sign_in(a, "admin"); ok("the next person who signs in there gets their own", known() == "admin@koya.test laptop", known())

    # ---------- what goes wrong ----------
    phone = device("phone"); f = page(phone); sign_in(f, "approver"); ok("one person can have several browsers, each on its own", known() == "admin@koya.test laptop, approver@koya.test phone", known())
    state(push="down"); mails = len(state()["emails"]); three = ask("Down Ltd"); notes = sql(f"select count(*) from events where proposal_id='{three}' and type='notification.failed'"); ok("a service that is down is tried twice and noted once, and the email still goes out", state().get("refused") == 2 and notes == "1" and len(state()["emails"]) > mails, str((state().get("refused"), notes)))
    s.goto(f"{B}/proposals/{three}/activity"); ok("the log says so in plain words", "A push notification about this proposal could not be sent to a colleague. The app shows it to them." in s.inner_text("#content") and "503" not in s.inner_text("#content"))
    state(push="gone"); four = ask("Gone Ltd"); ok("a browser that is gone is forgotten, and that is no failure", known() == "admin@koya.test laptop" and sql(f"select count(*) from events where proposal_id='{four}' and level='error'") == "0", known()); state(push="ok")
    tries = f.evaluate("""async (keys) => { const out = []; for (const endpoint of ['https://example.com/push', 'http://169.254.169.254/latest', 'https://fcm.googleapis.com.evil.example/x', 'http://fcm.googleapis.com/x', 'javascript:1', 'https://fcm.googleapis.com/fcm/send/abc']) out.push((await fetch('/push', { method: 'POST', body: JSON.stringify({ endpoint, keys }) })).status); out.push((await fetch('/push', { method: 'POST', body: '{' })).status); return out }""", state()["browser"])
    ok("only the addresses of browser makers are accepted, so the server cannot be sent anywhere else", tries == [400, 400, 400, 400, 400, 204, 400], str(tries))
    expected = [e for e in errors if "status of 400" in e]; errors[:] = [e for e in errors if e not in expected]
    ok("no errors in the browser", errors == [], str(errors[:5])); br.close()
bad = [n for n, c in results if not c]; print(f"{len(results) - len(bad)} of {len(results)} passed"); print("FAILED:", bad) if bad else None; sys.exit(1 if bad else 0)
