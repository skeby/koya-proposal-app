"""Signs webhooks the way Resend does and posts them to the local app. Run after e2e.py."""
import base64, hashlib, hmac, json, subprocess, time, urllib.error, urllib.request
SECRET = base64.b64decode("bG9jYWxsb2NhbGxvY2FsbG9jYWw=")
sql = lambda q: subprocess.run(["psql", "-h", "localhost", "-p", "54329", "-U", "postgres", "-d", "koya", "-Atc", q], capture_output=True, text=True, check=True).stdout.strip()
def post(kind, email, hook, secret=SECRET, age=0, **data):
    body = json.dumps({"type": f"email.{kind}", "created_at": "x", "data": {"email_id": email, "created_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() - age)), **data}})
    stamp = str(int(time.time())); sig = base64.b64encode(hmac.new(secret, f"{hook}.{stamp}.{body}".encode(), hashlib.sha256).digest()).decode()
    r = urllib.request.Request("http://localhost:3000/api/resend/webhook", data=body.encode(), headers={"svix-id": hook, "svix-timestamp": stamp, "svix-signature": "v1," + sig, "content-type": "application/json"})
    try: return urllib.request.urlopen(r).status
    except urllib.error.HTTPError as e: return e.code
mail, pid = sql("select d.resend_id, d.proposal_id from deliveries d join proposals p on p.id=d.proposal_id where p.status='sent' and d.outcome='sent' order by d.created_at desc limit 1").split("|")
look = lambda: sql(f"select p.status||' '||(select count(*) from events e where e.proposal_id=p.id and e.type='email.bounced') from proposals p where id='{pid}'")
alerts = lambda: sum("Email delivery failed" in e["subject"] for e in json.load(urllib.request.urlopen("http://localhost:54402/state"))["emails"])
n = alerts(); checks = []
checks.append(("a wrong signature is refused", post("bounced", mail, "m0", b"wrong") == 401 and look() == "sent 0"))
checks.append(("delivered is recorded", post("delivered", mail, "m1") == 200 and sql(f"select delivered_at is not null from deliveries where resend_id='{mail}'") == "t"))
checks.append(("a bounce marks the delivery as failed", post("bounced", mail, "m2", bounce={"message": "Mailbox does not exist"}) == 200 and look() == "delivery_failed 1"))
time.sleep(1.5); checks.append(("a bounce sends an alert email", alerts() == n + 1))
checks.append(("the same bounce sent twice is recorded once", post("bounced", mail, "m2", bounce={"message": "Mailbox does not exist"}) == 200 and look() == "delivery_failed 1"))
time.sleep(1.5); checks.append(("and alerts only once", alerts() == n + 1))
checks.append(("a new email we don't know yet is asked for again", post("delivered", "unknown", "m3") == 409))
checks.append(("an old email we don't know is ignored", post("delivered", "unknown", "m4", age=3600) == 200))
for name, good in checks: print("PASS" if good else "FAIL", name)
