import { readdirSync, readFileSync } from "node:fs"
import pg from "pg"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { openFailure } from "@/lib/dashboard"
import { priceFields, tidyPrice, topOf } from "@/lib/proposal/price"

/** The rules in the migration, on a real Postgres. Needs one on port 54329. */
const base = process.env.TEST_PG ?? "postgres://postgres@localhost:54329"
let db: pg.Client
let sales: string, other: string, boss: string, boss2: string, stranger: string, manager: string, admin: string

const intake = {
  client_name: "Amara Nwosu", client_email: " Amara@Example.com ", company_name: "Palmgrove", date_of_call: "2026-12-28", salesperson_name: "Tunde",
  client_needs_summary: "They need reminders for three clinics.", project_scope: "SMS", goals_and_objectives: "Fewer no-shows",
  recommended_services: "Workflow", proposed_timeline: "6 weeks", estimated_pricing: "₦3,200,000",
}
const SIX = { introduction: "a", proposed_solution: "b", deliverables: "c", timeline: "d", pricing: "e", next_steps: "f" }

const call = async (fn: string, ...args: unknown[]) =>
  (await db.query(`select public.${fn}(${args.map((_, i) => `$${i + 1}`).join(",")}) as out`,
    args.map((a) => (a && typeof a === "object" ? JSON.stringify(a) : a)))).rows[0].out
const row = async (sql: string, ...args: unknown[]) => (await db.query(sql, args)).rows[0]
const refuses = (work: Promise<unknown>, message: RegExp) => expect(work).rejects.toThrow(message)

async function draft(values: object = intake) {
  const id = await call("create_proposal", sales, values)
  const run = await call("begin_run", sales, id, "draft")
  await call("save_run", sales, id, run, SIX, null)
  return id as string
}
const status = async (id: string) => (await row("select status from proposals where id=$1", id)).status
const rev = async (id: string) => (await row("select revision from proposals where id=$1", id)).revision
const submit = async (id: string) => call("submit_proposal", sales, id, await rev(id), 0)
const decide = async (id: string, decision = "approved", comment = "", who = boss) => call("decide_proposal", who, id, await rev(id), decision, comment, true)
async function approved() {
  const id = await draft()
  await submit(id)
  const delivery = await decide(id)
  await call("set_pdf", delivery, boss, "x.pdf", null)
  return { id, delivery }
}
const allow = () => call("add_client", admin, "Amara Nwosu", "Palmgrove", "amara@example.com")
const clients = async () => (await db.query("select client_name, company_name, email from clients order by company_name, email")).rows
const dropClient = async () => call("remove_client", admin, (await row("select id from clients where email='amara@example.com'")).id)

const migrate = async (to: pg.Client, which: (file: string) => boolean) => {
  for (const file of readdirSync("supabase/migrations").sort().filter(which)) await to.query(readFileSync(`supabase/migrations/${file}`, "utf8"))
}
/** A new, empty database, with what Supabase has before the first migration. */
async function database(name: string) {
  const root = new pg.Client(`${base}/postgres`)
  await root.connect()
  await root.query(`drop database if exists ${name}`)
  await root.query(`create database ${name}`)
  await root.end()
  const made = new pg.Client(`${base}/${name}`)
  await made.connect()
  await made.query(readFileSync("test/local/supabase-stub.sql", "utf8"))
  return made
}

beforeAll(async () => {
  db = await database("koya_test")
  await migrate(db, () => true)
  const user = async (email: string) => (await row("insert into auth.users(email, raw_user_meta_data) values ($1, $2) returning id", email, { full_name: email.split("@")[0] })).id
  sales = await user("sales@koya.test"); other = await user("other@koya.test"); boss = await user("boss@koya.test"); boss2 = await user("boss2@koya.test")
  stranger = await user("stranger@koya.test")
  await db.query("update profiles set role='approver' where id in ($1,$2)", [boss, boss2])
  manager = await user("manager@koya.test"); admin = await user("admin@koya.test")
  await db.query("update profiles set role='sales_manager' where id=$1", [manager])
  await db.query("update profiles set role='admin' where id=$1", [admin])
  await db.query("update profiles set role='salesperson' where id in ($1,$2)", [sales, other])
})
afterAll(() => db.end())
const ONE_STAGE = [{ name: "Review", from: null, people: null }]
beforeEach(async () => {
  await db.query("truncate proposals, clients, ai_calls, events, failure_drills cascade")
  await db.query("update approval_flow set stages=$1, version=1", [JSON.stringify(ONE_STAGE)])
})
/** Who was asked to decide the stage a proposal is in, in the order they were asked. */
const asked = async (id: string) => (await db.query("select a.user_id from approval_asks a join proposals p on p.id=a.proposal_id and p.round=a.round and p.stage=a.stage where p.id=$1 order by a.asked_at", [id])).rows.map((r) => r.user_id as string)

const as = async (who: string | null, sql: string) => {
  await db.query("begin")
  try {
    await db.query(`set local role ${who ? "authenticated" : "anon"}`)
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: who })])
    return (await db.query(sql)).rows
  } finally { await db.query("rollback") }
}

describe("reading and writing directly", () => {
  it("lets a salesperson read only their own proposals, and approvers all", async () => {
    await draft()
    expect(await as(sales, "select id from proposals")).toHaveLength(1)
    expect(await as(other, "select id from proposals")).toHaveLength(0)
    expect(await as(other, "select id from section_versions")).toHaveLength(0)
    expect(await as(other, "select id from events")).toHaveLength(0)
    expect(await as(boss, "select id from proposals")).toHaveLength(1)
  })
  it("shows another salesperson nothing of a proposal, in any table, and the approver everything", async () => {
    const a = await approved()
    await call("log_ai_call", sales, a.id, "draft", "m", 1, 1, 0.01, true, null, 5)
    await call("reopen_proposal", sales, a.id)
    await call("add_material", sales, a.id, crypto.randomUUID(), "paste", "Notes", null, "private notes", null)
    for (const t of ["proposals", "materials", "section_versions", "current_sections", "approvals", "deliveries", "ai_calls", "events"]) {
      const seen = async (who: string) => (await as(who, `select 1 from ${t}`)).length > 0
      expect([t, await seen(sales), await seen(other), await seen(boss)]).toEqual([t, true, false, true])
    }
  })
  it("does not tell signed-in people which model was used, only what it cost", async () => {
    const id = await draft()
    await call("log_ai_call", sales, id, "draft", "some-model", 1, 1, 0.01, true, null, 5)
    expect(Number((await as(sales, `select cost_usd from ai_calls where proposal_id = '${id}'`))[0].cost_usd)).toBe(0.01)
    for (const who of [sales, boss, admin]) for (const secret of ["model", "error", "*"]) await refuses(as(who, `select ${secret} from ai_calls`), /permission denied/)
  })
  it("keeps files private: both stores are closed, and nobody has a rule that opens them", async () => {
    expect((await db.query("select id, public from storage.buckets order by id")).rows).toEqual([{ id: "materials", public: false }, { id: "proposal-pdfs", public: false }])
    expect((await db.query("select 1 from pg_policies where schemaname = 'storage'")).rows).toEqual([])
  })
  it("gives an account without a role nothing at all", async () => {
    await draft()
    for (const t of ["profiles", "proposals", "section_versions", "clients", "roles", "events", "ai_calls", "deliveries"]) expect(await as(stranger, `select 1 from ${t}`)).toHaveLength(0)
    await refuses(call("create_proposal", stranger, intake), /no role yet/)
    await refuses(call("add_client", stranger, "A", "B", "a@b.co"), /no role yet/)
  })
  it("ends access to their own proposals when someone's role is taken away", async () => {
    await draft()
    expect(await as(sales, "select 1 from section_versions")).toHaveLength(6)
    await db.query("update profiles set role=null where id=$1", [sales])
    try {
      for (const t of ["proposals", "section_versions", "events", "ai_calls"]) expect(await as(sales, `select 1 from ${t}`)).toHaveLength(0)
    } finally { await db.query("update profiles set role='salesperson' where id=$1", [sales]) }
  })
  it("blocks signed-out visitors from every table", async () => {
    for (const t of ["profiles", "proposals", "materials", "section_versions", "current_sections", "approvals", "deliveries", "clients", "roles", "ai_calls", "events", "failure_drills"]) {
      await refuses(as(null, `select * from ${t}`), /permission denied/)
    }
  })
  it("blocks signed-in people from changing anything or calling the functions", async () => {
    const id = await draft()
    await refuses(as(sales, `update proposals set status='approved' where id='${id}'`), /permission denied/)
    await refuses(as(sales, `update profiles set role='approver'`), /permission denied/)
    await refuses(as(sales, `insert into clients (client_name, company_name, email, saved_by) values ('A','B','a@b.co','${sales}')`), /permission denied/)
    await refuses(as(sales, `update roles set permissions = (select permissions from roles where key='admin')`), /permission denied/)
    await refuses(as(sales, `select decide_proposal('${boss}','${id}',1,'approved','')`), /permission denied/)
    await refuses(as(sales, `select client_page('x')`), /permission denied/)
    await refuses(as(sales, `select private.snapshot('${id}')`), /permission denied/)
  })
  it("leaves no public function open to browsers", async () => {
    const { rows } = await db.query(`select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='public' and (has_function_privilege('anon',p.oid,'execute') or has_function_privilege('authenticated',p.oid,'execute'))`)
    expect(rows).toEqual([])
  })
})

describe("writing", () => {
  it("keeps other sections untouched when one is regenerated, and restores old text", async () => {
    const id = await draft()
    const before = (await db.query("select section, content, version from current_sections where proposal_id=$1 and section<>'timeline' order by section", [id])).rows
    const run = await call("begin_run", sales, id, "timeline")
    await call("save_run", sales, id, run, { timeline: "new" }, "shorter")
    const after = (await db.query("select section, content, version from current_sections where proposal_id=$1 and section<>'timeline' order by section", [id])).rows
    expect(after).toEqual(before)
    expect((await row("select content, version from current_sections where proposal_id=$1 and section='timeline'", id))).toEqual({ content: "new", version: 2 })
    await call("restore_section", sales, id, "timeline", 2, 1)
    expect((await row("select content, version from current_sections where proposal_id=$1 and section='timeline'", id))).toEqual({ content: "d", version: 3 })
  })
  it("refuses a rewrite that returns the wrong section", async () => {
    const id = await draft()
    const run = await call("begin_run", sales, id, "timeline")
    await refuses(call("save_run", sales, id, run, { pricing: "x" }, null), /could not be used/)
    await refuses(call("save_run", sales, id, run, { timeline: "x", pricing: "y" }, null), /could not be used/)
  })
  it("allows one run at a time, and drops text from a replaced run", async () => {
    const id = await call("create_proposal", sales, intake)
    const first = await call("begin_run", sales, id, "draft")
    await refuses(call("begin_run", sales, id, "draft"), /is being written/)
    await refuses(call("update_intake", sales, id, { ...intake, company_name: "X" }, 1), /is being written/)
    await db.query("update proposals set run_started_at = now() - interval '5 minutes' where id=$1", [id])
    await call("begin_run", sales, id, "draft")
    await refuses(call("save_run", sales, id, first, SIX, null), /A newer draft was started/)
  })
  it("keeps inputs and sections when a run fails", async () => {
    const id = await draft()
    const run = await call("begin_run", sales, id, "draft")
    await call("fail_run", sales, id, run, "ai", "The AI is busy", "529")
    const p = await row("select status, run_id, last_error from proposals where id=$1", id)
    expect(p.run_id).toBeNull()
    expect(p.last_error.message).toBe("The AI is busy")
    expect((await row("select count(*)::int n from current_sections where proposal_id=$1", id)).n).toBe(6)
    expect((await row("select level from events where type='ai.failed'")).level).toBe("error")
  })
  it("needs the basics before Claude starts, and stops at the daily limits", async () => {
    const id = await call("create_proposal", sales, { ...intake, client_needs_summary: " " })
    await refuses(call("begin_run", sales, id, "draft"), /summary of their needs/)
    const ok = await call("create_proposal", sales, intake)
    await db.query("insert into ai_calls(actor_id,purpose,model,ok) select $1,'draft','m',true from generate_series(1,120)", [sales])
    await refuses(call("begin_run", sales, ok, "draft"), /limit of 120/)
    await db.query("truncate ai_calls")
    await db.query("insert into ai_calls(actor_id,purpose,model,ok,cost_usd) values ($1,'draft','m',true,5)", [other])
    await refuses(call("begin_run", sales, ok, "draft"), /daily limit for writing/)
  })
  it("refuses an edit made over someone else's newer version", async () => {
    const id = await draft()
    await call("edit_section", sales, id, "pricing", 1, "mine")
    await refuses(call("edit_section", sales, id, "pricing", 1, "stale tab"), /changed since you opened it/)
    await refuses(call("update_intake", sales, id, { ...intake, company_name: "X" }, 1), /another tab/)
  })
  it("marks sections as out of date when the inputs change", async () => {
    const id = await draft()
    const h = async () => (await row("select p.inputs_hash = c.inputs_hash as same from proposals p join current_sections c on c.proposal_id=p.id where p.id=$1 and section='pricing'", id)).same
    expect(await h()).toBe(true)
    await call("update_intake", sales, id, { ...intake, estimated_pricing: "₦1" }, await rev(id))
    expect(await h()).toBe(false)
    const m = crypto.randomUUID()
    await call("update_intake", sales, id, intake, await rev(id))
    expect(await h()).toBe(true)
    // Claude never sees the address, so correcting it changes nothing that was written.
    await call("update_intake", sales, id, { ...intake, client_email: "new@example.com" }, await rev(id))
    expect(await h()).toBe(true)
    // An old text that is brought back is still marked as written from the old inputs.
    await call("edit_section", sales, id, "pricing", 1, "by hand")
    await call("update_intake", sales, id, { ...intake, estimated_pricing: "₦2" }, await rev(id))
    await call("restore_section", sales, id, "pricing", 2, 1)
    expect(await h()).toBe(false)
    await call("update_intake", sales, id, intake, await rev(id))
    expect(await h()).toBe(true)
    await call("add_material", sales, id, m, "paste", "Notes", null, "some notes", null)
    expect(await h()).toBe(false)
    await refuses(call("add_material", sales, id, crypto.randomUUID(), "paste", "Big", null, "x".repeat(60000), null), /limit is 60,000/)
  })
})

describe("approval", () => {
  it("lists what is still to confirm and blocks approval", async () => {
    const id = await draft({ ...intake, estimated_pricing: "", proposed_timeline: "  " })
    await refuses(submit(id), /Still to confirm: timeline, pricing/)
  })
  it("locks the text while it is being reviewed", async () => {
    const id = await draft()
    await submit(id)
    await refuses(call("edit_section", sales, id, "pricing", 1, "x"), /with the approver/)
    await refuses(call("update_intake", sales, id, { ...intake, estimated_pricing: "₦1" }, await rev(id)), /with the approver/)
    await call("withdraw_proposal", sales, id)
    await call("edit_section", sales, id, "pricing", 1, "x")
  })
  it("refuses a salesperson, and an approver on their own proposal", async () => {
    const id = await draft()
    await submit(id)
    await refuses(decide(id, "approved", "", sales), /cannot approve proposals/)
    await db.query("update profiles set role='approver' where id=$1", [sales])
    await refuses(decide(id, "approved", "", sales), /cannot approve your own/)
    await db.query("update profiles set role='salesperson' where id=$1", [sales])
  })
  it("counts the first decision when two approvers act", async () => {
    const id = await draft()
    await submit(id)
    const r = await rev(id)
    await call("decide_proposal", boss, id, r, "approved", "", true)
    await refuses(call("decide_proposal", boss2, id, r, "changes_requested", "no"), /boss already approved/)
    await refuses(call("withdraw_proposal", sales, id), /already decided/)
  })
  it("needs a comment to ask for changes, and returns it to draft", async () => {
    const id = await draft()
    await submit(id)
    await refuses(decide(id, "changes_requested", " "), /what needs to change/)
    await decide(id, "changes_requested", "Shorter please")
    expect((await row("select status from proposals where id=$1", id)).status).toBe("draft")
  })
  it("needs the approval again after any edit", async () => {
    const { id, delivery } = await approved()
    await refuses(call("edit_section", sales, id, "pricing", 1, "x"), /Edit proposal first/)
    await call("reopen_proposal", sales, id)
    expect((await call("begin_send", sales, id, delivery)).code).toBe("not_approved")
  })
})

