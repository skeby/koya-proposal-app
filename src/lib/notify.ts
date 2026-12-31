import "server-only"
import { after } from "next/server"
import { appUrl } from "@/lib/env"
import { sendNotification } from "@/lib/email/send"
import { wording } from "@/lib/notifications"
import { sendPushes, takePushes } from "@/lib/push"
import { rpc } from "@/lib/supabase/admin"
import type { NotificationKind } from "@/lib/types"

type Due = { id: number; kind: NotificationKind; note: string | null; to: string; actor: string | null; company: string; proposal_id: string }

/** Emails what is still unread about one proposal. The database hands each one out once. A failure is logged, and the app shows it anyway. */
async function emailNotifications(proposal: string): Promise<number> {
  const due = await rpc<Due[]>("take_notification_emails", { p_proposal: proposal })
  let sent = 0
  for (const n of due) {
    const { title, body, href } = wording(n)
    const problem = await sendNotification({ id: n.id, to: n.to, title, body, link: `${appUrl()}${href}` })
    if (problem === null) sent++
    else await rpc("log_note", {
      p_id: proposal, p_actor: null, p_type: "notification.failed", p_summary: "An email about this proposal could not be sent to a colleague. They still see it in the app.",
      p_detail: { step: "email", raw: problem.slice(0, 500) }, p_level: "error",
    }).catch((e) => console.error("[notification log]", e))
  }
  return sent
}

/** Tells people outside the app about one proposal: in their browsers and by email. One can fail while the other works. Gives back the number of emails. */
export async function tellPeople(proposal: string): Promise<number> {
  const problem = (e: unknown) => { console.error("[push]", e); return [] }
  // Handed out before the emails and not beside them: both mark the same notifications, and the emails skip one that is being marked.
  const due = await takePushes(proposal).catch(problem)
  const [emails] = await Promise.all([emailNotifications(proposal), sendPushes(proposal, due).catch(problem)])
  return emails
}

/** The same, after the page has answered, so nobody waits for it. */
export const notifyLater = (proposal: string) => after(() => tellPeople(proposal).catch((e) => console.error("[notify]", e)))
