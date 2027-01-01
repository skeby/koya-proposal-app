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

/** Several proposals in one message: what waits for one person, or what nobody can decide. The bell still has each of them. */
export function together(items: { kind: NotificationKind; company: string }[]): Pick<Notice, "title" | "body" | "href"> & { explain: string } {
  const n = items.length, names = items.slice(0, n > 3 ? 2 : 3).map((i) => i.company), rest = n - names.length
  const body = `${rest ? names.join(", ") : names.slice(0, -1).join(", ")} and ${rest ? `${rest} more` : names.at(-1)}`
  return items[0].kind === "stuck"
    ? { title: `Nobody can decide on ${n} proposals now`, body, href: "/proposals?show=in_review", explain: "Everyone who could has left or may no longer approve. An admin has to choose someone else. Then the salesperson withdraws each one and sends it again." }
    : { title: `${n} proposals are waiting for your decision`, body, href: "/proposals?show=in_review", explain: "The one that has waited longest comes first." }
}

/** How long something has waited, in whole days. */
export function waited(since: string, now = Date.now()): string {
  const days = Math.floor((now - Date.parse(since)) / 86_400_000)
  return days < 1 ? "Less than a day" : days === 1 ? "1 day" : `${days} days`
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
