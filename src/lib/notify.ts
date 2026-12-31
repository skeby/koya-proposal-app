import "server-only"
import { after } from "next/server"
import { appUrl } from "@/lib/env"
import { sendNotification } from "@/lib/email/send"
import { logError } from "@/lib/log"
import { IN_EMAIL, wording } from "@/lib/notifications"
import { amountLine } from "@/lib/proposal/price"
import { sendPushes, takePushes } from "@/lib/push"
import { adminClient, rpc } from "@/lib/supabase/admin"
import type { NotificationKind, Proposal } from "@/lib/types"

type Due = { id: number; kind: NotificationKind; note: string | null; to: string; actor: string | null; company: string; proposal_id: string }

/** Who the proposal is for and its price. An email can do without them, so a failed look-up does not stop it. */
async function factsOf(proposal: string): Promise<[string, string][]> {
  const { data, error } = await adminClient().from("proposals").select("client_name,company_name,intake").eq("id", proposal).maybeSingle<Pick<Proposal, "client_name" | "company_name" | "intake">>()
  if (error) logError("notification.facts", error.message)
  if (!data) return []
  const price = amountLine(data.intake.estimated_pricing ?? "")
  return [["Client", [data.client_name, data.company_name].filter(Boolean).join(", ")], ...(price ? [["Price", price] as [string, string]] : [])]
}

/** Emails what is still unread about one proposal. The database hands each one out once. A failure is logged, and the app shows it anyway. */
async function emailNotifications(proposal: string): Promise<number> {
  const due = await rpc<Due[]>("take_notification_emails", { p_proposal: proposal })
  if (!due.length) return 0
  const facts = await factsOf(proposal)
  let sent = 0
  for (const n of due) {
    const { title, body, href } = wording(n), { status, button } = IN_EMAIL[n.kind]
    // What an approver wrote stands on its own, so the sentence before it does not repeat it.
    const quote = n.kind === "changes_requested" ? n.note : null
    const problem = await sendNotification(n.id, n.to, { title, status, quote, facts, paragraphs: [quote ? `${n.actor ?? "Someone"} asked for changes.` : body], button: { label: button, link: `${appUrl()}${href}` } })
    if (problem === null) sent++
    else await rpc("log_note", {
      p_id: proposal, p_actor: null, p_type: "notification.failed", p_summary: "An email about this proposal could not be sent to a colleague. They still see it in the app.",
      p_detail: { step: "email", raw: problem.slice(0, 500) }, p_level: "error",
    }).catch((e) => logError("activity.note", e))
  }
  return sent
}

/** Tells people outside the app about one proposal: in their browsers and by email. One can fail while the other works. Gives back the number of emails. */
export async function tellPeople(proposal: string): Promise<number> {
  const problem = (e: unknown) => { logError("push.failed", e); return [] }
  // Handed out before the emails and not beside them: both mark the same notifications, and the emails skip one that is being marked.
  const due = await takePushes(proposal).catch(problem)
  const [emails] = await Promise.all([emailNotifications(proposal), sendPushes(proposal, due).catch(problem)])
  return emails
}

/** The same, after the page has answered, so nobody waits for it. */
export const notifyLater = (proposal: string) => after(() => tellPeople(proposal).catch((e) => logError("notification.failed", e)))
