"""Browser checks for the technical log (src/lib/log.ts): one run where everything works, and one where steps fail and are
tried again. On the local stand-ins, after a fresh start. With SAVE_SAMPLES=1 the two runs are kept in logs/sample-*.log."""
import json, os, re, subprocess, sys, urllib.request
from playwright.sync_api import sync_playwright, expect
from ready import wait_until_loaded
B = "http://localhost:3000"; LOG = os.path.join(os.path.dirname(__file__), "..", "logs")
def state(**kw):
    r = urllib.request.Request("http://localhost:54402/state", data=json.dumps(kw).encode() if kw else None, method="POST" if kw else "GET")
    return json.load(urllib.request.urlopen(r))
sql = lambda q: subprocess.run(["psql", "-h", "localhost", "-p", "54329", "-U", "postgres", "-d", "koya", "-Atqc", q], capture_output=True, text=True, check=True).stdout.strip()
results = []
def ok(name, cond=True, note=""):
    results.append((name, bool(cond))); print(("PASS " if cond else "FAIL ") + name + (f"  [{note}]" if note and not cond else ""), flush=True)
def lines():
    with open(os.path.join(LOG, "app.log"), encoding="utf-8") as f: return f.read().splitlines()
LINE = re.compile(r'^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z (INFO |WARN |ERROR) [a-z_]+\.[a-z_:]+( [a-z_]+=("(\\.|[^"\\])*"|[^\s"]+))*$')

