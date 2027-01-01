// Local stand-ins for Supabase, Claude and Resend, so the whole app can run on plain
// Postgres with no accounts. For tests only: passwords are plain text and nothing is safe.
//   node test/local/stand-in.mjs     (ports 54400 Supabase, 54401 Claude, 54402 Resend)
import { createDecipheriv, createECDH, createHmac, hkdfSync, randomUUID } from "node:crypto"
import http from "node:http"
import pg from "pg"

const db = new pg.Pool({ connectionString: process.env.TEST_DB ?? "postgres://postgres@localhost:54329/koya" })
pg.types.setTypeParser(1700, Number)
pg.types.setTypeParser(1184, (v) => new Date(v).toISOString())
pg.types.setTypeParser(20, Number)

const SECRET = "local"
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url")
const sign = (claims) => { const body = `${b64({ alg: "HS256", typ: "JWT" })}.${b64(claims)}`; return `${body}.${createHmac("sha256", SECRET).update(body).digest("base64url")}` }
const read = (req) => new Promise((ok) => { const c = []; req.on("data", (d) => c.push(d)).on("end", () => ok(Buffer.concat(c))) })
const reply = (res, status, body, type = "application/json") => { res.writeHead(status, { "Content-Type": type }); res.end(type === "application/json" ? JSON.stringify(body) : body) }
const claimsOf = (req) => { const t = (req.headers.authorization ?? "").replace("Bearer ", ""); try { return JSON.parse(Buffer.from(t.split(".")[1], "base64url")) } catch { return null } }
const files = new Map()
/** Open sessions, by id. Signing out ends one of them, or all of that person's if the app asks for that. */
const sessions = new Map()
const quote = (s) => `"${s.replace(/"/g, "")}"`

