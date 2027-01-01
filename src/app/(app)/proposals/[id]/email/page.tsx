import type { Metadata } from "next"
import { ProposalActions } from "@/components/proposal/actions"
import { EmailPreview } from "@/components/proposal/email-preview"
import { SendPanel } from "@/components/proposal/send-panel"
import { shownOf } from "@/lib/proposal/shown"
import { ProposalShell } from "@/components/proposal/shell"
import { pageUser } from "@/lib/auth"
import { approvalState, clientCheck, contentOf, getApprovals, getDeliveries, getProposal, getSections, getStarts, namesOf } from "@/lib/data"
import { buildClientEmail, clientLink } from "@/lib/delivery"
import { emailFingerprint } from "@/lib/email/render"
import { cannotPrint } from "@/lib/pdf/letters"
import { can, onProposal } from "@/lib/permissions"
import { approvedIn, inWords, neverGenerated } from "@/lib/proposal/review"

export const metadata: Metadata = { title: "Email" }

export default async function EmailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const [me, proposal] = await Promise.all([pageUser(), getProposal(id)])
  const [sections, deliveries, approvals, client, starts] = await Promise.all([getSections(id), getDeliveries(id), getApprovals(id), clientCheck(proposal.client_email, proposal.company_name), getStarts(id)])
  const names = await namesOf(approvals.map((a) => a.decided_by))
  const { mine, decides } = onProposal(me, proposal), deciding = Boolean((await approvalState(id))?.mine)
  const delivery = deliveries[0] ?? null
  const live = proposal.status !== "draft" && proposal.status !== "in_review"
  const approval = live ? approvals.find((a) => a.id === delivery?.approval_id) : undefined

  // Once approved, the preview is built from the approved copy, the same one Send uses.
  const content = approval?.content ?? contentOf(proposal, sections)
  const email = await buildClientEmail(proposal, content, approval ? delivery!.token : null)
  const now = Date.now(), since = (at: string | null | undefined) => (at ? now - Date.parse(at) : Infinity)
  const wait = proposal.status === "sending" ? Math.max(0, 46_000 - since(delivery?.last_attempt_at)) : 0
  const tooOld = delivery?.outcome === "unknown" && delivery.first_attempt_at !== null && since(delivery.first_attempt_at) > 23 * 3600_000
  return (
    <ProposalShell proposal={proposal} tab="email"
      actions={<ProposalActions proposal={proposal} mine={mine} decides={deciding} written={Object.keys(sections).length === 6} byHand={neverGenerated(starts)} page="email" />}>
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <EmailPreview email={email} note={approval ? "This is the email the client gets."
          : "This is how the email will look. The link is added once the proposal is approved."} />
        <SendPanel id={id} status={proposal.status} mine={mine} decides={decides} managesClients={can(me, "manage_clients")} approvedBy={approval ? inWords(approvedIn(approvals, approval).map((a) => names[a.decided_by] ?? "someone who left")) : null}
          delivery={approval && delivery ? shownOf(delivery) : null} to={email.to} saved={client.saved} missing={email.missing} holes={cannotPrint(content)} wait={wait} tooOld={tooOld}
          seen={approval ? emailFingerprint(email, delivery!.pdf_path) : null} link={approval ? clientLink(delivery!.token) : null}
          earlier={deliveries.filter((d) => d.first_attempt_at && !(approval && d.id === delivery?.id)).map((d) => ({ id: d.id, on: d.link_enabled, link: clientLink(d.token), at: d.sent_at ?? d.first_attempt_at! }))} />
      </div>
    </ProposalShell>
  )
}
