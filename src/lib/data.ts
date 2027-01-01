import "server-only"
import { cache } from "react"
import { notFound } from "next/navigation"
import type { Plan, Stage } from "@/lib/approval"
import type { Page } from "@/lib/ask"
import { getMe, pageUser } from "@/lib/auth"
import type { ClientCheck, ClientPage } from "@/lib/clients"
import type { Dashboard } from "@/lib/dashboard"
import { clientEmails } from "@/lib/notes/copy"
import { PAGE_SIZE, TEAM_PAGE_SIZE } from "@/lib/pages"
import type { Approver, Person } from "@/lib/people"
import { adminClient, rpc } from "@/lib/supabase/admin"
import { userClient } from "@/lib/supabase/server"
import { sectionText, type CurrentSections } from "@/lib/proposal/review"
import { wording, type Notice } from "@/lib/notifications"
import type { Show } from "@/lib/proposal/filters"
import type { Approval, Client, Content, Delivery, Event, Material, Notification, Profile, Proposal, ProposalRow, Role, SectionVersion, TeamMember } from "@/lib/types"

type Reply<T> = { data: T | null; error: { message: string } | null }
function must<T>({ data, error }: Reply<T>): T {
  if (error) throw new Error(`Reading from the database failed: ${error.message}`)
  return data as T
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * The names behind some ids, for the pages of one proposal. The database shows other accounts only to those who may see the
 * team, so the server reads the names, and nothing but the names. Lists get their names from the database with each row.
 */
export async function namesOf(ids: (string | null | undefined)[]): Promise<Record<string, string>> {
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))]
  if (!wanted.length || !(await getMe())) return {}
  const rows = must(await adminClient().from("profiles").select("id,full_name").in("id", wanted)) as Pick<Profile, "id" | "full_name">[]
  return Object.fromEntries(rows.map((p) => [p.id, p.full_name]))
}

/** The address of the person who wrote a proposal. For the server's own use, never for a page. */
export const ownerEmail = cache(async (owner: string): Promise<string> =>
  (must(await adminClient().from("profiles").select("email").eq("id", owner).maybeSingle()) as { email: string } | null)?.email ?? "")

/** One page of the people who can approve, by name, or of those a text finds. The database gives nothing to someone who may not set the flow. */
export const findApprovers = async (text: string, skip = 0) => rpc<Page<Approver>>("find_approvers", { p_actor: (await pageUser()).id, p_text: text, p_skip: skip, p_size: PAGE_SIZE })

/** The people chosen in the saved stages who can still approve. */
export const chosenApprovers = async () => rpc<Person[]>("chosen_approvers", { p_actor: (await pageUser()).id })

/** The stages an admin has set. Only the server can read them. */
export const getApprovalFlow = cache(async (): Promise<{ version: number; stages: Stage[] }> =>
  must(await adminClient().from("approval_flow").select("version,stages").single()) as { version: number; stages: Stage[] })

/** Whether there are enough people for the stages as they are now. Someone may have left since they were set. */
export const flowHasPeople = () => rpc<boolean>("flow_has_people", {})

/** The stages a draft would go through if it were sent now. Ask only about a proposal this person can see. */
export const approvalPlan = (id: string) => rpc<Plan>("approval_plan", { p_id: id })

/** For the stage a proposal is in: whether this person can decide it (`mine`), the first three who can, how many there are, and who was asked. Null unless it is in review. */
export type ApprovalState = { mine: boolean; can: string[]; total: number; asked: string[] }
export const approvalState = cache(async (id: string): Promise<ApprovalState | null> =>
  (await getProposal(id)).status === "in_review" ? rpc<ApprovalState>("approval_state", { p_id: id, p_actor: (await pageUser()).id }) : null)

/** One page of the team, by name, or of those a text finds in their name, address or role. Without the permission, the database gives nothing. */
export const getTeam = async (text: string, page: number) => rpc<Page<TeamMember>>("find_team", { p_actor: (await pageUser()).id, p_text: text, p_skip: (page - 1) * TEAM_PAGE_SIZE, p_size: TEAM_PAGE_SIZE })

/** One proposal, or "not found" when it does not exist or is not this person's to see. */
export const getProposal = cache(async (id: string): Promise<Proposal> => {
  if (!UUID.test(id)) notFound()
  const db = await userClient()
  const row = must(await db.from("proposals").select("*").eq("id", id).maybeSingle())
  if (!row) notFound()
  return row as Proposal
})

/** How many proposals need this person, for the sidebar. */
export const waitingCount = async (): Promise<number> => rpc<number>("waiting_count", { p_actor: (await pageUser()).id })