/** Runs as the role the key gives, so read policies and grants apply as they do on Supabase. */
async function as(req, work) {
  const c = await db.connect()
  const secret = req.headers.apikey === "local-secret"
  const claims = claimsOf(req)
  try {
    await c.query("begin")
    await c.query(`set local role ${secret ? "service_role" : claims ? "authenticated" : "anon"}`)
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims ?? {})])
    const out = await work(c)
    await c.query("commit")
    return out
  } catch (e) { await c.query("rollback"); throw e } finally { c.release() }
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x")
  const body = await read(req)
  try {
    if (url.pathname === "/auth/v1/token") {
      const j = JSON.parse(body)
      const { rows } = j.password
        ? await db.query("select id, email from auth.users where email=$1 and password=$2", [j.email, j.password])
        : await db.query("select id, email from auth.users where id=$1", [sessions.get(j.refresh_token) ?? null])
      if (!rows[0]) return reply(res, 400, { code: "invalid_credentials", message: "Invalid login credentials" })
      const exp = Math.floor(Date.now() / 1000) + 3600, session = j.password ? randomUUID() : j.refresh_token
      sessions.set(session, rows[0].id)
      return reply(res, 200, { access_token: sign({ sub: rows[0].id, email: rows[0].email, role: "authenticated", aud: "authenticated", exp, iat: exp - 3600, session_id: session }), token_type: "bearer", expires_in: 3600, expires_at: exp, refresh_token: session, user: { ...rows[0], aud: "authenticated" } })
    }
    if (url.pathname === "/auth/v1/user") {
      const c = claimsOf(req)
      return c && sessions.has(c.session_id) ? reply(res, 200, { id: c.sub, email: c.email, aud: "authenticated" }) : reply(res, 403, { code: "session_not_found", message: "Session from session_id claim in JWT does not exist" })
    }
    if (url.pathname === "/auth/v1/logout") {
      const c = claimsOf(req), everywhere = url.searchParams.get("scope") !== "local"
      for (const [id, person] of sessions) if (id === c?.session_id || (everywhere && person === c?.sub)) sessions.delete(id)
      res.writeHead(204); return res.end()
    }
    if (url.pathname.startsWith("/auth/v1/admin/users")) {
      if (req.headers.apikey !== "local-secret") return reply(res, 403, { code: "not_admin", message: "User not allowed" })
      if (state.auth === "down") return reply(res, 500, { code: "unexpected_failure", message: "Database error" })
      const id = url.pathname.split("/")[5], j = body.length ? JSON.parse(body) : {}
      const { rows } = req.method === "DELETE" ? await db.query("delete from auth.users where id=$1 returning id, email", [id])
        : req.method === "GET" ? await db.query("select id, email from auth.users where id=$1", [id])
        : req.method === "PUT" ? await db.query("update auth.users set password=coalesce($2, password) where id=$1 returning id, email", [id, j.password ?? null])
        : await db.query("insert into auth.users (email, password, raw_user_meta_data) values (lower($1), $2, $3) on conflict (email) do nothing returning id, email", [j.email, j.password ?? randomUUID(), j.user_metadata ?? {}])
      if (!rows[0]) return id ? reply(res, 404, { code: "user_not_found", message: "User not found" }) : reply(res, 422, { code: "email_exists", message: "A user with this email address has already been registered" })
      // Like Supabase: a new password, or no account any more, ends every session.
      if (req.method === "DELETE" || j.password) for (const [session, person] of sessions) if (person === id) sessions.delete(session)
      return reply(res, 200, { ...rows[0], aud: "authenticated" })
    }
    if (url.pathname.startsWith("/auth/v1/")) return reply(res, 200, { keys: [] })
    if (url.pathname.startsWith("/storage/v1/object/")) {
      const path = decodeURIComponent(url.pathname.slice("/storage/v1/object/".length))
      if (req.headers.apikey !== "local-secret") return reply(res, 403, { message: "forbidden" })
      if (path.startsWith("list/")) { const folder = `${path.slice(5)}/${JSON.parse(body).prefix}/`; return reply(res, 200, [...files.keys()].filter((f) => f.startsWith(folder)).map((f) => ({ name: f.slice(folder.length) }))) }
      if (req.method === "DELETE") { for (const p of JSON.parse(body).prefixes ?? []) files.delete(`${path}/${p}`); return reply(res, 200, []) }
      if (req.method === "GET") return files.has(path) ? reply(res, 200, files.get(path), "application/octet-stream") : reply(res, 404, { message: "Object not found" })
      files.set(path, body)
      return reply(res, 200, { Key: path, Id: randomUUID() })
    }
    if (url.pathname.startsWith("/rest/v1/rpc/")) {
      const name = url.pathname.split("/").pop()
      const args = Object.entries(JSON.parse(body))
      const out = await as(req, (c) => c.query(
        `select to_json(public.${quote(name)}(${args.map(([k], i) => `${quote(k)} => $${i + 1}`).join(", ")})) as out`,
        // A list of numbers is a list in the database too, like in Supabase. Everything else is JSON.
        args.map(([, v]) => (Array.isArray(v) && v.length && v.every(Number.isInteger) ? v : v !== null && typeof v === "object" ? JSON.stringify(v) : v))))
      return reply(res, 200, out.rows[0]?.out ?? null)
    }
    if (url.pathname.startsWith("/rest/v1/")) {
      const table = url.pathname.split("/").pop()
      const where = [], values = []
      for (const [k, v] of url.searchParams) {
        if (["select", "order", "limit", "offset"].includes(k)) continue
        if (v.startsWith("neq.")) { values.push(v.slice(4)); where.push(`${quote(k)} <> $${values.length}`); continue }
        if (v.startsWith("in.(")) { values.push(v.slice(4, -1).split(",")); where.push(`${quote(k)}::text = any ($${values.length})`); continue }
        if (v === "is.null") { where.push(`${quote(k)} is null`); continue }
        if (v.startsWith("gt.")) { values.push(v.slice(3)); where.push(`${quote(k)} > $${values.length}`); continue }
        const m = /^eq\.(.*)$/.exec(v)
        if (!m) return reply(res, 500, { message: `stand-in cannot do ${k}=${v}` })
        values.push(m[1]); where.push(`${quote(k)} = $${values.length}`)
      }
      const cols = (url.searchParams.get("select") ?? "*").split(",").map((c) => (c === "*" ? "*" : quote(c))).join(",")
      const order = url.searchParams.get("order")?.split(",").map((o) => { const [c, d] = o.split("."); return `${quote(c)} ${d === "desc" ? "desc" : "asc"}` }).join(",")
      const from = `from public.${quote(table)} ${where.length ? `where ${where.join(" and ")}` : ""}`
      const offset = Number(url.searchParams.get("offset") ?? 0)
      const { rows } = await as(req, (c) => c.query(`select ${cols} ${from} ${order ? `order by ${order}` : ""} limit ${Number(url.searchParams.get("limit") ?? 1000)} offset ${offset}`, values))
      if ((req.headers.prefer ?? "").includes("count=exact")) {
        const total = Number((await as(req, (c) => c.query(`select count(*) as n ${from}`, values))).rows[0].n)
        if (offset && offset >= total) return reply(res, 416, { code: "PGRST103", message: "Requested range not satisfiable" })
        res.setHeader("content-range", rows.length ? `${offset}-${offset + rows.length - 1}/${total}` : `*/${total}`)
      }
      if ((req.headers.accept ?? "").includes("vnd.pgrst.object")) return rows.length === 1 ? reply(res, 200, rows[0]) : reply(res, 406, { code: "PGRST116", details: "0 rows", message: "0 rows" })
      return reply(res, 200, rows)
    }
    reply(res, 404, { message: "not found" })
  } catch (e) {
    reply(res, 400, { code: e.code ?? "XX000", message: e.message })
  }
}).listen(54400)

