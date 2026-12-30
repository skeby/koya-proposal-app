import { runProblem, stageOf } from "@/lib/proposal/status"
import type { ProposalRow, Status } from "@/lib/types"

/** One thing a person can act on, with the page that solves it. */
export type Step = { id: string; company: string; own: boolean; kind: "decide" | "send" | "change" | "fix"; text: string; at: string; action: string; href: string }
/** The kinds the database sorts a person's proposals into. "waiting" is with an approver, and "other" is a failure of someone else. */
export type Kind = "decide" | "fix" | "change" | "send" | "waiting" | "other"
export type StepRow = ProposalRow & { comment: string | null }
/** What the database counts for one person. `rows` holds the first eight, `oldest` is since when. */
export type Dashboard = {
  total: number; status: Partial<Record<Status, number>>
  steps: Partial<Record<Kind, { total: number; oldest: string; rows: StepRow[] }>>
  sent: { sent: number; delivered: number }; spend: { calls: number; cost: number } | null
}

/** What failed on this proposal and has not been fixed. Null if nothing has. `private.proposal_state` finds them by the same rules. */
export function openFailure(p: ProposalRow, now = Date.now()): { text: string; action: string; page: string } | null {
  const run = runProblem(p, now), d = p.delivery
  if (run) return { text: run, action: "See what happened", page: "" }
  if (p.status === "delivery_failed") return { text: d?.outcome === "bounced" ? "The client did not get the email." : d?.error ?? "The email was not sent.", action: "See what happened", page: "/email" }
  // A send in progress is not a failure until it has gone quiet.
  if (p.status === "sending" && Date.parse(d?.last_attempt_at ?? p.updated_at) + 46_000 < now) return { text: "The app stopped before it could save how the send ended.", action: "Finish sending", page: "/email" }
  if (p.status === "approved" && d && !d.pdf_path && d.pdf_error) return { text: "The PDF could not be created, so it cannot be sent yet.", action: "Create the PDF", page: "/email" }
  return null
}

/** What this person should do about one proposal, in words. */
export function stepOf(kind: Exclude<Kind, "waiting">, p: StepRow): Step {
  const base = { id: p.id, company: p.company_name, own: kind !== "decide" && kind !== "other" }, failure = openFailure(p)
  switch (kind) {
    case "decide": return { ...base, kind, text: `From ${p.owner}.${stageOf(p, " Stage ", ".")}`, at: p.submitted_at ?? p.updated_at, action: "Review", href: `/proposals/${p.id}` }
    case "change": return { ...base, kind, text: p.comment ? `The approver asked for changes: “${p.comment}”` : "The approver asked for changes.", at: p.returned_at ?? p.updated_at, action: "Make the change", href: `/proposals/${p.id}` }
    case "send": return { ...base, kind, text: "Approved, but not sent yet.", at: p.updated_at, action: "Check and send", href: `/proposals/${p.id}/email` }
    // Someone else has to fix it, but whoever oversees the work should know.
    case "other": return { ...base, kind: "fix", text: failure?.text ?? "Something failed.", at: p.updated_at, action: "Open", href: `/proposals/${p.id}${failure?.page ?? ""}` }
    case "fix": return { ...base, kind, text: failure?.text ?? "Something failed.", at: p.updated_at, action: failure?.action ?? "See what happened", href: `/proposals/${p.id}${failure?.page ?? ""}` }
  }
}