start = len(lines()) - next(i for i, l in enumerate(reversed(lines())) if " app.started " in l) - 1
with sync_playwright() as pw:
    br = pw.chromium.launch()
    def person(email, pw_):
        p = wait_until_loaded(br.new_context(viewport={"width": 1440, "height": 900}).new_page()); p.set_default_timeout(20000)
        p.goto(B + "/sign-in"); p.fill("#email", email); p.fill("#password", pw_); p.click("button[type=submit]"); p.wait_for_url(lambda u: "/sign-in" not in u); return p
    toast = lambda p, t: expect(p.locator("[data-sonner-toast]").filter(has_text=re.compile(t)).first).to_be_visible(timeout=30000)
    btn = lambda p, n: p.get_by_role("button", name=n, exact=True)
    dialog = lambda p: p.get_by_role("alertdialog")
    def confirm(p, open_, name):
        btn(p, open_).first.click()
        if dialog(p).get_by_role("checkbox").count(): dialog(p).get_by_role("checkbox").click()
        dialog(p).get_by_role("button", name=name).click()
    def new(company):
        s.goto(B + "/proposals/new"); btn(s, "Fill with a made-up client").click(); s.fill("#company_name", company)
        btn(s, "Save and continue").click(); s.wait_for_url(re.compile(r"/proposals/[0-9a-f-]{36}/inputs")); return s.url.split("/")[-2]
    def generate(): btn(s, "Generate proposal").first.click()
    def drafted(): s.wait_for_url(re.compile(r"/proposals/[0-9a-f-]{36}$"), timeout=30000); expect(btn(s, "Send for approval")).to_be_visible(timeout=30000)
    def approve(i, says="Approved"): a.goto(f"{B}/proposals/{i}"); confirm(a, "Approve", "Approve"); toast(a, says)
    sent = lambda: expect(s.get_by_text("Sent to delivered@resend.dev").first).to_be_visible(timeout=30000)
    has = lambda part, *each: all(any(re.search(e, l) for l in part) for e in each)

    # ---------- everything works ----------
    s, a = person("sales@koya.test", "sales-local"), person("approver@koya.test", "approver-local")
    one = new("Normal Run Ltd"); generate(); drafted(); confirm(s, "Send for approval", "Send for approval"); toast(s, "Sent for approval"); approve(one)
    s.goto(f"{B}/proposals/{one}/email"); confirm(s, "Send to client", "Send to client"); sent(); s.wait_for_timeout(2500)
    normal, i = lines()[start:], f"id={one[:8]}"
    ok("the server says what it is connected to when it starts", " app.started " in normal[0] and "database=localhost:54400" in normal[0], normal[0])
    ok("a normal run has a line for every step", has(normal, r"sign_in\.done", rf"database\.create_proposal {i}", rf"ai\.input_check {i} .*tokens_in=\d+", rf"ai\.draft {i} .*cost=\$", rf"database\.submit_proposal {i}", rf"database\.decide_proposal {i}", rf"pdf\.created {i} .*ms=\d+", rf"database\.begin_send {i}", rf"email\.sent {i} to=client resend=", r"email\.sent kind=notification"), "\n".join(normal))
    ok("and no failure", not any(" ERROR " in l or " WARN " in l for l in normal), "\n".join(l for l in normal if " INFO " not in l))

    # ---------- steps fail, and are tried again ----------
    begin = len(lines()); m = person("admin@koya.test", "admin-local")
    state(claude="overloaded"); two = new("Failed Run Ltd"); generate(); expect(s.get_by_text("not working right now").first).to_be_visible(timeout=60000); state(claude="ok")
    generate(); drafted(); confirm(s, "Send for approval", "Send for approval"); toast(s, "Sent for approval")
    m.goto(B + "/activity"); m.get_by_role("button", name=re.compile("^Failure drill")).click(); m.locator("#pdf").click(); expect(m.locator("#pdf")).to_be_checked(); m.wait_for_timeout(500)
    approve(two, "PDF could not be created"); s.goto(f"{B}/proposals/{two}/email"); expect(s.get_by_text("The PDF could not be created.").first).to_be_visible(); btn(s, "Create the PDF again").first.click(); toast(s, "PDF created")
    expect(btn(s, "Send to client")).to_be_enabled(timeout=30000); state(resend="refuse"); confirm(s, "Send to client", "Send to client"); expect(s.get_by_text("The email was not accepted").first).to_be_visible(timeout=30000); state(resend="ok")
    confirm(s, "Send again", "Send again"); sent(); s.wait_for_timeout(2500)
    p = br.new_context().new_page(); p.goto(B + "/sign-in"); p.fill("#email", "sales@koya.test"); p.fill("#password", "wrong"); p.click("button[type=submit]"); expect(p.get_by_text("do not match an account")).to_be_visible(); p.wait_for_timeout(300)
    failed, i = lines()[begin:], f"id={two[:8]}"; every = "\n".join(failed)
    ok("each failure has a line with its step and reason", has(failed, rf'ERROR ai\.[a-z_]+ {i} .*tries=\d .*reason=".*529', rf'ERROR pdf\.failed {i} .*reason="failure drill"', rf'ERROR email\.failed {i} to=client outcome=rejected reason=".*not valid', r"WARN  sign_in\.refused"), every)
    ok("and so has the second try that worked", has(failed, rf"INFO  ai\.draft {i}", rf"INFO  pdf\.created {i}", rf"INFO  email\.sent {i} to=client"), every)
    ok("the alerts are in it too", has(failed, r"email\.(sent|failed) kind=alert", r"alert\.posted"), every)

    # ---------- a page that cannot load ----------
    before = len(lines()); [(name, args)] = [r.split("|") for r in sql("select proname, pg_get_function_identity_arguments(oid) from pg_proc where proname = 'list_events'").splitlines()]
    sql(f"alter function public.{name}({args}) rename to list_events_gone"); m.goto(B + "/activity?q=secret-words"); expect(m.get_by_text("This page could not load")).to_be_visible(); reference = re.search(r"Reference: (\S+)", m.locator("body").inner_text()); sql(f"alter function public.list_events_gone({args}) rename to {name}")
    m.wait_for_timeout(500); crash = lines()[before:]; ok("a page that cannot load leaves its reason, with the reference the person sees", has(crash, r"ERROR database\.list_events .*reason=", rf"ERROR page\.failed path=/activity method=GET kind=render reference={reference and re.escape(reference.group(1))} reason=") and "secret-words" not in "\n".join(crash), str((reference and reference.group(1), crash)))
    m.reload(); expect(m.get_by_text("This page could not load")).to_have_count(0); ok("and the page works again afterwards", m.locator("table tr, li").count() > 0)

    # ---------- what may not be in it ----------
    everything = normal + failed; whole = "\n".join(everything); link = [re.search(r"/p/([0-9a-f]{64})", e["text"]) for e in state()["emails"]]
    ok("every line can be read by a program", all(LINE.match(l) for l in everything), str([l for l in everything if not LINE.match(l)][:3]))
    ok("no address, name, client, private link or password is in it", not re.search(r"@|Amara|Tunde|Ngozi|Run Ltd|sales-local|[0-9a-f]{40}", whole) and not any(l and l.group(1) in whole for l in link), str(re.findall(r".*(?:@|Amara|Tunde|Ngozi|Run Ltd|[0-9a-f]{40}).*", whole)[:3]))
    ok("looking at pages does not fill it", len(everything) < 140, str(len(everything)))
    if os.environ.get("SAVE_SAMPLES"):
        for name, part in (("normal", normal), ("failed", normal[:1] + failed)):
            with open(os.path.join(LOG, f"sample-{name}-run.log"), "w", encoding="utf-8") as f: f.write("\n".join(part) + "\n")
    br.close()
good = sum(c for _, c in results); print(f"\n{good} of {len(results)} passed"); sys.exit(0 if good == len(results) else 1)