describe("sending", () => {
  it("refuses without approval, without a saved client, or without a PDF, and logs each refusal", async () => {
    const id = await draft()
    expect((await call("begin_send", sales, id, crypto.randomUUID())).code).toBe("not_approved")
    const a = await approved()
    await dropClient()
    expect((await call("begin_send", sales, a.id, a.delivery)).code).toBe("client")
    await allow()
    await db.query("update deliveries set pdf_path=null where id=$1", [a.delivery])
    expect((await call("begin_send", sales, a.id, a.delivery)).code).toBe("pdf")
    expect((await row("select count(*)::int n from events where type='email.refused' and level='error'")).n).toBe(3)
    expect((await row("select status from proposals where id=$1", a.id)).status).toBe("approved")
  })
  it("matches addresses whatever the capitals or spaces", async () => {
    await call("add_client", admin, "Amara Nwosu", " PALMGROVE ", "  AMARA@example.COM ")
    const a = await approved()
    expect((await call("begin_send", sales, a.id, a.delivery)).ok).toBe(true)
  })
  it("refuses a client removed after approval, even if another company has the same address", async () => {
    await call("add_client", admin, "Amara Nwosu", "Lantern Books", "amara@example.com")
    const a = await approved()
    await call("remove_client", admin, (await row("select id from clients where company_name='Palmgrove'")).id)
    expect((await call("begin_send", sales, a.id, a.delivery)).code).toBe("client")
  })
  it("refuses if the content no longer matches what was approved", async () => {
    await allow()
    const a = await approved()
    await db.query("update proposals set intake = intake || '{\"estimated_pricing\":\"₦1\"}' where id=$1", [a.id])
    expect((await call("begin_send", sales, a.id, a.delivery)).code).toBe("changed")
  })
  it("blocks a second send while one is running, and keeps the key if the result is unknown", async () => {
    await allow()
    const a = await approved()
    const one = await call("begin_send", sales, a.id, a.delivery)
    expect((await call("begin_send", sales, a.id, a.delivery)).code).toBe("in_progress")
    await db.query("update deliveries set last_attempt_at = now() - interval '1 minute' where id=$1", [a.delivery])
    const two = await call("begin_send", sales, a.id, a.delivery)
    expect(two.key).toBe(one.key)
    await call("finish_send", sales, a.delivery, "sent", "re_1", null, null)
    expect((await call("begin_send", sales, a.id, a.delivery)).code).toBe("already_sent")
  })
  it("uses a new key after a definite refusal", async () => {
    await allow()
    const a = await approved()
    const one = await call("begin_send", sales, a.id, a.delivery)
    await call("finish_send", sales, a.delivery, "rejected", null, "Refused", "422")
    expect((await row("select status from proposals where id=$1", a.id)).status).toBe("delivery_failed")
    const two = await call("begin_send", sales, a.id, a.delivery)
    expect(two.ok).toBe(true)
    expect(two.key).not.toBe(one.key)
  })
  it("asks for a manual check when an unknown send is older than Resend remembers", async () => {
    await allow()
    const a = await approved()
    const one = await call("begin_send", sales, a.id, a.delivery)
    await db.query("update deliveries set first_attempt_at = now() - interval '2 days', last_attempt_at = now() - interval '2 days' where id=$1", [a.delivery])
    expect((await call("begin_send", sales, a.id, a.delivery)).code).toBe("check_resend")
    // Someone looked in Resend and it never went out: now it can be sent again with a new key, or edited.
    await call("settle_send", sales, a.id, a.delivery, false)
    expect(await status(a.id)).toBe("delivery_failed")
    expect((await call("begin_send", sales, a.id, a.delivery)).key).not.toBe(one.key)
  })
  it("lets an old unclear send that never went out be edited instead of sent again", async () => {
    await allow()
    const a = await approved()
    await call("begin_send", sales, a.id, a.delivery)
    await db.query("update deliveries set first_attempt_at = now() - interval '2 days', last_attempt_at = now() - interval '2 days'")
    await refuses(call("reopen_proposal", sales, a.id), /may already be on its way/)
    await call("settle_send", sales, a.id, a.delivery, false)
    await call("reopen_proposal", sales, a.id)
    expect(await status(a.id)).toBe("draft")
  })
  it("starts a second email without the dates of the one that bounced", async () => {
    await allow()
    const a = await approved()
    await call("begin_send", sales, a.id, a.delivery)
    await call("finish_send", sales, a.delivery, "sent", "re_1", null, null)
    await call("record_email_event", "re_1", null, "delivered", "w1", null)
    await db.query("update deliveries set sent_at = now() - interval '9 days', delivered_at = now() - interval '9 days', last_checked_at = now()")
    await call("record_email_event", "re_1", null, "bounced", "w2", "Mailbox full")
    await call("begin_send", sales, a.id, a.delivery)
    await call("finish_send", sales, a.delivery, "sent", "re_2", null, null)
    expect(await row("select sent_at > now() - interval '1 minute' fresh, delivered_at, complained_at from deliveries")).toEqual({ fresh: true, delivered_at: null, complained_at: null })
    expect(await call("take_delivery_checks", 5)).toEqual(["re_2"])
  })
  it("does not let two sends at the same moment both take the last place of the day", async () => {
    await allow()
    const a = await approved(), b = await approved()
    await db.query("insert into events(type,summary) select 'email.attempt','x' from generate_series(1,24)")
    const pool = new pg.Pool({ connectionString: `${base}/koya_test`, max: 2 })
    const [one, two] = [await pool.connect(), await pool.connect()]
    await one.query("begin")
    const first = (await one.query("select begin_send($1,$2,$3) as out", [sales, a.id, a.delivery])).rows[0].out
    const second = two.query("select begin_send($1,$2,$3) as out", [sales, b.id, b.delivery])
    await new Promise((ok) => setTimeout(ok, 200))
    await one.query("commit")
    expect([first.ok, (await second).rows[0].out.code]).toEqual([true, "limit"])
    one.release(); two.release(); await pool.end()
  })
  it("will not let anyone edit while an email may be on its way", async () => {
    await allow()
    const a = await approved()
    await call("begin_send", sales, a.id, a.delivery)
    await refuses(call("reopen_proposal", sales, a.id), /may already be on its way/)
  })
  it("counts runs that are still going towards the daily limit", async () => {
    await db.query("insert into ai_calls(actor_id,purpose,model,ok) select $1,'draft','m',true from generate_series(1,118)", [sales])
    const [one, two, three] = [await call("create_proposal", sales, intake), await call("create_proposal", sales, intake), await call("create_proposal", sales, intake)]
    await call("begin_run", sales, one, "draft")
    await call("begin_run", sales, two, "draft")
    await refuses(call("begin_run", sales, three, "draft"), /limit of 120/)
  })
  it("stops at 25 emails a day", async () => {
    await allow()
    const a = await approved()
    await db.query("insert into events(type,summary) select 'email.attempt','x' from generate_series(1,25)")
    expect((await call("begin_send", sales, a.id, a.delivery)).code).toBe("limit")
  })
  it("records a bounce once, even if Resend reports it twice", async () => {
    await allow()
    const a = await approved()
    await call("begin_send", sales, a.id, a.delivery)
    expect(await call("record_email_event", "re_other", null, "bounced", "wh_0", "No such user")).toBe("unknown")
    await call("finish_send", sales, a.delivery, "sent", "re_9", null, null)
    expect(await call("record_email_event", "re_9", null, "bounced", "wh_1", "No such user")).toBe("recorded")
    expect(await call("record_email_event", "re_9", null, "bounced", "wh_1", "No such user")).toBe("repeat")
    expect((await row("select count(*)::int n from events where type='email.bounced'")).n).toBe(1)
    expect((await row("select status from proposals where id=$1", a.id)).status).toBe("delivery_failed")
  })
})

describe("sends that end badly or late", () => {
  /** Sends the approved version, then approves and sends a second one. */
  async function twoVersions() {
    await allow()
    const a = await approved()
    await call("begin_send", sales, a.id, a.delivery)
    await call("finish_send", sales, a.delivery, "sent", "re_v1", null, null)
    await call("reopen_proposal", sales, a.id)
    await submit(a.id)
    const second = await decide(a.id)
    await call("set_pdf", second, boss, "y.pdf", null)
    return { ...a, second }
  }
  it("does not blame a new version for a late bounce of the old one", async () => {
    const v = await twoVersions()
    await call("begin_send", sales, v.id, v.second)
    await call("finish_send", sales, v.second, "sent", "re_v2", null, null)
    expect(await call("record_email_event", "re_v1", null, "bounced", "wh_late", "Full")).toBe("recorded")
    expect(await status(v.id)).toBe("sent")
  })
  it("refuses to send an older version's email", async () => {
    const v = await twoVersions()
    expect((await call("begin_send", sales, v.id, v.delivery)).code).toBe("changed")
  })
  it("never replaces a saved send with a slower attempt that got no answer", async () => {
    await allow()
    const a = await approved()
    await call("begin_send", sales, a.id, a.delivery)
    await call("finish_send", sales, a.delivery, "sent", "re_1", null, null)
    await call("finish_send", sales, a.delivery, "unknown", null, "No answer", "x")
    expect(await status(a.id)).toBe("sent")
  })
  it("settles an unrecorded send from Resend's report, but only for that exact attempt", async () => {
    await allow()
    const a = await approved()
    const { key } = await call("begin_send", sales, a.id, a.delivery)
    expect(await call("record_email_event", "re_5", key.replace(/1$/, "2"), "delivered", "wh_a", null)).toBe("unknown")
    expect(await status(a.id)).toBe("sending")
    expect(await call("record_email_event", "re_5", key, "delivered", "wh_b", null)).toBe("recorded")
    expect(await status(a.id)).toBe("sent")
    expect((await row("select delivered_at is not null ok from deliveries where id=$1", a.delivery)).ok).toBe(true)
    await call("finish_send", sales, a.delivery, "sent", "re_5", null, null)
    expect((await row("select count(*)::int n from events where type='email.sent'")).n).toBe(1)
  })
  it("uses the same key again while a normal retry is still safe", async () => {
    await allow()
    const a = await approved()
    const one = await call("begin_send", sales, a.id, a.delivery)
    await db.query("update deliveries set last_attempt_at = now() - interval '1 minute' where id=$1", [a.delivery])
    expect((await call("begin_send", sales, a.id, a.delivery)).key).toBe(one.key)
  })
  it("lets the salesperson mark an old unfinished send as sent, and nobody else", async () => {
    await allow()
    const a = await approved()
    await call("begin_send", sales, a.id, a.delivery)
    for (const out of [true, false]) await refuses(call("settle_send", sales, a.id, a.delivery, out), /Finish sending instead/)
    await db.query("update deliveries set first_attempt_at = now() - interval '2 days' where id=$1", [a.delivery])
    await refuses(call("settle_send", other, a.id, a.delivery, true), /belongs to someone else/)
    await call("settle_send", sales, a.id, a.delivery, true)
    expect(await status(a.id)).toBe("sent")
    await refuses(call("settle_send", sales, a.id, a.delivery, true), /already been settled/)
  })
  it("does not deadlock when sends finish while others start", async () => {
    await allow()
    const a = await approved()
    const pool = new pg.Pool({ connectionString: `${base}/koya_test`, max: 8 })
    const go = (sql: string, args: unknown[]) => pool.query(sql, args)
    for (let i = 0; i < 40; i++) {
      await db.query("update deliveries set outcome='unknown', last_attempt_at = now() - interval '1 minute', first_attempt_at = now() where id=$1", [a.delivery])
      await db.query("update proposals set status='sending' where id=$1", [a.id])
      await db.query("delete from events")
      await Promise.all([
        go("select public.begin_send($1,$2,$3)", [sales, a.id, a.delivery]),
        go("select public.finish_send($1,$2,'unknown',null,'x','x')", [sales, a.delivery]),
        go("select public.record_email_event('re_x',$1,'delivered',$2,null)", [`proposal-${a.delivery}-1`, `wh_${i}`]),
      ])
    }
    await pool.end()
  })
})

describe("writing by hand, without a draft", () => {
  const start = async (id: string, who = sales, sections: object = SIX) => call("start_by_hand", who, id, await rev(id), sections)
  it("fills all six sections once, as the salesperson's own text, and goes on like any other proposal", async () => {
    const id = await call("create_proposal", sales, intake)
    await refuses(submit(id), /all six sections/)
    await start(id)
    const made = (await db.query("select section, version, author_kind, source, inputs_hash, inputs is not null as kept from section_versions where proposal_id=$1", [id])).rows
    const { inputs_hash } = await row("select inputs_hash from proposals where id=$1", id)
    expect(made).toHaveLength(6)
    expect(made.every((v) => v.version === 1 && v.author_kind === "person" && v.source === "form" && v.inputs_hash === inputs_hash && v.kept)).toBe(true)
    expect((await row("select summary from events where proposal_id=$1 order by id desc limit 1", id)).summary).toBe("Filled the sections from the form, to write them by hand")
    await refuses(start(id), /has its sections already/)
    await call("edit_section", sales, id, "introduction", 1, "My own words")
    const run = await call("begin_run", sales, id, "pricing")
    await call("save_run", sales, id, run, { pricing: "written again" }, null)
    await submit(id)
    await decide(id)
    expect(await status(id)).toBe("approved")
  })
  it("clears a run that failed or was cut off, and a late answer changes nothing", async () => {
    const id = await call("create_proposal", sales, intake)
    const run = await call("begin_run", sales, id, "draft")
    await refuses(start(id), /being written/)
    await call("fail_run", sales, id, run, "ai", "Writing is not available", "529")
    await start(id)
    expect(await row("select last_error, run_id from proposals where id=$1", id)).toEqual({ last_error: null, run_id: null })
    const cut = await call("create_proposal", sales, intake)
    const old = await call("begin_run", sales, cut, "draft")
    await db.query("update proposals set run_started_at = now() - interval '10 minutes' where id=$1", [cut])
    await start(cut)
    await refuses(call("save_run", sales, cut, old, SIX, null), /newer draft|stopped|not/i)
    expect((await row("select count(*)::int as n from section_versions where proposal_id=$1", cut)).n).toBe(6)
  })
  it("is refused to others, for an old page, without the client's needs and for anything but six filled sections", async () => {
    const id = await call("create_proposal", sales, intake)
    await refuses(start(id, other), /belongs to someone else/)
    await refuses(start(id, boss), /cannot write or send/)
    await refuses(call("start_by_hand", sales, id, (await rev(id)) - 1, SIX), /changed a moment ago/)
    for (const wrong of [{}, { ...SIX, pricing: " " }, { ...SIX, extra: "x" }, { ...SIX, pricing: "x".repeat(12_001) }, { introduction: "a" }]) await refuses(start(id, sales, wrong), /could not be filled in/)
    const bare = await call("create_proposal", sales, { ...intake, client_needs_summary: "" })
    await refuses(start(bare), /summary of their needs/)
    expect((await row("select count(*)::int as n from section_versions where proposal_id = any($1)", [id, bare])).n).toBe(0)
  })
})

describe("rules that are easy to lose", () => {
  it("lets nobody change another salesperson's proposal, whatever the function", async () => {
    const id = await draft()
    const v = await rev(id)
    for (const work of [
      () => call("update_intake", other, id, intake, v), () => call("begin_run", other, id, "draft"),
      () => call("edit_section", other, id, "pricing", 1, "x"), () => call("restore_section", other, id, "pricing", 1, 1),
      () => call("add_material", other, id, crypto.randomUUID(), "paste", "n", null, "text", null),
      () => call("submit_proposal", other, id, v, 0), () => call("withdraw_proposal", other, id), () => call("reopen_proposal", other, id),
    ]) await refuses(work(), /belongs to someone else/)
  })
  it("refuses to submit or approve a version the person was not looking at", async () => {
    const id = await draft()
    await refuses(call("submit_proposal", sales, id, (await rev(id)) - 1, 0), /changed since you opened it/)
    await submit(id)
    await refuses(call("decide_proposal", boss, id, (await rev(id)) - 1, "approved", ""), /changed since you opened it/)
  })
  it("needs all six sections", async () => {
    const id = await draft()
    await db.query("delete from section_versions where proposal_id=$1 and section='timeline'", [id])
    await refuses(submit(id), /all six sections/)
  })
  it("stops at 5 pieces of material and 50 proposals a day", async () => {
    const id = await draft()
    const add = () => call("add_material", sales, id, crypto.randomUUID(), "paste", "n", null, "text", null)
    for (let i = 0; i < 5; i++) await add()
    await refuses(add(), /up to 5 pieces/)
    await db.query("insert into events(type, actor_id, summary) select 'proposal.created', $1, 'x' from generate_series(1,49)", [sales])
    await refuses(call("create_proposal", sales, intake), /50 new proposals/)
  })
  it("logs changes to the clients", async () => {
    await allow()
    await dropClient()
    expect((await db.query("select type from events order by id")).rows.map((r) => r.type)).toEqual(["client.saved", "client.removed"])
  })
  it("remembers that changes were asked for until it is submitted again", async () => {
    const id = await draft()
    const returned = async () => (await row("select returned_at is not null r from proposals where id=$1", id)).r
    await submit(id)
    await decide(id, "changes_requested", "Shorter")
    expect(await returned()).toBe(true)
    await submit(id)
    expect(await returned()).toBe(false)
  })
  it("can run only the input check, without touching the text", async () => {
    const id = await draft()
    const run = await call("begin_run", sales, id, "check")
    await call("save_check", sales, id, run, { enough_detail: true, questions: [], conflicts: [], instructions_in_material: false })
    await call("pause_run", sales, id, run)
    const p = await row("select run_id, last_error, input_check->>'inputs_hash' = inputs_hash as current from proposals where id=$1", id)
    expect(p).toEqual({ run_id: null, last_error: null, current: true })
    expect((await row("select max(version)::int v from section_versions where proposal_id=$1", id)).v).toBe(1)
  })
})

describe("found by the second review and the first live run", () => {
  const sent = async (resend = "re_1") => {
    const a = await approved()
    await call("begin_send", sales, a.id, a.delivery)
    await call("finish_send", sales, a.delivery, "sent", resend, null, null)
    return a
  }
  it("clears an old Claude error when the text is edited by hand or sent for approval", async () => {
    const id = await draft()
    const error = async () => (await row("select last_error is not null e, run_id is not null r from proposals where id=$1", id))
    const fail = async () => call("fail_run", sales, id, await call("begin_run", sales, id, "timeline"), "ai", "The AI is busy.", "429")
    await fail()
    await call("edit_section", sales, id, "timeline", 1, "By hand.")
    expect(await error()).toEqual({ e: false, r: false })
    await fail()
    const late = await call("begin_run", sales, id, "timeline")
    await db.query("update proposals set run_started_at = now() - interval '5 minutes', last_error = '{}' where id=$1", [id])
    await submit(id)
    expect(await error()).toEqual({ e: false, r: false })
    await refuses(call("save_run", sales, id, late, { timeline: "too late" }, null), /A newer draft was started/)
  })
  it("makes the PDF again after a refused send, but never while the send is unclear", async () => {
    await allow()
    const a = await approved()
    await call("begin_send", sales, a.id, a.delivery)
    await refuses(call("set_pdf", a.delivery, sales, "new.pdf", null), /may already be on its way/)
    await call("finish_send", sales, a.delivery, "rejected", null, "The saved PDF could not be opened", "x")
    await call("set_pdf", a.delivery, sales, "new.pdf", null)
    expect((await call("begin_send", sales, a.id, a.delivery)).ok).toBe(true)
  })
  it("records a spam complaint as delivered and marked, once", async () => {
    const a = await sent()
    expect(await call("record_email_event", "re_1", null, "complained", "check-1", null)).toBe("recorded")
    expect(await call("record_email_event", "re_1", null, "complained", "wh_9", null)).toBe("repeat")
    expect(await row("select outcome, delivered_at is not null d, complained_at is not null c from deliveries where id=$1", a.delivery)).toEqual({ outcome: "sent", d: true, c: true })
    expect(await status(a.id)).toBe("sent")
  })
  it("counts the same bounce once, whether the app asked or Resend told it", async () => {
    await sent()
    expect(await call("record_email_event", "re_1", null, "bounced", "check-re_1-bounced", null)).toBe("recorded")
    expect(await call("record_email_event", "re_1", null, "bounced", "wh_other_id", "No such mailbox")).toBe("repeat")
    expect((await row("select count(*)::int n from events where type='email.bounced'")).n).toBe(1)
  })
  it("asks about the emails nobody has looked at for longest, and stops after a week", async () => {
    for (let i = 1; i <= 7; i++) await sent(`re_${i}`)
    await db.query("update deliveries set sent_at = now() - make_interval(hours => 10 - right(resend_id, 1)::int)")
    const first = await call("take_delivery_checks", 5)
    expect([...first].sort()).toEqual(["re_1", "re_2", "re_3", "re_4", "re_5"])
    expect((await call("take_delivery_checks", 5)).slice(0).sort()).toEqual(expect.arrayContaining(["re_6", "re_7"]))
    await db.query("update deliveries set delivered_at = now(), last_checked_at = now()")
    expect(await call("take_delivery_checks", 5)).toEqual([])
    await db.query("update deliveries set last_checked_at = now() - interval '2 days' where resend_id = 're_3'")
    expect(await call("take_delivery_checks", 5)).toEqual(["re_3"])
    await db.query("update deliveries set delivered_at = null, sent_at = now() - interval '8 days'")
    expect(await call("take_delivery_checks", 5)).toEqual([])
  })
  it("does not let someone without a role change a link they own", async () => {
    const a = await sent()
    await db.query("update profiles set role=null where id=$1", [sales])
    await refuses(call("set_link", sales, a.delivery, false), /no role yet/)
    await db.query("update profiles set role='salesperson' where id=$1", [sales])
  })
})

