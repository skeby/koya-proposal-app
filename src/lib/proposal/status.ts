import { onProposal } from "@/lib/permissions"
import type { Me, Proposal, ProposalRow, Status } from "@/lib/types"

export const STATUS: Record<Status, { label: string; tone: "neutral" | "warning" | "success" | "error" }> = {
  draft: { label: "Draft", tone: "neutral" },
  in_review: { label: "In review", tone: "warning" },
  approved: { label: "Approved", tone: "success" },
  sending: { label: "Sending", tone: "warning" },
  sent: { label: "Sent", tone: "success" },
  delivery_failed: { label: "Delivery failed", tone: "error" },
}

/** "Ngozi Eze", "Ngozi Eze or Femi Cole", "Ngozi Eze, Femi Cole or 3 others". Empty when there is nobody. */
export function anyOf(names: string[]): string {
  const shown = names.length > 3 ? [...names.slice(0, 2), `${names.length - 2} others`] : names
  return shown.length < 2 ? shown.join("") : `${shown.slice(0, -1).join(", ")} or ${shown.at(-1)}`
}

/** "2 of 3, Management", between two pieces of text. Empty if there is only one stage, because then it says nothing. */
export const stageOf = (p: Pick<Proposal, "stage" | "stages">, before = "", after = "") =>
  p.stages && p.stage && p.stages.length > 1 ? `${before}${p.stage} of ${p.stages.length}, ${p.stages[p.stage - 1].name}${after}` : ""

/** What this person needs to act on. Shown first in the list and counted in the sidebar. */
export function waitingFor(p: ProposalRow, me: Me): boolean {
  const { mine, decides } = onProposal(me, p)
  // Others in the stage can decide too, but only whoever was asked has to.
  if (!mine) return decides && p.status === "in_review" && p.asked.includes(me.id)
  return p.status === "approved" || p.status === "delivery_failed" || p.status === "sending" || Boolean(p.returned_at) || runProblem(p) !== null
}

/** Why the last Claude run left nothing, if it did. A run that went quiet was cut off by the server. Only a draft can still act on it. */
export function runProblem(p: Omit<ProposalRow, "asked">): string | null {
  if (p.status !== "draft") return null
  if (p.last_error) return p.last_error.message
  return p.run_id && !runIsLive(p) ? "The last run stopped before it finished, so nothing was saved. Your inputs are safe. Try again." : null
}

/** False once a run has been quiet for longer than it could take. */
export const runIsLive = (p: Omit<ProposalRow, "asked">) =>
  Boolean(p.run_id && p.run_started_at && Date.now() - Date.parse(p.run_started_at) < 4 * 60_000)