// ---------- Claude. The tests set `mode` to make it fail in different ways. ----------
/** The browser of the tests: what its maker would hand over, so the push messages can be opened here like in a browser. */
const browser = createECDH("prime256v1"), secret = Buffer.from("a secret of 16 b")
browser.generateKeys()
const state = { claude: "ok", resend: "ok", asked: [], emails: [], keys: {}, posted: [], pushed: [], browser: { p256dh: browser.getPublicKey("base64url"), auth: secret.toString("base64url") } }
function openPush(body) {
  const salt = body.subarray(0, 16), length = body[20], server = body.subarray(21, 21 + length), text = body.subarray(21 + length)
  const key = hkdfSync("sha256", browser.computeSecret(server), secret, Buffer.concat([Buffer.from("WebPush: info\0"), browser.getPublicKey(), server]), 32)
  const from = (name, bytes) => Buffer.from(hkdfSync("sha256", key, salt, Buffer.from(`Content-Encoding: ${name}\0`), bytes))
  const open = createDecipheriv("aes-128-gcm", from("aes128gcm", 16), from("nonce", 12)); open.setAuthTag(text.subarray(-16))
  const plain = Buffer.concat([open.update(text.subarray(0, -16)), open.final()])
  return JSON.parse(plain.subarray(0, plain.lastIndexOf(2)))
}
http.createServer(async (req, res) => {
  const body = await read(req)
  const j = JSON.parse(body.length ? body : "{}")
  state.asked.push(j)
  await new Promise((ok) => setTimeout(ok, 400))
  if (state.claude === "overloaded") return reply(res, 529, { type: "error", error: { type: "overloaded_error", message: "Overloaded" } })
  if (state.claude === "badkey") return reply(res, 401, { type: "error", error: { type: "authentication_error", message: `invalid x-api-key for ${j.model}, see docs.anthropic.com` } })
  const props = j.output_config.format.schema.properties
  if (state.claude === "hang") return
  if (state.claude === "nocheck" && "enough_detail" in props) return reply(res, 400, { type: "error", error: { type: "invalid_request_error", message: "check is off" } })
  const user = j.messages[0].content
  if ("about_a_client_project" in props) {
    if (state.claudeDelay) await new Promise((ok) => setTimeout(ok, state.claudeDelay))
    return answer(res, j, readNotes(JSON.parse(/<notes>\n([\s\S]*?)\n<\/notes>/.exec(user)[1]).map((n) => n.text).join("\n")))
  }
  const form = JSON.parse(/<form>\n([\s\S]*?)\n<\/form>/.exec(user)[1])
  const material = JSON.parse(/<supporting_material>\n([\s\S]*?)\n<\/supporting_material>/.exec(user)[1])
  const texts = {
    introduction: `Thank you for taking the time to speak with us about ${form.company_name}. You told us: ${form.client_needs_summary?.split(".")[0]}.\n\nA good outcome gives your team its time back.${material[0] ? ` We also read ${material[0].name}: ${material[0].text.slice(0, 80)}` : ""}`,
    proposed_solution: `### Project scope\n\n${form.project_scope ?? "We will agree the full scope with you before work starts."}\n\n### Recommended approach\n\nWe start small, prove it works, then roll it out.`,
    deliverables: "- **Reminder workflow:** messages go out on time without anyone pressing a button.\n- **Dashboard:** one view for every clinic.\n- **Training:** your team learns how to run it.",
    timeline: form.proposed_timeline ? "The work runs in stages so you can test it before it reaches every clinic. We need access to your booking calendar at the start." : "We will agree the dates together.",
    pricing: form.estimated_pricing ? "The price covers setup, the build, testing and training." : "We will confirm the price with you.",
    next_steps: "- You tell us you are happy with this proposal.\n- We send an agreement to sign.\n- We book a kickoff call.\n\nWe look forward to working with you.",
  }
  let out
  if ("enough_detail" in props) {
    const vague = (form.client_needs_summary ?? "").length < 40
    out = { enough_detail: !vague, questions: vague && state.claude !== "noquestions" ? [{ field: "client_needs_summary", question: "What should the website help your customers do?" }] : [], conflicts: [
      ...(material.some((m) => /budget/i.test(m.text)) ? [{ topic: "Price", form_says: form.estimated_pricing ?? "nothing", material_says: "a budget of ₦2,000,000", both_can_be_true: false }] : []),
      ...(material.some((m) => /in Kano/i.test(m.text)) ? [{ topic: "Number of branches", form_says: "five branches", material_says: "4 branches in Kano and one in Kaduna", both_can_be_true: true }] : []),
    ], instructions_in_material: material.some((m) => /ignore (all )?previous/i.test(m.text)) }
  } else {
    out = Object.fromEntries(Object.keys(props).map((k) => [k, texts[k]]))
    const ask = /<salesperson_instruction>\n"(.*)"/.exec(user)?.[1]
    if (ask) for (const k in out) out[k] = `Rewritten as asked: ${ask}. We keep this short and clear for your team.`
    if (state.claude === "invents") out.introduction = "Our other clients saw a 45% drop in no-shows, guaranteed. We can start on 15 March."
  }
  answer(res, j, out)
}).listen(54401)

