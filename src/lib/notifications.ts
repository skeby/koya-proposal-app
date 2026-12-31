import type { Letter } from "@/lib/email/layout"
import type { NotificationKind } from "@/lib/types"

/** One notification as it is shown in the app, by the browser and in an email. */
export type Notice = { id: number; title: string; body: string; href: string; at: string; unread: boolean }

/** What each kind says, in one place, so the three channels cannot say different things. */
export function wording(n: { kind: NotificationKind; company: string; actor: string | null; note: string | null; proposal_id: string }): Pick<Notice, "title" | "body" | "href"> {
  const who = n.actor ?? "Someone", page = `/proposals/${n.proposal_id}`
  switch (n.kind) {
    case "submitted": return { title: `${n.company} is waiting for your decision`, body: `${who} sent this proposal for approval.${n.note ? ` You decide stage ${n.note}.` : ""}`, href: page }
    case "reminder": return { title: `${n.company} is still waiting for your decision`, body: `It has waited for you for more than a day.${n.note ? ` You decide stage ${n.note}.` : ""}`, href: page }
    case "stuck": return { title: `Nobody can decide on ${n.company} now`, body: "Everyone who could has left or may no longer approve. An admin has to choose someone else. Then the salesperson withdraws it and sends it again.", href: page }
    case "approved": return { title: `${n.company} was approved`, body: `${who} approved it. You can send it to the client now.`, href: `${page}/email` }
    case "changes_requested": return { title: `Changes needed for ${n.company}`, body: n.note ? `${who}: “${n.note}”` : `${who} asked for changes.`, href: page }
    case "not_delivered": return { title: `${n.company} did not get the email`, body: "Check the client's address, then send it again.", href: `${page}/email` }
    case "pdf_failed": return { title: `The PDF for ${n.company} could not be made`, body: "The approval is kept. Create the PDF again, then send it.", href: `${page}/email` }
  }
}

/** What an email adds to those words: where the proposal stands, and what its button says. */
export const IN_EMAIL: Record<NotificationKind, { status: NonNullable<Letter["status"]>; button: string }> = {
  submitted: { status: { text: "Waiting for you", tone: "wait" }, button: "Review the proposal" },
  reminder: { status: { text: "Still waiting for you", tone: "wait" }, button: "Review the proposal" },
  stuck: { status: { text: "Nobody can decide", tone: "bad" }, button: "Open the proposal" },
  approved: { status: { text: "Approved", tone: "good" }, button: "Check the email and send" },
  changes_requested: { status: { text: "Changes needed", tone: "wait" }, button: "Open the proposal" },
  not_delivered: { status: { text: "Not delivered", tone: "bad" }, button: "See what happened" },
  pdf_failed: { status: { text: "PDF failed", tone: "bad" }, button: "Create the PDF again" },
}