/** One page of the proposals this person can see, and how many there are under each filter. What needs them comes first. */
export const listProposals = async (show: Show, page: number, text = ""): Promise<{ counts: Record<Show, number>; rows: ProposalRow[] }> =>
  rpc("list_proposals", { p_actor: (await pageUser()).id, p_show: show, p_skip: (page - 1) * PAGE_SIZE, p_size: PAGE_SIZE, p_text: text })

/** Everything on the dashboard, counted by the database. */
export const getDashboard = async (): Promise<Dashboard> => rpc<Dashboard>("dashboard", { p_actor: (await pageUser()).id })

/** What writing cost in the last 24 hours. Null for someone who does not run the app. */
export const getDaySpend = async () => rpc<{ calls: number; cost: number } | null>("day_spend", { p_actor: (await pageUser()).id })

/**
 * Whether a colleague has a proposal for the same company and address. A salesperson cannot see it, so this only says
 * that there is one. It is asked for a saved proposal, never while typing, so it cannot be used to search for clients.
 */
export const colleagueHasOne = async (id: string): Promise<boolean> => (await getMe()) !== null && rpc<boolean>("colleague_has_one", { p_id: id })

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

/** The two ways in which a proposal gets its first text. */
export async function getStarts(id: string): Promise<Pick<SectionVersion, "source">[]> {
  const db = await userClient()
  return must(await db.from("section_versions").select("source").eq("proposal_id", id).in("source", ["form", "draft"]).limit(300)) as Pick<SectionVersion, "source">[]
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

type Pulse = { notices: (Notification & { company: string; actor: string | null })[]; latest: number }
/** This person's newest notifications, and the newest log entry they can see, which tells an open page that something changed. */
export async function getPulse(): Promise<{ notices: Notice[]; latest: number }> {
  const me = await getMe()
  if (!me) return { notices: [], latest: 0 }
  const { notices, latest } = await rpc<Pulse>("pulse", { p_actor: me.id })
  return { latest, notices: notices.map((n) => ({ id: n.id, at: n.created_at, unread: !n.read_at, ...wording(n) })) }
}

/** Where this person's notifications are emailed, and whether they want them. */
export async function getNotifyEmail(): Promise<{ email: string; on: boolean }> {
  const me = await pageUser()
  const db = await userClient()
  return { email: me.email, on: (must(await db.from("profiles").select("notify_by_email").eq("id", me.id).single()) as { notify_by_email: boolean }).notify_by_email }
}

/** One page of the log, newest first, and how many entries there are. Null if there is no such page. */
export async function getEvents({ page, proposal = null, failures = false, text = "" }: { page: number; proposal?: string | null; failures?: boolean; text?: string }): Promise<{ rows: Event[]; total: number } | null> {
  const found = await rpc<{ rows: Event[]; total: number }>("list_events", { p_actor: (await pageUser()).id, p_proposal: proposal, p_failures: failures, p_skip: (page - 1) * PAGE_SIZE, p_size: PAGE_SIZE, p_text: text })
  return page > 1 && !found.rows.length ? null : found
}

/** One page of the clients the app may email, by company, or of those a text finds. Ask only for someone who is signed in. */
export const findClients = (text: string, skip = 0) => rpc<ClientPage>("find_clients", { p_text: text, p_skip: skip, p_size: PAGE_SIZE })

/** One client by its id, or null. */
export async function getClient(id: string): Promise<Client | null> {
  if (!UUID.test(id)) return null
  const db = await userClient()
  return must(await db.from("clients").select("id,client_name,company_name,email,saved_at").eq("id", id).maybeSingle()) as Client | null
}

/** Whether the app may email this address for this company, and which other proposals this person can see for it. `except` is the proposal that asks. */
export const clientCheck = cache(async (email: string, company: string, except: string | null = null): Promise<ClientCheck> =>
  rpc<ClientCheck>("client_check", { p_actor: (await pageUser()).id, p_email: email, p_company: company, p_except: except && UUID.test(except) ? except : null }))

/** The roles and what each one allows, from the narrowest to the widest. */
export async function getRoles(): Promise<Role[]> {
  const db = await userClient()
  return must(await db.from("roles").select("*").order("position", { ascending: true })) as Role[]
}

export async function getDrills(): Promise<string[]> {
  const db = await userClient()
  return (must(await db.from("failure_drills").select("step")) as { step: string }[]).map((r) => r.step)
}

/** What Claude cost for one proposal. Ask only for a proposal this person can see. */
export const getSpend = (id: string) => rpc<{ calls: number; cost: number }>("proposal_spend", { p_id: id })

export const contentOf = (p: Proposal, sections: CurrentSections): Content =>
  ({ intake: p.intake, sections: sectionText(sections) })
