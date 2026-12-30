import "server-only"
import { after } from "next/server"
import { appUrl } from "@/lib/env"
import { sendNotification } from "@/lib/email/send"
import { wording } from "@/lib/notifications"
import { rpc } from "@/lib/supabase/admin"
import type { NotificationKind } from "@/lib/types"

type Due = { id: number; kind: NotificationKind; note: string | null; to: string; actor: string | null; company: string; proposal_id: string }

/** Emails what is still unread about one proposal. The database hands each one out once. A failure is logged, and the app shows it anyway. */
export async function emailNotifications(proposal: string): Promise<number> {
  const due = await rpc<Due[]>("take_notification_emails", { p_proposal: proposal })
  let sent = 0
  for (const n of due) {
    const { title, body, href } = wording(n)
    const problem = await sendNotification({ id: n.id, to: n.to, title, body, link: `${appUrl()}${href}` })
    if (problem === null) sent++
    else await rpc("log_note", {
      p_id: proposal, p_actor: null, p_type: "notification.failed", p_summary: "An email about this proposal could not be sent to a colleague. The app shows it to them.",
      p_detail: { step: "email", raw: problem.slice(0, 500) }, p_level: "error",
    }).catch((e) => console.error("[notification log]", e))
  }
  return sent
}

/** The same, after the page has answered, so nobody waits for an email. */
export const notifyLater = (proposal: string) => after(() => emailNotifications(proposal).catch((e) => console.error("[notify]", e)))
