import "server-only"
import { cache } from "react"
import { notFound } from "next/navigation"
import { userClient } from "@/lib/supabase/server"
import type { CurrentSections } from "@/lib/proposal/review"
import type { Approval, Content, Delivery, Event, Material, Profile, Proposal, SectionVersion, Sections } from "@/lib/types"

type Reply<T> = { data: T | null; error: { message: string } | null }
function must<T>({ data, error }: Reply<T>): T {
  if (error) throw new Error(`Reading from the database failed: ${error.message}`)
  return data as T
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** People's names by id. Everyone signed in may read them. */
export const people = cache(async (): Promise<Record<string, Profile>> => {
  const db = await userClient()
  const rows = must(await db.from("profiles").select("id,email,full_name,role")) as Profile[]
  return Object.fromEntries(rows.map((p) => [p.id, p]))
})

/** One proposal, or "not found" when it does not exist or is not this person's to see. */
export const getProposal = cache(async (id: string): Promise<Proposal> => {
  if (!UUID.test(id)) notFound()
  const db = await userClient()
  const row = must(await db.from("proposals").select("*").eq("id", id).maybeSingle())
  if (!row) notFound()
  return row as Proposal
})

export const listProposals = cache(async (): Promise<Proposal[]> => {
  const db = await userClient()
  return must(await db.from("proposals").select("*").order("updated_at", { ascending: false }).limit(200)) as Proposal[]
})

export async function getMaterials(id: string): Promise<Material[]> {
  const db = await userClient()
  return must(await db.from("materials").select("id,kind,name,size_bytes,content,created_at")
    .eq("proposal_id", id).order("created_at", { ascending: true })) as Material[]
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
export async function getDeliveries(id: string): Promise<Delivery[]> {
  const db = await userClient()
  return must(await db.from("deliveries").select("*").eq("proposal_id", id).order("created_at", { ascending: false })) as Delivery[]
}

export const getDelivery = async (id: string): Promise<Delivery | null> => (await getDeliveries(id))[0] ?? null

export async function getEvents(proposal?: string): Promise<Event[]> {
  const db = await userClient()
  let q = db.from("events").select("*").order("id", { ascending: false }).limit(200)
  if (proposal) q = q.eq("proposal_id", proposal)
  return must(await q) as Event[]
}

export async function getRecipients(): Promise<{ email: string; added_by: string; added_at: string }[]> {
  const db = await userClient()
  return must(await db.from("allowed_recipients").select("*").order("added_at", { ascending: false }))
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

export const sectionText = (sections: CurrentSections): Sections =>
  Object.fromEntries(Object.entries(sections).map(([k, v]) => [k, v!.content]))

export const contentOf = (p: Proposal, sections: CurrentSections): Content =>
  ({ intake: p.intake, sections: sectionText(sections) })
