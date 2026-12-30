import { runProblem, stageOf } from "@/lib/proposal/status"
import type { Sum } from "@/lib/money"
import { amountLine } from "@/lib/proposal/price"
import type { Event, ProposalRow, Status } from "@/lib/types"

/** One thing a person can act on, with the page that solves it. */
export type Step = { id: string; company: string; own: boolean; kind: "decide" | "send" | "change" | "fix"; text: string; price: string; at: string; action: string; href: string }
/** The kinds the database sorts a person's proposals into. "waiting" is with an approver, and "other" is a failure of someone else. */
export type Kind = "decide" | "fix" | "change" | "send" | "waiting" | "other"
export type StepRow = ProposalRow & { comment: string | null }
/** What the database counts for one person. `rows` holds the first eight, `oldest` is since when. */
export type Dashboard = {
  total: number; status: Partial<Record<Status, number>>
  steps: Partial<Record<Kind, { total: number; oldest: string; rows: StepRow[] }>>
  /** How many went wrong: the writing, the PDF, a send that stopped halfway, or an email that did not arrive. */
  failed: Partial<Record<"run" | "pdf" | "sending" | "email", number>>
  /** Since when the oldest one in review waits, whoever has to decide it. */
  reviewed: string | null
  /** Of the last 30 days: every proposal that was sent, once, and how many of those are confirmed as delivered. */
  sent: { sent: number; delivered: number }
  /** What the proposals that were not sent yet are worth, for each status and currency. */
  worth: (Sum & { status: Status })[]
  /** What was sent on each of the last 30 days, for each currency. A day without any is left out. */
  days: (Sum & { day: string })[]
  /** The middle value in seconds of each step, for proposals first sent in the last 30 days. */
  took: { n: number; write: number | null; approve: number | null; send: number | null; total: number | null }
  latest: Pick<Event, "id" | "proposal_id" | "type" | "level" | "summary" | "created_at" | "actor_id" | "actor" | "company">[]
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
  const base = { id: p.id, company: p.company_name, own: kind !== "decide" && kind !== "other", price: amountLine(p.price ?? "") }, failure = openFailure(p)
  switch (kind) {
    case "decide": return { ...base, kind, text: `From ${p.owner}.${stageOf(p, " Stage ", ".")}`, at: p.submitted_at ?? p.updated_at, action: "Review", href: `/proposals/${p.id}` }
    case "change": return { ...base, kind, text: p.comment ? `The approver asked for changes: “${p.comment}”` : "The approver asked for changes.", at: p.returned_at ?? p.updated_at, action: "Make the change", href: `/proposals/${p.id}` }
    case "send": return { ...base, kind, text: "Approved, but not sent yet.", at: p.updated_at, action: "Check and send", href: `/proposals/${p.id}/email` }
    // Someone else has to fix it, but whoever oversees the work should know.
    case "other": return { ...base, kind: "fix", text: failure?.text ?? "Something failed.", at: p.updated_at, action: "Open", href: `/proposals/${p.id}${failure?.page ?? ""}` }
    case "fix": return { ...base, kind, text: failure?.text ?? "Something failed.", at: p.updated_at, action: failure?.action ?? "See what happened", href: `/proposals/${p.id}${failure?.page ?? ""}` }
  }
}

export type Day = { day: string; n: number; sums: Sum[] }
const DAYS = 30
/** The day in Lagos, such as "2026-12-30". */
export const lagosDay = (at: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(at)

/** All of the last 30 days with today as the last one, also those on which nothing was sent. */
export function everyDay(days: Dashboard["days"], now = Date.now()): Day[] {
  // Lagos has no summer time, so every day has 24 hours.
  return Array.from({ length: DAYS }, (_, i) => lagosDay(now - (DAYS - 1 - i) * 86_400_000)).map((day) => {
    const sums = days.filter((d) => d.day === day)
    return { day, n: sums.reduce((n, d) => n + d.n, 0), sums: sums.map(({ in: mark, n, sum }) => ({ in: mark, n, sum })) }
  })
}

/** "11 min", "4 h 20 min", "3 days". */
export function lasted(seconds: number): string {
  const minutes = Math.round(seconds / 60)
  if (minutes < 1) return "under 1 min"
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return minutes % 60 && hours < 10 ? `${hours} h ${minutes % 60} min` : `${Math.round(minutes / 60)} h`
  const days = Math.round((minutes / 1440) * 10) / 10
  return `${days >= 10 ? Math.round(days) : days} ${days === 1 ? "day" : "days"}`
}
