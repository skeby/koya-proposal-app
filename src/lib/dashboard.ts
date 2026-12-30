import { can, onProposal } from "@/lib/permissions"
import { runProblem, stageOf, STATUS } from "@/lib/proposal/status"
import type { Delivery, Me, ProposalRow, Status } from "@/lib/types"

/** One thing a person can act on, with the page that solves it. */
export type Step = { id: string; company: string; own: boolean; kind: "decide" | "send" | "change" | "fix"; text: string; at: string; action: string; href: string }

/** The newest delivery of each proposal, from a list with the newest first. */
export const newestDeliveries = (deliveries: Delivery[]) => new Map([...deliveries].reverse().map((d) => [d.proposal_id, d]))

/** What failed on this proposal and has not been fixed. Null if nothing has. */
export function openFailure(p: ProposalRow, d: Delivery | undefined, now = Date.now()): { text: string; action: string; page: string } | null {
  const run = runProblem(p)
  if (run) return { text: run, action: "See what happened", page: "" }
  if (p.status === "delivery_failed") return { text: d?.outcome === "bounced" ? "The client did not get the email." : d?.error ?? "The email was not sent.", action: "See what happened", page: "/email" }
  // A send in progress is not a failure until it has gone quiet.
  if (p.status === "sending" && Date.parse(d?.last_attempt_at ?? p.updated_at) + 46_000 < now) return { text: "The app stopped before it could save how the send ended.", action: "Finish sending", page: "/email" }
  if (p.status === "approved" && d && !d.pdf_path && d.pdf_error) return { text: "The PDF could not be created, so it cannot be sent yet.", action: "Create the PDF", page: "/email" }
  return null
}

/** What this person should do about one proposal, if anything. */
export function stepFor(p: ProposalRow, me: Me, d: Delivery | undefined, about: { comment?: string; owner?: string }, now = Date.now()): Step | null {
  const { mine, decides } = onProposal(me, p)
  const base = { id: p.id, company: p.company_name, own: mine }
  const failure = openFailure(p, d, now)
  if (!mine) {
    if (decides && p.status === "in_review" && p.asked.includes(me.id)) return { ...base, kind: "decide", text: `From ${about.owner ?? "a salesperson"}.${stageOf(p, " Stage ", ".")}`, at: p.submitted_at ?? p.updated_at, action: "Review", href: `/proposals/${p.id}` }
    // Someone else has to fix it, but whoever oversees the work should know.
    return failure && can(me, "see_all_proposals") ? { ...base, kind: "fix", text: failure.text, at: p.updated_at, action: "Open", href: `/proposals/${p.id}${failure.page}` } : null
  }
  if (failure) return { ...base, kind: "fix", text: failure.text, at: p.updated_at, action: failure.action, href: `/proposals/${p.id}${failure.page}` }
  if (p.status === "draft" && p.returned_at) return { ...base, kind: "change", text: about.comment ? `The approver asked for changes: “${about.comment}”` : "The approver asked for changes.", at: p.returned_at, action: "Make the change", href: `/proposals/${p.id}` }
  if (p.status === "approved") return { ...base, kind: "send", text: "Approved, but not sent yet.", at: p.updated_at, action: "Check and send", href: `/proposals/${p.id}/email` }
  return null
}

/** Proposals sent in the last 30 days, each counted once, and how many of those are known to have arrived. A bounce is not a send. */
export function sentLately(deliveries: Delivery[], now = Date.now()): { sent: number; delivered: number } {
  const lately = deliveries.filter((d) => d.outcome === "sent" && d.sent_at && Date.parse(d.sent_at) > now - 30 * 86_400_000)
  const ids = (list: Delivery[]) => new Set(list.map((d) => d.proposal_id)).size
  return { sent: ids(lately), delivered: ids(lately.filter((d) => d.delivered_at)) }
}

export const byStage = (proposals: ProposalRow[]) =>
  (Object.keys(STATUS) as Status[]).map((status) => ({ status, count: proposals.filter((p) => p.status === status).length }))
    // Sending lasts seconds, so it is only listed when something is stuck there.
    .filter((s) => s.count || s.status !== "sending")
