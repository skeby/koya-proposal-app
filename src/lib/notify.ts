import "server-only"
import { after } from "next/server"
import { appUrl } from "@/lib/env"
import { sendNotification } from "@/lib/email/send"
import { logError } from "@/lib/log"
import { IN_EMAIL, together, waited, wording } from "@/lib/notifications"
import { amountLine } from "@/lib/proposal/price"
import { sendPushes, takePushes, type Browsers } from "@/lib/push"
import { adminClient, rpc } from "@/lib/supabase/admin"
import type { NotificationKind, Proposal } from "@/lib/types"

type Note = { id: number; kind: NotificationKind; note: string | null; actor: string | null; company: string; proposal_id: string }
type Due = Note & { to: string }
/** What one person hears in the morning. Without an address or browsers, that way is off for them. */
type Morning = { to: string | null; browsers: Browsers; items: (Note & { client: string; price: string | null; since: string })[] }
/** More than this many do not help in an email. The rest is counted. */
const IN_ONE_EMAIL = 10

/** Who the proposal is for and its price. An email can do without them, so a failed look-up does not stop it. */
async function factsOf(proposal: string): Promise<[string, string][]> {
  const { data, error } = await adminClient().from("proposals").select("client_name,company_name,intake").eq("id", proposal).maybeSingle<Pick<Proposal, "client_name" | "company_name" | "intake">>()
  if (error) logError("notification.facts", error.message)
  if (!data) return []
  return facts(data.client_name, data.company_name, data.intake.estimated_pricing)
}
function facts(client: string, company: string, pricing: string | null): [string, string][] {
  const price = amountLine(pricing ?? "")
  return [["Client", [client, company].filter(Boolean).join(", ")], ...(price ? [["Price", price] as [string, string]] : [])]
}

/** One email about one proposal. Null means it was accepted. */
function emailOne(n: Note, to: string, about: [string, string][]): Promise<string | null> {
  const { title, body, href } = wording(n), { status, button } = IN_EMAIL[n.kind]
  // What an approver wrote stands on its own, so the sentence before it does not repeat it.
  const quote = n.kind === "changes_requested" ? n.note : null
  return sendNotification(n.id, to, { title, status, quote, facts: about, paragraphs: [quote ? `${n.actor ?? "Someone"} asked for changes.` : body], button: { label: button, link: `${appUrl()}${href}` } })
}
const noteEmail = (proposal: string | null, problem: string) => rpc("log_note", {
  p_id: proposal, p_actor: null, p_type: "notification.failed", p_summary: `An email about ${proposal ? "this proposal" : "several proposals"} could not be sent to a colleague. They still see it in the app.`,
  p_detail: { step: "email", raw: problem.slice(0, 500) }, p_level: "error",
}).catch((e) => logError("activity.note", e))

/** Emails what is still unread about one proposal. The database hands each one out once. A failure is logged, and the app shows it anyway. */
async function emailNotifications(proposal: string): Promise<number> {
  const due = await rpc<Due[]>("take_notification_emails", { p_proposal: proposal })
  if (!due.length) return 0
  const about = await factsOf(proposal)
  let sent = 0
  for (const n of due) {
    const problem = await emailOne(n, n.to, about)
    if (problem === null) sent++
    else await noteEmail(proposal, problem)
  }
  return sent
}

/** The morning round after the daily check: one email and one push for each person, however many proposals wait for them. Gives back the number of emails. */
export async function remindPeople(proposals: string[]): Promise<number> {
  if (!proposals.length) return 0
  let sent = 0
  for (const { to, browsers, items } of await rpc<Morning[]>("take_reminders", { p_proposals: proposals })) {
    // One proposal is told as at any other time of the day.
    const [first] = items, several = items.length > 1 ? together(items) : null, about = several ? null : first.proposal_id
    const { title, body, href } = several ?? wording(first)
    const push = sendPushes(about, [{ title, body, href, tag: `koya-${first.id}`, browsers }]).catch((e) => logError("push.failed", e))
    if (to) {
      const left = items.length - IN_ONE_EMAIL
      const problem = several
        ? await sendNotification(first.id, to, {
            title: several.title, status: IN_EMAIL[first.kind].status, paragraphs: [several.explain], preview: several.body,
            items: items.slice(0, IN_ONE_EMAIL).map((i) => ({
              title: i.company, side: waited(i.since), link: `${appUrl()}${wording(i).href}`,
              detail: [[i.client, amountLine(i.price ?? "")].filter(Boolean).join(", "), i.note && `Stage ${i.note}`].filter(Boolean).join(". "),
            })),
            more: left > 0 ? `And ${left} more. All of them are in the app.` : undefined,
            button: { label: "Open the proposals", link: `${appUrl()}${several.href}` },
          })
        : await emailOne(first, to, facts(first.client, first.company, first.price))
      if (problem === null) sent++
      else await noteEmail(about, problem)
    }
    await push
  }
  return sent
}

/** Tells people outside the app about one proposal: in their browsers and by email. One can fail while the other works. Gives back the number of emails. */
export async function tellPeople(proposal: string): Promise<number> {
  const problem = (e: unknown) => { logError("push.failed", e); return [] }
  // Handed out before the emails and not beside them: both mark the same notifications, and the emails skip one that is being marked.
  const due = await takePushes(proposal).catch(problem)
  const [emails] = await Promise.all([emailNotifications(proposal), sendPushes(proposal, due.map((n) => ({ ...wording(n), tag: `koya-${n.id}`, browsers: n.browsers }))).catch(problem)])
  return emails
}

/** The same, after the page has answered, so nobody waits for it. */
export const notifyLater = (proposal: string) => after(() => tellPeople(proposal).catch((e) => logError("notification.failed", e)))
