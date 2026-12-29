"""Signs webhooks the way Resend does and posts them to the local app. Run after e2e.py."""
import sys, base64, hashlib, hmac, json, subprocess, time, urllib.error, urllib.request
SECRET = base64.b64decode("bG9jYWxsb2NhbGxvY2FsbG9jYWw=")
sql = lambda q: subprocess.run(["psql", "-h", "localhost", "-p", "54329", "-U", "postgres", "-d", "koya", "-Atc", q], capture_output=True, text=True, check=True).stdout.strip()
RUN = str(int(time.time()))
def post(kind, email, hook, secret=SECRET, age=0, **data):
    hook += RUN
    body = json.dumps({"type": f"email.{kind}", "created_at": "x", "data": {"email_id": email, "created_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() - age)), **data}})
    stamp = str(int(time.time())); sig = base64.b64encode(hmac.new(secret, f"{hook}.{stamp}.{body}".encode(), hashlib.sha256).digest()).decode()
    r = urllib.request.Request("http://localhost:3000/api/resend/webhook", data=body.encode(), headers={"svix-id": hook, "svix-timestamp": stamp, "svix-signature": "v1," + sig, "content-type": "application/json"})
    try: return urllib.request.urlopen(r).status
    except urllib.error.HTTPError as e: return e.code
key = lambda row: sql(f"select private.send_key(d, d.key_no) from deliveries d where id='{row}'")
mail, pid = sql("select d.resend_id, d.proposal_id from deliveries d join proposals p on p.id=d.proposal_id where p.status='sent' and d.outcome='sent' and d.resend_id is not null order by d.created_at desc limit 1").split("|")
look = lambda: sql(f"select p.status||' '||(select count(*) from events e where e.proposal_id=p.id and e.type='email.bounced') from proposals p where id='{pid}'")
alerts = lambda: sum("Email delivery failed" in e["subject"] for e in json.load(urllib.request.urlopen("http://localhost:54402/state"))["emails"])
n = alerts(); checks = []
checks.append(("a wrong signature is refused", post("bounced", mail, "m0", b"wrong") == 401 and look() == "sent 0"))
checks.append(("delivered is recorded", post("delivered", mail, "m1") == 200 and sql(f"select delivered_at is not null from deliveries where resend_id='{mail}'") == "t"))
checks.append(("a bounce marks the delivery as failed", post("bounced", mail, "m2", bounce={"message": "Mailbox does not exist"}) == 200 and look() == "delivery_failed 1"))
time.sleep(1.5); checks.append(("a bounce sends an alert email", alerts() == n + 1))
checks.append(("the same bounce sent twice is recorded once", post("bounced", mail, "m2", bounce={"message": "Mailbox does not exist"}) == 200 and look() == "delivery_failed 1"))
time.sleep(1.5); checks.append(("and alerts only once", alerts() == n + 1))
checks.append(("a report about someone else's email is ignored", post("delivered", "unknown", "m3") == 200))
row = sql(f"update deliveries set outcome='unknown', resend_id=null, delivered_at=null where id=(select id from deliveries where proposal_id='{pid}' order by created_at desc limit 1) returning id").split("\n")[0]; sql(f"update proposals set status='sending' where id='{pid}'")
checks.append(("a send that was never recorded is settled by its report", post("delivered", "late" + RUN, "m5", tags={"send_key": key(row)}) == 200 and look().startswith("sent ")))
for name, good in checks: print("PASS" if good else "FAIL", name)
sys.exit(0 if all(good for _, good in checks) else "FAILED")
