import "server-only"
import { cache } from "react"
import { notFound } from "next/navigation"
import type { Plan, Stage } from "@/lib/approval"
import { getMe, pageUser } from "@/lib/auth"
import { sameCompany, type Known } from "@/lib/clients"
import { clientEmails } from "@/lib/notes/copy"
import { PAGE_SIZE } from "@/lib/pages"
import { can } from "@/lib/permissions"
import { adminClient, rpc } from "@/lib/supabase/admin"
import { userClient } from "@/lib/supabase/server"
import { sectionText, type CurrentSections } from "@/lib/proposal/review"
import { wording, type Notice } from "@/lib/notifications"
import type { Approval, Client, Content, Delivery, Event, Material, Notification, Profile, Proposal, ProposalRow, Role, SectionVersion } from "@/lib/types"

type Reply<T> = { data: T | null; error: { message: string } | null }
function must<T>({ data, error }: Reply<T>): T {
  if (error) throw new Error(`Reading from the database failed: ${error.message}`)
  return data as T
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * People's names by id, for proposals and Activity. The database shows other accounts only to those who may see
 * the team, so the server reads the names, and nothing but the names, for everyone who has a role.
 */
export const people = cache(async (): Promise<Record<string, Pick<Profile, "id" | "full_name">>> => {
  if (!(await getMe())) return {}
  const rows = must(await adminClient().from("profiles").select("id,full_name")) as Pick<Profile, "id" | "full_name">[]
  return Object.fromEntries(rows.map((p) => [p.id, p]))
})

/** The address of the person who wrote a proposal. For the server's own use, never for a page. */
export const ownerEmail = cache(async (owner: string): Promise<string> =>
  (must(await adminClient().from("profiles").select("email").eq("id", owner).maybeSingle()) as { email: string } | null)?.email ?? "")

/** Everyone whose role allows approving, by name, for choosing who decides a stage. Ask only for someone who may set the flow. */
export async function approvers(): Promise<Pick<Profile, "id" | "full_name">[]> {
  const db = adminClient()
  const [everyone, roles] = await Promise.all([
    db.from("profiles").select("id,full_name,role").order("full_name", { ascending: true }), db.from("roles").select("key,permissions"),
  ])
  const allowed = (must(roles) as Pick<Role, "key" | "permissions">[]).filter((r) => can(r, "approve_proposals")).map((r) => r.key)
  return (must(everyone) as Pick<Profile, "id" | "full_name" | "role">[]).filter((p) => p.role && allowed.includes(p.role)).map(({ id, full_name }) => ({ id, full_name }))
}

/** The stages an admin has set. Only the server can read them. */
export const getApprovalFlow = cache(async (): Promise<{ version: number; stages: Stage[] }> =>
  must(await adminClient().from("approval_flow").select("version,stages").single()) as { version: number; stages: Stage[] })

/** The stages a draft would go through if it were sent now. Ask only about a proposal this person can see. */
export const approvalPlan = (id: string) => rpc<Plan>("approval_plan", { p_id: id })

/** Who can decide the stage a proposal is in, and who of them was asked. Null unless it is in review. */
export const approvalState = cache(async (id: string): Promise<{ can: string[]; asked: string[] } | null> =>
  (await getProposal(id)).status === "in_review" ? rpc<{ can: string[]; asked: string[] }>("approval_state", { p_id: id }) : null)

/** Everyone, with their email and role. Without the permission, the database returns only your own account. */
export async function getTeam(): Promise<Profile[]> {
  const db = await userClient()
  return must(await db.from("profiles").select("id,email,full_name,role").order("full_name", { ascending: true })) as Profile[]
}

/** One proposal, or "not found" when it does not exist or is not this person's to see. */
export const getProposal = cache(async (id: string): Promise<Proposal> => {
  if (!UUID.test(id)) notFound()
  const db = await userClient()
  const row = must(await db.from("proposals").select("*").eq("id", id).maybeSingle())
  if (!row) notFound()
  return row as Proposal
})

const ROW = "id,owner_id,status,company_name,client_name,client_email,revision,run_id,run_kind,run_started_at,last_error,submitted_at,returned_at,round,stages,stage,created_at,updated_at"
type Ask = { proposal_id: string; round: number; stage: number; user_id: string }
/** The most rows Supabase returns at once. */
export const MOST_ROWS = 1000

/**
 * The proposals this person can see, last changed first, without the long texts. Sent ones pile up, so they are
 * read apart: however many there are, a proposal that is still waiting for someone is never cut off.
 */
export const listProposals = cache(async (): Promise<ProposalRow[]> => {
  const db = await userClient()
  const read = () => db.from("proposals").select(ROW).order("updated_at", { ascending: false }).limit(MOST_ROWS)
  const [open, sent] = await Promise.all([read().neq("status", "sent"), read().eq("status", "sent")])
  const rows = [...must(open), ...must(sent)] as Omit<ProposalRow, "asked">[], waiting = rows.filter((p) => p.status === "in_review")
  const asks = waiting.length ? must(await db.from("approval_asks").select("proposal_id,round,stage,user_id").in("proposal_id", waiting.map((p) => p.id)).order("asked_at", { ascending: true })) as Ask[] : []
  const now = new Map(waiting.map((p) => [p.id, asks.filter((a) => a.proposal_id === p.id && a.round === p.round && a.stage === p.stage).map((a) => a.user_id)]))
  return rows.map((p) => ({ ...p, asked: now.get(p.id) ?? [] })).sort((a, b) => b.updated_at.localeCompare(a.updated_at))
})

/** The proposals this person can see, in short, to point out that a client has one already. */
export async function knownProposals(except?: string): Promise<Known[]> {
  return (await listProposals()).filter((p) => p.id !== except).map((p) => ({ id: p.id, company: p.company_name, email: p.client_email, status: p.status, updated: p.updated_at }))
}

/**
 * Whether a colleague has a proposal for the same company and address. A salesperson cannot see it, so this only says
 * that there is one. It is asked for a saved proposal, never while typing, so it cannot be used to search for clients.
 */
export async function colleagueHasOne(p: Pick<Proposal, "id" | "owner_id" | "client_email" | "company_name">): Promise<boolean> {
  if (!(await getMe())) return false
  const rows = must(await adminClient().from("proposals").select("id,owner_id,company_name").eq("client_email", p.client_email)) as Pick<Proposal, "id" | "owner_id" | "company_name">[]
  return rows.some((r) => r.owner_id !== p.owner_id && sameCompany(r.company_name, p.company_name))
}

export async function getMaterials(id: string): Promise<Material[]> {
  const db = await userClient()
  return must(await db.from("materials").select("id,kind,name,size_bytes,content,created_at")
    .eq("proposal_id", id).order("created_at", { ascending: true })) as Material[]
}

/** Client addresses in the material when none of them is the one in the form. Code compares these, because a wrong address is the worst mistake to miss. */
export async function addressesInNotes(p: Pick<Proposal, "owner_id" | "client_email">, materials: Pick<Material, "content">[]): Promise<string[]> {
  const ours = [await ownerEmail(p.owner_id), process.env.REPLY_TO ?? "", process.env.EMAIL_FROM ?? ""]
  const found = clientEmails(materials.map((m) => m.content).join("\n"), ours)
  return found.includes(p.client_email) ? [] : found
}

export async function getSections(id: string): Promise<CurrentSections> {
  const db = await userClient()
  const rows = must(await db.from("current_sections").select("*").eq("proposal_id", id)) as SectionVersion[]
  return Object.fromEntries(rows.map((r) => [r.section, r]))
}

export async function getVersions(id: string): Promise<SectionVersion[]> {
  const db = await userClient()
  return must(await db.from("section_versions").select("*").eq("proposal_id", id)
    .order("version", { ascending: false }).limit(300)) as SectionVersion[]
}

export async function getApprovals(id: string): Promise<Approval[]> {
  const db = await userClient()
  return must(await db.from("approvals").select("*").eq("proposal_id", id).order("decided_at", { ascending: false })) as Approval[]
}

/** Every approved version's delivery, newest first. */
export const getDeliveries = cache(async (id: string): Promise<Delivery[]> => {
  const db = await userClient()
  return must(await db.from("deliveries").select("*").eq("proposal_id", id).order("created_at", { ascending: false })) as Delivery[]
})

export const getDelivery = async (id: string): Promise<Delivery | null> => (await getDeliveries(id))[0] ?? null

/** The newest deliveries across every proposal this person can see. */
export async function getAllDeliveries(): Promise<Delivery[]> {
  const db = await userClient()
  return must(await db.from("deliveries").select("*").order("created_at", { ascending: false }).limit(1000)) as Delivery[]
}

/** The latest comment for each proposal an approver sent back. */
export async function getRequestedChanges(): Promise<Record<string, string>> {
  const db = await userClient()
  const rows = must(await db.from("approvals").select("proposal_id,comment").eq("decision", "changes_requested")
    .order("decided_at", { ascending: false }).limit(1000)) as { proposal_id: string; comment: string | null }[]
  // Newest first from the database, so that the limit drops the oldest. The last one written wins below.
  return Object.fromEntries(rows.reverse().map((r) => [r.proposal_id, r.comment ?? ""]))
}

/** Claude calls in the last 24 hours, the same window the daily limit uses. */
export async function getDaySpend(): Promise<{ calls: number; cost: number }> {
  const db = await userClient()
  const rows = must(await db.from("ai_calls").select("cost_usd").gt("created_at", new Date(Date.now() - 86_400_000).toISOString())) as { cost_usd: number }[]
  return { calls: rows.length, cost: rows.reduce((n, r) => n + Number(r.cost_usd), 0) }
}

const SHOWN_NOTICES = 20
/** This person's newest notifications, the unread ones first, and the newest log entry they can see, which tells an open page that something changed. */
export async function getPulse(): Promise<{ notices: Notice[]; latest: number }> {
  const me = await getMe()
  if (!me) return { notices: [], latest: 0 }
  const db = await userClient()
  const [mine, last, names] = await Promise.all([
    db.from("notifications").select("id,proposal_id,kind,actor_id,note,created_at,read_at").order("id", { ascending: false }).limit(SHOWN_NOTICES),
    db.from("events").select("id").order("id", { ascending: false }).limit(1), people(),
  ])
  const rows = must(mine) as Notification[], ids = [...new Set(rows.map((n) => n.proposal_id))]
  // Asked very often, so only the names that are needed are read. The row rules apply here too.
  const companies = new Map(ids.length ? (must(await db.from("proposals").select("id,company_name").in("id", ids)) as { id: string; company_name: string }[]).map((p) => [p.id, p.company_name]) : [])
  return {
    notices: rows.filter((n) => companies.has(n.proposal_id)).map((n) => ({
      id: n.id, at: n.created_at, unread: !n.read_at,
      ...wording({ ...n, company: companies.get(n.proposal_id)!, actor: n.actor_id ? names[n.actor_id]?.full_name ?? null : null }),
    })),
    latest: (must(last) as { id: number }[])[0]?.id ?? 0,
  }
}

/** Where this person's notifications are emailed, and whether they want them. */
export async function getNotifyEmail(): Promise<{ email: string; on: boolean }> {
  const me = await pageUser()
  const db = await userClient()
  return { email: me.email, on: (must(await db.from("profiles").select("notify_by_email").eq("id", me.id).single()) as { notify_by_email: boolean }).notify_by_email }
}

/** One page of the log, newest first, and how many entries there are. Null if there is no such page. */
export async function getEvents({ page, proposal, failures = false }: { page: number; proposal?: string; failures?: boolean }): Promise<{ rows: Event[]; total: number } | null> {
  const db = await userClient()
  let q = db.from("events").select("*", { count: "exact" })
  if (proposal) q = q.eq("proposal_id", proposal)
  if (failures) q = q.eq("level", "error")
  const from = (page - 1) * PAGE_SIZE
  const reply = await q.order("id", { ascending: false }).range(from, from + PAGE_SIZE - 1)
  // The database's own way of saying that the page starts after the last row.
  if (reply.error?.code === "PGRST103") return null
  const rows = must(reply) as Event[]
  return { rows, total: reply.count ?? rows.length }
}

/** Everyone the app may email, by company. */
export async function getClients(): Promise<Client[]> {
  const db = await userClient()
  return must(await db.from("clients").select("*").order("company_name", { ascending: true }).limit(1000)) as Client[]
}

/** The roles and what each one allows, from the narrowest to the widest. */
export async function getRoles(): Promise<Role[]> {
  const db = await userClient()
  return must(await db.from("roles").select("*").order("position", { ascending: true })) as Role[]
}

export async function getDrills(): Promise<string[]> {
  const db = await userClient()
  return (must(await db.from("failure_drills").select("step")) as { step: string }[]).map((r) => r.step)
}

export async function getSpend(id: string): Promise<{ calls: number; cost: number }> {
  const db = await userClient()
  const rows = must(await db.from("ai_calls").select("cost_usd").eq("proposal_id", id)) as { cost_usd: number }[]
  return { calls: rows.length, cost: rows.reduce((n, r) => n + Number(r.cost_usd), 0) }
}

export const contentOf = (p: Proposal, sections: CurrentSections): Content =>
  ({ intake: p.intake, sections: sectionText(sections) })
