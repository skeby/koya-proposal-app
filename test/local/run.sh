#!/usr/bin/env bash
# Builds and starts the app on the local stand-ins. Needs Postgres on port 54329.
# Every setting comes from test/local/env.example and wins over .env.local, so the tests can never reach the live app.
set -e
cd "$(dirname "$0")/../.."
psql -h localhost -p 54329 -U postgres -q -c "drop database if exists koya with (force)" -c "create database koya"
for f in test/local/supabase-stub.sql supabase/migrations/*.sql test/local/seed.sql; do psql -h localhost -p 54329 -U postgres -d koya -v ON_ERROR_STOP=1 -q -f "$f"; done
clean=(env -i PATH="$PATH" HOME="$HOME" bash -c 'set -a; . test/local/env.example; exec "$@"' _)
"${clean[@]}" node_modules/.bin/next build
# Started without npx or a function around them, so that these numbers belong to the servers and stopping them works.
"${clean[@]}" node test/local/stand-in.mjs & echo $! > /tmp/standin.pid
"${clean[@]}" node_modules/.bin/next start -p 3000 & echo $! > /tmp/next.pid
wait
