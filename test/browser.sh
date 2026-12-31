#!/usr/bin/env bash
# Runs the browser tests, each on a freshly built app with an empty database and local stand-ins for Supabase,
# Claude and Resend. Nothing is sent and no key is used.
#   bash test/browser.sh              all of them
#   bash test/browser.sh e2e_roles    one
cd "$(dirname "$0")/.."
mkdir -p /tmp/shots
suites=("$@"); [ $# -eq 0 ] && suites=(e2e e2e_more e2e_roles e2e_review e2e_feedback e2e_flow e2e_team e2e_log e2e_push)
stop() { kill $(cat /tmp/next.pid /tmp/standin.pid 2>/dev/null) 2>/dev/null; rm -f /tmp/next.pid /tmp/standin.pid; }
trap stop EXIT
failed=()
for suite in "${suites[@]}"; do
  if curl -s -o /dev/null localhost:3000; then echo "Something is already running on port 3000. Stop it first."; exit 1; fi
  echo "== $suite: building"
  bash test/local/run.sh > "/tmp/app-$suite.log" 2>&1 &
  app=$!
  # The app can be ready before the stand-ins are, and signing in would then fail.
  until curl -s -o /dev/null localhost:3000/sign-in && curl -s -o /dev/null localhost:54400 && curl -s -o /dev/null localhost:54402/state; do
    kill -0 $app 2>/dev/null || { echo "The app did not start:"; tail -40 "/tmp/app-$suite.log"; exit 1; }
    sleep 1
  done
  python3 "test/$suite.py" || failed+=("$suite")
  # The delivery reports need a proposal that was sent, which the first suite leaves behind.
  if [ "$suite" = e2e ]; then python3 test/webhook.py || failed+=(webhook); fi
  stop; wait $app 2>/dev/null
  # Whatever a suite did, no address, name or private link may be in the log.
  if grep -E "^[0-9-]+T[0-9:.]+Z (INFO |WARN |ERROR) " "/tmp/app-$suite.log" | grep -E "@|Tunde|Ngozi|Kemi|Bisi|Amara|(Ltd|Dental)[ .\"]|/(p|join)/[A-Za-z0-9_-]{10}"; then echo "The log of $suite holds something private"; failed+=("$suite log"); fi
  for _ in $(seq 20); do curl -s -o /dev/null localhost:3000 || break; sleep 0.5; done
done
[ ${#failed[@]} -eq 0 ] || { echo "Failed: ${failed[*]}"; exit 1; }
echo "All browser tests passed"