describe("filling the form from notes", () => {
  const begin = (who = sales) => call("begin_fill", who, "claude-haiku-5-5", 0.01)
  const calls = () => row("select count(*)::int n, sum(cost_usd)::float cost, bool_or(ok) ok, max(error) error from ai_calls")
  it("is for salespeople, and records the call before it starts", async () => {
    await refuses(begin(boss), /cannot write or send/)
    await refuses(begin(stranger), /no role yet/)
    const id = await begin()
    expect(await calls()).toEqual({ n: 1, cost: 0.01, ok: false, error: "did not finish" })
    await call("finish_fill", other, id, 1, 1, 0, true, null, null, 1)
    expect((await calls()).error).toBe("did not finish")
    await call("finish_fill", sales, id, 900, 300, 0.0002, true, null, null, 2100)
    expect(await calls()).toEqual({ n: 1, cost: 0.0002, ok: true, error: null })
  })
  it("counts towards the same daily limits, also when many start at once", async () => {
    await db.query("insert into ai_calls(actor_id, purpose, model, ok) select $1, 'draft', 'm', true from generate_series(1,117)", [sales])
    const pool = new pg.Pool({ connectionString: `${base}/koya_test`, max: 8 })
    const all = await Promise.allSettled(Array.from({ length: 8 }, () => pool.query("select public.begin_fill($1,'m',0.01)", [sales])))
    await pool.end()
    expect(all.filter((r) => r.status === "fulfilled")).toHaveLength(3)
    await refuses(call("begin_run", sales, await call("create_proposal", sales, intake), "draft"), /limit of 120/)
    await begin(other)
    await db.query("update ai_calls set cost_usd = 5 where id = (select max(id) from ai_calls)")
    await refuses(begin(other), /daily limit for writing/)
  })
  it("shows a failed fill to the person it happened to and to approvers, and nobody else", async () => {
    await call("finish_fill", sales, await begin(), 0, 0, 0, false, "The AI is busy.", "429", 50)
    const seen = async (who: string) => {
      await db.query("begin")
      try {
        await db.query("set local role authenticated")
        await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: who })])
        return (await db.query("select summary from events")).rows.map((r) => r.summary)
      } finally { await db.query("rollback") }
    }
    expect(await seen(sales)).toEqual(["Filling the form from notes failed. The AI is busy."])
    expect(await seen(boss)).toHaveLength(1)
    expect(await seen(other)).toHaveLength(0)
    expect(await seen(stranger)).toHaveLength(0)
  })
  it("saves the proposal with its notes, or neither", async () => {
    const notes = [{ name: "Call notes", text: "They lose orders." }, { name: "brief.pdf (text)", text: "Two shops." }]
    const id = await call("create_proposal", sales, intake, JSON.stringify(notes))
    expect((await db.query("select name, kind, content from materials where proposal_id=$1 order by content", [id])).rows).toEqual([
      { name: "Call notes", kind: "paste", content: "They lose orders." }, { name: "brief.pdf (text)", kind: "paste", content: "Two shops." }])
    await refuses(call("create_proposal", sales, intake, JSON.stringify([...notes, { name: "long", text: "x".repeat(60_000) }])), /limit is 60,000/)
    await refuses(call("create_proposal", sales, intake, JSON.stringify(Array(6).fill(notes[0]))), /up to 5 pieces/)
    expect((await row("select count(*)::int n from proposals")).n).toBe(1)
    await call("create_proposal", sales, intake)
  })
})

describe("the client link", () => {
  it("says when a newer version has been sent, and not before", async () => {
    await allow()
    const first = await approved()
    const token = (await row("select token from deliveries where id=$1", first.delivery)).token
    const send = async (delivery: string, result: string) => {
      expect((await call("begin_send", sales, first.id, delivery)).ok).toBe(true)
      await call("finish_send", sales, delivery, result, `r-${delivery}`, null, null)
    }
    await send(first.delivery, "sent")
    expect((await call("client_page", token)).newer).toBe(false)
    await call("reopen_proposal", sales, first.id)
    await submit(first.id)
    const second = await decide(first.id)
    await call("set_pdf", second, boss, "y.pdf", null)
    expect((await call("client_page", token)).newer).toBe(false)
    await send(second, "sent")
    expect((await call("client_page", token)).newer).toBe(true)
    const latest = (await row("select token from deliveries where id=$1", second)).token
    expect((await call("client_page", latest)).newer).toBe(false)
  })
  it("works only after a send, only while it is on, and keeps showing the approved version", async () => {
    await allow()
    const a = await approved()
    const { token } = await row("select token from deliveries where id=$1", a.delivery)
    expect(token).toMatch(/^[0-9a-f]{64}$/)
    expect(await call("client_page", token)).toBeNull()
    await call("begin_send", sales, a.id, a.delivery)
    await call("finish_send", sales, a.delivery, "sent", "re_1", null, null)
    expect((await call("client_page", token)).content.sections.pricing).toBe("e")
    await call("reopen_proposal", sales, a.id)
    await call("edit_section", sales, a.id, "pricing", 1, "changed later")
    expect((await call("client_page", token)).content.sections.pricing).toBe("e")
    await refuses(call("set_link", other, a.delivery, false), /someone else/)
    await call("set_link", boss, a.delivery, false)
    expect(await call("client_page", token)).toBeNull()
  })
})

