// Called by preview.sh: starts a database, fills it, and builds and starts the app on it.
import { spawn, spawnSync } from "node:child_process"
import { readdirSync, readFileSync, rmSync } from "node:fs"
import { connect } from "node:net"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import pg from "pg"

const tools = process.argv[2], data = join(tools, "data")
const busy = (port) => new Promise((done) => { const s = connect(port, "localhost", () => { s.destroy(); done(true) }); s.on("error", () => done(false)) })
for (const port of [3000, 54329, 54400, 54401, 54402]) if (await busy(port)) { console.error(`Port ${port} is in use. Stop what runs there, for example another "pnpm dev", and try again.`); process.exit(1) }

const { default: Postgres } = await import(pathToFileURL(join(tools, "node_modules/embedded-postgres/dist/index.js")).href)
rmSync(data, { recursive: true, force: true })
// Reached by its port only. The file it would also listen on may belong to another Postgres on this computer.
const said = [], hear = (line) => { said.push(String(line).trim()) }
const db = new Postgres({ databaseDir: data, port: 54329, user: "postgres", password: "postgres", authMethod: "trust", persistent: false, initdbFlags: ["--encoding=UTF8", "--locale=C"], postgresFlags: ["-c", "unix_socket_directories="], onLog: hear, onError: hear })
const running = []
let stopping = false
async function stop(code = 0) {
  if (stopping) return
  stopping = true
  for (const p of running) p.kill()
  await db.stop().catch(() => {})
  process.exit(code)
}
process.on("SIGINT", () => stop()); process.on("SIGTERM", () => stop())

console.log("1 of 3  Starting a database with made-up data")
try { await db.initialise(); await db.start(); await db.createDatabase("koya") }
catch (error) { console.error(`The database could not start. What it said:\n\n${[...said.filter(Boolean).slice(-6), error?.message].filter(Boolean).join("\n")}\n`); await stop(1) }
const client = new pg.Client({ connectionString: "postgres://postgres:postgres@localhost:54329/koya" })
await client.connect()
for (const file of ["test/local/supabase-stub.sql", ...readdirSync("supabase/migrations").sort().map((f) => `supabase/migrations/${f}`), "test/local/seed.sql", "test/local/demo.sql"]) await client.query(readFileSync(file, "utf8"))
await client.end()

// Only the settings for the stand-ins, and they win over .env.local. So the live app is out of reach, whatever is in that file.
const settings = Object.fromEntries(readFileSync("test/local/env.example", "utf8").split("\n").filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).replace(/^"|"$/g, "")]))
const env = { PATH: process.env.PATH, HOME: process.env.HOME, ...settings }
console.log("2 of 3  Building the app, about a minute")
const next = "node_modules/next/dist/bin/next"
const built = spawnSync(process.execPath, [next, "build"], { env, encoding: "utf8" })
if (built.status) { console.error(built.stdout, built.stderr); await stop(1) }
console.log("3 of 3  Starting it")
running.push(spawn(process.execPath, ["test/local/stand-in.mjs"], { env: { ...env, SHOW_EMAILS: "1" }, stdio: ["ignore", "inherit", "ignore"] }), spawn(process.execPath, [next, "start", "-p", "3000"], { env, stdio: "ignore" }))
while (!(await busy(3000)) || !(await busy(54400))) await new Promise((r) => setTimeout(r, 300))
console.log(`
Open http://localhost:3000

  Salesperson    sales@koya.test       sales-local
  Approver       approver@koya.test    approver-local
  Sales manager  manager@koya.test     manager-local
  Admin          admin@koya.test       admin-local

Everything here is made up, the texts are fixed, and it starts afresh each time. No email is sent: for each one there is
an address below that shows it, with working buttons. Open an invitation in a private window.

The log is in logs/app.log, one line for each step. To see a failure, sign in as Admin, open Activity and choose
Failure drill. Ctrl+C stops the app.`)
