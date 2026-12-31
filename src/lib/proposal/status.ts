import type { Proposal, Status } from "@/lib/types"

export const STATUS: Record<Status, { label: string; tone: "neutral" | "warning" | "success" | "error" }> = {
  draft: { label: "Draft", tone: "neutral" },
  in_review: { label: "In review", tone: "warning" },
  approved: { label: "Approved", tone: "success" },
  sending: { label: "Sending", tone: "warning" },
  sent: { label: "Sent", tone: "success" },
  delivery_failed: { label: "Delivery failed", tone: "error" },
}

/** "Ngozi Eze", "Ngozi Eze or Femi Cole", "Ngozi Eze, Femi Cole or 3 others". Empty when there is nobody. */
export function anyOf(names: string[], total = names.length): string {
  const shown = total > 3 ? [...names.slice(0, 2), `${total - 2} others`] : names
  return shown.length < 2 ? shown.join("") : `${shown.slice(0, -1).join(", ")} or ${shown.at(-1)}`
}

/** "2 of 3, Management", between two pieces of text. Empty if there is only one stage, because then it says nothing. */
export const stageOf = (p: Pick<Proposal, "stage" | "stages">, before = "", after = "") =>
  p.stages && p.stage && p.stages.length > 1 ? `${before}${p.stage} of ${p.stages.length}, ${p.stages[p.stage - 1].name}${after}` : ""

/** Why the last Claude run left nothing, if it did. A run that went quiet was cut off by the server. Only a draft can still act on it. */
export function runProblem(p: Pick<Proposal, "status" | "last_error" | "run_id" | "run_started_at">, now = Date.now()): string | null {
  if (p.status !== "draft") return null
  if (p.last_error) return p.last_error.message
  return p.run_id && !runIsLive(p, now) ? "The last run stopped before it finished, so nothing was saved. Your inputs are safe. Try again." : null
}

/** False once a run has been quiet for longer than it could take. */
export const runIsLive = (p: Pick<Proposal, "run_id" | "run_started_at">, now = Date.now()) =>
  Boolean(p.run_id && p.run_started_at && now - Date.parse(p.run_started_at) < 4 * 60_000)