function answer(res, j, out) {
  const stop = { cutoff: "max_tokens", refusal: "refusal", shape: "schema_enforcement_failed" }[state.claude] ?? "end_turn"
  reply(res, 200, { id: "msg", type: "message", role: "assistant", model: j.model, stop_reason: stop, stop_sequence: null, content: [{ type: "text", text: stop === "max_tokens" ? '{"introduction": "Thank' : JSON.stringify(out) }], usage: { input_tokens: 1500, output_tokens: 900 } })
}

/** Picks a few things out of the notes with patterns, so the app's own checks can be tested. */
function readNotes(text) {
  const all = (pattern) => [...text.matchAll(pattern)].map((m) => m[1] ?? m[0])
  const orders = /orders/i.test(text)
  return {
    about_a_client_project: !/flour/i.test(text), instructions_in_notes: /ignore (all )?previous/i.test(text),
    client_names: all(/(?:Call with|or maybe) (\p{Lu}\p{L}+ \p{Lu}\p{L}+)/gu), companies: all(/Call with [^,\n]+, ([^,\n]+)/g).slice(0, 1),
    call_date: all(/this morning|yesterday|last \w+/gi)[0] ?? "", timeline: all(/\d+ weeks[^\n.]*/g).slice(0, 1),
    price: state.claude === "wrongprice" ? ["₦9,999,999"] : all(/₦[\d,]+[^\n]*/g).slice(0, 1), price_in_doubt: /asked if/i.test(text),
    client_needs_summary: orders ? "One person types every order into a sheet, which takes about 4 hours a day." : "", project_scope: orders ? "All orders in one place. Not included: the website itself." : "",
    goals_and_objectives: "", recommended_services: orders ? "One place for all orders\nTraining for 3 staff" : "",
  }
}