describe("clients and roles", () => {
  it("saves a new client with the first approval, and only if the approver confirms the address", async () => {
    const id = await draft()
    await submit(id)
    const approve = async (save: boolean) => call("decide_proposal", boss, id, await rev(id), "approved", "", save)
    await refuses(approve(false), /Amara Nwosu at Palmgrove is a new client. Confirm that the app may email amara@example.com/)
    expect((await row("select status from proposals where id=$1", id)).status).toBe("in_review")
    await approve(true)
    expect(await clients()).toEqual([{ client_name: "Amara Nwosu", company_name: "Palmgrove", email: "amara@example.com" }])
    expect((await row("select actor_id, proposal_id from events where type='client.saved'"))).toEqual({ actor_id: boss, proposal_id: id })
    // The same client again needs no confirming, and is not saved twice.
    const next = await draft({ ...intake, company_name: "PALMGROVE" })
    await submit(next)
    await call("decide_proposal", boss, next, await rev(next), "approved", "", false)
    expect(await clients()).toHaveLength(1)
  })
  it("treats the same address at another company as a new client", async () => {
    await allow()
    const id = await draft({ ...intake, company_name: "Lantern Books" })
    await submit(id)
    await refuses(call("decide_proposal", boss, id, await rev(id), "approved", "", false), /new client/)
    await decide(id)
    expect((await clients()).map((c) => c.company_name)).toEqual(["Lantern Books", "Palmgrove"])
  })
  it("knows a client again when the company is written in another way, and saves them once", async () => {
    await call("add_client", admin, "Tolu Adebayo", "Tee's Kitchen Ltd", "tolu@tees.example")
    for (const name of ["TEE’S KITCHEN", "Tees Kitchen Limited", " Tee's  Kitchen. "]) await refuses(call("add_client", admin, "T", name, "Tolu@Tees.example"), /already saved for Tee's Kitchen Ltd\./)
    const id = await draft({ ...intake, client_email: "tolu@tees.example", company_name: "Tees kitchen" }); await submit(id)
    // Not a new client, so the approver has nothing to confirm.
    await call("decide_proposal", boss, id, await rev(id), "approved", "", false)
    expect(await clients()).toHaveLength(1)
    // Another person there, and the same address somewhere else, are clients of their own.
    await call("add_client", admin, "Bola", "Tee's Kitchen", "bola@tees.example"); await call("add_client", admin, "Tolu", "Tee's Farm", "tolu@tees.example")
    expect(await clients()).toHaveLength(3)
  })
  it("compares company names without what people write differently", async () => {
    for (const [name, key] of [["PALMGROVE  DENTAL LTD.", "palmgrove dental"], ["Tee’s Kitchen", "tees kitchen"], ["A&B Co.", "a b co"], ["Müller GmbH", "müller gmbh"], ["Dangote Nig. Ltd", "dangote"], ["Koya Nigeria Limited", "koya"],
      ["Ltd", "ltd"], ["...", "..."], ["网站公司", "网站公司"], ["7-Eleven", "7 eleven"], ["Ọlá Foods PLC", "ọlá foods"], ["Limited Edition", "limited edition"], ["", ""]])
      expect([name, (await db.query("select private.company_key($1) k", [name])).rows[0].k]).toEqual([name, key])
  })
  it("does not save a client when changes are asked for", async () => {
    const id = await draft()
    await submit(id)
    await decide(id, "changes_requested", "Shorter")
    expect(await clients()).toHaveLength(0)
  })
  it("checks what is typed and refuses the same client twice", async () => {
    await refuses(call("add_client", admin, "A", "B", "not an email"), /full email address/)
    await refuses(call("add_client", admin, " ", "B", "a@b.co"), /name and company/)
    await allow()
    await refuses(call("add_client", manager, "Amara", "palmgrove", " AMARA@example.com"), /already saved for Palmgrove/)
    await refuses(call("remove_client", admin, crypto.randomUUID()), /already removed/)
  })
  it("lets each role do exactly what it allows", async () => {
    const id = await draft()
    await submit(id)
    const allowed = async (work: Promise<unknown>) => work.then(() => true, (e: Error) => { expect(e.message).toMatch(/^Your role cannot/); return false })
    const found: Record<string, boolean[]> = {}
    for (const [name, who] of Object.entries({ sales: other, boss, manager, admin })) {
      found[name] = [
        await allowed(call("create_proposal", who, intake)),
        (await as(who, `select 1 from proposals where id='${id}'`)).length === 1,
        // Refused for its text only once the role is allowed to decide.
        await allowed(decide(id, "changes_requested", "", who).catch((e) => { if (!/Say what needs/.test(e.message)) throw e })),
        await allowed(call("add_client", who, "A", `Company of ${name}`, "a@b.co")),
        await allowed(call("set_drill", who, "email", true)),
        // Refused because there is no such client only once the role is allowed to remove one.
        await allowed(call("remove_client", who, crypto.randomUUID()).catch((e) => { if (!/already removed/.test(e.message)) throw e })),
      ]
    }
    expect(found).toEqual({
      sales: [true, false, false, false, false, false], boss: [false, true, true, false, false, false],
      manager: [true, true, true, true, false, true], admin: [true, true, true, true, true, true],
    })
  })
  it("never lets anyone decide on their own proposal, whatever their role", async () => {
    for (const who of [manager, admin]) {
      const id = await call("create_proposal", who, intake)
      const run = await call("begin_run", who, id, "draft")
      await call("save_run", who, id, run, SIX, null)
      await call("submit_proposal", who, id, await rev(id), 0)
      await refuses(decide(id, "approved", "", who), /cannot approve your own proposal/)
      await refuses(decide(id, "changes_requested", "x", who), /cannot approve your own proposal/)
      await decide(id, "approved", "", who === admin ? manager : admin)
      expect((await row("select status from proposals where id=$1", id)).status).toBe("approved")
    }
  })
  it("does not let someone change or send a proposal that is not theirs, whatever their role", async () => {
    const a = await approved()
    for (const who of [manager, admin]) {
      await refuses(call("begin_send", who, a.id, a.delivery), /belongs to someone else/)
      await refuses(call("reopen_proposal", who, a.id), /belongs to someone else/)
    }
    const id = await draft(), note = crypto.randomUUID()
    await call("add_material", sales, id, note, "paste", "Notes", null, "some notes", null)
    const run = await call("begin_run", sales, id, "timeline")
    await refuses(call("add_material", sales, id, crypto.randomUUID(), "paste", "Late", null, "late notes", null), /is being written/)
    for (const who of [manager, admin]) {
      const theirs = /belongs to someone else/
      await refuses(call("save_run", who, id, run, { timeline: "x" }, null), theirs)
      await refuses(call("save_check", who, id, run, {}), theirs)
      await refuses(call("fail_run", who, id, run, "ai", "x", null), theirs)
      await refuses(call("pause_run", who, id, run), theirs)
      await refuses(call("remove_material", who, id, note), theirs)
      await refuses(call("add_material", who, id, crypto.randomUUID(), "paste", "N", null, "n", null), theirs)
      await refuses(call("update_intake", who, id, intake, 1), theirs)
      await refuses(call("edit_section", who, id, "pricing", 1, "x"), theirs)
      await refuses(call("restore_section", who, id, "pricing", 1, 1), theirs)
      await refuses(call("begin_run", who, id, "draft"), theirs)
      await refuses(call("submit_proposal", who, id, 1, 0), theirs)
      await refuses(call("withdraw_proposal", who, id), theirs)
    }
  })
  it("shows other accounts and roles only to those who may see the team", async () => {
    for (const [who, role] of [[sales, "salesperson"], [boss, "approver"], [manager, "sales_manager"]]) {
      expect(await as(who, "select id, role from profiles")).toEqual([{ id: who, role }])
      expect(await as(who, "select key from roles")).toEqual([{ key: role }])
    }
    const all = (await row("select count(*)::int n from profiles")).n
    expect(await as(admin, "select 1 from profiles")).toHaveLength(all)
    expect(await as(admin, "select 1 from roles")).toHaveLength(4)
  })
  it("refuses a role that approves without reading, and a permission nobody knows", async () => {
    await refuses(db.query("insert into roles values ('x','X',9,array['approve_proposals'])"), /approvers_can_read/)
    await refuses(db.query("insert into roles values ('x','X',9,array['do_anything'])"), /known_permissions/)
    await refuses(db.query("update profiles set role='owner' where id=$1", [sales]), /profiles_role_known/)
  })
  it("follows a role that changes", async () => {
    await db.query("begin")
    await db.query("update roles set permissions = array_remove(permissions, 'manage_clients') where key='sales_manager'")
    await refuses(call("add_client", manager, "A", "B", "a@b.co"), /cannot add or remove clients/)
    await db.query("rollback")
  })
  it("runs a failure drill once, for admins only", async () => {
    await refuses(call("set_drill", boss, "email", true), /cannot run failure drills/)
    await call("set_drill", admin, "email", true)
    expect(await call("take_drill", "email")).toBe(true)
    expect(await call("take_drill", "email")).toBe(false)
    await call("set_drill", admin, "approval", true)
    expect(await call("take_drill", "approval")).toBe(true)
  })
})

describe("deleting a proposal", () => {
  const left = async (id: string) => (await row(`select (select count(*) from proposals where id=$1)::int p, (select count(*) from section_versions where proposal_id=$1)::int s,
    (select count(*) from materials where proposal_id=$1)::int m, (select count(*) from approvals where proposal_id=$1)::int a, (select count(*) from deliveries where proposal_id=$1)::int d`, id))
  it("removes a draft with its text, and keeps the log and what Claude cost", async () => {
    const id = await draft()
    await call("add_material", sales, id, crypto.randomUUID(), "paste", "Notes", null, "private notes", null)
    await call("log_ai_call", sales, id, "draft", "m", 1, 1, 0.02, true, null, 5)
    const before = (await row("select count(*)::int n from events")).n
    expect(await call("delete_proposal", sales, id)).toBe("Palmgrove")
    expect(await left(id)).toEqual({ p: 0, s: 0, m: 0, a: 0, d: 0 })
    expect((await row("select count(*)::int n from events where detail->>'company' = 'Palmgrove'")).n).toBe(before + 1)
    expect((await row("select summary, actor_id from events where type='proposal.deleted'"))).toEqual({ summary: "Deleted the proposal for Palmgrove. It was a draft and had never been sent", actor_id: sales })
    expect((await row("select count(*)::int n, sum(cost_usd)::float cost from ai_calls"))).toEqual({ n: 1, cost: 0.02 })
    await refuses(call("delete_proposal", sales, id), /may have been deleted already/)
  })
  it("also works while it waits for approval, and once it is approved but not sent", async () => {
    const waiting = await draft()
    await submit(waiting)
    await call("delete_proposal", sales, waiting)
    await refuses(call("decide_proposal", boss, waiting, 1, "approved", "", true), /does not exist/)
    const { id, delivery } = await approved()
    await call("delete_proposal", sales, id)
    await refuses(call("begin_send", sales, id, delivery), /does not exist/)
    expect(await clients()).toHaveLength(1)
  })
  it("keeps every proposal that was sent, or that a send was started for", async () => {
    const a = await approved()
    await call("begin_send", sales, a.id, a.delivery)
    await refuses(call("delete_proposal", sales, a.id), /kept as a record/)
    await call("finish_send", sales, a.delivery, "sent", "re_1", null, null)
    await refuses(call("delete_proposal", admin, a.id), /kept as a record/)
    await call("reopen_proposal", sales, a.id)
    await refuses(call("delete_proposal", sales, a.id), /kept as a record/)
    expect((await left(a.id)).p).toBe(1)
  })
  it("waits while Claude is writing", async () => {
    const id = await draft()
    await call("begin_run", sales, id, "timeline")
    await refuses(call("delete_proposal", sales, id), /is being written/)
  })
  it("lets an admin delete someone else's, and nobody else", async () => {
    const id = await draft()
    for (const who of [other, boss, manager]) await refuses(call("delete_proposal", who, id), /cannot delete other people's proposals/)
    await refuses(call("delete_proposal", stranger, id), /no role yet/)
    await call("delete_proposal", admin, id)
    // The person whose proposal it was can see that it is gone and who did it. Another salesperson cannot.
    expect(await as(sales, "select actor_id from events where type='proposal.deleted'")).toEqual([{ actor_id: admin }])
    expect(await as(other, "select 1 from events")).toEqual([])
    expect(await as(boss, "select 1 from events where type='proposal.deleted'")).toHaveLength(1)
  })
  it("does not give back the daily limits", async () => {
    await db.query("insert into events(type, actor_id, summary) select 'proposal.created', $1, 'x' from generate_series(1, 49)", [sales])
    await call("delete_proposal", sales, await call("create_proposal", sales, intake))
    await refuses(call("create_proposal", sales, intake), /50 new proposals/)
  })
  it("lets a send that is starting win over a delete at the same moment", async () => {
    const a = await approved()
    const pool = new pg.Pool({ connectionString: `${base}/koya_test`, max: 2 })
    const [one, two] = [await pool.connect(), await pool.connect()]
    await one.query("begin")
    await one.query("select begin_send($1,$2,$3)", [sales, a.id, a.delivery])
    const gone = two.query("select delete_proposal($1,$2)", [sales, a.id]).then(() => "deleted", (e: Error) => e.message)
    await new Promise((ok) => setTimeout(ok, 200))
    await one.query("commit")
    expect(await gone).toMatch(/kept as a record/)
    one.release(); two.release(); await pool.end()
  })
})

describe("text that follows the form", () => {
  const now = (id: string, section: string) => row("select version, content, source, author_kind, inputs_hash = (select inputs_hash from proposals where id=$1) as fresh, inputs->>'project_scope' scope from current_sections where proposal_id=$1 and section=$2", id, section)
  const change = async (id: string, values: object, texts: object = {}) => call("update_intake", sales, id, { ...intake, ...values }, await rev(id), texts)
  it("remembers the form each section was written from, without the client's address", async () => {
    const id = await draft()
    const { inputs } = await row("select inputs from current_sections where proposal_id=$1 and section='pricing'", id)
    expect(inputs).toMatchObject({ company_name: "Palmgrove", project_scope: "SMS", material: "" })
    expect(inputs).not.toHaveProperty("client_email")
  })
  it("saves the form and the new name in the text in one step, and keeps the old text", async () => {
    const id = await draft()
    await change(id, { company_name: "Kora" }, { introduction: "Hello Kora", pricing: "e" })
    expect(await now(id, "introduction")).toEqual({ version: 2, content: "Hello Kora", source: "rename", author_kind: "ai", fresh: true, scope: "SMS" })
    // The same text is not a new version.
    expect(await now(id, "pricing")).toMatchObject({ version: 1, fresh: false })
    expect((await row("select summary from events where type='section.rename'")).summary).toBe("Updated the name in introduction")
    // From an old page, nothing is saved: not the form, and not the text.
    await refuses(call("update_intake", sales, id, { ...intake, company_name: "Late" }, 1, { introduction: "Hello Late" }), /changed in another tab/)
    expect((await now(id, "introduction")).content).toBe("Hello Kora")
    await submit(id)
    await refuses(change(id, { company_name: "Zed" }, { introduction: "Hello Zed" }), /.+/)
  })
  it("keeps the names the form had, each once", async () => {
    const id = await draft(), old = async () => (await row("select old_names from proposals where id=$1", id)).old_names
    expect(await old()).toEqual([])
    for (const company_name of ["Kora", "Zenith", "Kora", "Zenith"]) await change(id, { company_name })
    await change(id, { company_name: "Zenith", project_scope: "Email" })
    expect(await old()).toEqual([{ field: "company_name", was: "Palmgrove" }, { field: "company_name", was: "Zenith" }, { field: "company_name", was: "Kora" }])
  })
  it("does not call a section up to date because one word in it changed", async () => {
    const id = await draft()
    await change(id, { project_scope: "Email" })
    await call("edit_section", sales, id, "deliverables", 1, "Another word")
    expect(await now(id, "deliverables")).toMatchObject({ version: 2, fresh: false, scope: "SMS" })
    // "It still fits" sends the same text.
    await call("edit_section", sales, id, "deliverables", 2, "Another word")
    expect(await now(id, "deliverables")).toMatchObject({ version: 3, fresh: true, scope: "Email" })
    expect((await row("select summary from events where type='section.edit' order by id desc limit 1")).summary).toBe("Confirmed that deliverables still fits")
    await call("restore_section", sales, id, "deliverables", 3, 1)
    expect(await now(id, "deliverables")).toMatchObject({ version: 4, content: "c", fresh: false, scope: "SMS" })
  })
  it("stores an answer once when the app asks again after a dropped connection, and not after a newer run", async () => {
    const id = await draft()
    const run = await call("begin_run", sales, id, "timeline")
    await call("save_run", sales, id, run, { timeline: "New" }, null)
    await call("save_run", sales, id, run, { timeline: "New" }, null)
    expect(await now(id, "timeline")).toMatchObject({ version: 2, content: "New" })
    expect((await row("select count(*)::int n from events where type='ai.regenerate'")).n).toBe(1)
    await refuses(call("save_run", other, id, run, { timeline: "New" }, null), /someone else|does not exist/)
    await refuses(call("save_run", sales, id, crypto.randomUUID(), { timeline: "Old" }, null), /A newer draft was started/)
  })
})

describe("notifications", () => {
  const mine = async (who: string) => (await as(who, "select kind, note, read_at is null as unread from notifications order by id")) as { kind: string; note: string | null; unread: boolean }[]
  const kinds = async (who: string) => (await mine(who)).map((n) => n.kind)
  it("tells the one person who is asked, never the author, and shows each person only their own", async () => {
    const ids: string[] = []
    for (const company_name of ["A", "B", "C", "D"]) { const id = await draft({ ...intake, company_name }); await submit(id); ids.push(id) }
    for (const who of [boss, boss2, manager, admin]) expect(await kinds(who)).toEqual(["submitted"])
    for (const who of [sales, other, stranger]) expect(await kinds(who)).toEqual([])
    for (const id of ids) expect(await asked(id)).toHaveLength(1)
    const own = await call("create_proposal", admin, { ...intake, company_name: "Own" })
    await call("save_run", admin, own, await call("begin_run", admin, own, "draft"), SIX, null)
    await call("submit_proposal", admin, own, await rev(own), 0)
    expect(await kinds(admin)).toEqual(["submitted"])
  })
  it("gives the author the decision with the reason, and clears what the approvers no longer have to do", async () => {
    const id = await draft()
    await submit(id)
    await decide(id, "changes_requested", "The price is missing VAT")
    expect(await mine(sales)).toEqual([{ kind: "changes_requested", note: "The price is missing VAT", unread: true }])
    expect(await kinds(boss2)).toEqual([])
    await submit(id)
    expect((await mine(sales))[0].unread).toBe(false)
    await decide(id)
    expect(await kinds(sales)).toEqual(["changes_requested", "approved"])
  })
  it("takes it back when the author does, and when the proposal is deleted", async () => {
    const id = await draft()
    await submit(id); await call("withdraw_proposal", sales, id)
    expect(await kinds(boss)).toEqual([])
    await submit(id); await call("delete_proposal", sales, id)
    expect(await kinds(boss)).toEqual([])
  })
  it("tells the author about a bounce and about a PDF that failed for someone else", async () => {
    const a = await approved()
    await call("begin_send", sales, a.id, a.delivery)
    await call("finish_send", sales, a.delivery, "sent", "re_9", null, null)
    await call("record_email_event", "re_9", null, "bounced", "w1", "No such mailbox")
    await call("record_email_event", "re_9", null, "bounced", "w1", "No such mailbox")
    expect(await kinds(sales)).toEqual(["approved", "not_delivered"])
    // An old version that bounces late says nothing about the one that arrived.
    await call("reopen_proposal", sales, a.id); await submit(a.id); const second = await decide(a.id); await call("set_pdf", second, boss, "y.pdf", null)
    await call("begin_send", sales, a.id, second); await call("finish_send", sales, second, "sent", "re_10", null, null); await call("record_email_event", "re_10", null, "delivered", "w2", null)
    await call("record_email_event", "re_9", null, "failed", "w3", "Late")
    expect((await kinds(sales)).filter((k) => k === "not_delivered")).toHaveLength(1)
    const b = await draft({ ...intake, company_name: "Two" })
    await submit(b)
    await call("set_pdf", await decide(b), boss, null, "It broke")
    expect((await kinds(sales)).slice(-1)).toEqual(["pdf_failed"])
  })
  it("marks only a person's own as read", async () => {
    await submit(await draft())
    const { id, user_id } = await row("select id, user_id from notifications")
    await db.query("select read_notifications($1, $2)", [user_id === boss2 ? boss : boss2, [id]])
    expect((await mine(user_id))[0].unread).toBe(true)
    await db.query("select read_notifications($1, $2)", [user_id, [id]])
    expect((await mine(user_id))[0].unread).toBe(false)
  })
  it("cannot be read, written or switched from a browser", async () => {
    await submit(await draft())
    await refuses(as(null, "select * from notifications"), /permission denied/)
    await refuses(as(boss, "delete from notifications"), /permission denied/)
    await refuses(as(boss, "update profiles set notify_by_email=false, email='x@y.co'"), /permission denied/)
    await refuses(as(boss, "select take_notification_emails(gen_random_uuid())"), /permission denied/)
  })
  it("emails the address someone signs in with, once, unless they switched it off, and stops at 40 a day", async () => {
    const only = (who: string) => call("set_approval_flow", admin, [{ name: "Review", from: null, people: [who] }], 1).then(() => db.query("update approval_flow set version=1"))
    const id = await draft()
    await call("set_notify_by_email", boss2, false)
    await only(boss2); await submit(id)
    expect([await kinds(boss2), await call("take_notification_emails", id)]).toEqual([["submitted"], []])
    await call("withdraw_proposal", sales, id); await only(boss); await submit(id)
    const { email } = await row("select email from auth.users where id=$1", boss), due = await call("take_notification_emails", id)
    expect(due.map((d: { to: string }) => d.to)).toEqual([email])
    expect(due[0]).toMatchObject({ kind: "submitted", actor: "sales", company: "Palmgrove", proposal_id: id })
    expect(await call("take_notification_emails", id)).toEqual([])
    await call("set_notify_by_email", boss2, true)
    // The limit counts emails, also for notifications that were taken back since.
    await db.query("truncate private.notification_emails"); let sent = 0
    for (let n = 0; n < 45; n++) { await call("withdraw_proposal", sales, id); await submit(id); sent += (await call("take_notification_emails", id)).length }
    expect(sent).toBe(40)
  })
  const P256 = "B".repeat(87), AUTH = "a".repeat(22), save = (who: string, name: string) => call("save_push", who, `https://fcm.googleapis.com/fcm/send/${name}`, P256, AUTH) as Promise<string>
  const review = (who: string) => call("set_approval_flow", admin, [{ name: "Review", from: null, people: [who] }], 1).then(() => db.query("update approval_flow set version=1"))
  const browsers = async () => (await db.query("select user_id, split_part(endpoint, 'send/', 2) as name from private.push_browsers order by saved_at")).rows.map((b) => [b.user_id, b.name])
  beforeEach(async () => { await db.query("truncate private.push_browsers, private.notification_emails") })
  it("sends a push to every browser of whoever is asked, once, and still emails them", async () => {
    await save(boss, "laptop"); await save(boss, "phone"); await save(sales, "sales"); await review(boss)
    const id = await draft(); await submit(id)
    const due = await call("take_pushes", id)
    expect(due).toHaveLength(1); expect(due[0]).toMatchObject({ kind: "submitted", actor: "sales", company: "Palmgrove", proposal_id: id })
    expect(due[0].browsers.map((b: { endpoint: string }) => b.endpoint.split("send/")[1]).sort()).toEqual(["laptop", "phone"])
    expect(await call("take_pushes", id)).toEqual([]); expect(await call("take_notification_emails", id)).toHaveLength(1)
    await decide(id); expect((await call("take_pushes", id)).map((d: { kind: string; browsers: unknown[] }) => [d.kind, d.browsers.length])).toEqual([["approved", 1]])
  })
  it("does not bring back what was read, what is old, or what came before a browser agreed", async () => {
    await review(boss); const id = await draft(); await submit(id)
    expect(await call("take_pushes", id)).toEqual([]); await save(boss, "late"); expect(await call("take_pushes", id)).toEqual([])
    await db.query("update notifications set pushed_at = null, created_at = now() - interval '2 hours'"); expect(await call("take_pushes", id)).toEqual([])
    await db.query("update notifications set created_at = now(), read_at = now()"); expect(await call("take_pushes", id)).toEqual([])
    await db.query("update notifications set read_at = null"); expect(await call("take_pushes", id)).toHaveLength(1)
  })
  it("waits for an email that is being handed out, and does not skip the push", async () => {
    await save(boss, "laptop"); await review(boss); const id = await draft(); await submit(id)
    const mail = new pg.Client(`${base}/koya_test`); await mail.connect()
    try {
      await mail.query("begin"); expect((await mail.query("select take_notification_emails($1) as out", [id])).rows[0].out).toHaveLength(1)
      const push = call("take_pushes", id); await new Promise((r) => setTimeout(r, 150)); await mail.query("commit")
      expect(await push).toHaveLength(1)
    } finally { await mail.end() }
  })
  it("gives a browser to whoever signed in there last, keeps ten for one person, and forgets it on request", async () => {
    const id = await save(sales, "shared"); expect(await save(boss, "shared")).toBe(id); expect(await browsers()).toEqual([[boss, "shared"]])
    for (let n = 0; n < 12; n++) await save(boss, `b${n}`)
    expect((await browsers()).map(([, name]) => name)).toEqual(Array.from({ length: 10 }, (_, n) => `b${n + 2}`))
    await call("drop_push", JSON.stringify([await save(sales, "mine")])); expect((await browsers()).filter(([who]) => who === sales)).toEqual([])
    await refuses(save(stranger, "x"), /no role/); await refuses(call("save_push", boss, "https://a.example/1", "short", AUTH), /check constraint/)
    await refuses(as(boss, "select * from private.push_browsers"), /permission denied/); await refuses(as(boss, `select take_pushes('${id}')`), /permission denied/)
  })
  it("follows a change of the sign-in address, and nobody else's changes", async () => {
    const { email } = await row("select email from auth.users where id=$1", boss), others = "select string_agg(email, ',' order by id) s from profiles where id <> $1"
    const before = (await row(others, boss)).s
    await db.query("update auth.users set email = 'new+boss@example.com' where id = $1", [boss])
    expect((await row("select email from profiles where id=$1", boss)).email).toBe("new+boss@example.com")
    expect((await row(others, boss)).s).toBe(before)
    await db.query("truncate private.notification_emails")
    await call("set_approval_flow", admin, [{ name: "Review", from: null, people: [boss] }], 1)
    const id = await draft(); await submit(id)
    expect((await call("take_notification_emails", id)).map((d: { to: string }) => d.to)).toEqual(["new+boss@example.com"])
    await db.query("update auth.users set email = $2 where id = $1", [boss, email])
  })
})

describe("the daily check", () => {
  const late = (id: string) => db.query("update proposals set submitted_at = now() - interval '30 hours', stage_since = now() - interval '30 hours' where id=$1", [id])
  // The office is closed at the weekend, and the test runs on any day.
  const isWorkday = async () => (await row("select extract(isodow from now() at time zone 'Africa/Lagos') < 6 as w")).w as boolean
  /** As if a day passed, and it is a working day. */
  const nextDay = async (id: string) => { await late(id); await db.query("truncate private.daily_runs"); return call("daily_check") }
  const decide2 = async (who: string, id: string) => { const v = await row("select round, stage from proposals where id=$1", id); return call("decide_proposal", who, id, await rev(id), "approved", "", true, v.round, v.stage) }
  beforeEach(() => db.query("truncate private.daily_runs; update private.daily_watch set since = now(), told_at = null"))
  it("says once a day that it stopped, also if it never started, and nothing while it runs", async () => {
    expect(await call("daily_check_missed")).toBeNull()
    await db.query("update private.daily_watch set since = now() - interval '5 days'")
    expect(await call("daily_check_missed")).not.toBeNull()
    expect(await call("daily_check_missed")).toBeNull()
    await db.query("update private.daily_watch set told_at = now() - interval '25 hours'")
    await call("daily_check"); expect(await call("daily_check_missed")).toBeNull()
    await db.query("update private.daily_runs set at = now() - interval '3 days'")
    expect(await call("daily_check_missed")).not.toBeNull()
  })
  it("reminds whoever was asked of what has waited for more than a day, once a day", async () => {
    const [old, fresh] = [await draft(), await draft({ ...intake, company_name: "New one" })]
    await submit(old); await submit(fresh); await late(old)
    const first = await call("daily_check"), again = await call("daily_check")
    expect(first.waiting.map((w: { company: string }) => w.company)).toEqual(["Palmgrove"])
    const workday = await isWorkday(), [first1] = await asked(old)
    expect([first.reminded, again.reminded]).toEqual([workday, false])
    expect((await row("select count(*)::int n from notifications where kind='reminder' and user_id=$1", first1)).n).toBe(workday ? 1 : 0)
    expect((await row("select count(*)::int n from notifications where kind='reminder' and user_id=$1", sales)).n).toBe(0)
    // It is the app's own business, so nothing shows in Activity.
    expect((await row("select (select count(*) from events where type like 'daily%')::int log, (select count(*) from private.daily_runs)::int runs"))).toEqual({ log: 0, runs: 2 })
    await decide(old)
    expect((await row("select count(*)::int n from notifications where kind='reminder' and read_at is null")).n).toBe(0)
  })
  it("counts the day from when a stage began, not from when the proposal was sent", async () => {
    if (!(await isWorkday())) return
    await call("set_approval_flow", admin, [{ name: "Review", from: null, people: [boss] }, { name: "Management", from: null, people: [admin, manager] }], 1)
    const id = await draft(); await submit(id); await late(id); await decide2(boss, id)
    expect([(await call("daily_check")).waiting, await asked(id)]).toMatchObject([[], { length: 1 }])
    await nextDay(id); expect(await asked(id)).toHaveLength(2)
  })
  it("asks one more person each working day, until everyone in the stage was asked", async () => {
    if (!(await isWorkday())) return
    const id = await draft(); await submit(id)
    const told = async () => (await db.query("select user_id, kind from notifications where proposal_id=$1 order by id", [id])).rows
    const [first] = await asked(id)
    expect((await nextDay(id)).tell).toEqual([id])
    const [, second] = await asked(id)
    expect(second).not.toBe(first)
    expect(await told()).toEqual([{ user_id: first, kind: "submitted" }, { user_id: first, kind: "reminder" }, { user_id: second, kind: "submitted" }])
    for (const n of [3, 4, 4, 4]) { await nextDay(id); expect(await asked(id)).toHaveLength(n) }
    expect(new Set(await asked(id))).toEqual(new Set([boss, boss2, manager, admin]))
    // Never more than one reminder for each person, however long it takes.
    expect((await told()).filter((t) => t.kind === "reminder")).toHaveLength(4)
  })
  it("tells each person once in the morning, however many proposals wait, with the longest wait first", async () => {
    if (!(await isWorkday())) return
    await db.query("truncate private.notification_emails; delete from private.push_browsers")
    await call("set_approval_flow", admin, [{ name: "Review", from: null, people: [boss] }], 1)
    const ids: string[] = []
    for (const [n, company] of ["One", "Two", "Three"].entries()) {
      const id = await draft({ ...intake, company_name: company }); await submit(id); ids.push(id)
      await db.query("update proposals set stage_since = now() - make_interval(hours => $2) where id=$1", [id, 30 + n * 24])
    }
    await call("save_push", boss, "https://fcm.googleapis.com/one", "B".repeat(87), "a".repeat(22))
    const { tell } = await call("daily_check"), round = await call("take_reminders", tell)
    expect(round).toHaveLength(1)
    expect(round[0].items.map((i: { company: string; kind: string }) => [i.company, i.kind])).toEqual([["Three", "reminder"], ["Two", "reminder"], ["One", "reminder"]])
    expect(round[0]).toMatchObject({ to: expect.stringContaining("@"), browsers: [{ endpoint: "https://fcm.googleapis.com/one" }], items: [{ client: intake.client_name, price: intake.estimated_pricing }, {}, {}] })
    // One email of the day's 40, and nothing is handed out a second time, by this or by what sends at other times of the day.
    expect((await row("select count(*)::int n from private.notification_emails")).n).toBe(1)
    expect([await call("take_reminders", tell), await call("take_notification_emails", ids[0]), await call("take_pushes", ids[0])]).toEqual([[], [], []])
    // The bell still has each of them.
    expect((await row("select count(*)::int n from notifications where user_id=$1 and kind='reminder' and read_at is null", boss)).n).toBe(3)
  })
  it("leaves out the email for someone who switched it off or when the day's emails are used up, and the person without any way", async () => {
    if (!(await isWorkday())) return
    await db.query("truncate private.notification_emails; delete from private.push_browsers")
    await call("set_approval_flow", admin, [{ name: "Review", from: null, people: [boss] }], 1)
    const id = await draft(); await submit(id)
    const morning = async () => { await nextDay(id); return call("take_reminders", [id]) }
    await db.query("update profiles set notify_by_email = false where id=$1", [boss])
    try {
      expect(await morning()).toEqual([])
      await call("save_push", boss, "https://fcm.googleapis.com/one", "B".repeat(87), "a".repeat(22))
      expect(await morning()).toMatchObject([{ to: null, browsers: [{}], items: [{}] }])
    } finally { await db.query("update profiles set notify_by_email = true where id=$1", [boss]) }
    await db.query("insert into private.notification_emails select now() from generate_series(1, 40)")
    expect(await morning()).toMatchObject([{ to: null, browsers: [{}] }])
    await db.query("truncate private.notification_emails; delete from private.push_browsers")
    expect(await morning()).toMatchObject([{ to: expect.any(String), browsers: [] }])
    await refuses(as(boss, `select take_reminders('["${id}"]')`), /permission denied/)
  })
  it("puts what nobody can decide in a message of its own", async () => {
    if (!(await isWorkday())) return
    await db.query("truncate private.notification_emails; delete from private.push_browsers")
    await call("set_approval_flow", admin, [{ name: "Review", from: null, people: [boss] }], 1)
    const [a, b] = [await draft(), await draft({ ...intake, company_name: "Second" })]
    await submit(a); await submit(b)
    await db.query("update profiles set role = null where id=$1", [boss])
    try {
      await db.query("truncate private.daily_runs"); const { tell } = await call("daily_check")
      const round = await call("take_reminders", tell)
      // The author and the admin, each once about both.
      expect(round).toHaveLength(2)
      for (const one of round) expect(one.items.map((i: { kind: string }) => i.kind)).toEqual(["stuck", "stuck"])
    } finally { await db.query("update profiles set role = 'approver' where id=$1", [boss]) }
  })
  it("asks someone else at once when whoever was asked can no longer approve, and tells the author and the admins when nobody can", async () => {
    if (!(await isWorkday())) return
    await call("set_approval_flow", admin, [{ name: "Review", from: null, people: [boss, boss2] }], 1)
    const id = await draft(); await submit(id)
    const [first] = await asked(id), second = first === boss ? boss2 : boss
    const role = (who: string, to: string | null) => db.query("update profiles set role=$2 where id=$1", [who, to])
    try {
      await role(first, "salesperson"); await db.query("truncate private.daily_runs")
      expect((await call("daily_check")).tell).toEqual([id])
      expect(await asked(id)).toEqual([first, second])
      expect(await call("approval_state", id)).toEqual({ can: [second], total: 1, mine: false, asked: [second] })
      await role(second, null); await db.query("truncate private.daily_runs"); await call("daily_check")
      expect(await call("approval_state", id)).toEqual({ can: [], total: 0, mine: false, asked: [] })
      expect((await db.query("select user_id from notifications where kind='stuck'")).rows.map((r) => r.user_id).sort()).toEqual([sales, admin].sort())
      await refuses(decide(id, "approved", "", second), /no role yet/)
      // The way out: take it back, change the flow, and send it again.
      await call("withdraw_proposal", sales, id)
      expect((await row("select count(*)::int n from notifications where kind='stuck'")).n).toBe(0)
      await refuses(submit(id), /Nobody else can approve this proposal at the moment/)
      await call("set_approval_flow", admin, ONE_STAGE, 2); await submit(id); await decide(id, "approved", "", manager)
    } finally { await role(boss, "approver"); await role(boss2, "approver") }
  })
})

describe("adding people", () => {
  const hash = (n: string) => n.repeat(64).slice(0, 64)
  let made = 0
  /** What the app does: look, make the account, save. */
  const add = async (name: string, as = "approver", token = hash(String(made)), who = admin) => {
    const email = `new${made++}@koya.test`
    const id = (await call("begin_invite", who, email, as)) ?? (await row("insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id", email, { full_name: "x" })).id
    await call("save_invite", who, id, name, as, token)
    return { id: id as string, email, token }
  }
  const person = (id: string) => row("select full_name, role, invited_role, invited_at is not null as sent from profiles where id=$1", id)
  const log = async () => (await db.query("select actor_id, summary from events where type like 'team.%' order by id")).rows
  const gone = (id: string) => db.query("delete from auth.users where id=$1", [id])

  it("gives no access until the person has chosen a password, and then the role", async () => {
    const { id, token } = await add(" Bisi Ade ")
    expect(await person(id)).toEqual({ full_name: "Bisi Ade", role: null, invited_role: "approver", sent: false })
    await draft()
    expect([await as(id, "select 1 from proposals"), await as(id, "select 1 from roles")]).toEqual([[], []])
    // Nothing is asked of someone who is not there yet.
    const waits = await draft(); await submit(waits); expect((await call("approval_state", waits)).can).not.toContain(id)
    await call("invite_sent", id, hash("z")); expect((await person(id)).sent).toBe(false)
    await call("invite_sent", id, token); expect((await person(id)).sent).toBe(true)
    expect(await call("open_invite", token)).toEqual({ id, name: "Bisi Ade", email: expect.stringMatching(/^new\d+@koya\.test$/), invited: true })
    await call("finish_invite", token)
    expect(await person(id)).toEqual({ full_name: "Bisi Ade", role: "approver", invited_role: null, sent: false })
    expect((await call("approval_state", waits)).can).toContain(id)
    // A link works once.
    expect(await call("open_invite", token)).toBeNull()
    await refuses(call("finish_invite", token), /already used, or it is too old/)
    expect(await log()).toEqual([{ actor_id: admin, summary: "Added Bisi Ade to the team as Approver" }, { actor_id: id, summary: "Bisi Ade joined the team as Approver" }])
    await db.query("truncate proposals, events cascade"); await gone(id)
  })
  it("is only for those whose role allows it", async () => {
    const { id, email } = await add("Bisi")
    for (const who of [sales, boss, manager, stranger, id]) {
      await refuses(call("begin_invite", who, "x@koya.test", "admin"), /cannot add people|no role yet/)
      await refuses(call("save_invite", who, stranger, "Me", "admin", hash("q")), /cannot add people|no role yet/)
      await refuses(call("renew_link", who, admin, "admin", hash("q")), /cannot add people|no role yet/)
      await refuses(call("set_role", who, who, null, "admin"), /cannot add people|no role yet/)
    }
    for (const fn of ["begin_invite", "save_invite", "renew_link", "invite_sent", "open_invite", "finish_invite", "set_role"]) {
      expect([fn, (await row("select bool_or(has_function_privilege(r, p.oid, 'execute')) can from pg_proc p, unnest(array['anon', 'authenticated']) r where p.proname=$1 and p.pronamespace='public'::regnamespace", fn)).can]).toEqual([fn, false])
    }
    await refuses(as(admin, "select * from private.invites"), /permission denied/)
    // Only those who may see the team can see who was added.
    expect([(await as(boss, `select 1 from profiles where email='${email}'`)).length, (await as(admin, `select 1 from profiles where email='${email}'`)).length]).toEqual([0, 1])
    await gone(id)
  })
  it("refuses an address that is taken, an unknown role and a name that is empty or too long", async () => {
    const { id, email } = await add("Bisi")
    await refuses(call("begin_invite", admin, " SALES@koya.test", "approver"), /sales is already on the team with this address/)
    await refuses(call("begin_invite", admin, email, "approver"), /Bisi was already added with this address/)
    await refuses(call("save_invite", admin, id, "Again", "admin", hash("q")), /Someone else added this person just now/)
    await refuses(call("save_invite", admin, sales, "Tunde", "admin", hash("q")), /Someone else added this person just now/)
    await refuses(call("begin_invite", admin, "x@koya.test", "owner"), /Choose a role/)
    for (const name of [" ", "x".repeat(81)]) await refuses(call("save_invite", admin, stranger, name, "approver", hash("q")), /Enter a name of up to 80/)
    await gone(id)
  })
  it("takes up an account that has no role, and sends at most 20 links a day", async () => {
    expect(await call("begin_invite", admin, "stranger@koya.test", "approver")).toBe(stranger)
    await call("save_invite", admin, stranger, "Ada", "salesperson", hash("s"))
    for (let n = 0; n < 19; n++) await call("renew_link", admin, stranger, "salesperson", hash("s"))
    await refuses(call("renew_link", admin, stranger, "salesperson", hash("s")), /has sent 20 links/)
    await refuses(call("begin_invite", admin, "x@koya.test", "approver"), /has sent 20 links/)
    await call("set_role", admin, stranger, "salesperson", null); await db.query("update profiles set full_name='stranger' where id=$1", [stranger])
  })
  it("replaces a link with the next one, and lets it get too old", async () => {
    const { id } = await add("Bisi", "approver", hash("a"))
    expect(await call("renew_link", admin, id, "approver", hash("b"))).toMatchObject({ name: "Bisi", invited: true, role: "Approver" })
    expect([await call("open_invite", hash("a")), (await call("open_invite", hash("b"))).name]).toEqual([null, "Bisi"])
    const left = async (who: string) => Number((await row("select extract(epoch from expires_at - now()) / 3600 h from private.invites where user_id=$1", who)).h)
    expect(await left(id)).toBeCloseTo(168, 0)
    await db.query("update private.invites set expires_at = now() where user_id=$1", [id])
    expect(await call("open_invite", hash("b"))).toBeNull(); await refuses(call("finish_invite", hash("b")), /too old/); expect((await person(id)).role).toBeNull()
    // Someone who has joined keeps their role while the link is open, and it lasts a day.
    expect(await call("renew_link", admin, sales, "salesperson", hash("c"))).toMatchObject({ invited: false }); expect(await left(sales)).toBeCloseTo(24, 0)
    expect(await person(sales)).toMatchObject({ role: "salesperson", invited_role: null }); await call("finish_invite", hash("c")); expect(await person(sales)).toMatchObject({ role: "salesperson", invited_role: null })
    expect((await log()).at(-1)).toEqual({ actor_id: sales, summary: "sales chose a new password" })
    await gone(id)
  })
  it("changes a role, takes access away at once, and gives it back", async () => {
    const change = (was: string | null, to: string | null, who = admin, whom = other) => call("set_role", who, whom, was, to)
    await draft()
    expect(await change("salesperson", "approver")).toEqual({ tell: [], drop: false, short: false }); expect(await as(other, "select 1 from proposals")).toHaveLength(1)
    await refuses(change("salesperson", "admin"), /Someone else changed other while this page was open/); await refuses(change("approver", "owner"), /Choose a role/)
    await call("renew_link", admin, other, "approver", hash("d"))
    await change("approver", null); expect([await as(other, "select 1 from proposals"), await call("open_invite", hash("d"))]).toEqual([[], null])
    await refuses(call("renew_link", admin, other, null, hash("d")), /has no access\. Choose a role first/)
    await change(null, "salesperson"); await change("salesperson", "salesperson")
    expect((await log()).map((e) => e.summary)).toEqual(["Changed the role of other from Salesperson to Approver", "Made a link for other to choose a new password", "Took away the access of other, who was Approver", "Gave other access as Salesperson"])
    await refuses(change("admin", "salesperson", admin, admin), /You cannot change your own role/)
    await refuses(change("x", null, admin, "00000000-0000-0000-0000-000000000000"), /not on the team any more/)
  })
  it("takes an invitation back, so its link does nothing", async () => {
    const { id, token } = await add("Bisi")
    expect(await call("set_role", admin, id, "approver", "sales_manager")).toMatchObject({ drop: false }); expect(await person(id)).toMatchObject({ role: null, invited_role: "sales_manager" })
    expect(await call("set_role", admin, id, "sales_manager", null)).toMatchObject({ drop: true })
    expect([await call("open_invite", token), await person(id)]).toMatchObject([null, { role: null, invited_role: null }])
    await gone(id)
  })
  it("gives what waited for someone to the next person, and says when nobody is left", async () => {
    const id = await draft(); await submit(id)
    const [first] = await asked(id), key = (await person(first)).role
    try {
      expect(await call("set_role", admin, first === admin ? boss : first, first === admin ? "approver" : key, null)).toMatchObject({ tell: first === admin ? [] : [id] })
      if (first !== admin) {
        const now = await asked(id); expect([now.length, now[0]]).toEqual([2, first])
        expect((await db.query("select user_id, kind from notifications where proposal_id=$1", [id])).rows).toEqual([{ user_id: now[1], kind: "submitted" }])
      }
      await db.query("update approval_flow set stages=$1", [JSON.stringify([{ name: "Review", from: null, people: [manager] }])])
      const only = await draft(); await submit(only); expect(await asked(only)).toEqual([manager])
      expect(await call("set_role", admin, manager, (await person(manager)).role ?? null, "salesperson")).toMatchObject({ tell: [only], short: true })
      expect((await db.query("select user_id, kind from notifications where proposal_id=$1 order by user_id", [only])).rows).toEqual([sales, admin].sort().map((user_id) => ({ user_id, kind: "stuck" })))
    } finally { for (const [who, r] of [[boss, "approver"], [boss2, "approver"], [manager, "sales_manager"], [admin, "admin"]]) await db.query("update profiles set role=$2 where id=$1", [who, r]) }
  })
  it("never leaves the team without someone who can change it, also when two admins act at once", async () => {
    const { id, token } = await add("Second", "admin"); await call("finish_invite", token)
    const two = new pg.Client(`${base}/koya_test`); await two.connect()
    const drop = (c: pg.Client, who: string, whom: string) => c.query("select set_role($1, $2, 'admin', null)", [who, whom]).then(() => "done", (e: Error) => e.message)
    try {
      expect((await Promise.all([drop(db, admin, id), drop(two, id, admin)])).sort()).toEqual([expect.stringMatching(/no role yet/), "done"])
      expect((await row("select count(*)::int n from profiles where role='admin'")).n).toBe(1)
    } finally { await two.end(); await db.query("update profiles set role='admin' where id=$1", [admin]); await db.query("truncate events cascade"); await gone(id) }
  })
})

describe("searching for people", () => {
  const names = (page: { rows: { full_name?: string; name?: string }[] }) => page.rows.map((p) => p.full_name ?? p.name)
  it("finds the team by any words of the name, address or role, a page at a time", async () => {
    const find = async (text: string, skip = 0, size = 20, who = admin) => call("find_team", who, text, skip, size)
    expect(await find("")).toMatchObject({ total: 7 }); expect(names(await find(""))).toEqual(["admin", "boss", "boss2", "manager", "other", "sales", "stranger"])
    expect([names(await find("", 2, 3)), names(await find("", 99)), (await find("", 99)).total]).toEqual([["boss2", "manager", "other"], [], 7])
    expect([names(await find("APPROVER")), names(await find("boss approver")), names(await find("no access")), names(await find("100%")), names(await find("bos_"))]).toEqual([["boss", "boss2"], ["boss", "boss2"], ["stranger"], [], []])
    expect((await find("manager")).rows[0]).toEqual({ id: manager, email: "manager@koya.test", full_name: "manager", role: "sales_manager", invited_role: null, invited_at: null })
    // Someone who was added is found by the role they will get, and by not having joined.
    await db.query("update profiles set invited_role='approver', invited_at=now() where id=$1", [stranger])
    try { expect([names(await find("approver")), names(await find("not joined"))]).toEqual([["boss", "boss2", "stranger"], ["stranger"]]) } finally { await db.query("update profiles set invited_role=null, invited_at=null where id=$1", [stranger]) }
    for (const who of [sales, boss, manager, stranger]) expect(await find("", 0, 20, who)).toEqual({ total: 0, rows: [] })
  })
  it("finds only people who can approve, and shows their address only to someone who may see the team", async () => {
    const find = async (text: string, skip = 0, who = admin) => call("find_approvers", who, text, skip, 20)
    expect([names(await find("")), names(await find("boss2")), names(await find("sales")), names(await find("", 3))]).toEqual([["admin", "boss", "boss2", "manager"], ["boss2"], [], ["manager"]])
    expect((await find("boss2")).rows).toEqual([{ id: boss2, name: "boss2", email: "boss2@koya.test" }]); expect((await find("koya.test")).total).toBe(4)
    for (const who of [sales, boss, manager, stranger]) expect([await find("", 0, who), await call("chosen_approvers", who)]).toEqual([{ total: 0, rows: [] }, []])
    // A role that may set the flow and not see the team gets the names, and cannot find out an address by searching for it.
    await db.query("update roles set permissions = array_append(permissions, 'set_approval_flow') where key='sales_manager'")
    try { expect([(await find("boss2", 0, manager)).rows, (await find("koya.test", 0, manager)).total]).toEqual([[{ id: boss2, name: "boss2", email: null }], 0]) }
    finally { await db.query("update roles set permissions = array_remove(permissions, 'set_approval_flow') where key='sales_manager'") }
  })
  it("names the people in the saved stages who can still approve", async () => {
    await db.query("update approval_flow set stages=$1", [JSON.stringify([{ name: "Review", from: null, people: [boss2, boss] }, { name: "Any", from: null, people: null }, { name: "Last", from: 5, people: [boss, sales] }])])
    expect(await call("chosen_approvers", admin)).toEqual([{ id: boss, name: "boss" }, { id: boss2, name: "boss2" }])
  })
})

describe("the approval flow", () => {
  type Stage = { name: string; from: number | null; also?: Record<string, number>; people: string[] | null }
  const stage = (name: string, from: number | null = null, people: string[] | null = null): Stage => ({ name, from, people })
  const setFlow = async (...stages: Stage[]) => call("set_approval_flow", admin, stages, (await row("select version from approval_flow")).version)
  const priced = async (estimated_pricing: string) => draft({ ...intake, estimated_pricing })
  const at = (id: string) => row("select status, round, stage, stages from proposals where id=$1", id)
  /** A decision from a page that shows where the proposal is now. */
  const say = async (who: string, id: string, decision = "approved", { round, stage: n }: { round?: number; stage?: number } = {}, save = true) => {
    const v = await at(id)
    return call("decide_proposal", who, id, await rev(id), decision, decision === "approved" ? "" : "Shorter", save, round ?? v.round, n ?? v.stage)
  }
  const deliveries = async (id: string) => (await row("select count(*)::int n from deliveries where proposal_id=$1", id)).n

  it("asks whoever has the least waiting, and on a tie whoever was asked longest ago", async () => {
    const ids: string[] = []
    for (let n = 0; n < 5; n++) { const id = await draft(); await submit(id); ids.push(id) }
    const who = (await Promise.all(ids.map(asked))).map((a) => a[0])
    expect(new Set(who.slice(0, 4)).size).toBe(4)
    expect(who[4]).toBe(who[0])
    // The third person decides theirs, so they have the least waiting now.
    await decide(ids[2], "approved", "", who[2])
    const next = await draft(); await submit(next)
    expect(await asked(next)).toEqual([who[2]])
  })
  it("lets others in the stage step in, and gives it back to the same person after changes", async () => {
    const id = await draft(); await submit(id)
    const [first] = await asked(id), helper = [boss, boss2, manager, admin].find((w) => w !== first)!
    await say(helper, id, "changes_requested"); await submit(id)
    expect(await asked(id)).toEqual([helper])
  })
  it("sends a proposal through the stages its price calls for", async () => {
    await setFlow(stage("Review"), stage("Management", 5_000_000, [admin]), stage("Director", 20_000_000, [boss2]))
    const all = ["Review", "Management", "Director"]
    for (const [price, names] of [
      ["₦4,999,999.99", all.slice(0, 1)], ["₦5,000,000", all.slice(0, 2)], ["₦4,000,000 to ₦5,000,000, half upfront", all.slice(0, 2)], ["₦25,000,000 before VAT", all],
      ["₦0", all.slice(0, 1)], ["NGN 6,000,000, half upfront", all.slice(0, 2)], ["N6,000,000: half to start", all.slice(0, 2)],
      // Nothing is converted, and what cannot be read is not waved through.
      ["$500", all], ["GHS 5,000 to GHS 6,000", all], ["₦1.6m", all], ["To be agreed", all],
      // A higher amount in the terms is no way past a stage. A lower one, a percentage and a number of months are fine.
      ["₦1,000,000, plus ₦9,000,000 at the end", all], ["₦1,000,000, plus 9m at the end", all], ["₦1,000,000, and 9000000 later", all],
      ["₦1,000,000, plus 9 mil", all],
      // What comes on top is added.
      ["₦4,900,000 plus ₦4,900,000 on delivery", all.slice(0, 2)], ["₦4,500,000, + 500,000 for training", all.slice(0, 2)], ["₦4,000,000, half upfront, another ₦900,000 in March", all.slice(0, 1)], ["₦1,600,000, plus ₦300,000 a year for hosting", all.slice(0, 1)],
      ["₦1,000,000, ₦400,000 to start and 60% after 6 months", all.slice(0, 1)], ["₦1,000,000 plus 7.5% VAT", all.slice(0, 1)], ["₦1,000,000, 100 days after signing", all.slice(0, 1)],
      // Written before the price had its own boxes. None of these may be read as a small amount.
      ...["₦6 000 000", "₦6 mil", "₦6,000 k", "₦600 Thousand", "₦6,000 ,000", "₦6,000, 000", "₦6 million", "₦ 6,000,000", "₦6000000", "₦2,000,000 - ₦6,000,000", "₦2,000,000 and ₦6,000,000", "₦2,000,000 to $3,000,000", "₦2,000,000 to 6,000,000"].map((p) => [p, all] as const),
    ] as const) {
      const id = await priced(price), plan = await call("approval_plan", id)
      expect([price, plan.stages.map((s: Stage) => s.name), plan.enough]).toEqual([price, names, true])
    }
  })
  it("uses the amount of the price's own currency, and every price counts where there is none", async () => {
    const limited = (name: string, from: number, also: Record<string, number>, who: string) => ({ ...stage(name, from, [who]), also })
    await setFlow(stage("Review"), limited("Management", 5_000_000, { USD: 3_000, GHS: 40_000 }, admin), limited("Director", 20_000_000, { USD: 12_000.5 }, boss2))
    const all = ["Review", "Management", "Director"], one = all.slice(0, 1), two = all.slice(0, 2)
    for (const [price, names] of [
      ["₦4,999,999", one], ["₦5,000,000", two], ["$2,999.99", one], ["$3,000", two], ["$2,000 to $3,000, half upfront", two], ["$12,000.50 before VAT", all], ["$100 a month", one],
      // Cedis have an amount in one stage only, and pounds in none.
      ["GHS 39,999", ["Review", "Director"]], ["GHS 40,000", all], ["£100", all], ["XOF 100", all],
      ["$2,900 plus $1,500 for training", two], ["$1,000, half in dollars", one],
      // Two currencies in one price: nothing is converted, so nobody can say what the total is.
      ["$1,000, plus ₦900,000 for training", all], ["₦1,000,000, $500 upfront", all], ["$1,000, paid in naira", all], ["₦1,000,000 plus R50,000", all], ["$2,000 to £2,500", all],
      ["$1,000, plus 9,000 later", all], ["$1.5k", all],
    ] as const) {
      const id = await priced(price)
      expect([price, (await call("approval_plan", id)).stages.map((s: Stage) => s.name)]).toEqual([price, names])
    }
    const id = await priced("$3,000"); await submit(id)
    expect([(await at(id)).stages.length, (await call("approval_plan", id)).stages.map((s: Stage) => s.also)]).toEqual([2, [{}, { USD: 3_000, GHS: 40_000 }]])
    expect((await row("select summary from events where type='settings.approval_flow'")).summary).toBe("Changed the approval flow to 1. Review (every proposal, anyone who can approve); 2. Management (from ₦5,000,000 or $3,000 or GHS 40,000, admin); 3. Director (from ₦20,000,000 or $12,000.5, boss2)")
  })
  it("names the first three who can decide and counts the rest, instead of listing everyone", async () => {
    await db.query("insert into auth.users (email, raw_user_meta_data) select 'many'||n||'@koya.test', jsonb_build_object('full_name', 'Approver '||lpad(n::text, 2, '0')) from generate_series(1, 30) n; update profiles set role='approver' where email like 'many%'")
    try {
      const id = await draft(), names = async (ids: string[]) => Promise.all(ids.map(async (p) => (await row("select full_name from profiles where id=$1", p)).full_name))
      const [first] = (await call("approval_plan", id)).stages
      expect([await names(first.people), first.total]).toEqual([["admin", "Approver 01", "Approver 02"], 34])
      await submit(id); const last = (await row("select id from profiles where full_name='Approver 30'")).id, state = await call("approval_state", id, last)
      // Someone far down the list can still decide it, and its author cannot.
      expect([state.can.length, state.total, state.mine, (await call("approval_state", id, sales)).mine, (await call("approval_state", id)).mine]).toEqual([3, 34, true, false, false])
    } finally { await db.query("truncate proposals, events cascade"); await db.query("delete from auth.users where email like 'many%'") }
  })
  it("finds the stages of a price quickly", async () => {
    // The planner compiles a query that it thinks is large, which takes 90 ms here. This was missed until every submit was slow.
    const calls = "select count(private.stages_for(jsonb_build_object('estimated_pricing', '$' || n || ',000'))) from generate_series(1, 100) n"
    await db.query(calls)
    const start = performance.now(); await db.query(calls)
    expect(performance.now() - start).toBeLessThan(2_000)
  })
  it("refuses amounts in other currencies that make no sense, and keeps none for a stage that every proposal goes through", async () => {
    const save = (also: unknown, from: number | null = 5) => call("set_approval_flow", admin, [stage("Review"), { ...stage("Management", from), also }], 1)
    for (const also of [{ USD: 0 }, { USD: -1 }, { USD: 1e12 }]) await refuses(save(also), /Enter an amount above zero for “Management”/)
    for (const also of [{ NGN: 5 }, { BTC: 5 }, { usd: 5 }, { USD: "5" }, { USD: null }, [5], "5"]) await refuses(save(also), /Check the amounts for “Management”/)
    await save({ USD: 5 }, null)
    expect((await row("select stages from approval_flow")).stages[1]).toEqual({ name: "Management", from: null, people: null })
  })
  it("reads the same amount from a saved price as the form does", async () => {
    for (const typed of ["₦1.6m, half upfront", "N1.6 million", "₦2-3m", "₦500k-₦700k, half now", "₦200k a month", "₦1,650,000: half to start", "₦12,500.5", "₦0", "₦900,000 to 3 branches", "$5,000", "KES 40,000", "£1,200 to £1,500, monthly"]) {
      const line = tidyPrice(typed), price = priceFields(line)
      const read = await row("select currency, amount::float from private.price_of($1)", line)
      expect([line, read]).toEqual([line, { currency: price.currency, amount: topOf(price) }])
    }
  })
  it("makes the PDF, saves the client and tells the author only after the last stage", async () => {
    await setFlow(stage("Review"), stage("Management", 5_000_000, [admin]))
    const id = await priced("₦6,000,000"); await submit(id)
    const [first] = await asked(id)
    expect(first).not.toBe(admin)
    expect(await say(first, id, "approved", {}, false)).toBeNull()
    expect([await at(id), await deliveries(id), await clients()]).toMatchObject([{ status: "in_review", stage: 2 }, 0, []])
    expect(await asked(id)).toEqual([admin])
    expect((await db.query("select user_id, kind, note from notifications")).rows).toEqual([{ user_id: admin, kind: "submitted", note: "2 of 2, Management" }])
    await refuses(say(admin, id, "approved", {}, false), /is a new client/)
    expect(await say(admin, id)).not.toBeNull()
    expect([await status(id), await deliveries(id), (await clients()).length]).toEqual(["approved", 1, 1])
    expect((await db.query("select stage, stage_name, decided_by from approvals order by stage")).rows).toEqual([{ stage: 1, stage_name: "Review", decided_by: first }, { stage: 2, stage_name: "Management", decided_by: admin }])
    expect((await db.query("select summary from events where type like 'approval.%' order by id")).rows.map((r) => r.summary)).toEqual(["Sent for approval", "Approved stage 1 of 2, Review", "Approved the proposal"])
  })
  it("keeps someone for a later stage that cannot do without them", async () => {
    await setFlow(stage("Review"), stage("Management", null, [admin]))
    const id = await draft(), plan = await call("approval_plan", id)
    expect(new Set(plan.stages[0].people)).toEqual(new Set([boss, boss2, manager]))
    expect(plan.stages[1].people).toEqual([admin])
    await submit(id)
    await refuses(say(admin, id), /You are needed for a later stage, so someone else has to decide 1\. Review/)
    // Two people for two later stages are both kept.
    await call("withdraw_proposal", sales, id)
    await setFlow(stage("Review"), stage("Management", null, [admin, manager]), stage("Director", null, [admin, manager]))
    expect(new Set((await call("approval_plan", id)).stages[0].people)).toEqual(new Set([boss, boss2]))
  })
  it("never counts one person twice, and refuses people from outside the stage", async () => {
    await setFlow(stage("Review", null, [boss, boss2]), stage("Management"))
    const id = await draft(); await submit(id)
    await refuses(say(manager, id), /You are not one of the people who decide 1\. Review/)
    await say(boss, id)
    await refuses(say(boss, id), /You already approved this proposal\. It now waits for someone else at 2\. Management/)
    expect((await call("approval_state", id)).can).not.toContain(boss)
    await say(boss2, id)
    expect(await status(id)).toBe("approved")
  })
  it("refuses a decision from a page that is out of date", async () => {
    await setFlow(stage("Review"), stage("Management", null, [admin, manager]))
    const id = await draft(); await submit(id)
    await say(boss, id)
    await refuses(say(manager, id, "approved", { stage: 1 }), /changed since you opened it/)
    await call("withdraw_proposal", sales, id); await submit(id)
    // The version is the same, but this is a new round, so the first approval is needed again.
    await refuses(say(boss, id, "approved", { round: 1 }), /changed since you opened it/)
    // The version of the app before this one does not say which stage it means.
    await refuses(decide(id), /changed since you opened it/)
    expect(await at(id)).toMatchObject({ round: 2, stage: 1, status: "in_review" })
  })
  it("starts again at the first stage after changes, a withdrawal or an edit", async () => {
    await setFlow(stage("Review", null, [boss]), stage("Management", null, [admin]))
    const id = await draft(); await submit(id)
    await say(boss, id); await say(admin, id, "changes_requested")
    expect(await status(id)).toBe("draft")
    await submit(id); expect([await at(id), await asked(id)]).toMatchObject([{ round: 2, stage: 1 }, [boss]])
    await say(boss, id); await call("withdraw_proposal", sales, id); await submit(id)
    expect([await at(id), await asked(id)]).toMatchObject([{ round: 3, stage: 1 }, [boss]])
    await say(boss, id); await say(admin, id); await call("reopen_proposal", sales, id); await submit(id)
    expect(await at(id)).toMatchObject({ round: 4, stage: 1, status: "in_review" })
  })
  it("does not touch what the client has when a new version gets its first approval", async () => {
    const a = await approved(); await allow().catch(() => {})
    await call("begin_send", sales, a.id, a.delivery); await call("finish_send", sales, a.delivery, "sent", "re_1", null, null)
    await setFlow(stage("Review"), stage("Management", null, [admin]))
    await call("reopen_proposal", sales, a.id); await submit(a.id)
    expect(await say(boss, a.id)).toBeNull()
    expect((await db.query("select id, pdf_path from deliveries where proposal_id=$1", [a.id])).rows).toEqual([{ id: a.delivery, pdf_path: "x.pdf" }])
  })
  it("leaves what is waiting as it was sent when the flow changes, and refuses to send with an old view of it", async () => {
    const id = await draft(); await submit(id)
    const later = await draft(), { version } = await call("approval_plan", later)
    await setFlow(stage("Review"), stage("Management", null, [admin]))
    expect(await say(boss, id)).not.toBeNull()
    await refuses(call("submit_proposal", sales, later, await rev(later), 0, version), /approval stages changed while this page was open/)
    await call("submit_proposal", sales, later, await rev(later), 0, version + 1)
    expect((await at(later)).stages).toHaveLength(2)
  })
  it("counts two decisions at the same moment one after the other", async () => {
    await setFlow(stage("Review"), stage("Management", null, [admin, manager]))
    const id = await draft(); await submit(id)
    const second = new pg.Client(`${base}/koya_test`), revision = await rev(id); await second.connect()
    try {
      const ask = (c: pg.Client, who: string) => c.query("select decide_proposal($1,$2,$3,'approved','',true,1,1)", [who, id, revision]).then(() => "ok", (e: Error) => e.message)
      const both = await Promise.all([ask(db, boss), ask(second, boss2)])
      expect(both.sort()).toEqual(["This proposal changed since you opened it. Reload the page and read it again.", "ok"])
      expect(await at(id)).toMatchObject({ stage: 2, status: "in_review" })
    } finally { await second.end() }
  })
  it("refuses to send what could never be approved", async () => {
    await setFlow(stage("Review"), stage("Management", 5_000_000, [admin]))
    const own = await call("create_proposal", admin, { ...intake, estimated_pricing: "₦6,000,000" })
    await call("save_run", admin, own, await call("begin_run", admin, own, "draft"), SIX, null)
    expect((await call("approval_plan", own)).enough).toBe(false)
    await refuses(call("submit_proposal", admin, own, await rev(own), 0), /goes through 2 stages, each with a different person, and there are not enough/)
    expect(await at(own)).toMatchObject({ status: "draft", round: 0 })
  })
  it("saves only a flow that makes sense, for admins only, and logs it in words", async () => {
    const no = (why: RegExp, ...stages: unknown[]) => refuses(call("set_approval_flow", admin, stages, 1), why)
    await no(/1 to 8 stages/)
    await no(/1 to 8 stages/, ...Array.from({ length: 9 }, (_, n) => stage(`S${n}`)))
    await no(/Give stage 2 a name/, stage("Review"), stage("  "))
    await no(/Give stage 1 a name/, stage("x".repeat(41)))
    await no(/Two stages are called “review”/, stage("Review"), stage("review"))
    await no(/first stage has to cover every proposal/, stage("Review", 5))
    for (const from of [0, -5, 1e12]) await no(/amount above zero for “Two”/, stage("Review"), stage("Two", from))
    await no(/Choose at least one person for “Two”/, stage("Review"), stage("Two", 5, []))
    // A salesperson cannot approve, so they do not count.
    await no(/Choose at least one person for “Two”/, stage("Review"), stage("Two", 5, [sales, crypto.randomUUID()]))
    await no(/not enough people/, stage("One", null, [boss]), stage("Two", null, [boss]))
    await no(/not enough people/, ...["1", "2", "3", "4", "5"].map((n) => stage(n)))
    for (const who of [sales, boss, manager]) await refuses(call("set_approval_flow", who, ONE_STAGE, 1), /does not allow this/)
    await call("set_approval_flow", admin, [stage(" Review "), stage("Management", 5_000_000, [admin, admin])], 1)
    await refuses(call("set_approval_flow", admin, ONE_STAGE, 1), /Someone else changed the approval flow/)
    expect(await row("select version, stages from approval_flow")).toEqual({ version: 2, stages: [stage("Review"), stage("Management", 5_000_000, [admin])] })
    await setFlow(stage("Review"), stage("Management", 5_000_000, [admin]))
    expect((await db.query("select summary from events where type='settings.approval_flow'")).rows).toEqual([{ summary: "Changed the approval flow to 1. Review (every proposal, anyone who can approve); 2. Management (from ₦5,000,000, admin)" }])
  })
  it("says at once when the next stage has nobody left, and stops saying that someone has it who cannot decide", async () => {
    await setFlow(stage("Review", null, [boss]), stage("Management", 5_000_000, [admin, boss2]))
    const small = await priced("₦1,000,000"), big = await priced("₦6,000,000"); await submit(small); await submit(big)
    const role = (who: string, to: string | null) => db.query("update profiles set role=$2 where id=$1", [who, to])
    const waits = async () => call("waiting_for", [small, big, crypto.randomUUID()])
    expect([await waits(), await call("flow_has_people")]).toEqual([{ [small]: [boss], [big]: [boss] }, true])
    try {
      await role(boss2, "salesperson")
      expect([await waits(), await call("flow_has_people")]).toEqual([{ [small]: [boss], [big]: [boss] }, true])
      await db.query("update approval_flow set stages=$1", [JSON.stringify([stage("Review"), stage("Management", 5_000_000, [boss2])])])
      expect(await call("flow_has_people")).toBe(false)
      const mid = await row("update proposals set stages=$2 where id=$1 returning id", big, JSON.stringify([stage("Review", null, [boss]), stage("Management", 5_000_000, [boss2])]))
      await say(boss, mid.id)
      expect([await at(big), await call("waiting_for", [big])]).toMatchObject([{ status: "in_review", stage: 2 }, { [big]: [] }])
      expect((await db.query("select user_id, note from notifications where kind='stuck' and proposal_id=$1", [big])).rows.map((r) => [r.user_id, r.note]).sort()).toEqual([sales, admin].map((w) => [w, "2 of 2, Management"]).sort())
      // Both hear it by email too, and it is gone once the proposal is taken back.
      expect((await call("take_notification_emails", big)).map((d: { kind: string }) => d.kind)).toEqual(["stuck", "stuck"])
      await call("withdraw_proposal", sales, big)
      expect((await row("select count(*)::int n from notifications where kind='stuck'")).n).toBe(0)
    } finally { await role(boss2, "approver") }
  })
  it("does not say that someone has it who is now needed for a later stage", async () => {
    await setFlow(stage("Review", null, [boss]), stage("Last", null, [boss, boss2]))
    const id = await draft(); await submit(id)
    expect(await call("waiting_for", [id])).toEqual({ [id]: [boss] })
    try {
      await db.query("update profiles set role='salesperson' where id=$1", [boss2])
      expect([await call("waiting_for", [id]), await call("approval_state", id)]).toEqual([{ [id]: [] }, { can: [], total: 0, mine: false, asked: [] }])
    } finally { await db.query("update profiles set role='approver' where id=$1", [boss2]) }
  })
  it("takes back what was asked once changes are requested, and never takes a missing tick for a yes", async () => {
    const id = await draft(); await submit(id)
    const [first] = await asked(id), v = await at(id)
    await refuses(call("decide_proposal", first, id, await rev(id), "approved", "", null, v.round, v.stage), /is a new client/)
    await say(first, id, "changes_requested")
    expect((await db.query("select user_id, kind from notifications")).rows).toEqual([{ user_id: sales, kind: "changes_requested" }])
  })
  it("asks to confirm a new address for a company that is saved already", async () => {
    await call("add_client", admin, "Amara Nwosu", "Palmgrove", "someone@else.example")
    const id = await draft(); await submit(id)
    await refuses(say((await asked(id))[0], id, "approved", {}, false), /is a new client. Confirm that the app may email amara@example.com/)
  })
  it("keeps the stages still while a proposal is being sent", async () => {
    const id = await draft(), second = new pg.Client(`${base}/koya_test`); await second.connect()
    try {
      await second.query("begin"); await second.query("select public.submit_proposal($1, $2, $3, 0, 1)", [sales, id, await rev(id)])
      await db.query("set lock_timeout = '200ms'")
      await refuses(call("set_approval_flow", admin, [stage("Other")], 1), /lock timeout/)
    } finally { await db.query("reset lock_timeout"); await second.query("rollback"); await second.end() }
  })
  it("logs an amount as it was typed", async () => {
    await setFlow(stage("Review"), stage("Two", 12_500.5), stage("Three", 1_000_000))
    expect((await row("select summary from events where type='settings.approval_flow'")).summary).toMatch(/Two \(from ₦12,500\.5, .*Three \(from ₦1,000,000, /)
  })
  it("starts on a database that is in use: what waits can be decided, and a client saved twice becomes one", async () => {
    const old = await database("koya_test_old")
    try {
      await migrate(old, (f) => f < "0019")
      const one = async (sql: string, ...args: unknown[]) => (await old.query(sql, args)).rows[0]
      const user = async (name: string, role: string | null) => { const { id } = await one("insert into auth.users(email, raw_user_meta_data) values ($1, $2) returning id", `${name}@koya.test`, { full_name: name }); await old.query("update profiles set role=$2 where id=$1", [id, role]); return id as string }
      const [writer, ngozi, kemi] = [await user("Tunde", "salesperson"), await user("Ngozi", "approver"), await user("Kemi", "admin")]; await user("New", null)
      const make = async (company: string, until: "draft" | "in_review" | "approved", by = writer) => {
        const { id } = await one("select public.create_proposal($1, $2) id", by, JSON.stringify({ ...intake, company_name: company }))
        const { run } = await one("select public.begin_run($1, $2, 'draft') run", by, id)
        await old.query("select public.save_run($1, $2, $3, $4, null)", [by, id, run, JSON.stringify(SIX)])
        if (until !== "draft") await old.query("select public.submit_proposal($1, $2, (select revision from proposals where id=$2), 0)", [by, id])
        if (until === "approved") await old.query("select public.decide_proposal($1, $2, (select revision from proposals where id=$2), 'approved', '', true)", [ngozi, id])
        return id as string
      }
      const waits = await make("Bluewave", "in_review"), hers = await make("Palmgrove", "in_review", kemi), done = await make("Adire House", "approved"); await make("Later", "draft")
      await old.query("insert into clients (client_name, company_name, email, saved_by, saved_at) values ('Amara', 'ADIRE  HOUSE LTD.', 'amara@example.com', $1, now() + interval '1 minute')", [kemi])

      await migrate(old, (f) => f >= "0019")
      const asks = async (id: string) => (await old.query("select user_id from approval_asks where proposal_id=$1", [id])).rows.map((r) => r.user_id).sort()
      expect([await asks(waits), await asks(hers), await asks(done)]).toEqual([[ngozi, kemi].sort(), [ngozi], []])
      expect(await one("select round, stage, stage_since = submitted_at as same from proposals where id=$1", waits)).toEqual({ round: 1, stage: 1, same: true })
      expect((await old.query("select company_name from clients order by 1")).rows).toEqual([{ company_name: "Adire House" }])
      expect((await old.query("select summary from events where type='client.removed'")).rows).toEqual([{ summary: "Removed Amara at ADIRE  HOUSE LTD. from the clients, because amara@example.com was saved twice for this company" }])
      // The version of the app from before still runs for a moment, and names no round or stage.
      await old.query("select public.decide_proposal(p_actor => $1, p_id => $2, p_revision => (select revision from proposals where id=$2), p_decision => 'approved', p_comment => '', p_save_client => true)", [ngozi, waits])
      expect((await one("select status from proposals where id=$1", waits)).status).toBe("approved")
    } finally { await old.end() }
  }, 30_000)
  it("changes no table without saying which rows, because Supabase refuses that when the app asks", async () => {
    const { rows } = await db.query("select p.proname as name, p.prosrc as body from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private')")
    const unsafe = rows.flatMap(({ name, body }: { name: string; body: string }) => body.replace(/--.*$/gm, "").split(";")
      .filter((s) => /\b(?:update\s+(?:public|private)\.|delete\s+from\s)/i.test(s) && !/\bwhere\b/i.test(s)).map((s) => `${name}: ${s.trim()}`))
    expect(rows.length).toBeGreaterThan(40)
    expect(unsafe).toEqual([])
  })
  it("is not open to browsers", async () => {
    const id = await draft(); await submit(id)
    for (const who of [sales, boss, admin]) for (const table of ["approval_flow", "approval_asks"]) await refuses(as(who, `select * from ${table}`), /permission denied/)
    await refuses(as(boss, `insert into approval_asks (proposal_id, round, stage, user_id) values ('${id}', 1, 1, '${boss2}')`), /permission denied/)
    for (const f of [`approval_plan('${id}')`, `approval_state('${id}')`, `waiting_for('["${id}"]')`, "flow_has_people()", `set_approval_flow('${admin}','[]',1)`]) await refuses(as(admin, `select ${f}`), /permission denied/)
  })
  it("always reaches the end, whatever the flow and whoever steps in", async () => {
    // The same numbers every time, so a failure can be repeated.
    let seed = 7
    const random = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n }
    const everyone = [boss, boss2, manager, admin]
    /** Whether the stages can each get a person of their own, found by trying everything. */
    const works = (stages: Stage[], used: string[] = []): boolean =>
      !stages.length || everyone.some((w) => !used.includes(w) && (!stages[0].people || stages[0].people.includes(w)) && works(stages.slice(1), [...used, w]))
    let ended = 0
    for (let n = 0; n < 60; n++) {
      await db.query("truncate proposals cascade")
      const stages = Array.from({ length: 1 + random(4) }, (_, i) => stage(`S${i + 1}`, null, random(3) ? everyone.filter(() => random(2)) : null)).filter((s) => !s.people || s.people.length)
      if (!stages.length) continue
      const saved = await setFlow(...stages).then(() => true, (e: Error) => { expect(e.message).toMatch(/not enough people/); return false })
      expect([stages, saved]).toEqual([stages, works(stages)])
      if (!saved) continue
      const id = await draft({ ...intake, company_name: `Flow ${n}` }); await submit(id)
      const did: string[] = []
      while ((await status(id)) === "in_review") {
        const { can, asked: who } = await call("approval_state", id)
        expect(who).toHaveLength(1); expect(can).toContain(who[0])
        const next = can[random(can.length)]
        await say(next, id); did.push(next)
      }
      expect([new Set(did).size, await status(id)]).toEqual([stages.length, "approved"]); ended++
    }
    expect(ended).toBeGreaterThan(20)
  }, 30_000)
})

it("no function writes that the AI did something", async () => {
  const { rows } = await db.query("select p.proname as name, p.prosrc as body from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private')")
  expect(rows.filter(({ body }: { body: string }) => /\bAI\b/.test(body.replace(/--.*$/gm, ""))).map(({ name }: { name: string }) => name)).toEqual([])
  await call("set_drill", admin, "ai", true)
  expect((await db.query("select summary from events where type = 'settings.drill' order by id desc limit 1")).rows[0].summary).toBe("Set the next writing step to fail once")
  await call("set_drill", admin, "ai", false)
})

describe("search", () => {
  type Row = { company_name: string }
  const find = async (who: string, text: string, show = "all"): Promise<{ counts: Record<string, number>; rows: Row[] }> => call("list_proposals", who, show, 0, 20, text)
  const log = async (who: string, text: string, failures = false): Promise<{ total: number; rows: { summary: string; company: string | null; actor: string | null }[] }> => call("list_events", who, null, failures, 0, 20, text)
  const add = (who: string, company_name: string, client_name = "Ada Obi", client_email = "ada@x.example") => call("create_proposal", who, { ...intake, company_name, client_name, client_email })
  const names = async (who: string, text: string, show?: string) => (await find(who, text, show)).rows.map((r) => r.company_name).sort()

  it("finds proposals by words from the company, client, address or salesperson, in any order", async () => {
    await add(sales, "Harbour Foods Ltd", "Musa Bello", "musa@harbour.example"); await add(sales, "Kora Schools"); await add(other, "Harbour Print")
    const { rows: [{ full_name }] } = await db.query("select full_name from profiles where id = $1", [other])
    expect(await names(boss, "harbour")).toEqual(["Harbour Foods Ltd", "Harbour Print"])
    expect(await names(boss, "BELLO  harb")).toEqual(["Harbour Foods Ltd"])
    expect(await names(boss, "musa@harbour")).toEqual(["Harbour Foods Ltd"])
    expect(await names(boss, `harbour ${full_name.split(" ")[0]}`)).toEqual(["Harbour Print"])
    expect(await names(boss, "Kora Schools Limited")).toEqual(["Kora Schools"])
    for (const nothing of ["zzz", "%", "_____________________________________", "\\"]) expect(await names(boss, nothing)).toEqual([])
    expect(await names(boss, "   ")).toHaveLength(3)
  })
  it("counts only what matches under each filter", async () => {
    await add(sales, "Harbour Foods"); await add(sales, "Kora Schools"); const id = await add(sales, "Harbour Print")
    await db.query("update proposals set status = 'sent' where id = $1", [id])
    const { counts } = await find(sales, "harbour", "sent")
    expect(counts).toMatchObject({ all: 2, draft: 1, sent: 1, failed: 0 })
    expect(await names(sales, "harbour", "sent")).toEqual(["Harbour Print"])
  })
  it("never finds what the person may not see", async () => {
    await add(other, "Secret House", "Zainab Sule", "zainab@secret.example")
    for (const text of ["secret", "zainab", "house secret", "created"]) {
      expect((await find(sales, text)).counts.all).toBe(0)
      expect((await log(sales, text)).rows.filter((e) => e.company === "Secret House")).toEqual([])
    }
    expect((await find(boss, "secret")).counts.all).toBe(1)
    expect((await log(boss, "secret")).total).toBeGreaterThan(0)
  })
  it("finds entries of the log by what happened, the client or the person, and keeps to failures if asked", async () => {
    const id = await add(sales, "Harbour Foods"); await add(sales, "Kora Schools")
    const { rows: [{ full_name }] } = await db.query("select full_name from profiles where id = $1", [sales])
    await call("fail_run", sales, id, await call("begin_run", sales, id, "draft"), "ai", "Writing is busy for a moment.", "429")
    expect((await log(boss, "created harbour")).rows.map((e) => [e.summary, e.company])).toEqual([["Created the proposal", "Harbour Foods"]])
    expect((await log(boss, full_name)).total).toBe((await log(boss, "")).total)
    expect((await log(boss, "harbour", true)).rows.map((e) => e.summary)).toEqual([expect.stringContaining("busy")])
    expect((await log(boss, "kora", true)).total).toBe(0)
    expect((await log(sales, "created")).total).toBe(2)
  })
  it("answers the app from before, which sends no text", async () => {
    await add(sales, "Kora Schools")
    expect((await call("list_proposals", sales, "all", 0, 20)).counts.all).toBe(1)
    expect((await call("list_events", sales, null, false, 0, 20)).total).toBeGreaterThan(0)
  })
})

describe("one page at a time", () => {
  type Row = { id: string; company_name: string; waiting: boolean }
  const list = async (who: string, show = "all", skip = 0, size = 20): Promise<{ counts: Record<string, number>; rows: Row[] }> => call("list_proposals", who, show, skip, size)
  const names = (rows: { company_name: string }[]) => rows.map((r) => r.company_name)
  const mine = async (who: string, company_name: string) => call("create_proposal", who, { ...intake, company_name })
  const set = (id: string, what: string) => db.query(`update proposals set ${what} where id = $1`, [id])

  it("gives every proposal once over the pages, only to those who may see it, with the same totals on each page", async () => {
    for (let n = 0; n < 23; n++) await mine(sales, `Company ${n}`)
    await mine(other, "Not theirs")
    // All changed at the same moment, which is where rows get lost between pages.
    await db.query("update proposals set updated_at = '2026-12-30'")
    const pages = [await list(sales), await list(sales, "all", 20), await list(sales, "all", 40)]
    expect(pages.map((p) => [p.rows.length, p.counts.all])).toEqual([[20, 23], [3, 23], [0, 23]])
    expect(new Set(names(pages.flatMap((p) => p.rows))).size).toBe(23)
    expect([(await list(boss)).counts.all, names((await list(other)).rows), (await list(stranger)).counts.all]).toEqual([24, ["Not theirs"], 0])
    // The number of rows someone can ask for has an end.
    expect((await list(boss, "all", 0, 5000)).rows).toHaveLength(24)
  })
  it("puts what needs a person first, with the longest wait on top, and counts the same for the sidebar", async () => {
    await call("set_approval_flow", admin, [{ name: "Review", from: null, people: [boss] }], 1)
    const [old, fresh, idle] = [await draft({ ...intake, company_name: "Old" }), await draft({ ...intake, company_name: "Fresh" }), await draft({ ...intake, company_name: "Idle" })]
    await submit(old); await submit(fresh); await set(old, "submitted_at = now() - interval '3 days'"); await set(idle, "updated_at = now() + interval '1 minute'")
    const seen = await list(boss)
    expect(seen.rows.map((r) => [r.company_name, r.waiting])).toEqual([["Old", true], ["Fresh", true], ["Idle", false]])
    expect(seen.rows[0]).toMatchObject({ owner: "sales", asked: ["boss"], status: "in_review" })
    // Someone else in the company sees them, and has nothing to do.
    expect([await call("waiting_count", boss), await call("waiting_count", boss2), await call("waiting_count", sales)]).toEqual([2, 0, 0])
    expect(names((await list(boss2)).rows)[0]).toBe("Idle")
    await decide(old, "changes_requested", "Shorter")
    expect([await call("waiting_count", boss), await call("waiting_count", sales), names((await list(sales)).rows)[0]]).toEqual([1, 1, "Old"])
  })
  it("finds failures by the same rules as the page words them", async () => {
    const seconds = (n: number) => `now() - interval '${n} seconds'`
    const states: string[] = ["status='draft'", `last_error='{"message":"Busy"}'`, `run_id=gen_random_uuid(), run_started_at=${seconds(30)}`, `run_id=gen_random_uuid(), run_started_at=${seconds(300)}`, "run_id=gen_random_uuid()",
      "status='in_review'", "status='delivery_failed'", `status='sending', updated_at=${seconds(10)}`, `status='sending', updated_at=${seconds(100)}`, "status='approved'", `status='sent', last_error='{"message":"Busy"}'`]
    const reports = [null, "outcome=null", "pdf_path=null, pdf_error='x'", `outcome='unknown', last_attempt_at=${seconds(10)}`, `outcome='unknown', last_attempt_at=${seconds(100)}`, "outcome='bounced'"]
    let failed = 0
    for (const state of states) for (const report of reports) {
      await db.query("truncate proposals cascade")
      let id: string
      if (report) { const a = await approved(); id = a.id; await db.query(`update deliveries set ${report} where id = $1`, [a.delivery]) } else id = await draft()
      await set(id, `status='draft', last_error=null, run_id=null, run_started_at=null`); await set(id, state)
      const [{ rows: [row], counts }, found] = [await list(sales), (await list(sales, "failed")).rows.length]
      const says = openFailure(row as unknown as Parameters<typeof openFailure>[0]) !== null
      expect([state, report, found === 1, counts.failed === 1]).toEqual([state, report, says, says])
      // The dashboard sorts it in the same way.
      expect([state, report, Boolean((await call("dashboard", sales)).steps.fix)]).toEqual([state, report, says])
      if (says) failed++
    }
    expect(failed).toBeGreaterThan(15)
  }, 30_000)
  it("counts the dashboard for each person", async () => {
    const sentOne = await approved(), waits = await draft({ ...intake, company_name: "Waits" }), back = await draft({ ...intake, company_name: "Back" }), ready = await draft({ ...intake, company_name: "Ready" })
    await db.query("update proposals set status='sent' where id=$1", [sentOne.id])
    await db.query("update deliveries set outcome='sent', sent_at=now(), delivered_at=now() where proposal_id=$1", [sentOne.id])
    await submit(waits); await submit(back); await decide(back, "changes_requested", "Shorter"); await submit(ready); await decide(ready)
    await mine(other, "Broken"); await db.query("update proposals set last_error='{\"message\":\"Busy\"}' where company_name='Broken'")
    await call("log_ai_call", sales, waits, "draft", "m", 1, 1, 0.25, true, null, 5); await call("log_ai_call", other, null, "notes", "m", 1, 1, 0.5, true, null, 5)
    const seller = await call("dashboard", sales), [asked1] = await asked(waits), approver = await call("dashboard", asked1)
    expect(seller).toMatchObject({ total: 4, status: { sent: 1, in_review: 1, draft: 1, approved: 1 }, sent: { sent: 1, delivered: 1 } })
    expect(Object.fromEntries(Object.entries(seller.steps as Record<string, { total: number; rows: Row[] }>).map(([k, v]) => [k, [v.total, ...names(v.rows)]]))).toEqual({ waiting: [1, "Waits"], change: [1, "Back"], send: [1, "Ready"] })
    expect(seller.steps.change.rows[0].comment).toBe("Shorter")
    expect(approver).toMatchObject({ total: 5, failed: { run: 1 } }); expect(seller.failed).toEqual({})
    // What writing cost is for whoever runs the app.
    expect([await call("day_spend", admin), await call("day_spend", asked1), await call("day_spend", sales)]).toEqual([{ calls: 2, cost: 0.75 }, null, null])
    expect(Object.fromEntries(Object.entries(approver.steps as Record<string, { rows: Row[] }>).map(([k, v]) => [k, names(v.rows)]))).toEqual({ decide: ["Waits"], other: ["Broken"] })
    // A bounce is not a send, and neither is one from long ago.
    await db.query("update deliveries set outcome='bounced'"); expect((await call("dashboard", sales)).sent).toEqual({ sent: 0, delivered: 0 })
    await db.query("update deliveries set outcome='sent', sent_at=now() - interval '31 days'"); expect((await call("dashboard", sales)).sent).toEqual({ sent: 0, delivered: 0 })
    // It holds at most five of a kind, and says how many there are.
    for (let n = 0; n < 9; n++) { const id = await mine(sales, `Failed ${n}`); await set(id, "last_error='{}'") }
    const many = (await call("dashboard", sales)).steps.fix; expect([many.total, many.rows.length]).toEqual([9, 5])
  })
  it("adds up what proposals are worth for each currency, and reads the price as the form writes it", async () => {
    const prices = ["₦1,600,000, half upfront", "₦2,000,000 to ₦3,000,000", "N900,000: later", "NGN 400,000", "$12,000 a month", "", "₦6 million", "₦1,000, 000"]
    for (const [n, estimated_pricing] of prices.entries()) await db.query("update proposals set intake = intake || jsonb_build_object('estimated_pricing', $2::text) where id=$1", [await mine(sales, `Priced ${n}`), estimated_pricing])
    await db.query("update proposals set intake = intake || '{\"estimated_pricing\":\"₦50\"}' where id=$1", [await mine(other, "Not yours")])
    const worth = async (who: string) => Object.fromEntries((await call("dashboard", who)).worth.map((w: { in: string | null; n: number; sum: number | null }) => [w.in ?? "none", [w.n, w.sum]]))
    // Of a range the lower amount counts. What cannot be read for certain counts as no price, not as zero.
    expect(await worth(sales)).toEqual({ "₦": [4, 4_900_000], $: [1, 12_000], none: [3, null] })
    expect((await worth(admin))["₦"]).toEqual([5, 4_900_050])
  })
  it("shows what was sent on which day in Lagos, and how long each step took", async () => {
    const send = async (company: string, when: string, delivered = true) => {
      const a = await approved(); await set(a.id, `status='sent', intake = intake || '{"company_name":"${company}","estimated_pricing":"₦1,000,000"}', created_at = ${when} - interval '30 minutes'`)
      await db.query(`update events set created_at = ${when} - interval '20 minutes' where proposal_id = $1 and type = 'approval.requested'`, [a.id])
      await db.query(`update approvals set decided_at = ${when} - interval '5 minutes' where proposal_id = $1`, [a.id])
      await db.query(`update deliveries set outcome='sent', sent_at=${when}, delivered_at=${delivered ? when : "null"} where id = $1`, [a.delivery]); return a
    }
    const today = "date_trunc('day', now() at time zone 'Africa/Lagos')", lagos = (at: string) => `((${at}) at time zone 'Africa/Lagos')`
    const { rows: [{ d0, d1, d29 }] } = await db.query(`select to_char(${today},'YYYY-MM-DD') d0, to_char(${today} - interval '1 day','YYYY-MM-DD') d1, to_char(${today} - interval '29 days','YYYY-MM-DD') d29`)
    // Just after midnight and just before it: the same two days in Lagos, though it is one day in London.
    const first = await send("A", lagos(`${today} + interval '1 minute'`)); await send("B", lagos(`${today} - interval '1 minute'`), false); await send("C", lagos(`${today} - interval '29 days'`)); await send("D", lagos(`${today} - interval '29 days 1 minute'`))
    const seen = await call("dashboard", sales)
    expect(seen.days).toEqual([d29, d1, d0].map((day) => ({ day, in: "₦", n: 1, sum: 1_000_000 }))); expect(seen.sent).toEqual({ sent: 3, delivered: 2 })
    expect(seen.took).toEqual({ n: 3, write: 600, approve: 900, send: 300, total: 1800 })
    // Sent again as a new version: one proposal, on the new day, and its time from the start is not counted again.
    await db.query("update deliveries set sent_at = sent_at - interval '3 days' where id=$1", [first.delivery])
    await db.query("insert into approvals (id, proposal_id, revision, round, stage, stage_name, decision, content, content_hash, decided_by) select gen_random_uuid(), proposal_id, 9, 9, 1, 'Review', decision, content, content_hash, decided_by from approvals where proposal_id=$1", [first.id])
    await db.query(`insert into deliveries (proposal_id, approval_id, token, to_email, outcome, sent_at) select $1, id, 'second', 'x@y.example', 'sent', ${lagos(`${today} + interval '2 minutes'`)} from approvals where proposal_id=$1 and revision=9`, [first.id])
    const again = await call("dashboard", sales); expect([again.sent.sent, again.days.map((d: { day: string }) => d.day), again.took.n]).toEqual([3, [d29, d1, d0], 3])
    expect((await call("dashboard", other))).toMatchObject({ days: [], sent: { sent: 0, delivered: 0 }, took: { n: 0, total: null } })
  })
  it("shows the five newest entries that the person may see", async () => {
    await mine(sales, "Mine"); await mine(other, "Theirs"); await call("add_client", manager, "A", "B", "a@b.example"); const gone = await mine(sales, "Gone"); await call("delete_proposal", sales, gone); await mine(sales, "Newest")
    for (const who of [sales, other, boss, admin]) expect([who, (await call("dashboard", who)).latest]).toEqual([who, (await call("list_events", who, null, false, 0, 5)).rows.map((e: Record<string, unknown>) =>
      Object.fromEntries(["id", "proposal_id", "type", "level", "summary", "created_at", "actor_id", "actor", "company"].map((k) => [k, e[k]])))])
  })
  it("searches the clients by every word, in any column, and gives each one once over the pages", async () => {
    const add = (name: string, company: string, email: string) => call("add_client", admin, name, company, email)
    await add("Amara Nwosu", "Palmgrove Dental", "amara@palm.example"); await add("Tolu Ade", "Dental World Ltd", "tolu@world.example"); await add("Bola Palm", "Adire House", "bola@adire.example"); await add("Ọlá Bello", "St. Mary's 100%", "ola_b@mary.example")
    const find = async (text: string, skip = 0, size = 20) => { const { total, rows } = await call("find_clients", text, skip, size); return [total, ...names(rows)] }
    expect(await find("")).toEqual([4, "Adire House", "Dental World Ltd", "Palmgrove Dental", "St. Mary's 100%"])
    // The company that starts with the text first, then with it inside, then found by a person or an address.
    expect(await find("dental")).toEqual([2, "Dental World Ltd", "Palmgrove Dental"]); expect(await find("PALM")).toEqual([2, "Palmgrove Dental", "Adire House"])
    expect(await find("  dental   amara ")).toEqual([1, "Palmgrove Dental"]); expect(await find("adire.example")).toEqual([1, "Adire House"]); expect(await find("ọlá")).toEqual([1, "St. Mary's 100%"])
    expect(await find("Palmgrove Dental Limited")).toEqual([1, "Palmgrove Dental"]); expect(await find("st marys")).toEqual([1, "St. Mary's 100%"])
    // Signs that mean something in a pattern are ordinary characters.
    for (const [text, n] of [["%", 1], ["_", 1], ["\\", 0], ["0%", 1], ["a%e", 0], ["'; drop table clients; --", 0], ["nobody", 0]] as const) expect([text, (await find(text))[0]]).toEqual([text, n])
    for (let n = 0; n < 30; n++) await add(`P${n}`, "Same Name", `p${n}@same.example`)
    const pages = [await call("find_clients", "same", 0, 20), await call("find_clients", "same", 20, 20)]
    expect([pages.map((p) => [p.total, p.rows.length]), new Set(pages.flatMap((p) => p.rows.map((r: { id: string }) => r.id))).size]).toEqual([[[30, 20], [30, 10]], 30])
    expect(pages[0].rows[0]).toMatchObject({ by: "admin", company_name: "Same Name" })
  })
  it("tells the form what is known about a client, and never what the person may not see", async () => {
    await allow(); await call("add_client", admin, "Ada", "Palmgrove Ltd", "ada@example.com")
    const own = await draft(), theirs = await mine(other, "PALMGROVE LTD"); await mine(other, "Another")
    const ask = (who: string, email: string, company: string, except: string | null = null) => call("client_check", who, email, company, except)
    expect(await ask(sales, " Amara@Example.com", "palmgrove")).toMatchObject({ saved: true, others: [], known: 1, same: [{ id: own, owner: "sales" }] })
    expect((await ask(sales, "amara@exmaple.com", "Palmgrove")).others.sort()).toEqual(["ada@example.com", "amara@example.com"])
    expect(await ask(sales, "amara@example.com", "Palmgrove", own)).toMatchObject({ saved: true, known: 0, same: [] })
    expect((await ask(boss, "", "Palmgrove")).same.map((p: { id: string }) => p.id).sort()).toEqual([own, theirs].sort())
    expect(await ask(sales, "", " ")).toEqual({ saved: false, others: [], known: 0, same: [] })
    // One that was not sent yet comes before one that was, however new that is.
    await set(own, "status='sent', updated_at=now() + interval '1 day'"); expect((await ask(boss, "", "Palmgrove")).same.map((p: { id: string }) => p.id)).toEqual([theirs, own])
    // Whether a colleague has one needs the same address too. The app never says whose it is.
    expect([await call("colleague_has_one", own), await call("colleague_has_one", theirs)]).toEqual([true, true])
    await db.query("update proposals set intake = intake || '{\"client_email\":\"x@y.example\"}' where id=$1", [theirs]); expect(await call("colleague_has_one", own)).toBe(false)
  })
  it("shows the same log and the same newest entry as the read rules of the tables allow", async () => {
    const a = await approved(); await mine(other, "Theirs"); await call("add_client", manager, "A", "B", "a@b.example"); const gone = await mine(sales, "Gone"); await call("delete_proposal", sales, gone)
    await call("log_note", a.id, null, "pdf.failed", "It broke", {}, "error")
    for (const who of [sales, other, boss, manager, admin, stranger]) for (const [proposal, failures] of [[null, false], [null, true], [a.id, false], [a.id, true]] as const) {
      const allowed = (await as(who, `select id from events where true ${proposal ? `and proposal_id = '${proposal}'` : ""} ${failures ? "and level = 'error'" : ""} order by id desc`)).map((r) => Number(r.id))
      const got = await call("list_events", who, proposal, failures, 0, 100)
      expect([who, got.rows.map((r: { id: number }) => r.id), got.total]).toEqual([who, allowed, allowed.length])
      if (!proposal && !failures) expect((await call("pulse", who)).latest).toBe(allowed[0] ?? 0)
    }
    const { rows } = await call("list_events", boss, a.id, false, 0, 1); expect(rows[0]).toMatchObject({ summary: "It broke", actor: null, company: "Palmgrove", level: "error" })
    const second = await call("list_events", boss, null, false, 1, 1); expect([second.rows.length, second.rows[0].id < rows[0].id]).toEqual([1, true])
    const [notice] = (await call("pulse", sales)).notices; expect(notice).toMatchObject({ kind: "pdf_failed", company: "Palmgrove", proposal_id: a.id })
  })
  it("adds up what one proposal cost", async () => {
    const id = await draft(); expect(await call("proposal_spend", id)).toEqual({ calls: 0, cost: 0 })
    for (const cost of [0.01, 0.02]) await call("log_ai_call", sales, id, "draft", "m", 1, 1, cost, true, null, 5)
    expect(await call("proposal_spend", id)).toEqual({ calls: 2, cost: 0.03 })
  })
  it("is only for the server", async () => {
    const none = "'00000000-0000-0000-0000-000000000000'"
    for (const f of [`waiting_count(${none})`, `list_proposals(${none},'all',0,20)`, `dashboard(${none})`, `day_spend(${none})`, "find_clients('',0,20)", `client_check(${none},'','')`, `colleague_has_one(${none})`, `list_events(${none},null,false,0,20)`, `pulse(${none})`, `proposal_spend(${none})`])
      await refuses(as(admin, `select public.${f}`), /permission denied/)
  })
})
