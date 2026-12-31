#!/usr/bin/env bash
# Shows the app on this computer, with made-up data. It needs Node 22 or newer and nothing else: no account, no key, no database.
# Everything it talks to runs here (test/local/stand-in.mjs), so it cannot reach the live app and sends no email. Ctrl+C stops it.
#   bash test/local/preview.sh
set -e
cd "$(dirname "$0")/../.."
# Again after an update that brought another list of packages.
[ node_modules/.modules.yaml -nt pnpm-lock.yaml ] || { npx -y pnpm@10 install --frozen-lockfile && touch node_modules/.modules.yaml; }
# A Postgres of its own, outside this folder, so that it is not part of the app.
tools="${TMPDIR:-/tmp}/koya-preview"; mkdir -p "$tools"
[ -d "$tools/node_modules/embedded-postgres" ] || (cd "$tools" && echo '{}' > package.json && npm install --silent --no-audit --no-fund embedded-postgres@17.12.0-beta.19)
exec node test/local/preview.mjs "$tools"
