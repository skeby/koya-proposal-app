import type { Proposal, Role, Status } from "@/lib/types"

export const STATUS: Record<Status, { label: string; tone: "neutral" | "warning" | "success" | "error" }> = {
  draft: { label: "Draft", tone: "neutral" },
  in_review: { label: "In review", tone: "warning" },
  approved: { label: "Approved", tone: "success" },
  sending: { label: "Sending", tone: "warning" },
  sent: { label: "Sent", tone: "success" },
  delivery_failed: { label: "Delivery failed", tone: "error" },
}

/** What this person needs to act on. Shown first in the list and counted in the sidebar. */
export function waitingFor(p: Proposal, role: Role): boolean {
  if (role === "approver") return p.status === "in_review"
  return p.status === "approved" || p.status === "delivery_failed" || p.status === "sending" || Boolean(p.last_error)
}

/** A run or send that has gone quiet for longer than it could take. */
export const runIsLive = (p: Proposal) =>
  Boolean(p.run_id && p.run_started_at && Date.now() - Date.parse(p.run_started_at) < 4 * 60_000)