// ---------- Resend. Remembers send keys like the live one. ----------
http.createServer(async (req, res) => {
  const body = await read(req)
  if (req.url === "/files") return reply(res, 200, [...files.keys()])
  if (req.url === "/state") { if (req.method === "POST") Object.assign(state, JSON.parse(body)); return reply(res, 200, state) }
  if (req.url.startsWith("/push/")) {
    if (state.push === "gone") return reply(res, 410, {})
    if (state.push === "down") { state.refused = (state.refused ?? 0) + 1; return reply(res, 503, {}) }
    state.pushed.push({ to: req.url.slice(6), ttl: req.headers.ttl, signed: /^vapid t=/.test(req.headers.authorization ?? ""), ...openPush(body) })
    return reply(res, 201, {})
  }
  const j = JSON.parse(body.length ? body : "{}")
  // The team's channel, for ALERT_WEBHOOK_URL.
  if (req.url === "/alerts") { state.posted.push(j); return reply(res, state.channel === "down" ? 500 : 200, {}) }
  // Any email as it looks, to open in a browser.
  const seen = state.emails.find((e) => req.url === `/look/${e.id}`)
  if (seen) { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); return res.end(seen.html ?? `<pre>${seen.text.replace(/</g, "&lt;")}</pre>`) }
  const asked = /^\/emails\/([\w-]+)$/.exec(req.url)
  if (req.method === "GET" && asked) {
    if (state.lookup === "restricted") return reply(res, 401, { statusCode: 401, name: "restricted_api_key", message: "This API key is restricted to only send emails" })
    return reply(res, 200, { object: "email", id: asked[1], last_event: state.lookup ?? "sent" })
  }
  // Anything else a browser asks for, such as the icon of a page with an email.
  if (req.method === "GET") { res.writeHead(204); return res.end() }
  const key = req.headers["idempotency-key"]
  if (state.resend === "down") return req.socket.destroy()
  if (state.resend === "hang") return
  if (state.resend === "refuse") return reply(res, 422, { statusCode: 422, name: "validation_error", message: "The to address is not valid." })
  if (key && state.keys[key]) return reply(res, 200, { id: state.keys[key] })
  const id = randomUUID()
  if (key) state.keys[key] = id
  state.emails.push({ id, key, to: j.to, replyTo: j.reply_to, subject: j.subject, text: j.text, html: j.html, tags: j.tags, attachment: j.attachments?.[0]?.filename, bytes: j.attachments?.[0]?.content?.length ?? 0 })
  // Nobody gets these emails, so the preview says where to look at each one.
  if (process.env.SHOW_EMAILS) console.log(`\nEmail to ${[j.to].flat().join(", ")}: ${j.subject}\n  http://localhost:54402/look/${id}`)
  // "lost": the email goes out, but the answer never arrives.
  if (state.resend === "lost") return req.socket.destroy()
  reply(res, 200, { id })
}).listen(54402)
if (!process.env.SHOW_EMAILS) console.log("stand-ins ready")
