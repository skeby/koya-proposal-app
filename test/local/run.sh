#!/usr/bin/env bash
# Builds and starts the app on the local stand-ins, with nothing taken from this machine's own settings.
# Needs Postgres on port 54329 and .env.local filled with the local values from test/local/env.example.
set -e
cd "$(dirname "$0")/../.."
psql -h localhost -p 54329 -U postgres -q -c "drop database if exists koya with (force)" -c "create database koya"
for f in test/local/supabase-stub.sql supabase/migrations/*.sql test/local/seed.sql; do psql -h localhost -p 54329 -U postgres -d koya -v ON_ERROR_STOP=1 -q -f "$f"; done
clean() { env -i PATH="$PATH" HOME="$HOME" "$@"; }
clean npx next build
clean node test/local/stand-in.mjs & echo $! > /tmp/standin.pid
clean npx next start -p 3000 & echo $! > /tmp/next.pid
wait
